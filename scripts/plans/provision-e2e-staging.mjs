#!/usr/bin/env node
/**
 * AUTO DYALI — Provisionnement / déprovisionnement des comptes E2E STAGING.
 * scripts/plans/provision-e2e-staging.mjs
 *
 * Utilisation :
 *   node scripts/plans/provision-e2e-staging.mjs provision [--dry-run]
 *   node scripts/plans/provision-e2e-staging.mjs cleanup
 *
 * Variables d’environnement (jamais écrites dans le code, ni dans les logs) :
 *   SUPABASE_URL              (hostname doit être yocufscgninxiihwiepa.supabase.co)
 *   SUPABASE_ANON_KEY         (clé publishable STAGING)
 *   SUPABASE_SERVICE_ROLE_KEY (clé service_role STAGING — écritures)
 *   E2E_SUPERADMIN_PASSWORD   (mot de passe FINAL Super Admin ; généré si absent)
 *   E2E_STANDARD_PASSWORD     (mot de passe FINAL Manager STANDARD ; généré si absent)
 *   E2E_SILVER_PASSWORD       (mot de passe FINAL Manager SILVER ; généré si absent)
 *   E2E_GOLD_PASSWORD         (mot de passe FINAL Manager GOLD ; généré si absent)
 *   E2E_OTHER_PASSWORD        (mot de passe FINAL Manager « autre » ; généré si absent)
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
 * finalize_member_account (pas d’insertion directe dans auth.users). Chaque
 * Manager est ensuite ACTIVÉ par le flux officiel : changement de mot de passe
 * (auth.admin.updateUserById, qui fait dépasser auth.users.updated_at à
 * temporary_password_issued_at) puis RPC admin_complete_password_change (lève
 * must_change_password). Le mot de passe FINAL de connexion est celui fourni en
 * variable d’environnement (ou généré), capturé dans le fichier credentials.
 *
 * Manifeste : scripts/plans/e2e-manifest.json (UUID, types, relations, statut
 * uniquement — jamais de mots de passe ni tokens). Ignoré par Git.
 *
 * Credentials : scripts/plans/e2e-credentials.local.json (mode 0600, non
 * versionné) — { label: { email, password } } pour les tests Playwright.
 * Supprimé à la fin du cleanup.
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

/** Mot de passe FINAL pour un label donné (variable d'environnement ou généré). */
function finalPassword(label) {
  const envVal = process.env[`E2E_${label.toUpperCase()}_PASSWORD`];
  if (envVal?.trim()) return envVal.trim();
  // Génération respectant les règles Supabase (>= 12 caractères, lettre + chiffre).
  return `${randomBytes(24).toString("base64url")}Aa1!`;
}

/** Mot de passe TEMPORAIRE interne (création Auth) — jamais fourni à l'utilisateur. */
function tempPassword() {
  return `${randomBytes(24).toString("base64url")}Tt1!`;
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

/* ------------------------------------------------------------------ */
/*  Manifeste + credentials (UUID/statut ; jamais de secret en clair  */
/*  dans le manifeste — les mots de passe vont dans le fichier        */
/*  credentials local, mode 0600, supprimé au cleanup).               */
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
  // mode 0600 : lecture/écriture réservée au propriétaire (fichier de secrets local).
  writeFileSync(CREDENTIALS_PATH, JSON.stringify(creds, null, 2), { mode: 0o600 });
}

/* ------------------------------------------------------------------ */
/*  Vérification lecture seule avant toute écriture                   */
/* ------------------------------------------------------------------ */

/**
 * Préflight STAGING 100 % lecture seule :
 *  1. plans + quotas commerciaux exacts (lecture service_role) ;
 *  2. signatures RPC attendues — via le schéma OpenAPI PostgREST, car
 *     `information_schema.routines` et `pg_class` ne sont PAS exposés par
 *     PostgREST (d'où l'ancien échec « Could not find the table … ») ;
 *  3. RLS / permissions : l'ANON ne doit lire AUCUNE ligne des tables sensibles
 *     (on échoue uniquement si l'ANON obtient des données ; un 401/403 ou un
 *     200-vide est conforme).
 */
