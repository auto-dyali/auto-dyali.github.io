/**
 * AUTO DYALI — Edge Function `chatbot-whatsapp-webhook` (WhatsApp client).
 *
 * Reçoit les messages entrants de WhatsApp Business Platform (Meta Cloud API),
 * les enregistre (conversation + message sous RLS/service_role), applique le
 * moteur PARTAGÉ (`_shared/chatbot-core.ts`) — FAQ, accueil, FR/AR/Darija,
 * transfert vers un responsable, consentement STOP/OUI — puis répond via
 * l'API Meta UNIQUEMENT si les secrets serveur sont présents.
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
import {
  masquerSecrets,
  traiterMessageWhatsApp,
  type LangueConfigChatbot,
} from "../_shared/chatbot-core.ts";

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

function egalConstant(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function hex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function signatureValide(rawBody: string, header: string | null, secret: string): Promise<boolean> {
  if (!header || !header.startsWith("sha256=")) return false;
  const fourni = header.slice("sha256=".length).toLowerCase();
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

function normaliserTelephone(v: string | null | undefined): string | null {
  if (!v) return null;
  const digits = v.replace(/[^\d]/g, "");
  if (digits.length < 8 || digits.length > 15) return null;
  return `+${digits}`;
}

type ConfigWhatsApp = {
  establishment_id: string;
  enabled: boolean;
  phone_number_id: string | null;
  chatbot_enabled: boolean;
  chatbot_language: string | null;
  chatbot_handoff_enabled: boolean;
};

type MessageMeta = {
  from?: string;
  id?: string;
  type?: string;
  text?: { body?: string };
};

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  // ---- Vérification du webhook (Meta) ----
  if (req.method === "GET") {
    const verifyToken = env("WHATSAPP_WEBHOOK_VERIFY_TOKEN");
    if (!verifyToken) {
      return json(503, { ok: false, code: "webhook_not_configured", error: "WHATSAPP_WEBHOOK_VERIFY_TOKEN absent côté serveur." });
    }
    const url = new URL(req.url);
    const mode = url.searchParams.get("hub.mode");
    const token = url.searchParams.get("hub.verify_token");
    const challenge = url.searchParams.get("hub.challenge") ?? "";
    if (mode === "subscribe" && token && egalConstant(token, verifyToken)) {
      return new Response(challenge, { status: 200, headers: { "Content-Type": "text/plain" } });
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
    const okSignature = await signatureValide(rawBody, req.headers.get("x-hub-signature-256"), appSecret);
    if (!okSignature) {
      return json(401, { ok: false, code: "signature_invalide", error: "Signature Meta invalide." });
    }

    let payload: Record<string, unknown> = {};
    try { payload = JSON.parse(rawBody) as Record<string, unknown>; } catch { return json(400, { ok: false, code: "json", error: "Corps JSON invalide." }); }

    const SUPABASE_URL = env("SUPABASE_URL");
    const SERVICE_KEY = env("SUPABASE_SERVICE_ROLE_KEY");
    if (!SUPABASE_URL || !SERVICE_KEY) {
      return json(500, { ok: false, code: "config", error: "Configuration Supabase incomplète." });
    }
    const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

    const accessToken = env("WHATSAPP_ACCESS_TOKEN");
    const defaultPhoneId = env("WHATSAPP_PHONE_NUMBER_ID");
    const apiVersion = env("WHATSAPP_API_VERSION") ?? "21.0";

    const entrees = Array.isArray(payload.entry) ? (payload.entry as Record<string, unknown>[]) : [];
    for (const entree of entrees) {
      const changes = Array.isArray(entree.changes) ? (entree.changes as Record<string, unknown>[]) : [];
      for (const change of changes) {
        const value = (change.value ?? {}) as Record<string, unknown>;
        const metadata = (value.metadata ?? {}) as Record<string, unknown>;
        const phoneNumberId = typeof metadata.phone_number_id === "string" ? metadata.phone_number_id : null;
        const messages = Array.isArray(value.messages) ? (value.messages as MessageMeta[]) : [];
        if (!phoneNumberId || messages.length === 0) continue;

        const { data: cfgData } = await admin
          .from("establishment_whatsapp_config")
          .select("establishment_id, enabled, phone_number_id, chatbot_enabled, chatbot_language, chatbot_handoff_enabled")
          .eq("phone_number_id", phoneNumberId)
          .order("establishment_id", { ascending: true })
          .limit(1)
          .maybeSingle();
        const cfg = cfgData as ConfigWhatsApp | null;
        if (!cfg || !cfg.enabled || !cfg.chatbot_enabled) continue;

        const { data: etabData } = await admin
          .from("establishments")
          .select("name")
          .eq("id", cfg.establishment_id)
          .maybeSingle();
        const etablissementNom = (etabData as { name?: string } | null)?.name ?? undefined;

        for (const msg of messages) {
          if (msg.type !== "text" || !msg.text?.body) continue;
          const texte = String(msg.text.body).slice(0, 1500);
          const phone = normaliserTelephone(msg.from);
          if (!phone) continue;

          // Conversation WhatsApp active de ce contact dans cet établissement.
          let conversationId: string | null = null;
          const { data: convExisting } = await admin
            .from("chatbot_conversations")
            .select("id, status")
            .eq("establishment_id", cfg.establishment_id)
            .eq("channel", "whatsapp")
            .eq("contact_phone", phone)
            .order("updated_at", { ascending: false })
            .limit(1)
            .maybeSingle();
          if (convExisting) {
            conversationId = (convExisting as { id: string }).id;
            if ((convExisting as { status?: string }).status !== "active") {
              await admin.from("chatbot_conversations").update({ status: "active" }).eq("id", conversationId);
            }
          } else {
            const { data: convNew } = await admin
              .from("chatbot_conversations")
              .insert({
                establishment_id: cfg.establishment_id,
                channel: "whatsapp",
                contact_phone: phone,
                status: "active",
                langue: cfg.chatbot_language ?? "auto",
                last_message_at: new Date().toISOString(),
              })
              .select("id")
              .single();
            conversationId = (convNew as { id?: string } | null)?.id ?? null;
          }
          if (!conversationId) continue;

          // Idempotence : Meta peut réémettre le même message (retry webhook).
          if (msg.id) {
            const { data: dejaTraite } = await admin
              .from("chatbot_messages")
              .select("id")
              .eq("establishment_id", cfg.establishment_id)
              .eq("direction", "in")
              .contains("meta", { provider_message_id: msg.id })
              .limit(1)
              .maybeSingle();
            if (dejaTraite) continue;
          }

          // Client existant + consentement « service » (si renseigné).
          const { data: clientData } = await admin
            .from("clients")
            .select("id, consents")
            .eq("establishment_id", cfg.establishment_id)
            .or(`phone.eq.${phone},phone.eq.${phone.replace(/^\+/, "")}`)
            .limit(1)
            .maybeSingle();
          const clientId = (clientData as { id?: string } | null)?.id ?? null;
          const consents = ((clientData as { consents?: Record<string, string> } | null)?.consents) ?? {};
          const consentement: boolean | null = consents["service"] === "non" ? false : consents["service"] === "oui" ? true : null;

          await admin.from("chatbot_messages").insert({
            conversation_id: conversationId,
            establishment_id: cfg.establishment_id,
            direction: "in",
            sender: "client",
            content: texte,
            meta: { provider_message_id: msg.id ?? null, canal: "whatsapp" },
          });
          await admin.from("chatbot_conversations").update({ last_message_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", conversationId);
          await admin.from("chatbot_events").insert({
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
          if (resultat.actionConsentement && clientId) {
            const nouveaux = { ...consents, service: resultat.actionConsentement === "opt_out" ? "non" : "oui" };
            await admin.from("clients").update({ consents: nouveaux }).eq("id", clientId).eq("establishment_id", cfg.establishment_id);
            await admin.from("chatbot_events").insert({
              establishment_id: cfg.establishment_id,
              conversation_id: conversationId,
              event_type: "consent",
              severity: "info",
              message: resultat.actionConsentement === "opt_out" ? "Consentement WhatsApp retiré (STOP)" : "Consentement WhatsApp réactivé (OUI)",
              details: { action: resultat.actionConsentement },
            });
          }

          if (resultat.transfertHumain) {
            if (cfg.chatbot_handoff_enabled) {
              await admin.from("chatbot_transfers").insert({
                conversation_id: conversationId,
                establishment_id: cfg.establishment_id,
                requested_by: "client",
                reason: `whatsapp:${resultat.intention}`,
                status: "pending",
              });
              await admin.from("chatbot_conversations").update({ status: "pending_human", updated_at: new Date().toISOString() }).eq("id", conversationId);
              await admin.from("chatbot_events").insert({
                establishment_id: cfg.establishment_id,
                conversation_id: conversationId,
                event_type: "transfer",
                severity: "info",
                message: "Demande client transférée à un responsable",
                details: { intention: resultat.intention },
              });
            }
          }

          // Réponse sortante : enregistrée puis envoyée SEULEMENT si Meta est configuré.
          const phoneId = cfg.phone_number_id || defaultPhoneId;
          let envoye = false;
          let providerMessageId: string | null = null;
          let erreurEnvoi: string | null = null;

          if (!resultat.repondre) {
            continue;
          }

          if (!accessToken || !phoneId) {
            erreurEnvoi = "non_configure";
            await admin.from("chatbot_events").insert({
              establishment_id: cfg.establishment_id,
              conversation_id: conversationId,
              event_type: "send_failed",
              severity: "warning",
              provider: "meta_cloud_api",
              message: "WhatsApp non configuré — réponse enregistrée mais non envoyée",
              details: { reason: "non_configure", intention: resultat.intention },
            });
          } else {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 12000);
            try {
              const reponse = await fetch(`https://graph.facebook.com/${apiVersion}/${phoneId}/messages`, {
                method: "POST",
                headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
                body: JSON.stringify({
                  messaging_product: "whatsapp",
                  to: phone,
                  type: "text",
                  text: { body: resultat.texte, preview_url: false },
                }),
                signal: controller.signal,
              });
              const corps = (await reponse.json().catch(() => ({}))) as { messages?: { id?: string }[] };
              if (reponse.ok) {
                envoye = true;
                providerMessageId = corps.messages?.[0]?.id ?? null;
              } else {
                erreurEnvoi = `meta_http_${reponse.status}`;
              }
            } catch (e) {
              erreurEnvoi = e instanceof Error && e.name === "AbortError" ? "meta_timeout" : "meta_reseau";
            } finally {
              clearTimeout(timer);
            }
            await admin.from("chatbot_events").insert({
              establishment_id: cfg.establishment_id,
              conversation_id: conversationId,
              event_type: envoye ? "whatsapp_out" : "send_failed",
              severity: envoye ? "info" : "error",
              provider: "meta_cloud_api",
              message: envoye ? "Réponse WhatsApp acceptée par Meta (2xx)" : `Échec d'envoi WhatsApp : ${erreurEnvoi}`,
              details: { intention: resultat.intention, sent: envoye },
            });
          }

          await admin.from("chatbot_messages").insert({
            conversation_id: conversationId,
            establishment_id: cfg.establishment_id,
            direction: "out",
            sender: "assistant",
            content: resultat.texte.slice(0, 6000),
            meta: {
              intention: resultat.intention,
              langue: resultat.langue,
              bloquee: resultat.bloquee,
              transfertHumain: resultat.transfertHumain,
              mode: "local",
              sent: envoye,
              provider: "meta_cloud_api",
              provider_message_id: providerMessageId,
              error: erreurEnvoi ? masquerSecrets(erreurEnvoi) : null,
            },
          });
          await admin.from("chatbot_conversations").update({ last_message_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", conversationId);
        }
      }
    }

    return json(200, { ok: true });
  } catch (e) {
    const msg = masquerSecrets(e instanceof Error ? e.message : "erreur inattendue");
    return json(200, { ok: false, error: msg });
  }
});
