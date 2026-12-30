/**
 * AUTO DYALI — Edge Function `chatbot-whatsapp-webhook` (WhatsApp client).
 *
 * Reçoit les messages entrants de WhatsApp Business Platform (Meta Cloud API),
 * les enregistre (conversation + message sous RLS/service_role), applique le
 * moteur PARTAGÉ (`_shared/chatbot-core.ts` + `_shared/whatsapp-webhook-core.ts`)
 * — FAQ, accueil, FR/AR/Darija, transfert vers un responsable, consentement
 * STOP/OUI — puis répond via l'API Meta UNIQUEMENT si les secrets serveur sont
 * présents.
 *
 * Cette Edge est un ENVELOPPE MINCE : toute la logique vérifiable (challenge,
 * signature HMAC, extraction du payload, orchestration avec dépendances
 * injectées) vit dans `_shared/whatsapp-webhook-core.ts`, qui est le source de
 * vérité testé par `scripts/test-chatbot-core.mjs`.
 *
 * HONNÊTETÉ :
 *   - sans WHATSAPP_ACCESS_TOKEN / PHONE_NUMBER_ID, RIEN n'est envoyé : la
 *     réponse est tracée `non_configure` (événement + meta.sent = false) ;
 *   - sans WHATSAPP_APP_SECRET / WHATSAPP_WEBHOOK_VERIFY_TOKEN, le webhook
 *     refuse les requêtes (503/401) — jamais de message accepté sans signature ;
 *   - aucune confirmation automatique de RDV / devis / réparation ;
 *   - aucun secret journalisé ni renvoyé.
 *
 * Déploiement (après autorisation, avec vérification JWT désactivée car Meta
 * n'envoie pas de JWT Supabase) :
 *   supabase functions deploy chatbot-whatsapp-webhook --no-verify-jwt
 *   Secrets : WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID (optionnel si
 *   défini par établissement), WHATSAPP_APP_SECRET, WHATSAPP_WEBHOOK_VERIFY_TOKEN,
 *   WHATSAPP_API_VERSION (optionnel).
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { masquerSecrets } from "../_shared/chatbot-core.ts";
import {
  traiterPayloadWebhook,
  verifierChallengeWebhook,
  verifierSignatureWebhook,
  type ConfigWhatsAppWebhook,
  type DbChatbotWebhook,
  type EnvoyerTexteMeta,
} from "../_shared/whatsapp-webhook-core.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, x-hub-signature-256",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function env(name: string): string | null {
  const v = Deno.env.get(name);
  return v && v.trim() ? v.trim() : null;
}

/**
 * Adaptateur DB RÉEL : implémente `DbChatbotWebhook` avec le client Supabase
 * (service_role). Chaque méthode reproduit exactement les requêtes que le
 * noyau partagé orchestre (isolation par téléphone Meta → établissement).
 */
