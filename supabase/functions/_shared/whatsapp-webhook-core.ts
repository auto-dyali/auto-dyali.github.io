/**
 * AUTO DYALI — Noyau PARTAGÉ du webhook WhatsApp Business (Meta Cloud API).
 *
 * Toute la logique vérifiable du webhook vit ici (source unique de vérité) :
 *   - vérification du challenge GET (`verifierChallengeWebhook`) ;
 *   - vérification de signature HMAC SHA-256 avec comparaison à temps constant
 *     (`verifierSignatureWebhook`) ;
 *   - normalisation des numéros (`normaliserTelephone`) ;
 *   - extraction des messages d'un payload Meta (`extraireEvenementsWebhook`) ;
 *   - orchestration réelle du traitement d'un événement (`traiterPayloadWebhook`),
 *     avec dépendances INJECTÉES (`DbChatbotWebhook`, `EnvoyerTexteMeta`) afin
 *     d'être testable sans base ni appel Meta réel.
 *
 * L'Edge Function `chatbot-whatsapp-webhook` se contente de :
 *   - vérifier la signature / le challenge ;
 *   - construire le client Supabase (service_role) et l'adaptateur DB réel ;
 *   - construire l'envoyeur Meta réel (fetch vers graph.facebook.com) ;
 *   - déléguer tout traitement à `traiterPayloadWebhook`.
 *
 * SÉCURITÉ :
 *   - aucun secret n'est journalisé ni renvoyé (`masquerSecrets` sur les erreurs) ;
 *   - l'idempotence est vérifiée par `provider_message_id` avant tout traitement,
 *     ET garantie atomiquement par l'index unique partiel + `ON CONFLICT` côté SQL
 *     (`insererMessageEntrant` retourne false en cas de conflit) ;
 *   - aucun envoi sortant sans `EnvoyerTexteMeta` fourni ET réussi ;
 *   - l'établissement est toujours dérivé de `metadata.phone_number_id` (isolation).
 */

import {
  masquerSecrets,
  traiterMessageWhatsApp,
  type LangueConfigChatbot,
} from "./chatbot-core.ts";

/* ------------------------------------------------------------------ *
 * Types
 * ------------------------------------------------------------------ */

export type ConfigWhatsAppWebhook = {
  establishment_id: string;
  enabled: boolean;
  phone_number_id: string | null;
  chatbot_enabled: boolean;
  chatbot_language: string | null;
  chatbot_handoff_enabled: boolean;
};

export type MessageMetaWebhook = {
  id?: string;
  from?: string;
  type?: string;
  text?: { body?: string };
};

export type EvenementWebhook = {
  phoneNumberId: string | null;
  messages: MessageMetaWebhook[];
};

/** Résultat d'envoi Meta injecté (l'Edge fournit le fetch réel). */
export type ResultatEnvoiMeta =
  | { ok: true; providerMessageId: string | null }
  | { ok: false; erreur: string };

/** Dépendance d'envoi sortant — implémentée par l'Edge (fetch) ou par un double en test.
 * `phoneId` est le phone_number_id RESOLU pour l'établissement (config ou défaut global),
 * calculé par le noyau : l'envoyeur n'a pas à connaître la base. */
export type EnvoyerTexteMeta = (
  phone: string,
  texte: string,
  phoneId: string | null,
) => Promise<ResultatEnvoiMeta>;

/** Abstraction DB du webhook — implémentée par l'Edge (Supabase) ou un double en test. */
export interface DbChatbotWebhook {
  configParPhoneNumber(phoneNumberId: string): Promise<ConfigWhatsAppWebhook | null>;
  nomEtablissement(establishmentId: string): Promise<string | undefined>;
  conversationActive(establishmentId: string, phone: string): Promise<{ id: string; status: string } | null>;
  creerConversation(data: {
    establishment_id: string;
    contact_phone: string;
    langue: string;
  }): Promise<string | null>;
  reactiverConversation(conversationId: string): Promise<void>;
  messageDejaTraite(establishmentId: string, providerMessageId: string): Promise<boolean>;
  clientParTelephone(establishmentId: string, phone: string): Promise<{ id: string; consents: Record<string, string> } | null>;
  majConsentementClient(clientId: string, establishmentId: string, consents: Record<string, string>): Promise<void>;
  /** Retourne true si le message a été inséré, false si un doublon atomique a été absorbé (ON CONFLICT). */
  insererMessageEntrant(data: {
    conversation_id: string;
    establishment_id: string;
    content: string;
    meta: Record<string, unknown>;
  }): Promise<boolean>;
  majConversation(conversationId: string, champs: Record<string, unknown>): Promise<void>;
  insererEvenement(data: {
    establishment_id: string | null;
    conversation_id?: string | null;
    event_type: string;
    severity: string;
    provider?: string | null;
    message: string;
    details?: Record<string, unknown>;
  }): Promise<void>;
  insererTransfert(data: {
    conversation_id: string;
    establishment_id: string;
    reason: string;
  }): Promise<void>;
  insererMessageSortant(data: {
    conversation_id: string;
    establishment_id: string;
    content: string;
    meta: Record<string, unknown>;
  }): Promise<void>;
}

