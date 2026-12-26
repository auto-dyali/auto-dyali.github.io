#!/usr/bin/env node
/**
 * AUTO DYALI — Provisionnement / déprovisionnement des comptes E2E STAGING.
 * scripts/plans/provision-e2e-staging.mjs
 *
 * Utilisation :
 *   node scripts/plans/provision-e2e-staging.mjs provision
 *   node scripts/plans/provision-e2e-staging.mjs cleanup
 *
 * Variables d’environnement requises (jamais écrites dans le code) :
 *   SUPABASE_URL
 *   SUPABASE_ANON_KEY
 *   SUPABASE_SERVICE_ROLE_KEY
 *   E2E_SUPERADMIN_PASSWORD
 *   E2E_STANDARD_PASSWORD
 *   E2E_SILVER_PASSWORD
 *   E2E_GOLD_PASSWORD
 *   E2E_OTHER_PASSWORD
 *
 * Comptes créés :
 *   - Super Admin (rôle saas_admin)
 *   - Manager STANDARD, SILVER, GOLD (rôle manager)
 *   - Manager d’une autre entreprise (rôle manager)
 *
 * Aucun mot de passe, token ou secret n’est affiché ni commité.
 */
import { createClient } from "@supabase/supabase-js";

const REQUIRED_ENV = [
  "SUPABASE_URL",
  "SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "E2E_SUPERADMIN_PASSWORD",
  "E2E_STANDARD_PASSWORD",
  "E2E_SILVER_PASSWORD",
  "E2E_GOLD_PASSWORD",
  "E2E_OTHER_PASSWORD",
];

const PROJECT_REF = "yocufscgninxiihwiepa";

function requireEnv(names) {
  const missing = names.filter((n) => !process.env[n]);
  if (missing.length > 0) {
    throw new Error(`Variables manquantes : ${missing.join(", ")}`);
  }
}

function assertStaging(url) {
  if (!url || !url.includes(PROJECT_REF)) {
    throw new Error(`SUPABASE_URL doit contenir ${PROJECT_REF}`);
  }
}

function makeAdminClient() {
  requireEnv(["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]);
  assertStaging(process.env.SUPABASE_URL);
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  });
}

const USER_IDS = {
  superadmin: "00000000-0000-0000-0000-000000000001",
  standard: "00000000-0000-0000-0000-000000000002",
  silver: "00000000-0000-0000-0000-000000000003",
  gold: "00000000-0000-0000-0000-000000000004",
  other: "00000000-0000-0000-0000-000000000005",
};

const ESTABLISHMENTS = [
  { id: "00000000-0000-0000-0000-000000000011", name: "E2E Standard", slug: "e2e-standard", plan: "standard" },
  { id: "00000000-0000-0000-0000-000000000012", name: "E2E Silver", slug: "e2e-silver", plan: "silver" },
  { id: "00000000-0000-0000-0000-000000000013", name: "E2E Gold", slug: "e2e-gold", plan: "gold" },
  { id: "00000000-0000-0000-0000-000000000014", name: "E2E Other", slug: "e2e-other", plan: "standard" },
];

const MANAGERS = [
  { label: "standard", email: "e2e-standard@test.local", password: process.env.E2E_STANDARD_PASSWORD, establishmentId: "00000000-0000-0000-0000-000000000011" },
  { label: "silver", email: "e2e-silver@test.local", password: process.env.E2E_SILVER_PASSWORD, establishmentId: "00000000-0000-0000-0000-000000000012" },
  { label: "gold", email: "e2e-gold@test.local", password: process.env.E2E_GOLD_PASSWORD, establishmentId: "00000000-0000-0000-0000-000000000013" },
  { label: "other", email: "e2e-other@test.local", password: process.env.E2E_OTHER_PASSWORD, establishmentId: "00000000-0000-0000-0000-000000000014" },
];

const SUBSCRIPTIONS = ESTABLISHMENTS.map((e) => ({
  establishment_id: e.id,
  plan_code: e.plan,
}));

