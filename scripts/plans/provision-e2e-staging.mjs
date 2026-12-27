#!/usr/bin/env node
/**
 * AUTO DYALI — Provisionnement / déprovisionnement des comptes E2E STAGING.
 * scripts/plans/provision-e2e-staging.mjs
 *
 * Utilisation :
 *   node scripts/plans/provision-e2e-staging.mjs provision [--dry-run]
 *   node scripts/plans/provision-e2e-staging.mjs cleanup
 *
 * Variables d’environnement requises (jamais écrites dans le code) :
 *   SUPABASE_URL              (hostname doit être yocufscgninxiihwiepa.supabase.co)
 *   SUPABASE_ANON_KEY
 *   SUPABASE_SERVICE_ROLE_KEY
 *   E2E_SUPERADMIN_PASSWORD
 *   E2E_STANDARD_PASSWORD
 *   E2E_SILVER_PASSWORD
 *   E2E_GOLD_PASSWORD
 *   E2E_OTHER_PASSWORD
 *
 * Comptes créés (UUID établissements déterministes ; UUID Auth générés par
 * Supabase et capturés dans le manifeste) :
 *   - Super Admin (rôle saas_admin → véritables permissions is_saas_admin())
 *   - Manager STANDARD, SILVER, GOLD (rôle manager)
 *   - Manager d’une autre entreprise (rôle manager)
 *
 * Flux officiel réutilisé : reserve_member_quota_v2 → auth.admin.createUser →
 * finalize_member_account (pas d’insertion directe dans auth.users).
 *
 * Manifeste : scripts/plans/e2e-manifest.json (UUID, types, relations, statut
 * uniquement — jamais de mots de passe ni tokens). Ignoré par Git.
 *
 * Aucun mot de passe, token ou secret n’est affiché ni commité.
 */

import { createClient } from "@supabase/supabase-js";
import { writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { join } from "node:path";

const MANIFEST_PATH = join(process.cwd(), "scripts/plans/e2e-manifest.json");
const EXPECTED_HOSTNAME = "yocufscgninxiihwiepa.supabase.co";

const REQUIRED_ENV_PROVISION = [
  "SUPABASE_URL",
  "SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "E2E_SUPERADMIN_PASSWORD",
  "E2E_STANDARD_PASSWORD",
  "E2E_SILVER_PASSWORD",
  "E2E_GOLD_PASSWORD",
  "E2E_OTHER_PASSWORD",
];

const REQUIRED_ENV_CLEANUP = [
  "SUPABASE_URL",
  "SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "E2E_SUPERADMIN_PASSWORD",
];

function requireEnv(names) {
  const missing = names.filter((n) => !process.env[n]);
  if (missing.length > 0) {
    throw new Error(`Variables manquantes : ${missing.join(", ")}`);
  }
}

function assertStaging(url) {
  let hostname;
  try {
    hostname = new URL(url).hostname;
  } catch {
    throw new Error(`SUPABASE_URL invalide : ${url}`);
  }
  if (hostname !== EXPECTED_HOSTNAME) {
    throw new Error(`SUPABASE_URL doit cibler ${EXPECTED_HOSTNAME}, trouvé ${hostname}`);
  }
}

function makeAdminClient() {
  requireEnv(["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]);
  assertStaging(process.env.SUPABASE_URL);
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  });
}

function makeAnonClient() {
  requireEnv(["SUPABASE_URL", "SUPABASE_ANON_KEY"]);
  assertStaging(process.env.SUPABASE_URL);
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY, {
    auth: { persistSession: false },
  });
}

const ESTABLISHMENTS = {
  standard: { id: "00000000-0000-0000-0000-000000000011", name: "E2E Standard", slug: "e2e-standard", plan: "standard" },
  silver:   { id: "00000000-0000-0000-0000-000000000012", name: "E2E Silver",   slug: "e2e-silver",   plan: "silver"   },
  gold:     { id: "00000000-0000-0000-0000-000000000013", name: "E2E Gold",     slug: "e2e-gold",     plan: "gold"     },
  other:    { id: "00000000-0000-0000-0000-000000000014", name: "E2E Other",    slug: "e2e-other",    plan: "standard" },
};

const MANAGER_LABELS = ["standard", "silver", "gold", "other"];

function managerEmail(label) {
  return `e2e-${label}@test.local`;
}

function passwordEnv(label) {
  return process.env[`E2E_${label.toUpperCase()}_PASSWORD`];
}

// ---------------------------------------------------------------------------
// Lecture seule : vérification que la base est bien STAGING
// ---------------------------------------------------------------------------

