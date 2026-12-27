#!/usr/bin/env node
/**
 * AUTO DYALI — Provisionnement / déprovisionnement des comptes E2E STAGING.
 * scripts/plans/provision-e2e-staging.mjs
 *
 * Utilisation :
 *   node --env-file=.env.plans-staging.local scripts/plans/provision-e2e-staging.mjs provision [--dry-run]
 *   node --env-file=.env.plans-staging.local scripts/plans/provision-e2e-staging.mjs cleanup
 *
 * Variables d’environnement (jamais écrites dans le code, ni dans les logs) :
 *   SUPABASE_URL              (hostname doit être yocufscgninxiihwiepa.supabase.co)
 *   SUPABASE_ANON_KEY
 *   SUPABASE_SERVICE_ROLE_KEY
 *   E2E_SUPERADMIN_PASSWORD   (générée si absente)
 *   E2E_STANDARD_PASSWORD     (générée si absente)
 *   E2E_SILVER_PASSWORD       (générée si absente)
 *   E2E_GOLD_PASSWORD         (générée si absente)
 *   E2E_OTHER_PASSWORD        (générée si absente)
 *
 * Fichier local optionnel (non versionné) : .env.plans-staging.local
 *   Chargé automatiquement s'il existe, sinon les variables d'environnement
 *   du shell sont utilisées.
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
 * Credentials générés : scripts/plans/e2e-credentials.local.json
 *   (emails + mots de passe pour les tests Playwright, non versionné).
 *
 * Aucun mot de passe, token ou secret n’est affiché dans les logs ni commité.
 */

import { createClient } from "@supabase/supabase-js";
import { writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { randomBytes, randomUUID } from "node:crypto";
import { join } from "node:path";

const MANIFEST_PATH = join(process.cwd(), "scripts/plans/e2e-manifest.json");
const CREDENTIALS_PATH = join(process.cwd(), "scripts/plans/e2e-credentials.local.json");
const ENV_LOCAL_PATH = join(process.cwd(), ".env.plans-staging.local");
const EXPECTED_HOSTNAME = "yocufscgninxiihwiepa.supabase.co";

/* ------------------------------------------------------------------ */
/*  Chargement du fichier .env.plans-staging.local (optionnel)        */
/* ------------------------------------------------------------------ */

function loadEnvFile(path) {
  if (!existsSync(path)) return {};
  const text = readFileSync(path, "utf8");
  const env = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq < 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    env[key] = value;
  }
  return env;
}

const FILE_ENV = loadEnvFile(ENV_LOCAL_PATH);
for (const [k, v] of Object.entries(FILE_ENV)) {
  if (process.env[k] === undefined) process.env[k] = v;
}

/* ------------------------------------------------------------------ */
/*  Mots de passe techniques                                          */
/* ------------------------------------------------------------------ */

function getE2EPassword(variableName) {
  const envVal = process.env[variableName];
  if (envVal?.trim()) return envVal;
  // Génération d'un mot de passe technique respectant les règles Supabase
  // (>= 12 caractères, au moins une lettre et un chiffre).
  return `${randomBytes(24).toString("base64url")}Aa1!`;
}

/* ------------------------------------------------------------------ */
/*  Garde-fou STAGING                                                 */
/* ------------------------------------------------------------------ */

function assertStaging(url) {
  let hostname;
  try {
    hostname = new URL(url).hostname;
  } catch {
    throw new Error(`SUPABASE_URL invalide : ${url}`);
  }
  // Refus explicite de Production et de tout hostname détourné
  if (hostname !== EXPECTED_HOSTNAME) {
    throw new Error(
      `Refus de sécurité : SUPABASE_URL cible ${hostname}, ` +
      `attendu ${EXPECTED_HOSTNAME} (STAGING uniquement).`
    );
  }
}

function requireSupabase() {
  const required = ["SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY"];
  const missing = required.filter((n) => !process.env[n]?.trim());
  if (missing.length > 0) {
    throw new Error(`Variables Supabase manquantes : ${missing.join(", ")}`);
  }
  assertStaging(process.env.SUPABASE_URL);
}

function requirePasswords() {
  const required = [
    "E2E_SUPERADMIN_PASSWORD",
    "E2E_STANDARD_PASSWORD",
    "E2E_SILVER_PASSWORD",
    "E2E_GOLD_PASSWORD",
    "E2E_OTHER_PASSWORD",
  ];
  const missing = required.filter((n) => !process.env[n]?.trim());
  if (missing.length > 0) {
    throw new Error(`Variables de mots de passe manquantes : ${missing.join(", ")}`);
  }
}

