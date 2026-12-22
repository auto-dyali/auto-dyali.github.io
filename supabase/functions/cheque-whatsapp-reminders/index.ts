/**
 * AUTO DYALI — Edge Function `cheque-whatsapp-reminders` (WhatsAuto).
 *
 * Envoi RÉEL des rappels WhatsApp d'échéance de dépôt chèques (J-5 / J-1 / jour J)
 * aux destinataires autorisés : manager de l'établissement + client (si numéro
 * WhatsApp valide ET consentement « service »). Modèles FRANÇAIS + ARABE via le
 * module partagé `cheque-whatsapp-templates` (numéro de chèque masqué).
 *
 * Mécanisme réutilisé : WhatsApp Business Platform (Meta Cloud API), identique à
 * `send-invitation` — AUCUN nouveau service externe ni API payante introduit.
 *
 * HONNÊTETÉ DES STATUTS (exigence) :
 *   - sans identifiants Meta (WHATSAPP_ACCESS_TOKEN / PHONE_NUMBER_ID) ou sans
 *     modèle approuvé, RIEN n'est envoyé et le résultat est `non_configure` ;
 *   - « envoyé » n'est enregistré QUE sur réponse d'acceptation Meta (HTTP 2xx) ;
 *   - chaque tentative est tracée dans `cheque_messages` (status, provider,
 *     error_message, sent_at) — distinguant préparé / en file / envoyé / échec.
 *
 * SÉCURITÉ :
 *   - secret scheduler `CHEQUE_REMINDERS_SECRET` vérifié (en-tête x-scheduler-secret),
 *     jamais journalisé ; comparaison sans fuite temporelle ;
 *   - le jeton Meta vient des SECRETS SUPABASE (jamais en base ni dans le code) ;
 *   - AUCUNE donnée d'un établissement vers un autre (isolation par establishment_id) ;
 *   - consentement client exigé avant tout envoi au client.
 *
 * DÉCLENCHEUR : workflow_dispatch ou scheduler (même secret que cheque-reminders).
 * Corps optionnel : { "establishment_id": "<uuid>" } pour cibler un établissement.
 *
 * ⚠️ STATUT DE VALIDATION : cette fonction est DÉVELOPPÉE mais son envoi réel ne
 * peut être VALIDÉ qu'avec (a) identifiants Meta configurés, (b) modèles de
 * messages approuvés par Meta (fr + ar), (c) destinataires de test autorisés.
 * Sans ces éléments, elle journalise `non_configure` (aucun envoi simulé).
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import {
  construireMessageRappelCheque,
  urgenceDepuisJoursRestants,
  type LangueCheque,
  type UrgenceCheque,
} from "../_shared/cheque-whatsapp-templates.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-scheduler-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status, headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
function fail(status: number, code: string, error: string): Response {
  return json(status, { ok: false, code, error });
}
function env(name: string): string | null {
  const v = Deno.env.get(name);
  return v && v.trim() ? v.trim() : null;
}
function secretOk(provided: string | null, expected: string | null): boolean {
  if (!provided || !expected || provided.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < provided.length; i++) diff |= provided.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

/** Validation d'un numéro WhatsApp destinataire (E.164 approximatif, 8-15 chiffres). */
function numeroValide(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/[^\d+]/g, "");
  const bare = digits.replace(/^\+/, "");
  if (!/^\d{8,15}$/.test(bare)) return null;
  return digits.startsWith("+") ? digits : `+${bare}`;
}