function creerDbReel(admin: ReturnType<typeof createClient>): DbChatbotWebhook {
  return {
    async configParPhoneNumber(phoneNumberId) {
      const { data } = await admin
        .from("establishment_whatsapp_config")
        .select("establishment_id, enabled, phone_number_id, chatbot_enabled, chatbot_language, chatbot_handoff_enabled")
        .eq("phone_number_id", phoneNumberId)
        .order("establishment_id", { ascending: true })
        .limit(1)
        .maybeSingle();
      return (data as ConfigWhatsAppWebhook | null) ?? null;
    },
    async nomEtablissement(establishmentId) {
      const { data } = await admin
        .from("establishments")
        .select("name")
        .eq("id", establishmentId)
        .maybeSingle();
      return (data as { name?: string } | null)?.name ?? undefined;
    },
    async conversationActive(establishmentId, phone) {
      const { data } = await admin
        .from("chatbot_conversations")
        .select("id, status")
        .eq("establishment_id", establishmentId)
        .eq("channel", "whatsapp")
        .eq("contact_phone", phone)
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      return (data as { id: string; status: string } | null) ?? null;
    },
    async creerConversation(data) {
      const { data: conv } = await admin
        .from("chatbot_conversations")
        .insert({
          establishment_id: data.establishment_id,
          channel: "whatsapp",
          contact_phone: data.contact_phone,
          status: "active",
          langue: data.langue,
          last_message_at: new Date().toISOString(),
        })
        .select("id")
        .single();
      return (conv as { id?: string } | null)?.id ?? null;
    },
    async reactiverConversation(conversationId) {
      await admin.from("chatbot_conversations").update({ status: "active" }).eq("id", conversationId);
    },
    async messageDejaTraite(establishmentId, providerMessageId) {
      const { data } = await admin
        .from("chatbot_messages")
        .select("id")
        .eq("establishment_id", establishmentId)
        .eq("direction", "in")
        .contains("meta", { provider_message_id: providerMessageId })
        .limit(1)
        .maybeSingle();
      return data !== null;
    },
    async reponseEnvoyeePour(establishmentId, providerMessageId) {
      // 1) Message sortant lié (meta.in_response_to) ET réellement envoyé.
      const { data: outMsg } = await admin
        .from("chatbot_messages")
        .select("id")
        .eq("establishment_id", establishmentId)
        .eq("direction", "out")
        .contains("meta", { in_response_to: providerMessageId })
        .eq("meta->>sent", "true")
        .limit(1)
        .maybeSingle();
      if (outMsg) return true;
      // 2) Ferme la fenêtre « envoi Meta accepté (2xx) → crash avant insertion
      //    sortante » : l'événement whatsapp_out est tracé juste après l'acceptation.
      const { data: evOut } = await admin
        .from("chatbot_events")
        .select("id")
        .eq("establishment_id", establishmentId)
        .eq("event_type", "whatsapp_out")
        .contains("details", { in_response_to: providerMessageId })
        .limit(1)
        .maybeSingle();
      return evOut !== null;
    },
    async clientParTelephone(establishmentId, phone) {
      const { data } = await admin
        .from("clients")
        .select("id, consents")
        .eq("establishment_id", establishmentId)
        .or(`phone.eq.${phone},phone.eq.${phone.replace(/^\+/, "")}`)
        .limit(1)
        .maybeSingle();
      return (data as { id?: string; consents?: Record<string, string> } | null)
        ? { id: String((data as { id: string }).id), consents: (data as { consents?: Record<string, string> }).consents ?? {} }
        : null;
    },
    async majConsentementClient(clientId, establishmentId, consents) {
      await admin.from("clients").update({ consents }).eq("id", clientId).eq("establishment_id", establishmentId);
    },
    async insererMessageEntrant(data) {
      // Insertion atomique via RPC : ON CONFLICT (establishment_id, provider_message_id)
      // WHERE direction='in' AND identifiant valide → DO NOTHING. Retourne false si
      // un POST concurrent a déjà enregistré ce message (aucune erreur serveur).
      const { data: insere, error } = await admin.rpc("chatbot_inserer_message_entrant_idempotent", {
        p_conversation_id: data.conversation_id,
        p_establishment_id: data.establishment_id,
        p_content: data.content,
        p_meta: data.meta,
      });
      if (error) throw new Error(`insertion message entrant impossible : ${error.message}`);
      return insere === true;
    },
    async majConversation(conversationId, champs) {
      await admin.from("chatbot_conversations").update(champs).eq("id", conversationId);
    },
    async insererEvenement(data) {
      await admin.from("chatbot_events").insert({
        establishment_id: data.establishment_id,
        conversation_id: data.conversation_id ?? null,
        event_type: data.event_type,
        severity: data.severity,
        provider: data.provider ?? null,
        message: data.message,
        details: data.details ?? {},
      });
    },
    async insererTransfert(data) {
      await admin.from("chatbot_transfers").insert({
        conversation_id: data.conversation_id,
        establishment_id: data.establishment_id,
        requested_by: "client",
        reason: data.reason,
        status: "pending",
      });
    },
    async insererMessageSortant(data) {
      await admin.from("chatbot_messages").insert({
        conversation_id: data.conversation_id,
        establishment_id: data.establishment_id,
        direction: "out",
        sender: "assistant",
        content: data.content,
        meta: data.meta,
      });
    },
  };
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  // ---- Vérification du webhook (Meta) ----
  if (req.method === "GET") {
    const verifyToken = env("WHATSAPP_WEBHOOK_VERIFY_TOKEN");
    if (!verifyToken) {
      return json(503, { ok: false, code: "webhook_not_configured", error: "WHATSAPP_WEBHOOK_VERIFY_TOKEN absent côté serveur." });
    }
    const url = new URL(req.url);
    const valide = verifierChallengeWebhook({
      mode: url.searchParams.get("hub.mode"),
      token: url.searchParams.get("hub.verify_token"),
      verifyToken,
    });
    if (valide) {
      return new Response(url.searchParams.get("hub.challenge") ?? "", { status: 200, headers: { "Content-Type": "text/plain" } });
    }
    return json(403, { ok: false, code: "forbidden", error: "Vérification refusée." });
  }

  if (req.method !== "POST") return json(405, { ok: false, code: "method", error: "Méthode non autorisée." });

  try {
    const appSecret = env("WHATSAPP_APP_SECRET");
    if (!appSecret) {
      return json(503, { ok: false, code: "webhook_not_configured", error: "WHATSAPP_APP_SECRET absent côté serveur : requête refusée." });
    }
    const rawBody = await req.text();
    const signatureOk = await verifierSignatureWebhook(rawBody, req.headers.get("x-hub-signature-256"), appSecret);
    if (!signatureOk) {
      return json(401, { ok: false, code: "signature_invalide", error: "Signature Meta invalide." });
    }

    let payload: unknown;
    try { payload = JSON.parse(rawBody); } catch { return json(400, { ok: false, code: "json", error: "Corps JSON invalide." }); }

    const SUPABASE_URL = env("SUPABASE_URL");
    const SERVICE_KEY = env("SUPABASE_SERVICE_ROLE_KEY");
    if (!SUPABASE_URL || !SERVICE_KEY) {
      return json(500, { ok: false, code: "config", error: "Configuration Supabase incomplète." });
    }
    const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

    const accessToken = env("WHATSAPP_ACCESS_TOKEN");
    const defaultPhoneId = env("WHATSAPP_PHONE_NUMBER_ID");
    const apiVersion = env("WHATSAPP_API_VERSION") ?? "21.0";

    // Envoyeur Meta RÉEL : fetch vers graph.facebook.com, borné à 12 s.
    // Le noyau partagé résout le phone_number_id effectif (config établissement
    // ou défaut global) et le transmet ici. Sans token ou sans phone id →
    // { ok:false, erreur:"non_configure" } : aucun envoi fictif.
    const envoyerTexte: EnvoyerTexteMeta = async (phone, texte, phoneId) => {
      if (!accessToken || !phoneId) return { ok: false, erreur: "non_configure" };
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);
      try {
        const reponse = await fetch(`https://graph.facebook.com/${apiVersion}/${phoneId}/messages`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
          body: JSON.stringify({ messaging_product: "whatsapp", to: phone, type: "text", text: { body: texte, preview_url: false } }),
          signal: controller.signal,
        });
        const corps = (await reponse.json().catch(() => ({}))) as { messages?: { id?: string }[] };
        if (reponse.ok) return { ok: true, providerMessageId: corps.messages?.[0]?.id ?? null };
        return { ok: false, erreur: `meta_http_${reponse.status}` };
      } catch (e) {
        return { ok: false, erreur: e instanceof Error && e.name === "AbortError" ? "meta_timeout" : "meta_reseau" };
      } finally {
        clearTimeout(timer);
      }
    };

    const resultat = await traiterPayloadWebhook(payload, {
      db: creerDbReel(admin),
      envoyerTexte,
      defaultPhoneId,
    });

    return json(200, { ok: true, messagesTraites: resultat.messagesTraites });
  } catch (e) {
    // Comportement DOCUMENTÉ Meta (webhooks/create-webhook-endpoint) : un POST
    // qui échoue est rejoué (retry immédiat puis fréquence décroissante, 7 jours).
    // Un 200 {ok:false} empêchait TOUT retry : toute erreur temporaire (DB,
    // réseau, timeout) perdait silencieusement le message. On retourne 503
    // (retryable) : Meta rejoue, l'anti-rejeu RPC + la reprise de réponse
    // (reponseEnvoyeePour) absorbent les redeliveries. Message masqué (aucun
    // secret dans la réponse ni les logs).
    const msg = masquerSecrets(e instanceof Error ? e.message : "erreur inattendue");
    return json(503, { ok: false, code: "erreur_temporaire", error: msg });
  }
});
