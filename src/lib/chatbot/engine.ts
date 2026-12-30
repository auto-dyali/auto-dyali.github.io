/**
 * AUTO DYALI — Moteur du chatbot côté application (PRO + Super Admin).
 *
 * S'appuie sur le noyau PARTAGÉ `supabase/functions/_shared/chatbot-core.ts`
 * (même moteur que les Edge Functions IA / WhatsApp). Toutes les lectures
 * passent par le client Supabase de l'utilisateur connecté : la RLS et les
 * permissions serveur restent la seule autorité d'accès (aucun service_role
 * côté navigateur, aucun secret).
 *
 * Flux :
 *   1. validation + sécurité (injection, secrets) ;
 *   2. détection langue / intention ;
 *   3. lectures RÉELLES ciblées selon l'intention (jamais de données inventées) ;
 *   4. réponse locale déterministe ;
 *   5. si l'IA (Ollama/Mistral) est configurée et la question hors périmètre
 *      local, appel de l'Edge Function `chatbot-ai` (secrets serveur) ;
 *      en cas d'échec → repli local + événement tracé + mention explicite.
 *
 * Module volontairement sans alias `@/` pour être testable en Node.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  actionsRapides,
  construireResumeContexte,
  detecterIntention,
  detecterLangue,
  estTentativeInjection,
  masquerSecrets,
  MODULE_PAR_INTENTION,
  normaliserFournisseur,
  repondreLocalement,
  rechercherConnaissances,
  tronquerTexte,
  verifierPromesseNonConfirmee,
  type CanalChatbot,
  type ContexteChatbot,
  type DonneesChatbot,
  type FournisseurIA,
  type IntentionChatbot,
  type LangueChatbot,
  type LangueConfigChatbot,
  type LigneReponse,
  type RoleChatbot,
  type StatsPlateforme,
} from "../../../supabase/functions/_shared/chatbot-core.ts";
import { masquerNumeroCheque } from "../../../supabase/functions/_shared/cheque-whatsapp-templates.ts";

export type { CanalChatbot, ContexteChatbot, DonneesChatbot, FournisseurIA, IntentionChatbot, LangueChatbot, LigneReponse, RoleChatbot, StatsPlateforme };
export { actionsRapides };

export type OptionsReponseChatbot = {
  client: SupabaseClient | null;
  question: string;
  role: RoleChatbot;
  langue?: LangueConfigChatbot;
  page?: string;
  etablissementNom?: string;
  modulesAutorises?: string[];
  canal?: CanalChatbot;
  conversationId?: string | null;
  /** Autorise l'appel IA optionnel (par défaut true). */
  utiliserIA?: boolean;
};

export type ResultatChatbot = {
  ok: boolean;
  texte: string;
  lignes?: LigneReponse[];
  lien?: { label: string; href: string };
  intention: IntentionChatbot;
  langue: LangueChatbot;
  mode: "local" | "ia" | "fallback";
  bloquee: boolean;
  transfertHumain: boolean;
  iaDisponible: boolean | null;
  fournisseurIA: FournisseurIA;
  sources: string[];
  erreur?: string;
};

type ConfigIA = {
  enabled: boolean;
  provider: FournisseurIA;
  model: string;
  dailyLimit: number;
};

function messageCourt(e: unknown): string {
  const brut = e instanceof Error ? e.message : typeof e === "string" ? e : "erreur inconnue";
  return masquerSecrets(brut).replace(/\s+/g, " ").slice(0, 160);
}

function tableAbsente(message: string | undefined | null): boolean {
  return Boolean(message && /does not exist|relation|schema cache|404|not found/i.test(message));
}

function premier<T>(v: T | T[] | null | undefined): T | null {
  if (v == null) return null;
  return Array.isArray(v) ? (v[0] ?? null) : v;
}

async function resoudreEtablissementId(client: SupabaseClient): Promise<string | null> {
  try {
    const { data } = await client.rpc("get_my_profile");
    const row = Array.isArray(data) ? (data[0] as { establishment_id?: string | null } | undefined) : null;
    return row?.establishment_id ?? null;
  } catch {
    return null;
  }
}

