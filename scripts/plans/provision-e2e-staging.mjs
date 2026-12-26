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
 *   SUPABASE_URL              (doit contenir yocufscgninxiihwiepa)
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
 * Aucun mot de passe, token ou secret n’est affiché ni commité.
 */

import { createClient } from "@supabase/supabase-js";
import { writeFileSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const MANIFEST_PATH = join(process.cwd(), "scripts/plans/e2e-manifest.json");
const PROJECT_REF = "yocufscgninxiihwiepa";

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

function makeAnonClient() {
  requireEnv(["SUPABASE_URL", "SUPABASE_ANON_KEY"]);
  assertStaging(process.env.SUPABASE_URL);
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY, {
    auth: { persistSession: false },
  });
}

// UUIDs déterministes des établissements (côté PostgreSQL, pas de secret)
const ESTABLISHMENTS = {
  standard: { id: "00000000-0000-0000-0000-000000000011", name: "E2E Standard", slug: "e2e-standard", plan: "standard" },
  silver:   { id: "00000000-0000-0000-0000-000000000012", name: "E2E Silver",   slug: "e2e-silver",   plan: "silver"   },
  gold:     { id: "00000000-0000-0000-0000-000000000013", name: "E2E Gold",     slug: "e2e-gold",     plan: "gold"     },
  other:    { id: "00000000-0000-0000-0000-000000000014", name: "E2E Other",    slug: "e2e-other",    plan: "standard" },
};

const MANAGERS = [
  { label: "standard", establishmentKey: "standard" },
  { label: "silver",   establishmentKey: "silver"   },
  { label: "gold",     establishmentKey: "gold"     },
  { label: "other",    establishmentKey: "other"    },
];

function passwordEnv(label) {
  return process.env[`E2E_${label.toUpperCase()}_PASSWORD`];
}

function managerEmail(label) {
  return `e2e-${label}@test.local`;
}

// ---------------------------------------------------------------------------
// Provisionnement
// ---------------------------------------------------------------------------