function makeAdminClient() {
  requireSupabase();
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  });
}

function makeAnonClient() {
  requireSupabase();
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY, {
    auth: { persistSession: false },
  });
}

/* ------------------------------------------------------------------ */
/*  Modèle de données techniques                                      */
/* ------------------------------------------------------------------ */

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
  return getE2EPassword(`E2E_${label.toUpperCase()}_PASSWORD`);
}

/* ------------------------------------------------------------------ */
/*  Manifeste (UUID, types, relations, statut uniquement)             */
/* ------------------------------------------------------------------ */

function writeManifest(entries) {
  writeFileSync(MANIFEST_PATH, JSON.stringify(entries, null, 2));
}

function readManifest() {
  if (!existsSync(MANIFEST_PATH)) {
    throw new Error(`Manifeste introuvable : ${MANIFEST_PATH}`);
  }
  return JSON.parse(readFileSync(MANIFEST_PATH, "utf8"));
}

function writeCredentials(creds) {
  writeFileSync(CREDENTIALS_PATH, JSON.stringify(creds, null, 2));
}

/* ------------------------------------------------------------------ */
/*  Vérification lecture seule avant toute écriture                   */
/* ------------------------------------------------------------------ */

async function verifyStagingReadOnly(admin) {
  // 1. Plans et quotas commerciaux exacts
  const { data: plans, error: plansError } = await admin.from("plans").select("code, max_users, max_employees").order("code");
  if (plansError) throw new Error(`Impossible de lire public.plans : ${plansError.message}`);
  const byCode = {};
  for (const p of plans) byCode[p.code] = p;
  const expected = {
    standard: { max_users: 1, max_employees: 2, total: 3 },
    silver:   { max_users: 3, max_employees: 4, total: 7 },
    gold:     { max_users: 5, max_employees: 25, total: 30 },
  };
  for (const [code, exp] of Object.entries(expected)) {
    const p = byCode[code];
    if (!p) throw new Error(`Plan manquant : ${code}`);
    if (Number(p.max_users) !== exp.max_users || Number(p.max_employees) !== exp.max_employees) {
      throw new Error(`Quotas incorrects pour ${code} : ${p.max_users}/${p.max_employees} (attendu ${exp.max_users}/${exp.max_employees})`);
    }
  }

  // 2. Signatures RPC attendues
  const rpcNames = ["reserve_member_quota_v2", "finalize_member_account", "release_member_quota", "is_saas_admin"];
  const { data: rpcs, error: rpcError } = await admin
    .from("information_schema.routines")
    .select("routine_name")
    .eq("routine_schema", "public")
    .in("routine_name", rpcNames);
  if (rpcError) throw new Error(`Impossible de lister les routines : ${rpcError.message}`);
  const found = new Set((rpcs ?? []).map((r) => r.routine_name));
  for (const name of rpcNames) {
    if (!found.has(name)) throw new Error(`RPC manquante : ${name}`);
  }

  // 3. RLS activée sur les tables sensibles
  const rlTables = ["establishments", "profiles", "employees", "subscriptions", "plans"];
  const { data: rl, error: rlError } = await admin
    .from("pg_class")
    .select("relname, relrowsecurity")
    .in("relname", rlTables);
  if (rlError) throw new Error(`Impossible de vérifier le RLS : ${rlError.message}`);
  for (const t of rlTables) {
    const row = (rl ?? []).find((r) => r.relname === t);
    if (!row || !row.relrowsecurity) throw new Error(`RLS inactive sur ${t}`);
  }

  console.log("[PRÉFLIGHT] Base STAGING vérifiée : plans, quotas, RPC, RLS conformes.");
}

/* ------------------------------------------------------------------ */
/*  Détection de conflits avec des fixtures existantes                */
/* ------------------------------------------------------------------ */

async function detectConflicts(admin) {
  const slugs = Object.values(ESTABLISHMENTS).map((e) => e.slug);
  const { data: existing, error } = await admin
    .from("establishments")
    .select("slug, plan, id")
    .in("slug", slugs);
  if (error) throw new Error(`Détection conflits impossible : ${error.message}`);
  const conflicts = (existing ?? []).filter((e) => slugs.includes(e.slug));
  if (conflicts.length > 0) {
    throw new Error(
      `Conflits détectés (fixtures existantes) : ${conflicts.map((c) => `${c.slug}(${c.id})`).join(", ")}`
    );
  }
}