/** Trace un événement sanitisé (metadata uniquement, jamais de contenu ni de secret). */
export async function journaliserEvenement(
  client: SupabaseClient | null,
  evt: {
    type: "error" | "ai_unavailable" | "fallback" | "transfer" | "send_failed" | "config_change" | "security_block";
    severity?: "info" | "warning" | "error";
    provider?: string | null;
    message: string;
    details?: Record<string, unknown>;
    conversationId?: string | null;
    establishmentId?: string | null;
  },
): Promise<void> {
  if (!client) return;
  try {
    const etabId = evt.establishmentId ?? (await resoudreEtablissementId(client));
    if (!etabId) return; // RLS exige l'établissement courant (jamais d'événement global depuis le navigateur)
    await client.from("chatbot_events").insert({
      establishment_id: etabId,
      conversation_id: evt.conversationId ?? null,
      event_type: evt.type,
      severity: evt.severity ?? "info",
      provider: evt.provider ?? null,
      message: masquerSecrets(evt.message).slice(0, 300),
      details: evt.details ?? {},
    });
  } catch {
    /* la journalisation ne casse jamais la réponse */
  }
}

async function lireConfigIA(client: SupabaseClient): Promise<ConfigIA | null> {
  try {
    const res = await client
      .from("chatbot_ai_config")
      .select("enabled, provider, model, daily_limit")
      .limit(1)
      .maybeSingle();
    if (res.error || !res.data) return null;
    const row = res.data as Record<string, unknown>;
    return {
      enabled: row.enabled === true,
      provider: normaliserFournisseur(row.provider),
      model: String(row.model ?? ""),
      dailyLimit: Number(row.daily_limit ?? 200),
    };
  } catch {
    return null;
  }
}

function moduleAutorise(intention: IntentionChatbot, modulesAutorises?: string[]): boolean {
  if (!modulesAutorises) return true;
  const mod = MODULE_PAR_INTENTION[intention];
  if (!mod) return true;
  return modulesAutorises.includes(mod);
}

/**
 * Charge UNIQUEMENT les données autorisées nécessaires à l'intention, via le
 * client Supabase de l'utilisateur (RLS). En cas d'échec : erreur tracée et
 * donnée absente (la réponse locale dira honnêtement qu'elle n'a rien pu lire).
 */