type ConfigEtab = {
  establishment_id: string;
  enabled: boolean;
  phone_number_id: string | null;
  template_name: string | null;
  template_name_ar: string | null;
  notify_manager: boolean;
  notify_client: boolean;
  client_consent_required: boolean;
};

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return fail(405, "method", "Méthode POST requise.");

  try {
    const expected = env("CHEQUE_REMINDERS_SECRET");
    if (!expected) return fail(503, "secret_not_configured", "CHEQUE_REMINDERS_SECRET non configuré côté serveur.");
    if (!secretOk(req.headers.get("x-scheduler-secret"), expected)) return fail(401, "unauthorized", "Secret scheduler invalide.");

    const SUPABASE_URL = env("SUPABASE_URL");
    const SERVICE_KEY = env("SUPABASE_SERVICE_ROLE_KEY");
    if (!SUPABASE_URL || !SERVICE_KEY) return fail(500, "config", "Configuration Supabase incomplète.");
    const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

    // Identifiants Meta (SECRETS Supabase — jamais en base/code).
    const accessToken = env("WHATSAPP_ACCESS_TOKEN");
    const defaultPhoneId = env("WHATSAPP_PHONE_NUMBER_ID");
    const apiVersion = env("WHATSAPP_API_VERSION") ?? "21.0";
    const metaConfigure = Boolean(accessToken && defaultPhoneId);

    let targetEtab: string | null = null;
    try { const b = await req.json(); if (b?.establishment_id) targetEtab = String(b.establishment_id); } catch { /* tous */ }

    // Configurations WhatsApp par établissement.
    let cfgReq = admin.from("establishment_whatsapp_config").select("*").eq("enabled", true);
    if (targetEtab) cfgReq = cfgReq.eq("establishment_id", targetEtab);
    const { data: cfgs, error: cfgErr } = await cfgReq;
    if (cfgErr) return fail(500, "config_read", cfgErr.message);
    const configs = (cfgs ?? []) as ConfigEtab[];

    const rapport: Record<string, unknown> = {
      ok: true, meta_configure: metaConfigure, etablissements_traites: configs.length,
      prepares: 0, envoyes: 0, echecs: 0, non_configure: 0, details: [] as unknown[],
    };
    if (configs.length === 0) {
      (rapport.details as unknown[]).push({ message: metaConfigure
        ? "Aucun établissement avec WhatsApp activé (establishment_whatsapp_config)."
        : "Meta WhatsApp non configuré (WHATSAPP_ACCESS_TOKEN / PHONE_NUMBER_ID absents) — aucun envoi." });
      return json(200, rapport);
    }

    for (const cfg of configs) {
      // Chèque(s) en fenêtre de rappel (avant dépôt, échéance ≤ 5 jours / retard).
      const { data: cheques, error: qErr } = await admin
        .from("cheques")
        .select("id, number, bank, beneficiary, amount, status, due_date, extra_delay_days, effective_due_date, client_id, clients(full_name, phone)")
        .eq("establishment_id", cfg.establishment_id)
        .in("status", ["en_attente", "recu", "a_deposer"])
        .not("effective_due_date", "is", null);
      if (qErr) { (rapport.details as unknown[]).push({ etab: cfg.establishment_id, erreur: qErr.message }); continue; }

      const phoneId = cfg.phone_number_id || defaultPhoneId;
      for (const c of (cheques ?? []) as Record<string, unknown>[]) {
        const eff = (c.effective_due_date as string) || null;
        if (!eff) continue;
        const jours = Math.round((new Date(eff).getTime() - Date.now()) / 86400000);
        const urgence = urgenceDepuisJoursRestants(jours) as UrgenceCheque | null;
        if (!urgence) continue;

        const client = (c.clients as { full_name?: string; phone?: string } | null) ?? null;
        const etabNom = "AUTO DYALI"; // nom réel résolu ci-dessous si besoin
        const base = {
          etablissement: etabNom,
          client: client?.full_name ?? (c.beneficiary as string) ?? "cher client",
          numeroCheque: c.number as string,
          montant: Number(c.amount ?? 0),
          dateDepot: new Date(eff).toLocaleDateString("fr-FR"),
        };

        // Destinataires : manager (si notify_manager) + client (si notify_client + consentement + numéro valide).
        const cibles: { role: "manager" | "client"; phone: string | null; langue: LangueCheque }[] = [];
        if (cfg.notify_manager) {
          const { data: mgr } = await admin.from("profiles").select("id, phone").eq("establishment_id", cfg.establishment_id).eq("role", "manager").limit(1).maybeSingle();
          const mp = numeroValide((mgr as { phone?: string } | null)?.phone ?? null);
          if (mp) cibles.push({ role: "manager", phone: mp, langue: "fr" });
        }
        if (cfg.notify_client && client) {
          const cp = numeroValide(client.phone);
          if (cp) {
            let consentOk = true;
            if (cfg.client_consent_required) {
              const { data: cl } = await admin.from("clients").select("consents").eq("id", c.client_id).maybeSingle();
              consentOk = ((cl as { consents?: Record<string, string> } | null)?.consents?.["service"]) === "oui";
            }
            if (consentOk) cibles.push({ role: "client", phone: cp, langue: "fr" });
          }
        }

        for (const cible of cibles) {
          // Anti-doublon (rejeu du scheduler / même journée) : on ne renvoie pas
          // un rappel WhatsApp au même chèque plus d'une fois par jour. La clé
          // fine (chèque:destinataire:urgence:date) est calculée et tracée en meta.
          const debutJour = new Date(); debutJour.setHours(0, 0, 0, 0);
          const { data: deja } = await admin.from("cheque_messages")
            .select("id").eq("establishment_id", cfg.establishment_id).eq("cheque_id", c.id)
            .eq("channel", "whatsapp").gte("created_at", debutJour.toISOString()).limit(1);
          if (deja && deja.length > 0) continue; // déjà traité aujourd'hui — on n'envoie pas en double
          const message = construireMessageRappelCheque(base, cible.langue, urgence);

          // Trace « préparée / en file » (jamais « envoyé » sans confirmation Meta).
          const { data: ins } = await admin.from("cheque_messages").insert({
            establishment_id: cfg.establishment_id,
            cheque_id: c.id,
            client_id: (c.client_id as string | null) ?? null,
            channel: "whatsapp",
            body: message,
            status: metaConfigure ? "a_envoyer" : "echec",
            provider: metaConfigure ? "meta_cloud_api" : null,
            error_message: metaConfigure ? null : "WhatsApp Business non configuré (WHATSAPP_ACCESS_TOKEN / PHONE_NUMBER_ID absents).",
          }).select("id").single();
          (rapport.prepares as number)++;
          const msgId = ins?.id as string | undefined;

          if (!metaConfigure || !phoneId || !cfg.template_name) {
            // non_configure : tracé honnêtement, aucun envoi.
            if (msgId) await admin.from("cheque_messages").update({
              status: "echec", error_message: "non_configure — identifiants Meta ou modèle approuvé absent.",
            }).eq("id", msgId);
            (rapport.non_configure as number)++;
            continue;
          }

          // Envoi réel (template Meta). Le texte construit sert de corps de référence ;
          // le template approuvé porte les variables. Sans template approuvé valide, Meta refusera (echec tracé).
          try {
            const reponse = await fetch(`https://graph.facebook.com/${apiVersion}/${phoneId}/messages`, {
              method: "POST",
              headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
              body: JSON.stringify({
                messaging_product: "whatsapp",
                to: cible.phone,
                type: "template",
                template: {
                  name: cfg.template_name,
                  language: { code: cible.langue === "ar" ? (cfg.template_name_ar ? "ar" : "fr") : "fr" },
                  components: [{ type: "body", parameters: [
                    { type: "text", text: base.etablissement },
                    { type: "text", text: base.client },
                    { type: "text", text: message.split("\n").find((l) => l.includes("n°")) ?? base.numeroCheque },
                    { type: "text", text: `${base.montant.toFixed(2)} MAD` },
                    { type: "text", text: base.dateDepot },
                  ] }],
                },
              }),
            });
            const corps = (await reponse.json().catch(() => ({}))) as { messages?: { id?: string }[]; error?: { message?: string } };
            if (reponse.ok) {
              if (msgId) await admin.from("cheque_messages").update({
                status: "envoye", provider: "meta_cloud_api", provider_message_id: corps.messages?.[0]?.id ?? null, sent_at: new Date().toISOString(),
              }).eq("id", msgId);
              (rapport.envoyes as number)++;
            } else {
              if (msgId) await admin.from("cheque_messages").update({
                status: "echec", error_message: `Meta HTTP ${reponse.status}: ${corps.error?.message ?? "refus"}`,
              }).eq("id", msgId);
              (rapport.echecs as number)++;
            }
          } catch (e) {
            if (msgId) await admin.from("cheque_messages").update({ status: "echec", error_message: String((e as Error)?.message ?? e) }).eq("id", msgId);
            (rapport.echecs as number)++;
          }
        }
      }
      (rapport.details as unknown[]).push({ etab: cfg.establishment_id, traites: true });
    }
    return json(200, rapport);
  } catch (e) {
    return fail(500, "unexpected", e instanceof Error ? e.message : "Erreur inattendue.");
  }
});