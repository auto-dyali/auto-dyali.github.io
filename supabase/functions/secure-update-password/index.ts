/**
 * AUTO DYALI — Edge Function `secure-update-password`
 *
 * Mission formulaires (Phase 4) : application CÔTÉ SERVEUR de la règle de
 * mot de passe pour les parcours « changer mon mot de passe »
 * (`/changer-mot-de-passe/`) et « récupération » (`/mot-de-passe-traite/`).
 *
 * Pourquoi une Edge Function : `supabase.auth.updateUser` n'est contraint
 * que par GoTrue (minimum 6 caractères, aucune complexité) — un appel
 * direct peut contourner la règle client. Cette fonction :
 *   0. n'accepte que le champ `password` dans le corps (aucune autre
 *      cible n'est acceptée) ;
 *   1. identifie l'appelant via SON propre JWT (`auth.getUser`) — il ne
 *      peut donc changer que SON mot de passe ;
 *   2. revalide la règle complète (minimum 8 caractères + majuscule +
 *      minuscule + chiffre + caractère spécial, message précis par critère) ;
 *   3. applique le changement via `auth.admin.updateUserById` (service_role).
 *
 * Sécurité :
 *   - le mot de passe n'est jamais journalisé ni renvoyé ;
 *   - aucune élévation de privilèges : seul le champ `password` est écrit,
 *     sur le compte de l'appelant (jamais un autre compte) ;
 *   - 401 si session absente/inactive, 400 `weak_password` si règle non
 *     satisfaite, 400 `payload` si le corps est invalide.
 *
 * Réf. partagée côté client : `src/lib/mot-de-passe.ts` (logique dupliquée
 * volontairement : bundling Deno autonome du dossier `functions/`).
 *
 * ⚠ DÉPLOIEMENT — en attente d'autorisation explicite (mission : aucun
 * déploiement sans GO). Procedure :
 *     supabase functions deploy secure-update-password --project-ref <ref>
 * Les pages `/changer-mot-de-passe/` et `/mot-de-passe-traite/` invoquent
 * désormais cette fonction (aucun repli sur `auth.updateUser`).
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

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

function fail(status: number, code: string, error: string): Response {
  return json(status, { ok: false, code, error });
}

function env(name: string): string | null {
  const value = Deno.env.get(name);
  return value && value.trim() ? value.trim() : null;
}

/** Règle Phase 4 : minimum 8 + majuscule + minuscule + chiffre + spécial. */
function validatePassword(password: unknown): string | null {
  if (typeof password !== "string" || password.length < 8) {
    return "Le mot de passe doit contenir au moins 8 caractères.";
  }
  if (!/[A-Z]/.test(password)) return "Le mot de passe doit contenir au moins une majuscule.";
  if (!/[a-z]/.test(password)) return "Le mot de passe doit contenir au moins une minuscule.";
  if (!/\d/.test(password)) return "Le mot de passe doit contenir au moins un chiffre.";
  if (!/[^A-Za-z0-9]/.test(password)) return "Le mot de passe doit contenir au moins un caractère spécial.";
  return null;
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return fail(405, "method", "Méthode POST requise.");

  try {
    const SUPABASE_URL = env("SUPABASE_URL");
    const SUPABASE_ANON_KEY = env("SUPABASE_ANON_KEY");
    const SUPABASE_SERVICE_ROLE_KEY = env("SUPABASE_SERVICE_ROLE_KEY");
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY) {
      return fail(500, "server", "Environnement serveur incomplet.");
    }

    const authHeader = req.headers.get("Authorization") ?? "";
    if (!authHeader.startsWith("Bearer ")) {
      return fail(401, "auth", "Session valide requise.");
    }

    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return fail(400, "payload", "Corps JSON invalide.");
    if (typeof body.password !== "string" || !body.password) {
      return fail(400, "payload", 'Champ "password" (chaîne) requis.');
    }
    for (const cle of Object.keys(body)) {
      if (cle !== "password") {
        return fail(400, "payload", `Champ inconnu refusé : "${cle}".`);
      }
    }

    // 1) Identité de l'appelant via SON JWT : il ne change que son propre mot de passe.
    const clientUser = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data: userData, error: userError } = await clientUser.auth.getUser();
    if (userError || !userData?.user) {
      return fail(401, "auth", "Session expirée ou invalide.");
    }

    // 2) Règle revalée côté serveur — la validation JavaScript ne fait pas foi.
    const passwordError = validatePassword(body.password);
    if (passwordError) return fail(400, "weak_password", passwordError);

    // 3) Application du changement (aucun autre champ n'est touché).
    const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { error: updateError } = await admin.auth.admin.updateUserById(userData.user.id, {
      password: body.password as string,
    });
    if (updateError) {
      return fail(500, "update", "Le changement de mot de passe a échoué.");
    }

    // Le mot de passe n'est ni journalisé ni renvoyé.
    return json(200, { ok: true });
  } catch {
    return fail(500, "server", "Erreur interne inattendue.");
  }
});
