"use client";

/**
 * AUTO DYALI — Centre de contrôle IA + WhatsApp (Super Admin).
 *
 * Source unique pour /super-admin/whatsapp et /super-admin/chatbot.
 * Toutes les données proviennent de RPC `security definer` contrôlées par
 * `is_saas_admin()` :
 *   - `admin_chatbot_stats()`                : agrégats plateforme ;
 *   - `admin_list_chatbot_establishments()`  : configuration + compteurs par
 *     établissement (AUCUN contenu de conversation) ;
 *   - `admin_list_chatbot_events(limit)`     : métadonnées sanitisées ;
 *   - `admin_list_chatbot_transfers(limit)`  : file des transferts superviseur ;
 *   - `admin_update_chatbot_config(...)`     : activation/désactivation,
 *     langue, fournisseur/modèle IA, quota quotidien ;
 *   - `admin_update_chatbot_transfer(...)`   : prise en charge / résolution.
 *
 * ÉTAT RÉEL : l'état Meta (jetons présents côté serveur ?) et la disponibilité
 * Ollama/Mistral sont constatés par l'Edge Function `chatbot-ai` (action
 * `status`, booléens uniquement). Si elle n'est pas déployée/injoignable, la
 * page affiche « non vérifiable » — elle n'invente jamais un état « connecté ».
 *
 * CONFIDENTIALITÉ : aucune conversation privée ni message n'est lu ni affiché.
 * Aucun secret n'est saisi, stocké ou affiché dans cette page.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase-browser";
import { cn } from "@/lib/utils";

type Stats = {
  etablissements_total: number;
  whatsapp_actifs: number;
  chatbot_actifs: number;
  ia_actifs: number;
  meta_phone_ids_configures?: number;
  conversations_total: number;
  conversations_actives?: number;
  en_attente_humain: number;
  messages_recus: number;
  messages_envoyes: number;
  messages_recus_30j?: number;
  messages_envoyes_30j?: number;
  erreurs_24h: number;
  transferts_en_attente?: number;
  conversations_par_canal?: Record<string, number>;
  events_par_type?: Record<string, number>;
  langues?: Record<string, number>;
};

type EtablissementRow = {
  establishment_id: string;
  name: string | null;
  city: string | null;
  plan: string | null;
  whatsapp_enabled: boolean;
  chatbot_enabled: boolean;
  chatbot_language: string | null;
  phone_configured: boolean;
  ai_enabled: boolean;
  ai_provider: string | null;
  ai_model: string | null;
  ai_daily_limit: number | null;
  ai_last_status: string | null;
  ai_last_error: string | null;
  conversations_count: number | string | null;
  messages_count: number | string | null;
  pending_transfers: number | string | null;
  last_event_at: string | null;
  last_error: string | null;
};

type EvenementRow = {
  id: string;
  establishment_id: string | null;
  establishment_name: string | null;
  event_type: string;
  severity: string;
  provider: string | null;
  message: string;
  created_at: string;
};

type TransfertRow = {
  id: string;
  establishment_id: string;
  establishment_name: string | null;
  created_at: string;
  requested_by: string;
  reason: string | null;
  status: string;
  assigned_to: string | null;
  assigned_to_name: string | null;
  resolved_at: string | null;
};

type EtatServeur =
  | { verifie: false }
  | { verifie: true; ok: false; raison: string }
  | {
      verifie: true;
      ok: true;
      checked_at: string | null;
      meta_configured: boolean;
      meta_phone_number_configured: boolean;
      meta_webhook_configured: boolean;
      ollama_configured: boolean;
      ollama_model: string;
      mistral_configured: boolean;
      mistral_model: string;
    };

type Brouillon = {
  whatsapp: boolean;
  chatbot: boolean;
  langue: string;
  aiEnabled: boolean;
  provider: "local" | "ollama" | "mistral";
  model: string;
  dailyLimit: number;
};

const LANGUES = [
  { id: "auto", label: "Automatique (FR / AR / Darija)" },
  { id: "fr", label: "Français" },
  { id: "ar", label: "العربية" },
  { id: "darija", label: "Darija" },
];

const FOURNISSEURS: { id: Brouillon["provider"]; label: string; modeleDefaut: string }[] = [
  { id: "local", label: "Moteur local AUTO DYALI (gratuit)", modeleDefaut: "auto-dyali-regles-v1" },
  { id: "ollama", label: "Ollama (open source local)", modeleDefaut: "qwen2.5:3b" },
  { id: "mistral", label: "Mistral API (clé serveur)", modeleDefaut: "mistral-small-latest" },
];

const MODELES: Record<Brouillon["provider"], string[]> = {
  local: ["auto-dyali-regles-v1"],
  ollama: ["qwen2.5:3b", "llama3.2:3b", "mistral:7b", "phi3:mini"],
  mistral: ["mistral-small-latest", "open-mistral-nemo", "mistral-large-latest"],
};

const LABEL_EVENT: Record<string, string> = {
  error: "Erreur",
  ai_unavailable: "IA indisponible",
  fallback: "Repli local",
  transfer: "Transfert humain",
  send_failed: "Échec d’envoi",
  config_change: "Configuration modifiée",
  security_block: "Blocage sécurité",
  whatsapp_in: "Message WhatsApp entrant",
  whatsapp_out: "Réponse WhatsApp acceptée",
  consent: "Consentement",
};

const LABEL_STATUT_TRANSFERT: Record<string, string> = {
  pending: "En attente",
  acknowledged: "Pris en charge",
  resolved: "Résolu",
  cancelled: "Annulé",
};

const LABEL_DEMANDEUR: Record<string, string> = {
  client: "Client (WhatsApp)",
  utilisateur: "Utilisateur PRO",
  ia: "IA",
  system: "Système",
};

function nombre(v: unknown): number {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function dateHeure(v: string | null | undefined): string {
  if (!v) return "—";
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function erreurCourte(e: unknown): string {
  const brut = e instanceof Error ? e.message : typeof e === "string" ? e : "erreur inconnue";
  return brut.replace(/\s+/g, " ").slice(0, 180);
}

function estRpcAbsente(message: string | undefined | null): boolean {
  return Boolean(message && /does not exist|could not find|schema cache|function .* not found|404/i.test(message));
}

function brouillonDepuisRow(r: EtablissementRow): Brouillon {
  const provider = r.ai_provider === "ollama" || r.ai_provider === "mistral" ? r.ai_provider : "local";
  return {
    whatsapp: r.whatsapp_enabled === true,
    chatbot: r.chatbot_enabled === true,
    langue: LANGUES.some((l) => l.id === r.chatbot_language) ? (r.chatbot_language as string) : "auto",
    aiEnabled: r.ai_enabled !== false,
    provider,
    model: r.ai_model || (provider === "local" ? "auto-dyali-regles-v1" : MODELES[provider][0]),
    dailyLimit: Math.max(0, Math.min(100000, nombre(r.ai_daily_limit ?? 200))),
  };
}

function CarteStat({ label, valeur, detail, accent }: { label: string; valeur: string | number; detail?: string; accent?: string }) {
  return (
    <article className="carte-premium p-4">
      <p className="text-[10px] uppercase tracking-[0.16em] text-[#A7B7A8]">{label}</p>
      <p className={cn("mt-1.5 text-2xl font-extrabold", accent ?? "titre-or")}>{valeur}</p>
      {detail && <p className="mt-1 text-[11px] leading-4 text-[#A7B7A8]">{detail}</p>}
    </article>
  );
}

export function AdminChatbotConsole({ variante }: { variante: "whatsapp" | "chatbot" }) {
  const [stats, setStats] = useState<Stats | null>(null);
  const [etablissements, setEtablissements] = useState<EtablissementRow[]>([]);
  const [evenements, setEvenements] = useState<EvenementRow[]>([]);
  const [transferts, setTransferts] = useState<TransfertRow[]>([]);
  const [brouillons, setBrouillons] = useState<Record<string, Brouillon>>({});
  const [etatServeur, setEtatServeur] = useState<EtatServeur>({ verifie: false });
  const [chargement, setChargement] = useState(true);
  const [verifServeur, setVerifServeur] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [migrationManquante, setMigrationManquante] = useState(false);
  const [actions, setActions] = useState<Record<string, { saving?: boolean; ok?: string; erreur?: string }>>({});
  const [droitsIA, setDroitsIA] = useState<
    Array<{
      establishment_id: string;
      name: string | null;
      plan: string | null;
      chatbot: boolean;
      ia: boolean;
      hasAiPermission: boolean;
      saving?: boolean;
      ok?: string;
      erreur?: string;
    }>
  >([]);

  const charger = useCallback(async () => {
    if (!supabase) {
      setChargement(false);
      return;
    }
    setChargement(true);
    setErreur(null);
    const messages: string[] = [];
    let absente = false;

    const [rStats, rEtab, rEvents, rTransfers] = await Promise.all([
      supabase.rpc("admin_chatbot_stats"),
      supabase.rpc("admin_list_chatbot_establishments"),
      supabase.rpc("admin_list_chatbot_events", { p_limit: 30 }),
      supabase.rpc("admin_list_chatbot_transfers", { p_limit: 30 }),
    ]);

    if (rStats.error) {
      if (estRpcAbsente(rStats.error.message)) absente = true;
      else messages.push(`Statistiques : ${rStats.error.message}`);
      setStats(null);
    } else if (rStats.data && typeof rStats.data === "object" && !Array.isArray(rStats.data)) {
      setStats(rStats.data as Stats);
    } else {
      setStats(null);
    }

    if (rEtab.error) {
      if (estRpcAbsente(rEtab.error.message)) absente = true;
      else messages.push(`Établissements : ${rEtab.error.message}`);
      setEtablissements([]);
    } else {
      const rows = (Array.isArray(rEtab.data) ? rEtab.data : []) as EtablissementRow[];
      setEtablissements(rows);
      setBrouillons(Object.fromEntries(rows.map((r) => [r.establishment_id, brouillonDepuisRow(r)])));

      // Droits IA des responsables : lecture des lignes permissions(module='ai', role='manager').
      // Seul le Super Admin peut les lire sur tous les établissements (RLS permissions_tenant_select).
      try {
        const { data: perms } = await supabase
          .from("permissions")
          .select("establishment_id, can_view")
          .eq("role", "manager")
          .eq("module", "ai");
        const map = new Map<string, boolean>();
        for (const p of (perms ?? [] as { establishment_id: string; can_view: boolean }[])) {
          map.set(p.establishment_id, p.can_view === true);
        }
        setDroitsIA(
          rows.map((r: EtablissementRow) => ({
            establishment_id: r.establishment_id,
            name: r.name,
            plan: r.plan,
            chatbot: r.chatbot_enabled === true,
            ia: r.ai_enabled !== false,
            hasAiPermission: map.get(r.establishment_id) === true,
          })),
        );
      } catch {
        setDroitsIA([]);
      }
    }

    if (rEvents.error) {
      if (estRpcAbsente(rEvents.error.message)) absente = true;
      else messages.push(`Événements : ${rEvents.error.message}`);
      setEvenements([]);
    } else {
      setEvenements((Array.isArray(rEvents.data) ? rEvents.data : []) as EvenementRow[]);
    }

    if (rTransfers.error) {
      if (estRpcAbsente(rTransfers.error.message)) absente = true;
      else messages.push(`Transferts : ${rTransfers.error.message}`);
      setTransferts([]);
    } else {
      setTransferts((Array.isArray(rTransfers.data) ? rTransfers.data : []) as TransfertRow[]);
    }

    setMigrationManquante(absente);
    setErreur(messages.length ? messages.join(" · ") : null);
    setChargement(false);
  }, []);

  const verifierServeur = useCallback(async () => {
    if (!supabase) {
      setEtatServeur({ verifie: true, ok: false, raison: "Supabase non configuré." });
      return;
    }
    setVerifServeur(true);
    try {
      const inv = await supabase.functions.invoke("chatbot-ai", { body: { action: "status" } });
      const data = (inv.data ?? {}) as Record<string, unknown>;
      const err = inv.error as { message?: string } | null;
      if (err) {
        setEtatServeur({ verifie: true, ok: false, raison: erreurCourte(err.message ?? "Edge Function injoignable") });
      } else if (data.ok === true) {
        setEtatServeur({
          verifie: true,
          ok: true,
          checked_at: typeof data.checked_at === "string" ? data.checked_at : null,
          meta_configured: data.meta_configured === true,
          meta_phone_number_configured: data.meta_phone_number_configured === true,
          meta_webhook_configured: data.meta_webhook_configured === true,
          ollama_configured: data.ollama_configured === true,
          ollama_model: typeof data.ollama_model === "string" ? data.ollama_model : "—",
          mistral_configured: data.mistral_configured === true,
          mistral_model: typeof data.mistral_model === "string" ? data.mistral_model : "—",
        });
      } else {
        setEtatServeur({
          verifie: true,
          ok: false,
          raison: typeof data.error === "string" ? data.error : "Réponse serveur invalide",
        });
      }
    } catch (e) {
      setEtatServeur({ verifie: true, ok: false, raison: erreurCourte(e) });
    } finally {
      setVerifServeur(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void charger();
      void verifierServeur();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [charger, verifierServeur]);

  function modifierBrouillon(id: string, patch: Partial<Brouillon>) {
    setBrouillons((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }));
  }

  async function enregistrerConfig(row: EtablissementRow) {
    const b = brouillons[row.establishment_id];
    if (!supabase || !b) return;
    setActions((prev) => ({ ...prev, [row.establishment_id]: { saving: true } }));
    try {
      const res = await supabase.rpc("admin_update_chatbot_config", {
        p_establishment_id: row.establishment_id,
        p_whatsapp_enabled: b.whatsapp,
        p_chatbot_enabled: b.chatbot,
        p_language: b.langue,
        p_ai_enabled: b.aiEnabled,
        p_ai_provider: b.provider,
        p_ai_model: b.model.trim() || MODELES[b.provider][0],
        p_ai_daily_limit: b.dailyLimit,
      });
      if (res.error) {
        setActions((prev) => ({
          ...prev,
          [row.establishment_id]: { erreur: erreurCourte(res.error.message) },
        }));
        return;
      }
      setActions((prev) => ({
        ...prev,
        [row.establishment_id]: { ok: "Configuration enregistrée (journalisée)" },
      }));
      await charger();
    } catch (e) {
      setActions((prev) => ({ ...prev, [row.establishment_id]: { erreur: erreurCourte(e) } }));
    }
  }

  /**
   * Octroie ou révoque le droit IA du responsable d'un établissement :
   * permissions(establishment_id, role='manager', module='ai', can_view).
   * Règle métier : modification explicite par établissement, jamais d'octroi
   * automatique, seuls les responsables (role manager) sont concernés — jamais
   * les caissiers ou employés. L'isolation multi-tenant est appliquée par la RLS
   * de la table permissions (écriture réservée au Super Admin).
   */
  async function basculerDroitsIA(etabId: string, activer: boolean) {
    const row = droitsIA.find((r) => r.establishment_id === etabId);
    if (!row || row.saving) return;
    if (!supabase) return;
    if (!activer && !window.confirm("Révoquer le droit IA de ce responsable ? Le chatbot flottant lui sera masqué.")) {
      return;
    }
    setDroitsIA((prev) =>
      prev.map((r) =>
        r.establishment_id === etabId ? { ...r, saving: true, ok: undefined, erreur: undefined } : r,
      ),
    );
    try {
      const { error } = await supabase.from("permissions").upsert(
        {
          establishment_id: etabId,
          role: "manager",
          module: "ai",
          can_view: activer,
          can_create: false,
          can_edit: false,
          can_delete: false,
        },
        { onConflict: "establishment_id,role,module" },
      );
      if (error) throw new Error(error.message);
      // Journalisation best-effort (ne bloque pas l'action si RLS l'empêche).
      try {
        await supabase.from("audit_log").insert({
          establishment_id: etabId,
          action: "permissions.update",
          entity: "permissions",
          entity_id: etabId,
          payload_json: { role: "manager", module: "ai", can_view: activer, acteur: "super_admin" },
        });
      } catch {
        /* journalisation non bloquante */
      }
      setDroitsIA((prev) =>
        prev.map((r) =>
          r.establishment_id === etabId
            ? { ...r, saving: false, hasAiPermission: activer, ok: activer ? "Droits IA accordés" : "Droits IA révoqués" }
            : r,
        ),
      );
      await charger();
    } catch (e) {
      setDroitsIA((prev) =>
        prev.map((r) =>
          r.establishment_id === etabId ? { ...r, saving: false, erreur: erreurCourte(e) } : r,
        ),
      );
    }
  }

  async function majTransfert(t: TransfertRow, statut: "acknowledged" | "resolved" | "cancelled") {
    if (!supabase) return;
    setActions((prev) => ({ ...prev, [`transfert-${t.id}`]: { saving: true } }));
    try {
      const res = await supabase.rpc("admin_update_chatbot_transfer", {
        p_transfer_id: t.id,
        p_status: statut,
      });
      if (res.error) {
        setActions((prev) => ({ ...prev, [`transfert-${t.id}`]: { erreur: erreurCourte(res.error.message) } }));
        return;
      }
      setActions((prev) => ({ ...prev, [`transfert-${t.id}`]: { ok: "Transfert mis à jour" } }));
      await charger();
    } catch (e) {
      setActions((prev) => ({ ...prev, [`transfert-${t.id}`]: { erreur: erreurCourte(e) } }));
    }
  }

  const repartitionCanal = useMemo(() => {
    const entries = Object.entries(stats?.conversations_par_canal ?? {});
    if (entries.length === 0) return "—";
    return entries.map(([k, v]) => `${k === "whatsapp" ? "WhatsApp" : "Application"} : ${nombre(v)}`).join(" · ");
  }, [stats]);

  const s = stats;
  const etatMeta = etatServeur.verifie
    ? etatServeur.ok
      ? etatServeur.meta_configured
        ? "Jetons Meta présents côté serveur"
        : "Jetons Meta absents côté serveur (envoi réel impossible)"
      : `Non vérifiable (${etatServeur.raison})`
    : "Vérification en cours…";

  const etatMetaClasse = etatServeur.verifie && etatServeur.ok && etatServeur.meta_configured
    ? "border-[#5D9E7F]"
    : "border-[#C5716B]";

  return (
    <div className="mt-6 space-y-6" data-testid="admin-chatbot-console" data-variante={variante}>
      {/* Bandeau confidentialité + honnêteté */}
      <section className="carte-premium border-l-4 border-[#8FB59B] p-5">
        <h2 className="font-bold text-[#E8ECE8]">
          {variante === "whatsapp"
            ? "Centre de contrôle WhatsApp + Chatbot IA"
            : "Moteur IA du chatbot — configuration & supervision"}
        </h2>
        <p className="mt-2 text-sm leading-6 text-[#A7B7A8]">
          Un seul moteur de chatbot partagé entre l’application AUTO DYALI PRO et WhatsApp. Le Super Admin
          ne voit que des <strong className="text-[#DFE7E2]">statistiques agrégées et métadonnées sanitisées</strong> :
          aucune conversation client privée, aucun message, aucun secret (jeton Meta, clé API, clé Supabase)
          n’est lu, saisi ou affiché ici.
        </p>
        <p className="mt-2 text-xs leading-5 text-[#A7B7A8]">
          État réel : un message WhatsApp n’est « envoyé » que si l’API Meta a répondu 2xx. Sans identifiants
          serveur Meta valides (et webhook signé), les réponses restent enregistrées mais non envoyées. Ollama est gratuit
          (serveur local requis) ; Mistral API et WhatsApp Business Platform peuvent être payants — aucune souscription
          n’est modifiée par cette page.
        </p>
      </section>

      {migrationManquante && (
        <p className="rounded-lg border border-[#D6A34D]/40 bg-[#D6A34D]/10 px-4 py-3 text-sm text-[#D6A34D]">
          Migration SQL <span className="font-mono text-xs">20261223120000_chatbot_mega.sql</span> non appliquée :
          les RPC du centre de contrôle sont indisponibles. Aucune donnée n’est inventée.
        </p>
      )}
      {erreur && (
        <p role="alert" className="rounded-lg bg-[#C5716B]/15 px-4 py-3 text-sm text-[#C5716B]">
          {erreur}
        </p>
      )}

      {chargement ? (
        <p className="carte-premium p-4 text-sm text-[#A7B7A8]">Chargement des statistiques réelles…</p>
      ) : (
        <>
          {/* 1. Tableau de bord global */}
          <section aria-label="Tableau de bord global">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-bold text-[#E8ECE8]">Tableau de bord global</h2>
              <button
                type="button"
                onClick={() => { void charger(); void verifierServeur(); }}
                disabled={verifServeur}
                className="rounded-lg border border-[#8FB59B]/40 px-3 py-1.5 text-xs text-[#DFE7E2] hover:bg-[#344440] disabled:opacity-40"
              >
                {verifServeur ? "Vérification serveur…" : "Actualiser"}
              </button>
            </div>
            {!s ? (
              <p className="carte-premium p-4 text-sm text-[#A7B7A8]">
                Aucune statistique disponible : migration SQL non appliquée ou RPC inaccessible. Aucune valeur n’est inventée.
              </p>
            ) : (
              <>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="chatbot-stats">
                  <CarteStat label="Établissements" valeur={nombre(s.etablissements_total)} detail={`WhatsApp actifs : ${nombre(s.whatsapp_actifs)} · Chatbot actifs : ${nombre(s.chatbot_actifs)}`} />
                  <CarteStat label="Conversations" valeur={nombre(s.conversations_total)} detail={`Actives : ${nombre(s.conversations_actives)} · ${repartitionCanal}`} />
                  <CarteStat label="Messages reçus" valeur={nombre(s.messages_recus)} detail={`30 derniers jours : ${nombre(s.messages_recus_30j ?? 0)}`} />
                  <CarteStat label="Messages envoyés" valeur={nombre(s.messages_envoyes)} detail={`30 derniers jours : ${nombre(s.messages_envoyes_30j ?? 0)}`} />
                  <CarteStat label="En attente humain" valeur={nombre(s.en_attente_humain)} detail={`Transferts en attente : ${nombre(s.transferts_en_attente ?? 0)}`} accent="text-[#D6A34D]" />
                  <CarteStat label="Erreurs (24 h)" valeur={nombre(s.erreurs_24h)} detail="Événements de sévérité « error »" accent={nombre(s.erreurs_24h) > 0 ? "text-[#C5716B]" : "text-[#5D9E7F]"} />
                  <CarteStat label="Moteurs IA actifs" valeur={nombre(s.ia_actifs)} detail="Ollama / Mistral configurés (hors moteur local)" />
                  <CarteStat label="Numéros WhatsApp configurés" valeur={nombre(s.meta_phone_ids_configures ?? 0)} detail="Configuration présente en base (pas une preuve d’envoi)" />
                </div>
                <p className="mt-3 text-[11px] text-[#A7B7A8]">
                  Répartition par langue : {Object.entries(s.langues ?? {}).map(([k, v]) => `${k} : ${nombre(v)}`).join(" · ") || "—"}
                  {" · "}Événements par type : {Object.entries(s.events_par_type ?? {}).map(([k, v]) => `${LABEL_EVENT[k] ?? k} : ${nombre(v)}`).join(" · ") || "—"}
                </p>
              </>
            )}
          </section>

          {/* 2. États réels : Meta + moteurs IA */}
          <section className="grid gap-4 lg:grid-cols-2" aria-label="État des connexions">
            <article className={cn("carte-premium border-l-4 p-5", etatMetaClasse)} data-testid="chatbot-meta-state">
              <p className="text-[10px] uppercase tracking-[0.18em] text-[#A7B7A8]">Connexion WhatsApp / Meta</p>
              <h3 className="mt-1.5 font-bold text-[#E8ECE8]">{etatMeta}</h3>
              {etatServeur.verifie && etatServeur.ok ? (
                <ul className="mt-3 space-y-1 text-xs text-[#A7B7A8]">
                  <li>Jeton d’accès Meta : {etatServeur.meta_configured ? "présent côté serveur (valeur jamais affichée)" : "absent"}</li>
                  <li>Identifiant de numéro : {etatServeur.meta_phone_number_configured ? "présent côté serveur" : "absent"}</li>
                  <li>Webhook signé (app secret + verify token) : {etatServeur.meta_webhook_configured ? "secrets présents" : "incomplet"}</li>
                  <li className="pt-1 text-[11px]">Vérifié le {dateHeure(etatServeur.checked_at)} — présence de secrets ≠ preuve d’envoi accepté par Meta.</li>
                </ul>
              ) : (
                <p className="mt-2 text-xs leading-5 text-[#A7B7A8]">
                  {etatServeur.verifie
                    ? `L’état serveur n’a pas pu être constaté : ${etatServeur.ok ? "—" : etatServeur.raison}. Aucun état « connecté » n’est supposé.`
                    : "Vérification serveur en cours…"}
                </p>
              )}
            </article>

            <article className="carte-premium border-l-4 border-[#8FB59B] p-5" data-testid="chatbot-ai-state">
              <p className="text-[10px] uppercase tracking-[0.18em] text-[#A7B7A8]">État du moteur IA (fournisseurs remplaçables)</p>
              <h3 className="mt-1.5 font-bold text-[#E8ECE8]">
                Moteur local AUTO DYALI : toujours actif (gratuit, repli garanti)
              </h3>
              {etatServeur.verifie && etatServeur.ok ? (
                <ul className="mt-3 space-y-1 text-xs text-[#A7B7A8]">
                  <li>Ollama : {etatServeur.ollama_configured ? `URL serveur présente · modèle par défaut ${etatServeur.ollama_model}` : "non configuré côté serveur (OLLAMA_BASE_URL absent)"}</li>
                  <li>Mistral : {etatServeur.mistral_configured ? `clé serveur présente · modèle par défaut ${etatServeur.mistral_model}` : "non configuré côté serveur (MISTRAL_API_KEY absent)"}</li>
                  <li className="pt-1 text-[11px]">La disponibilité réelle d’un fournisseur est enregistrée à chaque appel dans la configuration de l’établissement (ok / unavailable) ; en cas d’échec, le moteur local répond sans invention.</li>
                </ul>
              ) : (
                <p className="mt-2 text-xs leading-5 text-[#A7B7A8]">
                  État des fournisseurs non vérifiable pour l’instant
                  {etatServeur.verifie && !etatServeur.ok ? ` (${etatServeur.raison})` : ""}. Le moteur local déterministe
                  reste le repli utilisé par défaut.
                </p>
              )}
            </article>
          </section>

          {/* 3. Établissements : activation, langue, moteur IA */}
          <section className="carte overflow-hidden" aria-label="Établissements" data-testid="chatbot-establishments">
            <div className="border-b border-[#8FB59B]/10 p-5">
              <h2 className="font-bold text-[#E8ECE8]">Établissements · activation et configuration</h2>
              <p className="mt-1 text-xs text-[#A7B7A8]">
                Chaque établissement garde sa configuration indépendante (WhatsApp, chatbot, langue, fournisseur IA, quota).
                Les compteurs sont agrégés — aucun contenu de conversation n’est affiché.
              </p>
            </div>
            {etablissements.length === 0 ? (
              <p className="p-5 text-sm text-[#A7B7A8]">
                Aucun établissement retourné (migration non appliquée ou aucun établissement).
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1040px] text-left text-sm">
                  <thead className="bg-[#344440]/50 text-xs uppercase text-[#A7B7A8]">
                    <tr>
                      <th className="px-4 py-3">Établissement</th>
                      <th className="px-4 py-3">WhatsApp</th>
                      <th className="px-4 py-3">Chatbot</th>
                      <th className="px-4 py-3">Langue</th>
                      <th className="px-4 py-3">Moteur IA</th>
                      <th className="px-4 py-3">Modèle</th>
                      <th className="px-4 py-3">Quota/jour</th>
                      <th className="px-4 py-3">Activité</th>
                      <th className="px-4 py-3" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#8FB59B]/10">
                    {etablissements.map((row) => {
                      const b = brouillons[row.establishment_id] ?? brouillonDepuisRow(row);
                      const act = actions[row.establishment_id];
                      return (
                        <tr key={row.establishment_id} className="align-top">
                          <td className="px-4 py-3">
                            <p className="font-semibold text-[#E8ECE8]">{row.plan?.toUpperCase() ?? "—"} · {row.name ?? "Établissement"}</p>
                            <p className="text-[11px] text-[#A7B7A8]">
                              {row.city ?? "—"} · {row.phone_configured ? "numéro WhatsApp configuré" : "numéro WhatsApp non configuré"}
                            </p>
                            <p className="text-[11px] text-[#A7B7A8]">
                              IA : {row.ai_last_status ?? "unknown"}{row.ai_last_error ? ` · ${row.ai_last_error}` : ""}
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            <label className="flex items-center gap-2 text-xs text-[#DFE7E2]">
                              <input
                                type="checkbox"
                                checked={b.whatsapp}
                                onChange={(e) => modifierBrouillon(row.establishment_id, { whatsapp: e.target.checked })}
                                aria-label={`WhatsApp ${row.name ?? ""}`}
                              />
                              {b.whatsapp ? "Activé" : "Désactivé"}
                            </label>
                          </td>
                          <td className="px-4 py-3">
                            <label className="flex items-center gap-2 text-xs text-[#DFE7E2]">
                              <input
                                type="checkbox"
                                checked={b.chatbot}
                                onChange={(e) => modifierBrouillon(row.establishment_id, { chatbot: e.target.checked })}
                                aria-label={`Chatbot ${row.name ?? ""}`}
                              />
                              {b.chatbot ? "Activé" : "Désactivé"}
                            </label>
                            <label className="mt-1.5 flex items-center gap-2 text-[11px] text-[#A7B7A8]">
                              <input
                                type="checkbox"
                                checked={b.aiEnabled}
                                onChange={(e) => modifierBrouillon(row.establishment_id, { aiEnabled: e.target.checked })}
                                aria-label={`IA ${row.name ?? ""}`}
                              />
                              IA activée
                            </label>
                          </td>
                          <td className="px-4 py-3">
                            <select
                              value={b.langue}
                              onChange={(e) => modifierBrouillon(row.establishment_id, { langue: e.target.value })}
                              aria-label={`Langue ${row.name ?? ""}`}
                              className="champ w-40 text-xs"
                            >
                              {LANGUES.map((l) => (
                                <option key={l.id} value={l.id}>{l.label}</option>
                              ))}
                            </select>
                          </td>
                          <td className="px-4 py-3">
                            <select
                              value={b.provider}
                              onChange={(e) => {
                                const provider = e.target.value as Brouillon["provider"];
                                modifierBrouillon(row.establishment_id, {
                                  provider,
                                  model: provider === b.provider ? b.model : MODELES[provider][0],
                                });
                              }}
                              aria-label={`Fournisseur IA ${row.name ?? ""}`}
                              className="champ w-44 text-xs"
                            >
                              {FOURNISSEURS.map((f) => (
                                <option key={f.id} value={f.id}>{f.label}</option>
                              ))}
                            </select>
                            <p className="mt-1 text-[10px] text-[#A7B7A8]">
                              {b.provider === "local" ? "Gratuit, sans clé" : b.provider === "ollama" ? "Gratuit (serveur local requis)" : "Payant à l’usage (clé serveur)"}
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            <input
                              list={`modeles-${row.establishment_id}`}
                              value={b.model}
                              onChange={(e) => modifierBrouillon(row.establishment_id, { model: e.target.value })}
                              aria-label={`Modèle IA ${row.name ?? ""}`}
                              className="champ w-44 text-xs"
                              maxLength={100}
                            />
                            <datalist id={`modeles-${row.establishment_id}`}>
                              {MODELES[b.provider].map((m) => <option key={m} value={m} />)}
                            </datalist>
                          </td>
                          <td className="px-4 py-3">
                            <input
                              type="number"
                              min={0}
                              max={100000}
                              value={b.dailyLimit}
                              onChange={(e) => modifierBrouillon(row.establishment_id, { dailyLimit: Math.max(0, Math.min(100000, Number(e.target.value) || 0)) })}
                              aria-label={`Quota quotidien IA ${row.name ?? ""}`}
                              className="champ w-24 text-xs"
                            />
                            <p className="mt-1 text-[10px] text-[#A7B7A8]">0 = illimité</p>
                          </td>
                          <td className="px-4 py-3 text-[11px] text-[#A7B7A8]">
                            <p>{nombre(row.conversations_count)} conversation(s)</p>
                            <p>{nombre(row.messages_count)} message(s)</p>
                            <p>{nombre(row.pending_transfers)} transfert(s) en attente</p>
                            <p>Dernier événement : {dateHeure(row.last_event_at)}</p>
                            {row.last_error && <p className="text-[#F0B7B2]">Dernière erreur : {row.last_error}</p>}
                          </td>
                          <td className="px-4 py-3">
                            <button
                              type="button"
                              onClick={() => void enregistrerConfig(row)}
                              disabled={act?.saving === true}
                              className="btn-or whitespace-nowrap px-3 py-1.5 text-xs disabled:opacity-40"
                            >
                              {act?.saving ? "Enregistrement…" : "Enregistrer"}
                            </button>
                            {act?.ok && <p className="mt-1 max-w-[140px] text-[10px] text-[#9ED3B4]">{act.ok}</p>}
                            {act?.erreur && <p role="alert" className="mt-1 max-w-[160px] text-[10px] text-[#F0B7B2]">{act.erreur}</p>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* 3bis. Droits IA des responsables d'établissement (octroi explicite, jamais automatique) */}
          <section className="carte overflow-hidden" aria-label="Droits IA des responsables" data-testid="chatbot-droits-ia">
            <div className="border-b border-[#8FB59B]/10 p-5">
              <h2 className="font-bold text-[#E8ECE8]">Droits IA des responsables d&rsquo;établissement</h2>
              <p className="mt-1 text-xs text-[#A7B7A8]">
                Le forfait <strong className="text-[#DFE7E2]">GOLD</strong> ouvre la fonctionnalité « AUTO DYALI AI », mais le responsable voit le chatbot
                flottant <strong className="text-[#DFE7E2]">uniquement si une ligne de permission</strong>
                <code className="text-[#DFE7E2]">permissions(ai, can_view=true)</code> existe pour son établissement.
                L&rsquo;octroi est <strong className="text-[#DFE7E2]">explicite et contrôlé ici par le Super Admin</strong> : aucun droit n&rsquo;est ajouté automatiquement,
                et les rôles caissier / employé ne sont jamais concernés. Chaque modification cible un seul établissement
                (isolation multi-tenant, RLS de la table permissions).
              </p>
            </div>
            {droitsIA.length === 0 ? (
              <p className="p-5 text-sm text-[#A7B7A8]">Aucun établissement retourné (migration ou RPC indisponible).</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[900px] text-left text-sm">
                  <thead className="bg-[#344440]/50 text-xs uppercase text-[#A7B7A8]">
                    <tr>
                      <th className="px-4 py-3">Établissement</th>
                      <th className="px-4 py-3">Plan</th>
                      <th className="px-4 py-3">Chatbot</th>
                      <th className="px-4 py-3">Moteur IA (config)</th>
                      <th className="px-4 py-3">Droit IA responsable</th>
                      <th className="px-4 py-3" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#8FB59B]/10">
                    {droitsIA.map((r) => {
                      const eligib = r.plan === "gold";
                      const act = r;
                      return (
                        <tr key={r.establishment_id} className="align-top">
                          <td className="px-4 py-3">
                            <p className="font-semibold text-[#E8ECE8]">{r.name ?? "Établissement"}</p>
                            <p className="text-[11px] text-[#A7B7A8]">{r.establishment_id}</p>
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] ${
                                r.plan === "gold" ? "bg-[#5D9E7F]/15 text-[#9ED3B4]" : "bg-[#6B7B73]/15 text-[#8FB59B]"
                              }`}
                            >
                              {r.plan ?? "—"}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] ${
                                r.chatbot ? "bg-[#5D9E7F]/15 text-[#9ED3B4]" : "bg-[#6B7B73]/15 text-[#8FB59B]"
                              }`}
                            >
                              {r.chatbot ? "Activé" : "Désactivé"}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] ${
                                r.ia ? "bg-[#8FB59B]/15 text-[#DFE7E2]" : "bg-[#6B7B73]/15 text-[#8FB59B]"
                              }`}
                            >
                              {r.ia ? "Configuré" : "Non configuré"}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] ${
                                r.hasAiPermission ? "bg-[#5D9E7F]/15 text-[#9ED3B4]" : "bg-[#6B7B73]/15 text-[#8FB59B]"
                              }`}
                            >
                              {r.hasAiPermission ? "Accordé" : "Non accordé"}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            {!eligib ? (
                              <p className="text-[10px] text-[#8FB59B]">Non éligible (forfait ≠ gold)</p>
                            ) : (
                              <button
                                type="button"
                                disabled={act.saving === true}
                                onClick={() => void basculerDroitsIA(r.establishment_id, !act.hasAiPermission)}
                                className="rounded-lg border border-[#8FB59B]/40 px-3 py-1 text-[11px] text-[#DFE7E2] transition hover:bg-[#344440] disabled:opacity-40 whitespace-nowrap"
                              >
                                {act.saving ? "…" : act.hasAiPermission ? "Révoquer l'IA" : "Accorder l'IA"}
                              </button>
                            )}
                            {act.ok && <p className="mt-1 max-w-[160px] text-[10px] text-[#9ED3B4]">{act.ok}</p>}
                            {act.erreur && <p role="alert" className="mt-1 max-w-[180px] text-[10px] text-[#F0B7B2]">{act.erreur}</p>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* 4. Transferts superviseur */}
          <section className="carte overflow-hidden" aria-label="Transferts superviseur" data-testid="chatbot-transfers">
            <div className="border-b border-[#8FB59B]/10 p-5">
              <h2 className="font-bold text-[#E8ECE8]">Transferts vers un humain / superviseur</h2>
              <p className="mt-1 text-xs text-[#A7B7A8]">
                Demandes clients WhatsApp ou utilisateurs PRO transmises à l’équipe. Seules les métadonnées (établissement,
                motif, statut) sont visibles ; le contenu de la conversation reste privé dans l’établissement.
              </p>
            </div>
            {transferts.length === 0 ? (
              <p className="p-5 text-sm text-[#A7B7A8]">Aucun transfert enregistré.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead className="bg-[#344440]/50 text-xs uppercase text-[#A7B7A8]">
                    <tr>
                      <th className="px-4 py-3">Établissement</th>
                      <th className="px-4 py-3">Demandeur</th>
                      <th className="px-4 py-3">Motif</th>
                      <th className="px-4 py-3">Statut</th>
                      <th className="px-4 py-3">Créé le</th>
                      <th className="px-4 py-3">Assigné</th>
                      <th className="px-4 py-3" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#8FB59B]/10">
                    {transferts.map((t) => {
                      const act = actions[`transfert-${t.id}`];
                      return (
                        <tr key={t.id}>
                          <td className="px-4 py-3 text-[#E8ECE8]">{t.establishment_name ?? "—"}</td>
                          <td className="px-4 py-3 text-[#A7B7A8]">{LABEL_DEMANDEUR[t.requested_by] ?? t.requested_by}</td>
                          <td className="px-4 py-3 text-[#A7B7A8]">{t.reason ?? "—"}</td>
                          <td className="px-4 py-3">
                            <span className={cn(
                              "rounded-full px-2 py-0.5 text-[11px]",
                              t.status === "pending" ? "bg-[#D6A34D]/15 text-[#D6A34D]"
                                : t.status === "resolved" ? "bg-[#5D9E7F]/15 text-[#9ED3B4]"
                                : "bg-[#8FB59B]/15 text-[#DFE7E2]",
                            )}>
                              {LABEL_STATUT_TRANSFERT[t.status] ?? t.status}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-[#A7B7A8]">{dateHeure(t.created_at)}</td>
                          <td className="px-4 py-3 text-[#A7B7A8]">{t.assigned_to_name ?? "—"}</td>
                          <td className="px-4 py-3">
                            <div className="flex flex-wrap gap-1.5">
                              {t.status === "pending" && (
                                <button
                                  type="button"
                                  disabled={act?.saving === true}
                                  onClick={() => void majTransfert(t, "acknowledged")}
                                  className="rounded-lg border border-[#8FB59B]/40 px-2.5 py-1 text-[11px] text-[#DFE7E2] hover:bg-[#344440] disabled:opacity-40"
                                >
                                  Prendre en charge
                                </button>
                              )}
                              {(t.status === "pending" || t.status === "acknowledged") && (
                                <button
                                  type="button"
                                  disabled={act?.saving === true}
                                  onClick={() => void majTransfert(t, "resolved")}
                                  className="btn-or px-2.5 py-1 text-[11px] disabled:opacity-40"
                                >
                                  Résoudre
                                </button>
                              )}
                            </div>
                            {act?.erreur && <p role="alert" className="mt-1 max-w-[200px] text-[10px] text-[#F0B7B2]">{act.erreur}</p>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* 5. Historique des événements / erreurs */}
          <section className="carte overflow-hidden" aria-label="Événements et erreurs" data-testid="chatbot-events">
            <div className="border-b border-[#8FB59B]/10 p-5">
              <h2 className="font-bold text-[#E8ECE8]">Historique des événements et erreurs (sanitisé)</h2>
              <p className="mt-1 text-xs text-[#A7B7A8]">
                Métadonnées uniquement : type, sévérité, fournisseur, message technique court. Jamais de contenu de message
                ni de secret. Les 30 derniers événements.
              </p>
            </div>
            {evenements.length === 0 ? (
              <p className="p-5 text-sm text-[#A7B7A8]">Aucun événement enregistré.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[780px] text-left text-sm">
                  <thead className="bg-[#344440]/50 text-xs uppercase text-[#A7B7A8]">
                    <tr>
                      <th className="px-4 py-3">Date</th>
                      <th className="px-4 py-3">Établissement</th>
                      <th className="px-4 py-3">Type</th>
                      <th className="px-4 py-3">Sévérité</th>
                      <th className="px-4 py-3">Fournisseur</th>
                      <th className="px-4 py-3">Message</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#8FB59B]/10">
                    {evenements.map((ev) => (
                      <tr key={ev.id}>
                        <td className="whitespace-nowrap px-4 py-2.5 text-xs text-[#A7B7A8]">{dateHeure(ev.created_at)}</td>
                        <td className="px-4 py-2.5 text-xs text-[#A7B7A8]">{ev.establishment_name ?? "Plateforme"}</td>
                        <td className="px-4 py-2.5 text-xs text-[#E8ECE8]">{LABEL_EVENT[ev.event_type] ?? ev.event_type}</td>
                        <td className="px-4 py-2.5">
                          <span className={cn(
                            "rounded-full px-2 py-0.5 text-[11px]",
                            ev.severity === "error" ? "bg-[#C5716B]/15 text-[#F0B7B2]"
                              : ev.severity === "warning" ? "bg-[#D6A34D]/15 text-[#D6A34D]"
                              : "bg-[#8FB59B]/15 text-[#A7B7A8]",
                          )}>
                            {ev.severity}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-xs text-[#A7B7A8]">{ev.provider ?? "—"}</td>
                        <td className="px-4 py-2.5 text-xs text-[#DFE7E2]">{ev.message}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
