/**
 * AUTO DYALI — Edge Function `cheque-reminders`
 *
 * Scheduler des rappels d'échéance chèques (manager + caissier).
 * Appelée par le workflow planifié (en-tête `x-scheduler-secret`), cette fonction :
 *   1. vérifie le secret partage (`CHEQUE_REMINDERS_SECRET`) — échec 401 sinon ;
 *   2. appelle la fonction SQL `generate_cheque_reminders` (service_role) qui
 *      génère les rappels dans `cheque_notifications` — RETARD / J0 / J-1 / J-5,
 *      idempotents par `event_key` (un rejeu du scheduler ne duplique rien) ;
 *   3. renvoie le nombre de rappels créés par établissement.
 *
 * Sécurité :
 *   - le secret n'est JAMAIS journalisé ni renvoyé ;
 *   - `verify_jwt = false` (appel serveur-à-serveur signé par le secret, pas un JWT) ;
 *   - la logique métier (seuils, idempotence, rôles) vit dans le SQL
 *     `generate_cheque_reminders` (source de vérité unique), pas dans le wrapper.
 *
 * Source : wrapper recréé proprement (la source originale de l'Edge Function
 * n'existait dans aucune branche du dépôt — seule la logique SQL était retrouvée).
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-scheduler-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function fail(status: number, code: string, error: string): Response {
  return json(status, { ok: false, code, error });
}

function env(name: string): string | null {
  const value = Deno.env.get(name);
  return value && value.trim() ? value.trim() : null;
}

/** Comparaison sans fuite temporelle (le secret n'est jamais journalisé). */
function secretOk(provided: string | null, expected: string | null): boolean {
  if (!provided || !expected) return false;
  if (provided.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < provided.length; i++) {
    diff |= provided.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return diff === 0;
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return fail(405, "method", "Méthode POST requise.");

  try {
    const expected = env("CHEQUE_REMINDERS_SECRET");
    if (!expected) {
      // Fail-closed : pas de secret configuré → on ne prétend pas fonctionner.
      return fail(503, "secret_not_configured", "CHEQUE_REMINDERS_SECRET non configuré côté serveur.");
    }
    if (!secretOk(req.headers.get("x-scheduler-secret"), expected)) {
      return fail(401, "unauthorized", "Secret scheduler invalide.");
    }

    const SUPABASE_URL = env("SUPABASE_URL");
    const SUPABASE_SERVICE_ROLE_KEY = env("SUPABASE_SERVICE_ROLE_KEY");
    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
      return fail(500, "config", "Configuration Supabase incomplète.");
    }

    const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // Corps optionnel : { establishment_id } pour cibler un établissement, sinon tous.
    let establishmentId: string | null = null;
    try {
      const body = await req.json();
      if (body && typeof body.establishment_id === "string" && body.establishment_id.trim()) {
        establishmentId = body.establishment_id.trim();
      }
    } catch { /* corps absent ou non JSON : tous les établissements */ }

    const { data, error } = await admin.rpc("generate_cheque_reminders", {
      p_establishment_id: establishmentId,
    });
    if (error) return fail(500, "rpc_error", error.message);

    const rows = (data ?? []) as { inserted_count: number }[];
    const total = rows.reduce((s, r) => s + Number(r.inserted_count ?? 0), 0);

    return json(200, {
      ok: true,
      established_treated: rows.length,
      reminders_inserted: total,
      // Idempotence : un rejeu du scheduler insère 0 nouveau rappel (event_key unique).
      detail: rows,
    });
  } catch (e) {
    return fail(500, "unexpected", e instanceof Error ? e.message : "Erreur inattendue.");
  }
});