async function provision() {
  requireEnv(REQUIRED_ENV);
  assertStaging(process.env.SUPABASE_URL);
  const admin = makeAdminClient();

  // 1. Création de l'admin SUPER ADMIN
  const superadmin = {
    label: "superadmin",
    email: "e2e-superadmin@test.local",
    password: process.env.E2E_SUPERADMIN_PASSWORD,
  };
  const { data: saData, error: saError } = await admin.auth.admin.createUser({
    email: superadmin.email,
    password: superadmin.password,
    email_confirm: true,
    user_metadata: { full_name: superadmin.label, fonction: "admin" },
  });
  if (saError || !saData?.user) throw new Error(`Création superadmin impossible : ${saError?.message ?? "erreur inconnue"}`);
  const superadminUserId = saData.user.id;

  // 2. Insertion des établissements
  for (const e of ESTABLISHMENTS) {
    const { error } = await admin.from("establishments").insert({
      id: e.id,
      name: e.name,
      slug: e.slug,
      plan: e.plan,
      is_active: true,
      created_at: new Date(),
      updated_at: new Date(),
    });
    if (error) throw new Error(`Insertion établissement ${e.slug} impossible : ${error.message}`);
  }

  // 3. Insertion du profil du superadmin
  const { error: saProfileError } = await admin.from("profiles").insert({
    id: superadminUserId,
    full_name: superadmin.label,
    establishment_id: null,
    role: "saas_admin",
    is_active: true,
    created_at: new Date(),
  });
  if (saProfileError) throw new Error(`Insertion profil superadmin impossible : ${saProfileError.message}`);

  // 4. Connexion au superadmin (client anon)
  const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY, {
    auth: { persistSession: false },
  });
  const signIn = await sb.auth.signInWithPassword({ email: superadmin.email, password: superadmin.password });
  if (signIn.error || !signIn.data?.session) throw new Error(`Connexion superadmin impossible : ${signIn.error?.message}`);

  // 5. Pour chaque manager : réserver une place de quota, créer le compte Auth, puis finaliser le profil
  for (const m of MANAGERS) {
    // 5a. Réserver une place de quota (acteur = superadmin, établissement cible)
    const reserveArgs = {
      p_full_name: m.label,
      p_login_id: m.email,
      p_role: "manager",
      p_fonction: "manager",
      p_phone: null,
      p_establishment_id: m.establishmentId,
    };
    const { data: reserveData, error: reserveError } = await sb.rpc("reserve_member_quota_v2", reserveArgs);
    if (reserveError || !reserveData?.ok) throw new Error(`Réservation quota impossible pour ${m.label} : ${reserveError?.message ?? reserveData?.error}`);
    const reservationId = reserveData.reservation_id;
    if (!reservationId) throw new Error(`Réservation quota sans id pour ${m.label}`);

    // 5b. Créer le compte Auth du manager
    const { data: userData, error: userError } = await admin.auth.admin.createUser({
      email: m.email,
      password: m.password,
      email_confirm: true,
      user_metadata: { full_name: m.label, fonction: "manager" },
    });
    if (userError || !userData?.user) throw new Error(`Création compte ${m.label} impossible : ${userError?.message}`);
    const newUserId = userData.user.id;

    // 5c. Finaliser le compte via finalize_member_account (acteur = superadmin)
    const finalizeArgs = {
      p_reservation_id: reservationId,
      p_user_id: newUserId,
      p_full_name: m.label,
      p_phone: null,
    };
    const { data: finalizeData, error: finalizeError } = await sb.rpc("finalize_member_account", finalizeArgs);
    if (finalizeError || !finalizeData?.ok) throw new Error(`Finalisation ${m.label} impossible : ${finalizeError?.message ?? finalizeData?.error}`);
  }

  // 6. Insertion des abonnements (actifs, période future)
  for (const s of SUBSCRIPTIONS) {
    const { error } = await admin.from("subscriptions").insert({
      id: crypto.randomUUID(),
      establishment_id: s.establishment_id,
      plan_code: s.plan_code,
      status: "active",
      started_at: new Date(),
      current_period_end: new Date(Date.now() + 365 * 24 * 3600 * 1000),
      created_at: new Date(),
    });
    if (error) throw new Error(`Insertion abonnement impossible : ${error.message}`);
  }

  console.log("Provisionnement E2E STAGING terminé (1 saas_admin, 4 managers).");
}

async function cleanup() {
  requireEnv(["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]);
  assertStaging(process.env.SUPABASE_URL);
  const admin = makeAdminClient();

  for (const s of SUBSCRIPTIONS) {
    const { error } = await admin.from("subscriptions").delete().eq("establishment_id", s.establishment_id);
    if (error) throw new Error(`Suppression abonnement impossible : ${error.message}`);
  }
  for (const e of ESTABLISHMENTS) {
    const { error } = await admin.from("establishments").delete().eq("slug", e.slug);
    if (error) throw new Error(`Suppression établissement ${e.slug} impossible : ${error.message}`);
  }
  for (const f of [superadmin, ...MANAGERS]) {
    const userId = f.label === "superadmin" ? USER_IDS.superadmin : USER_IDS[f.label];
    const { error } = await admin.auth.admin.deleteUser(userId);
    if (error) throw new Error(`Suppression compte ${f.label} impossible : ${error.message}`);
  }
  console.log("Déprovisionnement E2E STAGING terminé.");
}

const mode = process.argv[2];
if (mode === "provision") {
  await provision();
} else if (mode === "cleanup") {
  await cleanup();
} else {
  console.error("Usage: node scripts/plans/provision-e2e-staging.mjs provision|cleanup");
  process.exit(1);
}
