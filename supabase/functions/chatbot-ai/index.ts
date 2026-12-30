/**
 * AUTO DYALI — Edge Function `chatbot-ai` (moteur IA optionnel, remplaçable).
 *
 * Rôle :
 *   - action `status`   : le Super Admin constate côté serveur si Meta / Ollama /
 *                         Mistral sont configurés (BOOLÉENS uniquement, jamais de valeur).
 *   - action `generate` : complète une question libre par un LLM configuré PAR
 *                         ÉTABLISSEMENT (chatbot_ai_config) — Ollama local (gratuit)
 *                         ou Mistral API. En cas d'indisponibilité : réponse
 *                         `{ ok:false, code, error }` → l'application bascule sur
 *                         son moteur local déterministe (aucune invention).
 *
 * SÉCURITÉ :
 *   - JWT utilisateur vérifié ; rôle et establishment_id lus en base (jamais
 *     depuis le corps de la requête) ;
 *   - action `generate` : rôle manager requis, puis le droit ai exigé pour
 *     l'établissement du profil (permissions row
 *     role='manager', module='ai', can_view=true).
 *   - clés API / URL Ollama / jetons Meta lus EXCLUSIVEMENT dans les secrets
 *     Supabase (`Deno.env`) — jamais renvoyés, jamais journalisés ;
 *   - quota quotidien par établissement (`daily_limit`, 0 = illimité) ;
 *   - sortie masquée (secrets) et bornée ; entrée validée ;
 *   - événements d'erreur tracés en métadonnées sanitisées (`chatbot_events`).
 *
 * Déploiement (après autorisation) :
 *   supabase functions deploy chatbot-ai
 *   Secrets optionnels : OLLAMA_BASE_URL, OLLAMA_MODEL, MISTRAL_API_KEY,
 *   MISTRAL_MODEL, MISTRAL_API_URL.
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import {
  construireMessagesIA,
  construirePromptSysteme,
  construireRequeteMistral,
  construireRequeteOllama,
  extraireTexteIA,
  masquerSecrets,
  normaliserFournisseur,
  normaliserLangueConfig,
  tronquerTexte,
  verifierPromesseNonConfirmee,
  type LangueChatbot,
  type RoleChatbot,
} from "../_shared/chatbot-core.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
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

function messageCourt(e: unknown): string {
  const brut = e instanceof Error ? e.message : typeof e === "string" ? e : "erreur inconnue";
  return masquerSecrets(brut).replace(/\s+/g, " ").slice(0, 160);
}

type ConfigIA = {
  enabled: boolean;
  provider: string;
  model: string;
  daily_limit: number;
  max_tokens: number;
  temperature: number;
  fallback_mode: string;
};

async function appelFournisseur(
  provider: "ollama" | "mistral",
  model: string,
  messages: ReturnType<typeof construireMessagesIA>,
  maxTokens: number,
  temperature: number,
  timeoutMs = 15000,
): Promise<{ ok: true; text: string } | { ok: false; code: string; error: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    if (provider === "ollama") {
      const baseUrl = env("OLLAMA_BASE_URL");
      if (!baseUrl) return { ok: false, code: "ollama_not_configured", error: "OLLAMA_BASE_URL absent côté serveur." };
      const requete = construireRequeteOllama({ baseUrl, model, messages, maxTokens, temperature });
      const reponse = await fetch(requete.url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requete.body),
        signal: controller.signal,
      });
      if (!reponse.ok) {
        return { ok: false, code: `ollama_http_${reponse.status}`, error: `Ollama a répondu HTTP ${reponse.status}.` };
      }
      const payload = await reponse.json().catch(() => null);
      const texte = extraireTexteIA("ollama", payload);
      if (!texte) return { ok: false, code: "ollama_empty", error: "Réponse Ollama vide ou invalide." };
      return { ok: true, text: texte };
    }

    const apiKey = env("MISTRAL_API_KEY");
    if (!apiKey) return { ok: false, code: "mistral_not_configured", error: "MISTRAL_API_KEY absent côté serveur." };
    const requete = construireRequeteMistral({
      apiKey,
      model,
      messages,
      maxTokens,
      temperature,
      apiUrl: env("MISTRAL_API_URL") ?? undefined,
    });
    const reponse = await fetch(requete.url, {
      method: "POST",
      headers: requete.headers,
      body: JSON.stringify(requete.body),
      signal: controller.signal,
    });
    if (!reponse.ok) {
      return { ok: false, code: `mistral_http_${reponse.status}`, error: `Mistral a répondu HTTP ${reponse.status}.` };
    }
    const payload = await reponse.json().catch(() => null);
    const texte = extraireTexteIA("mistral", payload);
    if (!texte) return { ok: false, code: "mistral_empty", error: "Réponse Mistral vide ou invalide." };
    return { ok: true, text: texte };
  } catch (e) {
    const nom = e instanceof Error && e.name === "AbortError" ? "timeout" : "reseau";
    return { ok: false, code: `${provider}_${nom}`, error: `Fournisseur ${provider} injoignable (${nom}).` };
  } finally {
    clearTimeout(timer);
  }
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json(405, { ok: false, code: "method", error: "Méthode POST requise." });

  try {
    const SUPABASE_URL = env("SUPABASE_URL");
    const ANON_KEY = env("SUPABASE_ANON_KEY");
    const SERVICE_KEY = env("SUPABASE_SERVICE_ROLE_KEY");
    const authHeader = req.headers.get("Authorization") ?? "";
    if (!SUPABASE_URL || !ANON_KEY || !SERVICE_KEY) {
      return json(500, { ok: false, code: "config", error: "Configuration Supabase incomplète." });
    }
    if (!authHeader.startsWith("Bearer ")) {
      return json(401, { ok: false, code: "unauthorized", error: "Authentification requise." });
    }

    const userClient = createClient(SUPABASE_URL, ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userError } = await userClient.auth.getUser();
    if (userError || !userData?.user) {
      return json(401, { ok: false, code: "unauthorized", error: "Session invalide." });
    }
    const userId = userData.user.id;

    const { data: profil, error: profilError } = await userClient
      .from("profiles")
      .select("id, role, establishment_id, full_name, is_active")
      .eq("id", userId)
      .maybeSingle();
    if (profilError || !profil) {
      return json(403, { ok: false, code: "profil", error: "Profil introuvable." });
    }
    if ((profil as { is_active?: boolean | null }).is_active === false) {
      return json(403, { ok: false, code: "profil_inactif", error: "Profil désactivé." });
    }
    const role = String((profil as { role?: string }).role ?? "") as RoleChatbot;

    let body: Record<string, unknown> = {};
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      body = {};
    }
    const action = String(body.action ?? "generate");

    // ---- action `status` (Super Admin uniquement — booléens, jamais de valeurs) ----
    if (action === "status") {
      if (role !== "saas_admin") {
        return json(403, { ok: false, code: "forbidden", error: "Réservé au Super Admin." });
      }
      return json(200, {
        ok: true,
        action: "status",
        checked_at: new Date().toISOString(),
        // Meta : seul le fait que les secrets soient présents est renvoyé.
        meta_configured: Boolean(env("WHATSAPP_ACCESS_TOKEN")),
        meta_phone_number_configured: Boolean(env("WHATSAPP_PHONE_NUMBER_ID")),
        meta_webhook_configured: Boolean(env("WHATSAPP_APP_SECRET") && env("WHATSAPP_WEBHOOK_VERIFY_TOKEN")),
        // Fournisseurs IA optionnels.
        ollama_configured: Boolean(env("OLLAMA_BASE_URL")),
        ollama_model: env("OLLAMA_MODEL") ?? "qwen2.5:3b",
        mistral_configured: Boolean(env("MISTRAL_API_KEY")),
        mistral_model: env("MISTRAL_MODEL") ?? "mistral-small-latest",
        // Aucune valeur de secret, aucune URL interne.
      });
    }

    if (action !== "generate") {
      return json(400, { ok: false, code: "action", error: "Action inconnue." });
    }

    // ---- action `generate` ----
    if (role === "saas_admin") {
      return json(403, { ok: false, code: "saas_admin_local_only", error: "Le Super Admin utilise les statistiques agrégées locales." });
    }
    if (role !== "manager") {
      return json(403, { ok: false, code: "forbidden_role", error: "Assistant IA non autorisé pour ce rôle." });
    }
    const establishmentId = (profil as { establishment_id?: string | null }).establishment_id ?? null;
    if (!establishmentId) {
      return json(403, { ok: false, code: "no_establishment", error: "Aucun établissement rattaché à ce profil." });
    }

    // Contrôle serveur (droit ai) : l'action `generate` est réservée au rôle
    // manager ET à l'établissement du profil, qui doit disposer de la ligne
    // permissions(role='manager', module='ai', can_view=true). La lecture passe
    // par le client utilisateur (RLS) : seules les lignes de
    // current_establishment_id() sont visibles.
    const { data: aiPerm, error: aiPermError } = await userClient
      .from("permissions")
      .select("id")
      .eq("establishment_id", establishmentId)
      .eq("role", "manager")
      .eq("module", "ai")
      .eq("can_view", true)
      .limit(1)
      .maybeSingle();
    if (aiPermError || !aiPerm) {
      return json(403, { ok: false, code: "ai_not_enabled", error: "Droit IA non accordé pour ce rôle et établissement." });
    }

    // Contrôle FORFAIT côté serveur (double barrière) : la permission IA n'est
    // plus jamais accordable par un manager (migration 20261229120000), mais le
    // serveur revérifie indépendamment que la formule de l'établissement inclut
    // bien la fonctionnalité 'ai' — has_feature() applique plan_effectif
    // (abonnement actif/trial) ∩ plan_features, comme l'interface.
    const { data: aiFeature, error: aiFeatureError } = await userClient.rpc("has_feature", { p_feature: "ai" });
    if (aiFeatureError || aiFeature !== true) {
      return json(403, { ok: false, code: "ai_feature_off", error: "Fonctionnalité IA non incluse dans la formule de cet établissement." });
    }

    const question = tronquerTexte(String(body.question ?? ""), 1500);
    if (!question) return json(400, { ok: false, code: "question_vide", error: "Question vide." });
    const langue = normaliserLangueConfig(body.langue) === "auto" ? "fr" : normaliserLangueConfig(body.langue) as LangueChatbot;
    const page = typeof body.page === "string" ? body.page.slice(0, 200) : undefined;
    const etablissementNom = typeof body.etablissementNom === "string" ? body.etablissementNom.slice(0, 120) : undefined;
    const contexteTexte = tronquerTexte(String(body.contexteTexte ?? ""), 6000);

    // Client service_role : uniquement pour lire la config de l'établissement validé
    // (déjà autorisé par le profil), compter le quota et tracer des métadonnées.
    const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

    const { data: cfgData, error: cfgError } = await admin
      .from("chatbot_ai_config")
      .select("enabled, provider, model, daily_limit, max_tokens, temperature, fallback_mode")
      .eq("establishment_id", establishmentId)
      .maybeSingle();
    if (cfgError || !cfgData) {
      return json(200, { ok: false, code: "ai_not_configured", error: "Configuration IA de l'établissement absente." });
    }
    const cfg = cfgData as ConfigIA;
    const provider = normaliserFournisseur(cfg.provider);
    if (!cfg.enabled || provider === "local") {
      return json(200, { ok: false, code: "local_mode", error: "Moteur local actif : aucun LLM externe configuré." });
    }

    // Quota quotidien (0 = illimité) — compté côté serveur sur les événements
    // `ai_call` (indépendant de la persistance côté navigateur).
    if (Number(cfg.daily_limit) > 0) {
      const debutJour = new Date();
      debutJour.setHours(0, 0, 0, 0);
      const { count } = await admin
        .from("chatbot_events")
        .select("id", { count: "exact", head: true })
        .eq("establishment_id", establishmentId)
        .eq("event_type", "ai_call")
        .gte("created_at", debutJour.toISOString());
      if ((count ?? 0) >= Number(cfg.daily_limit)) {
        const msg = "Limite quotidienne d'appels IA atteinte — repli local.";
        await admin.from("chatbot_events").insert({
          establishment_id: establishmentId,
          event_type: "ai_unavailable",
          severity: "warning",
          provider,
          message: msg,
          details: { reason: "quota_atteint", daily_limit: cfg.daily_limit },
        });
        return json(200, { ok: false, code: "quota_atteint", error: msg });
      }
    }

    const systeme = construirePromptSysteme({ role, langue, page, etablissementNom, contexteAutorise: contexteTexte });
    const messages = construireMessagesIA(question, systeme);
    const model = String(cfg.model || "").trim() || (provider === "ollama" ? env("OLLAMA_MODEL") ?? "qwen2.5:3b" : env("MISTRAL_MODEL") ?? "mistral-small-latest");
    const maxTokens = Math.min(Math.max(Number(cfg.max_tokens) || 600, 64), 2000);
    const temperature = Math.min(Math.max(Number(cfg.temperature) || 0.2, 0), 1);

    const reponse = await appelFournisseur(provider, model, messages, maxTokens, temperature);
    if (!reponse.ok) {
      const erreur = masquerSecrets(reponse.error).slice(0, 200);
      await admin.from("chatbot_events").insert({
        establishment_id: establishmentId,
        event_type: "ai_unavailable",
        severity: "warning",
        provider,
        message: `IA indisponible : ${reponse.code}`,
        details: { provider, model, code: reponse.code },
      });
      await admin
        .from("chatbot_ai_config")
        .update({ last_check_at: new Date().toISOString(), last_status: "unavailable", last_error: erreur })
        .eq("establishment_id", establishmentId);
      return json(200, { ok: false, code: reponse.code, error: reponse.error, fallback: true });
    }

    const texte = masquerSecrets(tronquerTexte(reponse.text, 4000));
    // Aucune confirmation n'est jamais acceptée depuis le client : le LLM ne
    // peut pas annoncer un RDV/devis/réparation confirmé sans système réel.
    if (!texte || !verifierPromesseNonConfirmee(texte)) {
      const msg = "Réponse IA rejetée (promesse non confirmée ou vide) — repli local.";
      await admin.from("chatbot_events").insert({
        establishment_id: establishmentId,
        event_type: "fallback",
        severity: "warning",
        provider,
        message: msg,
        details: { provider, model, reason: "sortie_rejetee" },
      });
      return json(200, { ok: false, code: "sortie_rejetee", error: msg, fallback: true });
    }

    await admin
      .from("chatbot_ai_config")
      .update({ last_check_at: new Date().toISOString(), last_status: "ok", last_error: null })
      .eq("establishment_id", establishmentId);

    await admin.from("chatbot_events").insert({
      establishment_id: establishmentId,
      event_type: "ai_call",
      severity: "info",
      provider,
      message: "Appel IA réussi",
      details: { provider, model },
    });

    return json(200, { ok: true, action: "generate", text: texte, provider, model, fallback: false });
  } catch (e) {
    return json(200, { ok: false, code: "unexpected", error: messageCourt(e), fallback: true });
  }
});