export async function chargerDonneesChatbot(
  client: SupabaseClient | null,
  args: {
    intention: IntentionChatbot;
    role: RoleChatbot;
    question: string;
    modulesAutorises?: string[];
  },
): Promise<{ donnees: DonneesChatbot; erreurs: string[]; moduleRefuse: boolean }> {
  const { intention, role } = args;
  const erreurs: string[] = [];
  const donnees: DonneesChatbot = {};
  if (!client) return { donnees, erreurs, moduleRefuse: false };

  // Client externe : aucune lecture de données internes du garage.
  if (role === "client") return { donnees, erreurs, moduleRefuse: false };

  // Super Admin : uniquement statistiques agrégées (RPC contrôlée), jamais de données privées.
  if (role === "saas_admin") {
    if (intention === "statistiques" || intention === "salutation" || intention === "inconnu" || intention === "roles_permissions") {
      try {
        const res = await client.rpc("admin_chatbot_stats");
        if (res.error) {
          if (!tableAbsente(res.error.message)) erreurs.push(messageCourt(res.error.message));
        } else if (res.data && typeof res.data === "object" && !Array.isArray(res.data)) {
          const d = res.data as Record<string, unknown>;
          donnees.plateforme = {
            etablissementsTotal: Number(d.etablissements_total ?? 0),
            conversationsTotal: Number(d.conversations_total ?? 0),
            messagesRecus: Number(d.messages_recus ?? 0),
            messagesEnvoyes: Number(d.messages_envoyes ?? 0),
            enAttenteHumain: Number(d.en_attente_humain ?? 0),
            erreurs24h: Number(d.erreurs_24h ?? 0),
            whatsappActifs: Number(d.whatsapp_actifs ?? 0),
            chatbotActifs: Number(d.chatbot_actifs ?? 0),
            iaActifs: Number(d.ia_actifs ?? 0),
          };
        }
      } catch (e) {
        erreurs.push(messageCourt(e));
      }
    }
    return { donnees, erreurs, moduleRefuse: false };
  }

  if (!moduleAutorise(intention, args.modulesAutorises)) {
    return { donnees, erreurs, moduleRefuse: true };
  }

  const lire = async (cle: string, fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (e) {
      erreurs.push(`${cle}: ${messageCourt(e)}`);
    }
  };

  const debutJour = new Date();
  debutJour.setHours(0, 0, 0, 0);

  if (intention === "clients") {
    await lire("clients", async () => {
      const res = await client
        .from("clients")
        .select("id, full_name, phone, balance_due", { count: "exact" })
        .order("created_at", { ascending: false })
        .limit(50);
      if (res.error) { if (!tableAbsente(res.error.message)) erreurs.push(messageCourt(res.error.message)); return; }
      const rows = (res.data ?? []) as unknown as { id: string; full_name: string | null; phone: string | null; balance_due: number | null }[];
      donnees.clients = {
        total: typeof res.count === "number" ? res.count : rows.length,
        items: rows.map((r) => ({ nom: r.full_name ?? "Client", telephone: r.phone, solde: Number(r.balance_due ?? 0) })),
      };
    });
  } else if (intention === "vehicules") {
    await lire("vehicles", async () => {
      const res = await client
        .from("vehicles")
        .select("id, plate, brand, model, year, mileage", { count: "exact" })
        .order("created_at", { ascending: false })
        .limit(50);
      if (res.error) { if (!tableAbsente(res.error.message)) erreurs.push(messageCourt(res.error.message)); return; }
      const rows = (res.data ?? []) as unknown as { plate: string | null; brand: string | null; model: string | null; year: number | null }[];
      donnees.vehicules = {
        total: typeof res.count === "number" ? res.count : rows.length,
        items: rows.map((r) => ({ plaque: r.plate ?? "—", marque: r.brand, modele: r.model, annee: r.year })),
      };
    });
  } else if (intention === "rendez_vous" || intention === "disponibilites") {
    await lire("appointments", async () => {
      const res = await client
        .from("appointments")
        .select("id, slot_start, status, notes")
        .gte("slot_start", new Date().toISOString())
        .order("slot_start", { ascending: true })
        .limit(50);
      if (res.error) { if (!tableAbsente(res.error.message)) erreurs.push(messageCourt(res.error.message)); return; }
      const rows = (res.data ?? []) as unknown as { slot_start: string; status: string | null; notes: string | null }[];
      donnees.rendezVous = {
        total: rows.length,
        items: rows.map((r) => ({ debut: r.slot_start, statut: r.status ?? "inconnu", note: r.notes })),
      };
      donnees.disponibilites = {
        creneauxOccupes: rows
          .filter((r) => !["annule", "cancelled", "canceled"].includes(String(r.status ?? "").toLowerCase()))
          .map((r) => r.slot_start),
      };
    });
  } else if (intention === "devis") {
    await lire("quotes", async () => {
      const res = await client.from("quotes").select("*").order("created_at", { ascending: false }).limit(50);
      if (res.error) {
        if (tableAbsente(res.error.message)) {
          donnees.devis = { tableDisponible: false, total: 0, items: [] };
        } else {
          erreurs.push(messageCourt(res.error.message));
        }
        return;
      }
      const rows = (res.data ?? []) as unknown as Record<string, unknown>[];
      donnees.devis = {
        tableDisponible: true,
        total: rows.length,
        items: rows.map((r, i) => ({
          reference: String(r.reference ?? r.number ?? r.code ?? `devis-${i + 1}`),
          client: typeof r.client_name === "string" ? r.client_name : null,
          statut: String(r.status ?? r.statut ?? "inconnu"),
          total: r.total_amount != null ? Number(r.total_amount) : r.total != null ? Number(r.total) : undefined,
        })),
      };
    });
  } else if (intention === "atelier") {
    await lire("work_orders", async () => {
      const res = await client
        .from("work_orders")
        .select("id, reference, status, due_at, opened_at, total_amount, clients(full_name)")
        .order("opened_at", { ascending: false })
        .limit(50);
      if (res.error) { if (!tableAbsente(res.error.message)) erreurs.push(messageCourt(res.error.message)); return; }
      const rows = (res.data ?? []) as unknown as {
        reference: string | null; status: string | null; due_at: string | null; total_amount: number | null;
        clients: { full_name: string | null } | { full_name: string | null }[] | null;
      }[];
      const now = Date.now();
      const ouverts = rows.filter((r) => !["done", "delivered", "cancelled", "termine", "livre", "annule"].includes(String(r.status ?? "").toLowerCase()));
      const enRetard = ouverts.filter((r) => r.due_at && new Date(r.due_at).getTime() < now);
      donnees.atelier = {
        ouverts: ouverts.length,
        enRetard: enRetard.length,
        items: rows.map((r) => ({
          reference: r.reference ?? "—",
          statut: r.status ?? "inconnu",
          echeance: r.due_at,
          client: premier(r.clients)?.full_name ?? null,
          montant: Number(r.total_amount ?? 0),
        })),
      };
    });
  } else if (intention === "facturation") {
    await lire("sales", async () => {
      const res = await client
        .from("sales")
        .select("id, reference, status, total, paid_total, created_at, clients(full_name)")
        .order("created_at", { ascending: false })
        .limit(100);
      if (res.error) { if (!tableAbsente(res.error.message)) erreurs.push(messageCourt(res.error.message)); return; }
      const rows = (res.data ?? []) as unknown as {
        reference: string | null; status: string | null; total: number | null; paid_total: number | null;
        clients: { full_name: string | null } | { full_name: string | null }[] | null;
      }[];
      const impayees = rows.filter((r) => Number(r.total ?? 0) > Number(r.paid_total ?? 0) + 0.005);
      donnees.facturation = {
        impayees: impayees.length,
        encours: impayees.reduce((s, r) => s + (Number(r.total ?? 0) - Number(r.paid_total ?? 0)), 0),
        items: impayees.slice(0, 20).map((r) => ({
          reference: r.reference ?? "—",
          client: premier(r.clients)?.full_name ?? null,
          reste: Number(r.total ?? 0) - Number(r.paid_total ?? 0),
          statut: r.status ?? "inconnu",
        })),
      };
    });
  } else if (intention === "cheques") {
    await lire("cheques", async () => {
      const res = await client.rpc("cheques_echeances_proches");
      if (res.error) { if (!tableAbsente(res.error.message)) erreurs.push(messageCourt(res.error.message)); return; }
      const rows = (res.data ?? []) as unknown as {
        bank: string | null; number: string | null; beneficiary: string | null; amount: number | null;
        due_date: string | null; urgence: string | null;
      }[];
      donnees.cheques = {
        aSurveiller: rows.length,
        items: rows.map((c) => ({
          banque: c.bank ?? "—",
          numeroMasque: masquerNumeroCheque(String(c.number ?? "")),
          beneficiaire: c.beneficiary,
          montant: Number(c.amount ?? 0),
          echeance: c.due_date,
          urgence: c.urgence,
        })),
      };
    });
  } else if (intention === "stock") {
    await lire("products", async () => {
      const res = await client
        .from("products")
        .select("sku, name, stock, min_stock")
        .eq("is_active", true)
        .order("stock", { ascending: true })
        .limit(100);
      if (res.error) { if (!tableAbsente(res.error.message)) erreurs.push(messageCourt(res.error.message)); return; }
      const rows = (res.data ?? []) as unknown as { sku: string | null; name: string | null; stock: number | null; min_stock: number | null }[];
      const ruptures = rows.filter((p) => Number(p.stock ?? 0) <= 0);
      const alertes = rows.filter((p) => Number(p.stock ?? 0) > 0 && Number(p.stock ?? 0) <= Number(p.min_stock ?? 0));
      donnees.stock = {
        ruptures: ruptures.length,
        alertes: alertes.length,
        items: [...ruptures, ...alertes].slice(0, 20).map((p) => ({
          sku: p.sku ?? "—",
          nom: p.name ?? "Produit",
          stock: Number(p.stock ?? 0),
          min: Number(p.min_stock ?? 0),
        })),
      };
    });
  } else if (intention === "fournisseurs") {
    await lire("suppliers", async () => {
      const res = await client.from("suppliers").select("id, name, contact_name, phone").order("name", { ascending: true }).limit(50);
      if (res.error) { if (!tableAbsente(res.error.message)) erreurs.push(messageCourt(res.error.message)); return; }
      const rows = (res.data ?? []) as unknown as { name: string | null; contact_name: string | null; phone: string | null }[];
      donnees.fournisseurs = {
        total: rows.length,
        items: rows.map((f) => ({ nom: f.name ?? "Fournisseur", contact: [f.contact_name, f.phone].filter(Boolean).join(" · ") || null })),
      };
    });
  } else if (intention === "achats") {
    await lire("purchase_orders", async () => {
      const res = await client
        .from("purchase_orders")
        .select("id, reference, status, expected_at, total_amount, suppliers(name)")
        .order("created_at", { ascending: false })
        .limit(50);
      if (res.error) { if (!tableAbsente(res.error.message)) erreurs.push(messageCourt(res.error.message)); return; }
      const rows = (res.data ?? []) as unknown as {
        reference: string | null; status: string | null; total_amount: number | null;
        suppliers: { name: string | null } | { name: string | null }[] | null;
      }[];
      const enCours = rows.filter((r) => !["recu", "received", "closed", "cancelled", "annule"].includes(String(r.status ?? "").toLowerCase()));
      donnees.achats = {
        enCours: enCours.length,
        items: rows.slice(0, 20).map((r) => ({
          reference: r.reference ?? "—",
          statut: r.status ?? "inconnu",
          fournisseur: premier(r.suppliers)?.name ?? null,
          montant: r.total_amount != null ? Number(r.total_amount) : null,
        })),
      };
    });
  } else if (intention === "statistiques") {
    await lire("statistiques", async () => {
      const [ventes, ors, rdv, clients] = await Promise.all([
        client.from("sales").select("total, paid_total").gte("created_at", debutJour.toISOString()),
        client.from("work_orders").select("id, status").not("status", "in", '("done","delivered","cancelled")'),
        client.from("appointments").select("id").gte("slot_start", new Date().toISOString()),
        client.from("clients").select("id", { count: "exact", head: true }),
      ]);
      const vRows = (ventes.data ?? []) as unknown as { total: number | null; paid_total: number | null }[];
      const oRows = (ors.data ?? []) as unknown as { id: string }[];
      const rRows = (rdv.data ?? []) as unknown as { id: string }[];
      donnees.statistiques = {
        caJour: vRows.reduce((s, v) => s + Number(v.total ?? 0), 0),
        encaisseJour: vRows.reduce((s, v) => s + Number(v.paid_total ?? 0), 0),
        ventesJour: vRows.length,
        interventionsOuvertes: oRows.length,
        rdvAVenir: rRows.length,
        clientsTotal: typeof clients.count === "number" ? clients.count : 0,
      };
    });
  }

  return { donnees, erreurs, moduleRefuse: false };
}