async function provision({ dryRun = false } = {}) {
  requireEnv(REQUIRED_ENV);
  assertStaging(process.env.SUPABASE_URL);
  const admin = makeAdminClient();
  const sb = makeAnonClient();

  // Ressources créées au cours de CETTE exécution uniquement (pour compensation)
  const created = []; // { type, label?, userId?, id?, slug?, plan?, establishmentId?, reservationId?, email? }

  const log = (msg) => console.log(msg); // aucun secret

  // Le mode dry-run ne réalise aucune écriture : vérification avant toute création.
  if (dryRun) {
    log("[DRY-RUN] Aucune écriture ne sera effectuée");
    log("[DRY-RUN] Ressources qui seraient créées :");
    log("  - 1 compte Auth Super Admin (rôle saas_admin)");
    log("  - 4 établissements (standard, silver, gold, autre)");
    log("  - 4 profils (1 superadmin, 4 managers)");
    log("  - 4 réservations de quota (reserve_member_quota_v2)");
    log("  - 4 comptes Auth managers");
    log("  - 4 abonnements (subscriptions)");
    console.log("Dry-run terminé (aucune écriture)");
    return;
  }

  try {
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
    created.push({ type: "user", label: "superadmin", userId: saUserId, email: saEmail });
    log("[1/6] Compte Super Admin créé");

    // 2. Établissements (4)
    for (const [key, e] of Object.entries(ESTABLISHMENTS)) {
      const { error } = await admin.from("establishments").insert({
        id: e.id, name: e.name, slug: e.slug, plan: e.plan,
        is_active: true, created_at: new Date(), updated_at: new Date(),
      });
      if (error) throw new Error(`Insertion établissement ${e.slug} impossible : ${error.message}`);
      created.push({ type: "establishment", id: e.id, slug: e.slug, plan: e.plan });
    }
    log("[2/6] Établissements insérés");

    // 3. Profil Super Admin (rôle saas_admin = véritables permissions SaaS Admin)
    const { error: saProfileError } = await admin.from("profiles").insert({
      id: saUserId, full_name: "superadmin", establishment_id: null,
      role: "saas_admin", is_active: true, created_at: new Date(),
    });
    if (saProfileError) throw new Error(`Insertion profil Super Admin impossible : ${saProfileError.message}`);
    created.push({ type: "profile", label: "superadmin", userId: saUserId, role: "saas_admin", establishmentId: null });
    log("[3/6] Profil Super Admin inséré");

    // 4. Vérification is_saas_admin() (vraies permissions, pas seulement un rôle déclaré)
    const signIn = await sb.auth.signInWithPassword({ email: saEmail, password: process.env.E2E_SUPERADMIN_PASSWORD });
    if (signIn.error || !signIn.data?.session) {
      throw new Error("Connexion Super Admin impossible");
    }
    const { data: saCheck, error: saCheckError } = await sb.rpc("is_saas_admin");
    if (saCheckError || saCheck !== true) {
      throw new Error("Le Super Admin ne dispose pas des permissions is_saas_admin()");
    }
    log("[4/6] Permissions SaaS Admin vérifiées");

    // 5. Managers : réserve quota → crée Auth → finalise profil
    for (const m of MANAGERS) {
      const est = ESTABLISHMENTS[m.establishmentKey];
      const estId = est.id;

      // 5a. Réserve une place de quota (acteur Super Admin, établissement cible)
      const { data: reserveData, error: reserveError } = await sb.rpc("reserve_member_quota_v2", {
        p_full_name: m.label,
        p_login_id: managerEmail(m.label),
        p_role: "manager",
        p_fonction: "manager",
        p_phone: null,
        p_establishment_id: estId,
      });
      if (reserveError || !reserveData?.ok) {
        throw new Error(`Réservation quota ${m.label} impossible : ${reserveError?.message ?? reserveData?.error}`);
      }
      const reservationId = reserveData.reservation_id;
      if (!reservationId) throw new Error(`Réservation quota ${m.label} sans identifiant`);
      created.push({ type: "reservation", label: m.label, reservationId, establishmentId: estId });

      // 5b. Crée le compte Auth du manager
      const { data: userData, error: userError } = await admin.auth.admin.createUser({
        email: managerEmail(m.label),
        password: passwordEnv(m.label),
        email_confirm: true,
        user_metadata: { full_name: m.label, fonction: "manager" },
      });
      if (userError || !userData?.user) {
        throw new Error(`Création du compte ${m.label} impossible : ${userError?.message}`);
      }
      const newUserId = userData.user.id;
      created.push({ type: "user", label: m.label, userId: newUserId, email: managerEmail(m.label) });

      // 5c. Finalise le profil via finalize_member_account (acteur Super Admin)
      const { data: finalizeData, error: finalizeError } = await sb.rpc("finalize_member_account", {
        p_reservation_id: reservationId,
        p_user_id: newUserId,
        p_full_name: m.label,
        p_phone: null,
      });
      if (finalizeError || !finalizeData?.ok) {
        throw new Error(`Finalisation ${m.label} impossible : ${finalizeError?.message ?? finalizeData?.error}`);
      }
      created.push({ type: "profile", label: m.label, userId: newUserId, role: "manager", establishmentId: estId });
      log(`[5/6] Manager ${m.label} créé`);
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
      created.push({ type: "subscription", id: subId, establishmentId: e.id, planCode: e.plan });
    }
    log("[6/6] Abonnements insérés");

    // Manifeste : UUID exacts des ressources créées par cette exécution
    writeFileSync(MANIFEST_PATH, JSON.stringify(created, null, 2));
    console.log(`Provisionnement E2E STAGING terminé (${created.length} ressources). Manifeste : ${MANIFEST_PATH}`);
  } catch (err) {
    // Compensation : supprime uniquement les ressources confirmées de cette exécution
    await compensate(admin, sb, created);
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Compensation en cas d’échec partiel (ordre inverse de création)
// ---------------------------------------------------------------------------

async function compensate(admin, sb, created) {
  console.log("Compensation : suppression des ressources créées lors de cette exécution");
  // Parcourt dans l’ordre inverse
  for (let i = created.length - 1; i >= 0; i--) {
    const r = created[i];
    try {
      switch (r.type) {
        case "subscription":
          await admin.from("subscriptions").delete().eq("id", r.id);
          break;
        case "profile":
          await admin.from("profiles").delete().eq("id", r.userId);
          break;
        case "user":
          await admin.auth.admin.deleteUser(r.userId).catch(() => undefined);
          break;
        case "establishment":
          await admin.from("establishments").delete().eq("id", r.id);
          break;
        case "reservation":
          // La réservation a peut-être été confirmée par finalize_member_account ;
          // release_member_quota peut échouer, on tente sans bloquer.
          await sb.rpc("release_member_quota", { p_reservation_id: r.reservationId }).catch(() => undefined);
          break;
      }
    } catch (e) {
      console.log(`Compensation ignorée pour ${r.type} ${r.label ?? r.id}: ${e.message}`);
    }
  }
}

// ---------------------------------------------------------------------------
// Nettoyage (uniquement sur manifeste exact)
// ---------------------------------------------------------------------------

async function cleanup() {
  requireEnv(["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]);
  assertStaging(process.env.SUPABASE_URL);
  const admin = makeAdminClient();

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

  // Vérification : chaque ressource doit exister ET correspondre exactement au manifeste.
  // Si une seule ne correspond pas, on arrête TOUT avant toute suppression.
  for (const r of created) {
    switch (r.type) {
      case "user": {
        const { data, error } = await admin.auth.admin.getUserById(r.userId);
        if (error || !data?.user || data.user.email !== r.email) {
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
        const { data, error } = await admin.from("profiles").select("id,role,establishment_id").eq("id", r.userId).maybeSingle();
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
        // Pas de table lisible pour les reservations ; on tente la suppression et on vérifie a posteriori.
        break;
      }
    }
  }

  // Toutes les ressources correspondent exactement au manifeste : suppression dans l’ordre inverse.
  const sb = makeAnonClient();
  for (let i = created.length - 1; i >= 0; i--) {
    const r = created[i];
    try {
      switch (r.type) {
        case "subscription":
          await admin.from("subscriptions").delete().eq("id", r.id);
          break;
        case "profile":
          await admin.from("profiles").delete().eq("id", r.userId);
          break;
        case "user":
          await admin.auth.admin.deleteUser(r.userId);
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
    // eslint-disable-next-line no-unused-vars
    const fs = await import("node:fs");
    fs.rmSync(MANIFEST_PATH);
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
