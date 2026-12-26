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
 *   SUPABASE_URL                 (doit contenir yocufscgninxiihwiepa)
 *   SUPABASE_ANON_KEY
 *   SUPABASE_SERVICE_ROLE_KEY
 *   E2E_SUPERADMIN_PASSWORD
 *   E2E_STANDARD_PASSWORD
 *   E2E_SILVER_PASSWORD
 *   E2E_GOLD_PASSWORD
 *   E2E_OTHER_PASSWORD
 *
 * Comptes créés (identifiants techniques déterministes) :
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

const FIXTURES = [
  {
    label: "superadmin",
    email: "e2e-superadmin@test.local",
    password: process.env.E2E_SUPERADMIN_PASSWORD,
    role: "saas_admin",
    establishmentId: null,
  },
  {
    label: "standard",
    email: "e2e-standard@test.local",
    password: process.env.E2E_STANDARD_PASSWORD,
    role: "manager",
    establishmentId: "00000000-0000-0000-0000-000000000011",
  },
  {
    label: "silver",
    email: "e2e-silver@test.local",
    password: process.env.E2E_SILVER_PASSWORD,
    role: "manager",
    establishmentId: "00000000-0000-0000-0000-000000000012",
  },
  {
    label: "gold",
    email: "e2e-gold@test.local",
    password: process.env.E2E_GOLD_PASSWORD,
    role: "manager",
    establishmentId: "00000000-0000-0000-0000-000000000013",
  },
  {
    label: "other",
    email: "e2e-other@test.local",
    password: process.env.E2E_OTHER_PASSWORD,
    role: "manager",
    establishmentId: "00000000-0000-0000-0000-000000000014",
  },
];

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

const SUBSCRIPTIONS = [
  { establishment_id: "00000000-0000-0000-0000-000000000011", plan_code: "standard" },
  { establishment_id: "00000000-0000-0000-0000-000000000012", plan_code: "silver" },
  { establishment_id: "00000000-0000-0000-0000-000000000013", plan_code: "gold" },
  { establishment_id: "00000000-0000-0000-0000-000000000014", plan_code: "standard" },
];

async function provision() {
  requireEnv(REQUIRED_ENV);
  assertStaging(process.env.SUPABASE_URL);
  const admin = makeAdminClient();

  // 1. Création des comptes Auth
  for (const f of FIXTURES) {
    const { data, error } = await admin.auth.admin.createUser({
      email: f.email,
      password: f.password,
      email_confirm: true,
      user_metadata: { full_name: f.label, fonction: f.role === "saas_admin" ? "admin" : "manager" },
    });
    if (error || !data?.user) {
      throw new Error(`Création du compte ${f.label} impossible : ${error?.message ?? "erreur inconnue"}`);
    }
  }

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

  // 3. Insertion des profils
  for (const f of FIXTURES) {
    if (!f.establishmentId) continue;
    const { error } = await admin.from("profiles").insert({
      id: USER_IDS[f.label],
      full_name: f.label,
      establishment_id: f.establishmentId,
      role: f.role,
      is_active: true,
      created_at: new Date(),
    });
    if (error) throw new Error(`Insertion profil ${f.label} impossible : ${error.message}`);
  }

  // 4. Insertion des abonnements (actifs, période future)
  for (const s of SUBSCRIPTIONS) {
    const { error } = await admin.from("subscriptions").insert({
      id: crypto.randomUUID(),
      establishment_id: s.establishment_id,
      plan_code: s.plan_code,
      status: "active",
      started_at: new Date(),
      current_period_end: new Date(Date.now() + 365 * 24 * 3600 * 1000),
      created_at: new Date(),
      updated_at: new Date(),
    });
    if (error) throw new Error(`Insertion abonnement impossible : ${error.message}`);
  }

  console.log("Provisionnement E2E STAGING terminé (5 comptes : 1 saas_admin, 4 managers).");
}

async function cleanup() {
  requireEnv(["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]);
  assertStaging(process.env.SUPABASE_URL);
  const admin = makeAdminClient();

  // Supprimer d’abord les abonnements puis les établissements par slug.
  for (const s of SUBSCRIPTIONS) {
    const { error } = await admin.from("subscriptions").delete().eq("establishment_id", s.establishment_id);
    if (error) throw new Error(`Suppression abonnement impossible : ${error.message}`);
  }
  for (const e of ESTABLISHMENTS) {
    const { error } = await admin.from("establishments").delete().eq("slug", e.slug);
    if (error) throw new Error(`Suppression établissement ${e.slug} impossible : ${error.message}`);
  }

  // Puis supprimer les utilisateurs Auth par email.
  for (const f of FIXTURES) {
    const { error } = await admin.auth.admin.deleteUser(USER_IDS[f.label]);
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