export type DepsWebhook = {
  db: DbChatbotWebhook;
  envoyerTexte: EnvoyerTexteMeta;
  defaultPhoneId?: string | null;
};

export type RapportMessageTraite = {
  conversationId: string;
  intention: string;
  repondue: boolean;
  envoyee: boolean;
  erreurEnvoi: string | null;
  actionConsentement: string | null;
  transfert: boolean;
  idempotent: boolean;
};

/* ------------------------------------------------------------------ *
 * Vérifications Meta (challenge + signature) — fonctions RÉELLES
 * ------------------------------------------------------------------ */

/** Comparaison à temps constant (aucun court-circuit sur le premier octet différent). */
function egalConstant(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function hex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Vérification du challenge GET Meta : exige hub.mode=subscribe ET un
 * hub.verify_token strictement égal au token serveur.
 */
export function verifierChallengeWebhook(args: {
  mode: string | null;
  token: string | null;
  verifyToken: string | null;
}): boolean {
  const { mode, token, verifyToken } = args;
  if (!verifyToken) return false;
  if (mode !== "subscribe") return false;
  if (!token) return false;
  return egalConstant(token, verifyToken);
}

/**
 * Vérification de la signature HMAC SHA-256 d'un POST Meta.
 * Header attendu : `x-hub-signature-256: sha256=<hex>`.
 * Rejette : header absent, mauvais préfixe, longueur incohérente, hmac différent.
 */
export async function verifierSignatureWebhook(
  rawBody: string,
  header: string | null | undefined,
  secret: string,
): Promise<boolean> {
  if (!secret) return false;
  if (!header || !header.startsWith("sha256=")) return false;
  const fourni = header.slice("sha256=".length).toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(fourni)) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const attendu = hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody)));
  return egalConstant(fourni, attendu);
}

/** Normalise un numéro Meta en E.164 (`+digits`) ; refuse les formats invalides. */
export function normaliserTelephone(v: string | null | undefined): string | null {
  if (!v) return null;
  const digits = v.replace(/[^\d]/g, "");
  if (digits.length < 8 || digits.length > 15) return null;
  return `+${digits}`;
}

/* ------------------------------------------------------------------ *
 * Extraction du payload Meta — fonction RÉELLE
 * ------------------------------------------------------------------ */

/** Extrait les (phoneNumberId, messages) d'un payload Meta ; tolère un payload vide/malformé. */
export function extraireEvenementsWebhook(payload: unknown): EvenementWebhook[] {
  if (!payload || typeof payload !== "object") return [];
  const entrees = Array.isArray((payload as { entry?: unknown }).entry)
    ? ((payload as { entry: Record<string, unknown>[] }).entry)
    : [];
  const resultats: EvenementWebhook[] = [];
  for (const entree of entrees) {
    const changes = Array.isArray(entree?.changes) ? (entree.changes as Record<string, unknown>[]) : [];
    for (const change of changes) {
      const value = (change?.value ?? {}) as Record<string, unknown>;
      const metadata = (value.metadata ?? {}) as Record<string, unknown>;
      const phoneNumberId = typeof metadata.phone_number_id === "string" ? metadata.phone_number_id : null;
      const messages = Array.isArray(value.messages) ? (value.messages as MessageMetaWebhook[]) : [];
      resultats.push({ phoneNumberId, messages });
    }
  }
  return resultats;
}

/* ------------------------------------------------------------------ *
 * Orchestration RÉELLE du traitement — dépendances injectées
 * ------------------------------------------------------------------ */