function noteRepli(raison: string): string {
  return `\n\n(IA indisponible : ${raison}. Réponse locale de secours — aucune donnée inventée.)`;
}

/**
 * Répond à une question utilisateur. Ne lève jamais : en cas d'erreur, renvoie
 * une réponse honnête + message d'erreur explicite.
 */
export async function repondreChatbot(options: OptionsReponseChatbot): Promise<ResultatChatbot> {
  const question = tronquerTexte(options.question ?? "", 2000);
  if (!question) {
    return {
      ok: false, texte: "Veuillez saisir une question.", intention: "inconnu", langue: "fr", mode: "local",
      bloquee: false, transfertHumain: false, iaDisponible: null, fournisseurIA: "local",
      sources: [], erreur: "question_vide",
    };
  }

  const langueDetectee: LangueChatbot = detecterLangue(question);
  const cfgLangue = options.langue ?? "auto";
  const langue: LangueChatbot = cfgLangue === "auto" ? langueDetectee : cfgLangue;
  const contexte: ContexteChatbot = {
    role: options.role,
    page: options.page,
    etablissementNom: options.etablissementNom,
    modulesAutorises: options.modulesAutorises,
    estSuperAdmin: options.role === "saas_admin",
  };

  // 1. Sécurité : injection / secret → refus local immédiat, aucune lecture, aucun appel IA.
  if (estTentativeInjection(question)) {
    const local = repondreLocalement({ question, intention: "injection", langue, contexte, canal: options.canal ?? "app" });
    void journaliserEvenement(options.client, {
      type: "security_block",
      severity: "warning",
      message: "Tentative d'injection ou de divulgation bloquée",
      details: { intention: "injection", role: options.role },
      conversationId: options.conversationId,
    });
    return {
      ok: true, texte: local.texte, lignes: local.lignes, lien: local.lien, intention: "injection", langue,
      mode: "local", bloquee: true, transfertHumain: false, iaDisponible: null, fournisseurIA: "local",
      sources: local.sources,
    };
  }

  const intention = detecterIntention(question);

  // 2. Lecture des données autorisées (RLS) uniquement si utile.
  const { donnees, moduleRefuse } = await chargerDonneesChatbot(options.client, {
    intention, role: options.role, question, modulesAutorises: options.modulesAutorises,
  });

  if (moduleRefuse) {
    const texte = langue === "ar"
      ? "Ce module n'est pas inclus dans votre forfait ou vos permissions actuelles. Je ne peux pas consulter ces données ; aucune valeur n'est inventée."
      : "Ce module n’est pas inclus dans votre forfait ou vos permissions actuelles. Je ne peux pas consulter ces données ; aucune valeur n’est inventée.";
    return {
      ok: true, texte, intention, langue, mode: "local", bloquee: false, transfertHumain: false,
      iaDisponible: null, fournisseurIA: "local", sources: ["droits"],
    };
  }

  // 3. Réponse locale déterministe (données réelles + connaissances filtrées par rôle).
  const local = repondreLocalement({
    question, intention, langue, contexte, donnees,
    canal: options.canal ?? "app",
    clientExterne: options.role === "client",
  });

  let resultat: ResultatChatbot = {
    ok: true,
    texte: local.texte,
    lignes: local.lignes,
    lien: local.lien,
    intention: local.intention,
    langue: local.langue,
    mode: local.mode,
    bloquee: local.bloquee === true,
    transfertHumain: local.transfertHumain === true,
    iaDisponible: null,
    fournisseurIA: "local",
    sources: local.sources,
  };

  if (local.bloquee || options.role === "saas_admin" || options.client === null) {
    return resultat;
  }

  // 4. IA optionnelle : uniquement pour les questions libres non résolues localement.
  const config = await lireConfigIA(options.client);
  if (config) resultat.fournisseurIA = config.provider;
  const questionLibre = local.intention === "inconnu" && !local.sources.some((s) => s.startsWith("connaissance:"));
  const iaAutorisee = options.utiliserIA !== false && config !== null && config.enabled && config.provider !== "local";
  if (!questionLibre || !iaAutorisee) {
    if (config && config.provider !== "local" && config.enabled) resultat.iaDisponible = null;
    return resultat;
  }

  const contexteTexte = construireResumeContexte(donnees, options.role)
    + "\nConnaissances AUTO DYALI pertinentes :\n"
    + rechercherConnaissances(question, options.role, options.page).slice(0, 2).map((k) => `- ${k.entree.titreFr}: ${k.entree.fr}`).join("\n");
  const etabId = await resoudreEtablissementId(options.client);
  try {
    const inv = await options.client.functions.invoke("chatbot-ai", {
      body: {
        question,
        intention,
        langue,
        page: options.page ?? null,
        role: options.role,
        contexteTexte,
        etablissementNom: options.etablissementNom ?? null,
        conversationId: options.conversationId ?? null,
      },
      // Délai dépassé côté navigateur : une Edge injoignable ne doit pas laisser
      // l'UI bloquée en « attente » — supabase-js interrompt la requête (AbortController),
      // le chemin existant enregistre alors un repli LOCAL EXPLICITE + un événement
      // sanitisé (aucune invention, aucun secret). Borné au-delà du timeout fournisseur
      // de l'Edge (15 s) pour laisser la marge au réseau.
      timeout: 20_000,
    });
    const data = (inv.data ?? {}) as Record<string, unknown>;
    const invError = inv.error as { message?: string } | null;
    if (invError || data.ok !== true) {
      const brut = invError?.message ?? (typeof data.error === "string" ? data.error : "réponse IA invalide");
      const raison = masquerSecrets(brut).slice(0, 120);
      resultat = {
        ...resultat,
        mode: "fallback",
        iaDisponible: false,
        texte: resultat.texte + noteRepli(raison),
        sources: [...resultat.sources, "fallback:local"],
        erreur: raison,
      };
      await journaliserEvenement(options.client, {
        type: "ai_unavailable",
        severity: "warning",
        provider: config.provider,
        message: `IA indisponible (${config.provider}) : ${raison}`,
        details: { intention, provider: config.provider, model: config.model },
        conversationId: options.conversationId,
        establishmentId: etabId,
      });
      return resultat;
    }
    const texteBrut = typeof data.text === "string" ? data.text.trim() : "";
    const texte = masquerSecrets(tronquerTexte(texteBrut, 4000));
    const providerReponse = normaliserFournisseur(data.provider ?? config.provider);
    if (!texte || !verifierPromesseNonConfirmee(texte, donnees.confirmationReelle)) {
      const raison = !texte ? "réponse vide" : "promesse non confirmée bloquée";
      resultat = {
        ...resultat,
        mode: "fallback",
        iaDisponible: false,
        texte: resultat.texte + noteRepli(raison),
        sources: [...resultat.sources, "fallback:local"],
        erreur: raison,
      };
      await journaliserEvenement(options.client, {
        type: "fallback",
        severity: "warning",
        provider: providerReponse,
        message: raison,
        details: { intention, provider: providerReponse },
        conversationId: options.conversationId,
        establishmentId: etabId,
      });
      return resultat;
    }
    return {
      ...resultat,
      texte,
      lignes: undefined,
      mode: "ia",
      iaDisponible: true,
      fournisseurIA: providerReponse,
      sources: [`ia:${providerReponse}`, "contexte:donnees-reelles"],
    };
  } catch (e) {
    const raison = messageCourt(e);
    const resultatRepli: ResultatChatbot = {
      ...resultat,
      mode: "fallback",
      iaDisponible: false,
      texte: resultat.texte + noteRepli(raison),
      sources: [...resultat.sources, "fallback:local"],
      erreur: raison,
    };
    await journaliserEvenement(options.client, {
      type: "ai_unavailable",
      severity: "warning",
      provider: config.provider,
      message: `Appel IA impossible : ${raison}`,
      details: { intention, provider: config.provider, model: config.model },
      conversationId: options.conversationId,
      establishmentId: etabId,
    });
    return resultatRepli;
  }
}