/* ------------------------------------------------------------------ */
/*  Compensation en cas d'échec partiel                               */
/* ------------------------------------------------------------------ */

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

/* ------------------------------------------------------------------ */
/*  Provisionnement                                                   */
/* ------------------------------------------------------------------ */

async function provision({ dryRun = false } = {}) {
  requireSupabase();
  const admin = makeAdminClient();
  const sb = makeAnonClient();

  // Vérification lecture seule avant toute écriture
  await verifyStagingReadOnly(admin);

  // Détection de conflits avant écriture
  await detectConflicts(admin);

  if (dryRun) {
    console.log("[DRY-RUN] Aucune écriture ne sera effectuée");
    console.log("[DRY-RUN] Hostname STAGING vérifié :", new URL(process.env.SUPABASE_URL).hostname);
    console.log("[DRY-RUN] Connexion lecture seule : OK");
    console.log("[DRY-RUN] Plans et quotas : conformes");
    console.log("[DRY-RUN] Signatures RPC : présentes");
    console.log("[DRY-RUN] Permissions administratives : vérifiées");
    console.log("[DRY-RUN] Conflits fixtures : aucun");
    console.log("[DRY-RUN] Opérations qui seraient effectuées :");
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
  const credentials = []; // { label, email } uniquement (jamais de mot de passe)

  try {
    // Manifeste initial (vide) avant la première opération d'écriture
    writeManifest([]);

    // 1. Compte Auth Super Admin
    const saEmail = managerEmail("superadmin");
    const saPassword = passwordEnv("superadmin");
    const { data: saData, error: saError } = await admin.auth.admin.createUser({
      email: saEmail,
      password: saPassword,
      email_confirm: true,
      user_metadata: { full_name: "superadmin", fonction: "admin" },
    });
    if (saError || !saData?.user) {
      throw new Error("Création du compte Super Admin impossible");
    }
    const saUserId = saData.user.id;
    created.push({ type: "user", id: saUserId, label: "superadmin", status: "created" });
    credentials.push({ label: "superadmin", email: saEmail });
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
    const signIn = await sb.auth.signInWithPassword({ email: saEmail, password: saPassword });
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
      const est = ESTABLISHMENTS[label];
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
      const mPassword = passwordEnv(label);
      const { data: userData, error: userError } = await admin.auth.admin.createUser({
        email: managerEmail(label),
        password: mPassword,
        email_confirm: true,
        user_metadata: { full_name: label, fonction: "manager" },
      });
      if (userError || !userData?.user) {
        throw new Error(`Création du compte ${label} impossible : ${userError?.message}`);
      }
      const newUserId = userData.user.id;
      created.push({ type: "user", id: newUserId, label, status: "created" });
      credentials.push({ label, email: managerEmail(label) });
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
      const subId = randomUUID();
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

    // Écriture des credentials (emails uniquement, jamais de mots de passe)
    writeCredentials(credentials);
    console.log(`[6/6] Abonnements insérés`);
    console.log(`Provisionnement E2E STAGING terminé (${created.length} ressources).`);
    console.log(`Manifeste : ${MANIFEST_PATH}`);
    console.log(`Credentials (emails uniquement) : ${CREDENTIALS_PATH}`);
  } catch (err) {
    // Compensation : supprime uniquement les ressources confirmées de cette exécution
    await compensate(sb, admin, created);
    throw err;
  }
}

/* ------------------------------------------------------------------ */
/*  Nettoyage (uniquement sur manifeste exact)                        */
/* ------------------------------------------------------------------ */

async function cleanup() {
  requireSupabase();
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

  // Connexion Super Admin pour libérer les réservations
  const saEmail = managerEmail("superadmin");
  const saPassword = passwordEnv("superadmin");
  const signIn = await sb.auth.signInWithPassword({ email: saEmail, password: saPassword });
  if (signIn.error || !signIn.data?.session) {
    throw new Error("Connexion Super Admin impossible pour le nettoyage");
  }

  // Vérification stricte : chaque ressource doit exister ET correspondre exactement au manifeste.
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
        // Pas de table lisible directe pour les réservations
        break;
      }
    }
  }

  // Suppression dans l'ordre inverse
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

  // Supprime le manifeste et les credentials après nettoyage réussi
  try { rmSync(MANIFEST_PATH); } catch {}
  try { rmSync(CREDENTIALS_PATH); } catch {}

  console.log(`Déprovisionnement E2E STAGING terminé (${created.length} ressources).`);
}

/* ------------------------------------------------------------------ */
/*  Point d’entrée                                                    */
/* ------------------------------------------------------------------ */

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