export async function traiterPayloadWebhook(
  payload: unknown,
  deps: DepsWebhook,
): Promise<{ ok: true; messagesTraites: number; rapports: RapportMessageTraite[] }> {
  const evenements = extraireEvenementsWebhook(payload);
  const rapports: RapportMessageTraite[] = [];

  for (const evenement of evenements) {
    const { phoneNumberId, messages } = evenement;
    if (!phoneNumberId || messages.length === 0) continue;

    const cfg = await deps.db.configParPhoneNumber(phoneNumberId);
    if (!cfg || !cfg.enabled || !cfg.chatbot_enabled) continue;

    const etablissementNom = await deps.db.nomEtablissement(cfg.establishment_id);

    for (const msg of messages) {
      if (msg.type !== "text" || !msg.text?.body) continue;
      const texte = String(msg.text.body).slice(0, 1500);
      const phone = normaliserTelephone(msg.from);
      if (!phone) continue;

      // La RPC d'insertion (mission PR #25) impose un identifiant fournisseur
      // valide (provider_message_id présent et non vide). Un message WhatsApp
      // sans identifiant exploitable est ignoré — jamais inséré, jamais répondu
      // — plutôt que de provoquer une erreur serveur. Meta fournit toujours un
      // id de message ; ce garde-fou ne couvre que les payloads malformés.
      const providerMessageIdIn = typeof msg.id === "string" ? msg.id.trim() : "";
      if (!providerMessageIdIn) continue;

      // Conversation WhatsApp active de ce contact dans cet établissement.
      let conversationId: string | null = null;
      const convExistante = await deps.db.conversationActive(cfg.establishment_id, phone);
      if (convExistante) {
        conversationId = convExistante.id;
        if (convExistante.status !== "active") {
          await deps.db.reactiverConversation(conversationId);
        }
      } else {
        conversationId = await deps.db.creerConversation({
          establishment_id: cfg.establishment_id,
          contact_phone: phone,
          langue: cfg.chatbot_language ?? "auto",
        });
      }
      if (!conversationId) continue;

      // Idempotence : Meta peut réémettre le même message (retry webhook).
      if (await deps.db.messageDejaTraite(cfg.establishment_id, providerMessageIdIn)) {
        rapports.push({
          conversationId,
          intention: "idempotent",
          repondue: false,
          envoyee: false,
          erreurEnvoi: null,
          actionConsentement: null,
          transfert: false,
          idempotent: true,
        });
        continue;
      }

      // Client existant + consentement « service » (si renseigné).
      const client = await deps.db.clientParTelephone(cfg.establishment_id, phone);
      const consents = client?.consents ?? {};
      const consentement: boolean | null =
        consents["service"] === "non" ? false : consents["service"] === "oui" ? true : null;

      // Insertion atomique : la protection SQL (index unique partiel + ON CONFLICT)
      // absorbe la course entre deux POST simultanés portant le même message.id.
      // false = doublon déjà enregistré par une requête concurrente → aucun
      // second message, aucun événement et aucune réponse sortante.
      const insere = await deps.db.insererMessageEntrant({
        conversation_id: conversationId,
        establishment_id: cfg.establishment_id,
        content: texte,
        meta: { provider_message_id: providerMessageIdIn, canal: "whatsapp" },
      });
      if (insere === false) {
        rapports.push({
          conversationId,
          intention: "idempotent",
          repondue: false,
          envoyee: false,
          erreurEnvoi: null,
          actionConsentement: null,
          transfert: false,
          idempotent: true,
        });
        continue;
      }
      await deps.db.majConversation(conversationId, {
        last_message_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      });
      await deps.db.insererEvenement({
        establishment_id: cfg.establishment_id,
        conversation_id: conversationId,
        event_type: "whatsapp_in",
        severity: "info",
        provider: "meta_cloud_api",
        message: "Message WhatsApp entrant reçu",
        details: { type: msg.type ?? "text" },
      });

      const resultat = traiterMessageWhatsApp({
        texte,
        etablissementNom,
        langueConfig: (cfg.chatbot_language ?? "auto") as LangueConfigChatbot,
        consentement,
      });

      // Consentement STOP / OUI : tracé sur la fiche client si elle existe.
      if (resultat.actionConsentement && client) {
        const nouveaux = { ...consents, service: resultat.actionConsentement === "opt_out" ? "non" : "oui" };
        await deps.db.majConsentementClient(client.id, cfg.establishment_id, nouveaux);
        await deps.db.insererEvenement({
          establishment_id: cfg.establishment_id,
          conversation_id: conversationId,
          event_type: "consent",
          severity: "info",
          message:
            resultat.actionConsentement === "opt_out"
              ? "Consentement WhatsApp retiré (STOP)"
              : "Consentement WhatsApp réactivé (OUI)",
          details: { action: resultat.actionConsentement },
        });
      }

      if (resultat.transfertHumain && cfg.chatbot_handoff_enabled) {
        await deps.db.insererTransfert({
          conversation_id: conversationId,
          establishment_id: cfg.establishment_id,
          reason: `whatsapp:${resultat.intention}`,
        });
        await deps.db.majConversation(conversationId, { status: "pending_human", updated_at: new Date().toISOString() });
        await deps.db.insererEvenement({
          establishment_id: cfg.establishment_id,
          conversation_id: conversationId,
          event_type: "transfer",
          severity: "info",
          message: "Demande client transférée à un responsable",
          details: { intention: resultat.intention },
        });
      }

      // Pas de réponse requise (blocage sécurité / consentement) : aucun envoi,
      // aucun message sortant enregistré — le message entrant reste tracé.
      if (!resultat.repondre) {
        rapports.push({
          conversationId,
          intention: resultat.intention,
          repondue: false,
          envoyee: false,
          erreurEnvoi: null,
          actionConsentement: resultat.actionConsentement ?? null,
          transfert: resultat.transfertHumain,
          idempotent: false,
        });
        continue;
      }

      // Réponse sortante : ENVOYÉE UNIQUEMENT si l'envoyeur Meta réussit.
      // L'envoyeur réel (Edge) retourne { ok:false, erreur:"non_configure" } quand
      // les secrets Meta sont absents : aucun envoi fictif, seulement un tracé.
      let envoyee = false;
      let erreurEnvoi: string | null = null;
      let providerMessageId: string | null = null;

      const phoneIdResolu = cfg.phone_number_id || deps.defaultPhoneId || null;
      const resultatEnvoi = await deps.envoyerTexte(phone, resultat.texte, phoneIdResolu);
      if (resultatEnvoi.ok) {
        envoyee = true;
        providerMessageId = resultatEnvoi.providerMessageId;
        await deps.db.insererEvenement({
          establishment_id: cfg.establishment_id,
          conversation_id: conversationId,
          event_type: "whatsapp_out",
          severity: "info",
          provider: "meta_cloud_api",
          message: "Réponse WhatsApp acceptée par Meta (2xx)",
          details: { intention: resultat.intention, sent: true },
        });
      } else {
        const erreurBrute = resultatEnvoi.erreur === "non_configure" ? "non_configure" : resultatEnvoi.erreur;
        // La raison tracée est TOUJOURS masquée : aucun secret Meta ne doit
        // apparaître dans chatbot_events.details (message ET details).
        erreurEnvoi = masquerSecrets(erreurBrute).slice(0, 200);
        await deps.db.insererEvenement({
          establishment_id: cfg.establishment_id,
          conversation_id: conversationId,
          event_type: "send_failed",
          severity: erreurBrute === "non_configure" ? "warning" : "error",
          provider: "meta_cloud_api",
          message:
            erreurBrute === "non_configure"
              ? "WhatsApp non configuré — réponse enregistrée mais non envoyée"
              : `Échec d'envoi WhatsApp : ${erreurEnvoi}`,
          details: { reason: erreurEnvoi, intention: resultat.intention, sent: false },
        });
      }

      await deps.db.insererMessageSortant({
        conversation_id: conversationId,
        establishment_id: cfg.establishment_id,
        content: resultat.texte.slice(0, 6000),
        meta: {
          intention: resultat.intention,
          langue: resultat.langue,
          bloquee: resultat.bloquee,
          transfertHumain: resultat.transfertHumain,
          mode: "local",
          sent: envoyee,
          provider: "meta_cloud_api",
          provider_message_id: providerMessageId,
          error: erreurEnvoi,
        },
      });
      await deps.db.majConversation(conversationId, {
        last_message_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      });

      rapports.push({
        conversationId,
        intention: resultat.intention,
        repondue: true,
        envoyee,
        erreurEnvoi,
        actionConsentement: resultat.actionConsentement ?? null,
        transfert: resultat.transfertHumain,
        idempotent: false,
      });
    }
  }

  return { ok: true, messagesTraites: rapports.filter((r) => !r.idempotent).length, rapports };
}