async function verifyStagingReadOnly(admin) {
  const base = process.env.SUPABASE_URL.replace(/\/+$/, "");
  const anonKey = process.env.SUPABASE_ANON_KEY;
  const svcKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  // 1. Plans et quotas commerciaux exacts (matrice 0105)
  const { data: plans, error: plansError } = await admin
    .from("plans")
    .select("code, max_users, max_employees")
    .order("code");
  if (plansError) throw new Error(`Impossible de lire public.plans : ${plansError.message}`);
  const byCode = {};
  for (const p of plans) byCode[p.code] = p;
  const expected = {
    standard: { max_users: 1, max_employees: 2 },
    silver:   { max_users: 3, max_employees: 4 },
    gold:     { max_users: 5, max_employees: 25 },
  };
  for (const [code, exp] of Object.entries(expected)) {
    const p = byCode[code];
    if (!p) throw new Error(`Plan manquant : ${code}`);
    if (Number(p.max_users) !== exp.max_users || Number(p.max_employees) !== exp.max_employees) {
      throw new Error(
        `Quotas incorrects pour ${code} : ${p.max_users}/${p.max_employees} ` +
        `(attendu ${exp.max_users}/${exp.max_employees})`
      );
    }
  }

  // 2. Signatures RPC attendues (OpenAPI PostgREST — lecture seule)
  const rpcNames = [
    "reserve_member_quota_v2", "finalize_member_account", "release_member_quota",
    "is_saas_admin", "plan_effectif", "my_plan", "my_features",
    "demander_mise_a_niveau", "admin_traiter_demande_niveau", "admin_change_plan",
    "admin_complete_password_change", "get_my_profile", "get_my_security_state",
  ];
  let spec;
  try {
    const specRes = await fetch(`${base}/rest/v1/`, {
      headers: { apikey: svcKey, Authorization: `Bearer ${svcKey}`, Accept: "application/openapi+json" },
    });
    if (!specRes.ok) throw new Error(`HTTP ${specRes.status}`);
    spec = await specRes.json();
  } catch (e) {
    throw new Error(`Schéma OpenAPI PostgREST illisible : ${e.message}`);
  }
  const paths = spec?.paths ?? {};
  for (const name of rpcNames) {
    if (!paths[`/rpc/${name}`]) throw new Error(`RPC manquante : ${name}`);
  }

  // 3. RLS / permissions : l'ANON ne doit lire aucune ligne sensible.
  //    `plans` est volontairement public en lecture (plans_public_read) → hors contrôle.
  const anonTables = [
    "establishments", "profiles", "employees", "subscriptions",
    "plan_upgrade_requests", "quota_reservations",
  ];
  for (const t of anonTables) {
    const res = await fetch(`${base}/rest/v1/${t}?select=*&limit=1`, {
      headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` },
    });
    if (res.ok) {
      const body = await res.json().catch(() => null);
      if (Array.isArray(body) && body.length > 0) {
        throw new Error(`RLS/permissions : l'ANON peut lire « ${t} » (fuite de données détectée).`);
      }
    }
    // HTTP 401/403 (fonction RLS refusée à l'ANON) ou 200-vide : conforme.
  }

  console.log("[PRÉFLIGHT] Base STAGING vérifiée : plans/quotas, RPC (OpenAPI), RLS anon conformes.");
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
/*  Activation officielle d'un compte Manager                         */
/* ------------------------------------------------------------------ */

/**
 * Lève `must_change_password` par le flux officiel :
 *  1. auth.admin.updateUserById(userId, { password }) — fait dépasser
 *     auth.users.updated_at à profiles.temporary_password_issued_at ;
 *  2. RPC admin_complete_password_change (vérifie cette preuve côté serveur).
 * Le compte est ensuite connectable avec `password` (mot de passe FINAL).
 */
async function activerCompte(userId, email, password) {
  const { error: updError } = await makeAdminClient()
    .auth.admin.updateUserById(userId, { password });
  if (updError) throw new Error(`Changement de mot de passe ${email} impossible : ${updError.message}`);

  // updated_at (service Auth) et temporary_password_issued_at (Postgres) peuvent
  // être légèrement décalés : on réessaie jusqu'à ce que la RPC accepte la preuve.
  let lastError = null;
  for (let tentative = 0; tentative < 5; tentative++) {
    const sb = makeAnonClient();
    const { error: signInError } = await sb.auth.signInWithPassword({ email, password });
    if (signInError) { lastError = signInError; continue; }
    const { data, error } = await sb.rpc("admin_complete_password_change");
    await sb.auth.signOut().catch(() => undefined);
    if (!error && data?.ok) return;
    lastError = error ?? new Error("admin_complete_password_change a renvoyé ok=false");
    await new Promise((r) => setTimeout(r, 700));
  }
  throw new Error(`Activation du compte ${email} impossible : ${lastError?.message ?? "erreur inconnue"}`);
}

/* ------------------------------------------------------------------ */
/*  Compensation en cas d'échec partiel                               */
/* ------------------------------------------------------------------ */

async function compensate(admin, created) {
  console.log("Compensation : suppression des ressources créées lors de cette exécution");
  // Best-effort : chaque échec est journalisé (supabase-js renvoie .error au lieu
  // de lever — sans vérification explicite, un échec serait invisible).
  for (let i = created.length - 1; i >= 0; i--) {
    const r = created[i];
    const label = `${r.type} ${r.label ?? r.id}`;
    try {
      let error = null;
      switch (r.type) {
        case "subscription":
          ({ error } = await admin.from("subscriptions").delete().eq("id", r.id));
          break;
        case "profile":
          ({ error } = await admin.from("profiles").delete().eq("id", r.id));
          break;
        case "user":
          ({ error } = await admin.auth.admin.deleteUser(r.id));
          break;
        case "establishment":
          ({ error } = await admin.from("establishments").delete().eq("id", r.id));
          break;
        case "reservation":
          // Les réservations sont libérées par la cascade lors de la suppression
          // de l'établissement (quota_reservations.establishment_id ON DELETE CASCADE).
          break;
      }
      if (error) console.log(`Compensation ignorée pour ${label}: ${error.message}`);
    } catch (e) {
      console.log(`Compensation ignorée pour ${label}: ${e.message}`);
    }
  }
}

/* ------------------------------------------------------------------ */
/*  Provisionnement                                                   */
/* ------------------------------------------------------------------ */

async function provision({ dryRun = false } = {}) {
  requireSupabase();
  const admin = makeAdminClient();

  // Vérification lecture seule avant toute écriture
  await verifyStagingReadOnly(admin);

  // Détection de conflits avant écriture
  await detectConflicts(admin);

  if (dryRun) {
    console.log("[DRY-RUN] Aucune écriture ne sera effectuée");
    console.log("[DRY-RUN] Hostname STAGING vérifié :", new URL(process.env.SUPABASE_URL).hostname);
    console.log("[DRY-RUN] Connexion lecture seule : OK");
    console.log("[DRY-RUN] Plans et quotas : conformes");
    console.log("[DRY-RUN] Signatures RPC : présentes (OpenAPI)");
    console.log("[DRY-RUN] RLS anon : aucune fuite sur tables sensibles");
    console.log("[DRY-RUN] Conflits fixtures : aucun");
    console.log("[DRY-RUN] Opérations qui seraient effectuées :");
    console.log("  - 1 compte Auth Super Admin (rôle saas_admin)");
    console.log("  - 4 établissements (standard, silver, gold, autre)");
    console.log("  - 5 profils (1 superadmin, 4 managers)");
    console.log("  - 4 réservations de quota (reserve_member_quota_v2)");
    console.log("  - 4 comptes Auth managers + activation officielle");
    console.log("  - 4 abonnements (subscriptions)");
    console.log("Dry-run terminé (aucune écriture)");
    return;
  }

  const created = []; // { type, id?, label?, role?, establishmentId?, planCode?, reservationId?, status }
  const credentials = {}; // { label: { email, password } } — jamais journalisé

  try {
    // Manifeste initial (vide) avant la première opération d'écriture
    writeManifest([]);

    // 1. Compte Auth Super Admin
    const saEmail = managerEmail("superadmin");
    const saPassword = finalPassword("superadmin");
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
    credentials.superadmin = { email: saEmail, password: saPassword };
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
    const saClient = makeAnonClient();
    const signIn = await saClient.auth.signInWithPassword({ email: saEmail, password: saPassword });
    if (signIn.error || !signIn.data?.session) {
      throw new Error("Connexion Super Admin impossible");
    }
    const { data: saCheck, error: saCheckError } = await saClient.rpc("is_saas_admin");
    await saClient.auth.signOut().catch(() => undefined);
    if (saCheckError || saCheck !== true) {
      throw new Error("Le Super Admin ne dispose pas des permissions is_saas_admin()");
    }
    console.log("[4/6] Permissions SaaS Admin vérifiées");

    // 5. Managers : réserve quota → crée Auth → finalise profil → active (flux officiel)
    for (const label of MANAGER_LABELS) {
      const est = ESTABLISHMENTS[label];
      const estId = est.id;
      const email = managerEmail(label);
      const password = finalPassword(label); // mot de passe FINAL de connexion
      const temp = tempPassword();           // mot de passe temporaire interne

      // 5a. Réserve une place de quota (acteur Super Admin)
      const saRpc = makeAnonClient();
      await saRpc.auth.signInWithPassword({ email: saEmail, password: saPassword });
      const { data: reserveData, error: reserveError } = await saRpc.rpc("reserve_member_quota_v2", {
        p_full_name: label,
        p_login_id: email,
        p_role: "manager",
        p_fonction: "manager",
        p_phone: null,
        p_establishment_id: estId,
      });
      await saRpc.auth.signOut().catch(() => undefined);
      if (reserveError || !reserveData?.ok) {
        throw new Error(`Réservation quota ${label} impossible : ${reserveError?.message ?? reserveData?.error}`);
      }
      const reservationId = reserveData.reservation_id;
      if (!reservationId) throw new Error(`Réservation quota ${label} sans identifiant`);
      created.push({ type: "reservation", label, reservationId, establishmentId: estId, status: "reserved" });
      writeManifest(created);

      // 5b. Crée le compte Auth du manager (mot de passe temporaire)
      const { data: userData, error: userError } = await admin.auth.admin.createUser({
        email,
        password: temp,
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
      const saFinal = makeAnonClient();
      await saFinal.auth.signInWithPassword({ email: saEmail, password: saPassword });
      const { data: finalizeData, error: finalizeError } = await saFinal.rpc("finalize_member_account", {
        p_reservation_id: reservationId,
        p_user_id: newUserId,
        p_full_name: label,
        p_phone: null,
      });
      await saFinal.auth.signOut().catch(() => undefined);
      if (finalizeError || !finalizeData?.ok) {
        throw new Error(`Finalisation ${label} impossible : ${finalizeError?.message ?? finalizeData?.error}`);
      }
      const resIdx = created.findIndex((r) => r.type === "reservation" && r.label === label);
      if (resIdx >= 0) created[resIdx].status = "confirmed";
      created.push({ type: "profile", id: newUserId, label, role: "manager", establishmentId: estId, status: "confirmed" });
      writeManifest(created);

      // 5d. Active le compte (changement de mot de passe officiel + levée du drapeau)
      await activerCompte(newUserId, email, password);
      credentials[label] = { email, password };
      console.log(`[5/6] Manager ${label} créé et activé`);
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

    // Écriture des credentials (emails + mots de passe FINAL) — fichier local 0600
    writeCredentials(credentials);
    console.log(`[6/6] Abonnements insérés`);
    console.log(`Provisionnement E2E STAGING terminé (${created.length} ressources).`);
    console.log(`Manifeste : ${MANIFEST_PATH}`);
    console.log(`Credentials (local, non versionné) : ${CREDENTIALS_PATH}`);
  } catch (err) {
    // Compensation : supprime uniquement les ressources confirmées de cette exécution
    await compensate(admin, created);
    throw err;
  }
}

/* ------------------------------------------------------------------ */
/*  Nettoyage (uniquement sur manifeste exact)                        */
/* ------------------------------------------------------------------ */

async function cleanup() {
  requireSupabase();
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

  // Vérification stricte d'IDENTITÉ : chaque ressource doit exister et correspondre
  // au manifeste (id +slug pour établissements, id +établissement pour abonnements).
  // Le plan/forfait peut avoir changé pendant les tests (acceptation d'une demande de
  // mise à niveau) : on ne le compare donc pas, sinon le nettoyage serait bloqué à tort.
  // Toute non-conformité d'identité arrête le nettoyage avant la première suppression.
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
        const { data, error } = await admin.from("establishments").select("id,slug").eq("id", r.id).maybeSingle();
        if (error || !data || data.slug !== r.slug) {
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
        const { data, error } = await admin.from("subscriptions").select("id,establishment_id").eq("id", r.id).maybeSingle();
        if (error || !data || data.establishment_id !== r.establishmentId) {
          throw new Error(`Ressource non conforme au manifeste (subscription ${r.id}): ${error?.message ?? "introuvable"}`);
        }
        break;
      }
      case "reservation":
        // Pas de vérification directe : les réservations sont supprimées par cascade
        // lors de la suppression de l'établissement (quota_reservations ON DELETE CASCADE).
        break;
    }
  }

  // 0. Purge PRÉALABLE des demandes de mise à niveau créées par les tests E2E.
  //    plan_upgrade_requests.requested_by / decidee_par référencent profiles(id)
  //    SANS ON DELETE CASCADE : tant qu'elles existent, la suppression des profils
  //    (puis des users auth, par cascade) échoue — exactement le résidu observé
  //    après un cycle test complet. Purge ciblée sur les établissements du manifeste.
  const e2eEstabIds = created.filter((r) => r.type === "establishment").map((r) => r.id);
  if (e2eEstabIds.length > 0) {
    const { error: purgeErr } = await admin
      .from("plan_upgrade_requests")
      .delete()
      .in("establishment_id", e2eEstabIds);
    if (purgeErr) throw new Error(`Purge plan_upgrade_requests impossible : ${purgeErr.message}`);
  }

  // Suppression dans l'ordre inverse (abonnements → profils → users → établissements).
  // service_role a BYPASSRLS : les suppressions contournent RLS et propagent les cascades.
  // IMPORTANT : supabase-js ne LÈVE PAS les erreurs API/PostgREST, il les renvoie via
  // .error — chaque appel doit être vérifié explicitement, sinon un échec de suppression
  // serait silencieusement ignoré (résidus invisibles).
  const supprimer = async (promise, label) => {
    const { error } = await promise;
    if (error) throw new Error(`Échec suppression ${label}: ${error.message}`);
  };
  for (let i = created.length - 1; i >= 0; i--) {
    const r = created[i];
    const label = `${r.type} ${r.label ?? r.id}`;
    switch (r.type) {
      case "subscription":
        await supprimer(admin.from("subscriptions").delete().eq("id", r.id), label);
        break;
      case "profile":
        await supprimer(admin.from("profiles").delete().eq("id", r.id), label);
        break;
      case "user":
        await supprimer(admin.auth.admin.deleteUser(r.id), label);
        break;
      case "establishment":
        await supprimer(admin.from("establishments").delete().eq("id", r.id), label);
        break;
      case "reservation":
        // Libéré par cascade (établissement) — aucune action nécessaire.
        break;
    }
  }

  // Vérification de résidus : plus AUCUNE ressource E2E ne doit subsister.
  const residus = await Promise.all([
    admin.from("profiles").select("*", { count: "exact", head: true }).like("login_id", "e2e-%"),
    admin.from("establishments").select("*", { count: "exact", head: true }).like("slug", "e2e-%"),
    admin.from("plan_upgrade_requests").select("*", { count: "exact", head: true }).in("establishment_id", e2eEstabIds),
  ]);
  for (const [i, r] of residus.entries()) {
    if (r.error) throw new Error(`Vérification résidus impossible (requête ${i}): ${r.error.message}`);
  }
  const [resProfils, resEtab, resDemandes] = residus;
  if ((resProfils.count ?? 0) > 0 || (resEtab.count ?? 0) > 0 || (resDemandes.count ?? 0) > 0) {
    throw new Error(
      `Résidus E2E détectés après nettoyage : profils=${resProfils.count}, ` +
      `établissements=${resEtab.count}, demandes=${resDemandes.count}`
    );
  }
  for (const r of created.filter((x) => x.type === "user")) {
    const { data, error } = await admin.auth.admin.getUserById(r.id);
    if (!error && data?.user) {
      throw new Error(`Résidu : user auth ${r.label ?? r.id} toujours présent après nettoyage`);
    }
  }

  // Supprime le manifeste et les credentials après nettoyage réussi
  try { rmSync(MANIFEST_PATH); } catch {}
  try { rmSync(CREDENTIALS_PATH); } catch {}

  console.log(`Déprovisionnement E2E STAGING terminé (${created.length} ressources, 0 résidu vérifié).`);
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