async function verifyStagingReadOnly(admin) {
  const { data, error } = await admin.from("plans").select("code").in("code", ["standard", "silver", "gold"]);
  if (error) throw new Error(`Impossible de lire public.plans : ${error.message}`);
  const codes = (data ?? []).map((r) => r.code).sort();
  const expected = ["gold", "silver", "standard"];
  if (JSON.stringify(codes) !== JSON.stringify(expected)) {
    throw new Error(`Base inattendue : plans trouvés = ${JSON.stringify(codes)}, attendu = ${JSON.stringify(expected)}`);
  }
}

// ---------------------------------------------------------------------------
// Manifeste (UUID, types, relations, statut uniquement — jamais de secrets)
// ---------------------------------------------------------------------------

function writeManifest(entries) {
  writeFileSync(MANIFEST_PATH, JSON.stringify(entries, null, 2));
}

function readManifest() {
  if (!existsSync(MANIFEST_PATH)) {
    throw new Error(`Manifeste introuvable : ${MANIFEST_PATH}`);
  }
  return JSON.parse(readFileSync(MANIFEST_PATH, "utf8"));
}

// ---------------------------------------------------------------------------
// Provisionnement
// ---------------------------------------------------------------------------

async function provision({ dryRun = false } = {}) {
  requireEnv(REQUIRED_ENV_PROVISION);
  assertStaging(process.env.SUPABASE_URL);
  const admin = makeAdminClient();
  const sb = makeAnonClient();

  // Vérification lecture seule avant toute écriture
  await verifyStagingReadOnly(admin);

  if (dryRun) {
    console.log("[DRY-RUN] Aucune écriture ne sera effectuée");
    console.log("[DRY-RUN] Ressources qui seraient créées :");
    console.log("  - 1 compte Auth Super Admin (rôle saas_admin)");
    console.log("  - 4 établissements (standard, silver, gold, autre)");
    console.log("  - 4 profils (1 superadmin, 4 managers)");
    console.log("  - 4 réservations de quota (reserve_member_quota_v2)");
    console.log("  - 4 comptes Auth managers");
    console.log("  - 4 abonnements (subscriptions)");
    console.log("Dry-run terminé (aucune écriture)");
    return;
  }

  const created = []; // { type, id?, userId?, label?, role?, establishmentId?, planCode?, reservationId?, status }

  try {
    // Manifeste initial (vide) avant la première opération d'écriture
    writeManifest([]);

    // 1. Compte Auth Super Admin
    const saEmail = managerEmail("superadmin");
    const { data: saData, error: saError } = await admin.auth.admin.createUser({
      email: saEmail,
      password: process.env.E2E_SUPERADMIN_PASSWORD,
      email_confirm: true,
      user_metadata: { full_name: "superadmin", fonction: "admin" },
    });
    if (saError || !saData?.user) {
      throw new Error("Création du compte Super Admin impossible");
    }
    const saUserId = saData.user.id;
    created.push({ type: "user", id: saUserId, label: "superadmin", status: "created" });
    writeManifest(created);
    console.log("[1/6] Compte Super Admin créé");

    // 2. Établissements (4)
    for (const [key, e] of Object.entries(ESTABLISHMENTS)) {
      const { error } = await admin.from("establishments").insert({
        id: e.id, name: e.name, slug: e.slug, plan: e.plan,
        is_active: true, created_at: new Date(), updated_at: new Date(),
      });
      if (error) throw new Error(`Insertion établissement ${e.slug} impossible : ${error.message}`);
      created.push({ type: "establishment", id: e.id, label: key, slug: e.slug, plan: e.plan, status: "created" });
      writeManifest(created);
    }
    console.log("[2/6] Établissements insérés");

    // 3. Profil Super Admin (rôle saas_admin = véritables permissions SaaS Admin)
    const { error: saProfileError } = await admin.from("profiles").insert({
      id: saUserId, full_name: "superadmin", establishment_id: null,
      role: "saas_admin", is_active: true, created_at: new Date(),
    });
    if (saProfileError) throw new Error(`Insertion profil Super Admin impossible : ${saProfileError.message}`);
    created.push({ type: "profile", id: saUserId, label: "superadmin", role: "saas_admin", establishmentId: null, status: "created" });
    writeManifest(created);
    console.log("[3/6] Profil Super Admin inséré");

    // 4. Vérification is_saas_admin() (vraies permissions, pas seulement un rôle déclaré)
    const signIn = await sb.auth.signInWithPassword({ email: saEmail, password: process.env.E2E_SUPERADMIN_PASSWORD });
    if (signIn.error || !signIn.data?.session) {
      throw new Error("Connexion Super Admin impossible");
    }
    const { data: saCheck, error: saCheckError } = await sb.rpc("is_saas_admin");
    if (saCheckError || saCheck !== true) {
      throw new Error("Le Super Admin ne dispose pas des permissions is_saas_admin()");
    }
    console.log("[4/6] Permissions SaaS Admin vérifiées");

    // 5. Managers : réserve quota → crée Auth → finalise profil
    for (const label of MANAGER_LABELS) {
      const est = ESTABLISHMENTS[label === "other" ? "other" : label];
      const estId = est.id;

      // 5a. Réserve une place de quota (acteur Super Admin)
      const { data: reserveData, error: reserveError } = await sb.rpc("reserve_member_quota_v2", {
        p_full_name: label,
        p_login_id: managerEmail(label),
        p_role: "manager",
        p_fonction: "manager",
        p_phone: null,
        p_establishment_id: estId,
      });
      if (reserveError || !reserveData?.ok) {
        throw new Error(`Réservation quota ${label} impossible : ${reserveError?.message ?? reserveData?.error}`);
      }
      const reservationId = reserveData.reservation_id;
      if (!reservationId) throw new Error(`Réservation quota ${label} sans identifiant`);
      created.push({ type: "reservation", label, reservationId, establishmentId: estId, status: "reserved" });
      writeManifest(created);

      // 5b. Crée le compte Auth du manager
      const { data: userData, error: userError } = await admin.auth.admin.createUser({
        email: managerEmail(label),
        password: passwordEnv(label),
        email_confirm: true,
        user_metadata: { full_name: label, fonction: "manager" },
      });
      if (userError || !userData?.user) {
        throw new Error(`Création du compte ${label} impossible : ${userError?.message}`);
      }
      const newUserId = userData.user.id;
      created.push({ type: "user", id: newUserId, label, status: "created" });
      writeManifest(created);

      // 5c. Finalise le profil via finalize_member_account (acteur Super Admin)
      const { data: finalizeData, error: finalizeError } = await sb.rpc("finalize_member_account", {
        p_reservation_id: reservationId,
        p_user_id: newUserId,
        p_full_name: label,
        p_phone: null,
      });
      if (finalizeError || !finalizeData?.ok) {
        throw new Error(`Finalisation ${label} impossible : ${finalizeError?.message ?? finalizeData?.error}`);
      }
      const resIdx = created.findIndex((r) => r.type === "reservation" && r.label === label);
      if (resIdx >= 0) created[resIdx].status = "confirmed";
      created.push({ type: "profile", id: newUserId, label, role: "manager", establishmentId: estId, status: "confirmed" });
      writeManifest(created);
      console.log(`[5/6] Manager ${label} créé`);
    }

    // 6. Abonnements (actifs, période future)
    for (const [key, e] of Object.entries(ESTABLISHMENTS)) {
      const subId = crypto.randomUUID();
      const { error } = await admin.from("subscriptions").insert({
        id: subId, establishment_id: e.id, plan_code: e.plan, status: "active",
        started_at: new Date(),
        current_period_end: new Date(Date.now() + 365 * 24 * 3600 * 1000),
        created_at: new Date(), updated_at: new Date(),
      });
      if (error) throw new Error(`Insertion abonnement ${e.slug} impossible : ${error.message}`);
      created.push({ type: "subscription", id: subId, establishmentId: e.id, planCode: e.plan, status: "active" });
      writeManifest(created);
    }
    console.log("[6/6] Abonnements insérés");

    console.log(`Provisionnement E2E STAGING terminé (${created.length} ressources). Manifeste : ${MANIFEST_PATH}`);
  } catch (err) {
    // Compensation : supprime uniquement les ressources confirmées de cette exécution
    await compensate(sb, admin, created);
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Compensation en cas d'échec partiel (ordres inverse, ressources de cette exécution uniquement)
// ---------------------------------------------------------------------------

async function compensate(sb, admin, created) {
  console.log("Compensation : suppression des ressources créées lors de cette exécution");
  for (let i = created.length - 1; i >= 0; i--) {
    const r = created[i];
    try {
      switch (r.type) {
        case "subscription":
          await admin.from("subscriptions").delete().eq("id", r.id);
          break;
        case "profile":
          await admin.from("profiles").delete().eq("id", r.id);
          break;
        case "user":
          await admin.auth.admin.deleteUser(r.id).catch(() => undefined);
          break;
        case "establishment":
          await admin.from("establishments").delete().eq("id", r.id);
          break;
        case "reservation":
          await sb.rpc("release_member_quota", { p_reservation_id: r.reservationId }).catch(() => undefined);
          break;
      }
    } catch (e) {
      console.log(`Compensation ignorée pour ${r.type} ${r.label ?? r.id}: ${e.message}`);
    }
  }
}

// ---------------------------------------------------------------------------
// Nettoyage (uniquement sur manifeste exact, refus si ressource préexistante ou absente)
// ---------------------------------------------------------------------------

async function cleanup() {
  requireEnv(REQUIRED_ENV_CLEANUP);
  assertStaging(process.env.SUPABASE_URL);
  const admin = makeAdminClient();
  const sb = makeAnonClient();

  if (!existsSync(MANIFEST_PATH)) {
    throw new Error(`Manifeste introuvable : ${MANIFEST_PATH}. Aucun nettoyage sans manifeste exact.`);
  }

  let created;
  try {
    created = JSON.parse(readFileSync(MANIFEST_PATH, "utf8"));
  } catch (e) {
    throw new Error(`Manifeste illisible : ${e.message}`);
  }
  if (!Array.isArray(created) || created.length === 0) {
    throw new Error("Manifeste vide ou invalide. Aucun nettoyage.");
  }

  // Se connecter en tant que Super Admin pour libérer les réservations
  const signIn = await sb.auth.signInWithPassword({
    email: managerEmail("superadmin"),
    password: process.env.E2E_SUPERADMIN_PASSWORD,
  });
  if (signIn.error || !signIn.data?.session) {
    throw new Error("Connexion Super Admin impossible pour le nettoyage");
  }

  // Vérification stricte : chaque ressource doit exister et correspondre exactement au manifeste.
  // Toute non-conformité arrête le nettoyage avant la première suppression.
  for (const r of created) {
    switch (r.type) {
      case "user": {
        const { data, error } = await admin.auth.admin.getUserById(r.id);
        if (error || !data?.user) {
          throw new Error(`Ressource non conforme au manifeste (user ${r.label}): ${error?.message ?? "introuvable"}`);
        }
        break;
      }
      case "establishment": {
        const { data, error } = await admin.from("establishments").select("id,slug,plan").eq("id", r.id).maybeSingle();
        if (error || !data || data.slug !== r.slug || data.plan !== r.plan) {
          throw new Error(`Ressource non conforme au manifeste (establishment ${r.slug}): ${error?.message ?? "introuvable"}`);
        }
        break;
      }
      case "profile": {
        const { data, error } = await admin.from("profiles").select("id,role,establishment_id").eq("id", r.id).maybeSingle();
        if (error || !data || data.role !== r.role || data.establishment_id !== r.establishmentId) {
          throw new Error(`Ressource non conforme au manifeste (profile ${r.label}): ${error?.message ?? "introuvable"}`);
        }
        break;
      }
      case "subscription": {
        const { data, error } = await admin.from("subscriptions").select("id,establishment_id,plan_code").eq("id", r.id).maybeSingle();
        if (error || !data || data.establishment_id !== r.establishmentId || data.plan_code !== r.planCode) {
          throw new Error(`Ressource non conforme au manifeste (subscription ${r.id}): ${error?.message ?? "introuvable"}`);
        }
        break;
      }
      case "reservation": {
        // Pas de table lisible directe pour les réservations ; on tente la suppression et on vérifie a posteriori
        break;
      }
    }
  }

  // Toutes les ressources correspondent exactement au manifeste : suppression dans l'ordre inverse
  for (let i = created.length - 1; i >= 0; i--) {
    const r = created[i];
    try {
      switch (r.type) {
        case "subscription":
          await admin.from("subscriptions").delete().eq("id", r.id);
          break;
        case "profile":
          await admin.from("profiles").delete().eq("id", r.id);
          break;
        case "user":
          await admin.auth.admin.deleteUser(r.id);
          break;
        case "establishment":
          await admin.from("establishments").delete().eq("id", r.id);
          break;
        case "reservation":
          await sb.rpc("release_member_quota", { p_reservation_id: r.reservationId }).catch(() => undefined);
          break;
      }
    } catch (e) {
      throw new Error(`Échec suppression ${r.type} ${r.label ?? r.id}: ${e.message}`);
    }
  }

  // Supprime le manifeste après nettoyage réussi
  try {
    rmSync(MANIFEST_PATH);
  } catch {
    // fichier déjà absent, non bloquant
  }

  console.log(`Déprovisionnement E2E STAGING terminé (${created.length} ressources).`);
}

// ---------------------------------------------------------------------------
// Point d’entrée
// ---------------------------------------------------------------------------

const args = process.argv.slice(2);
const mode = args[0];
const dryRun = args.includes("--dry-run");

if (mode === "provision") {
  await provision({ dryRun });
} else if (mode === "cleanup") {
  await cleanup();
} else {
  console.error("Usage: node scripts/plans/provision-e2e-staging.mjs provision [--dry-run] | cleanup");
  process.exit(1);
}
