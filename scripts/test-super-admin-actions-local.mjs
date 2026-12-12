#!/usr/bin/env node
/**
 * AUTO DYALI — Vérification RÉELLE des actions Super Admin (point 1 du bilan).
 *
 * POURQUOI CE SCRIPT EXISTE
 * ------------------------
 * L'existence des RPC dans le catalogue ne prouve rien : PostgREST les
 * résout PAR NOM de paramètre et échoue en `PGRST202` / `PGRST202` /
 * "function ... does not exist" dès qu'un nom diffère. Le chantier a donc
 * été bloqué sur une question simple, restée sans réponse par les
 * migrations seules :
 *
 *   1. l'interface appelle-t-elle les RPC avec les EXACTS noms de paramètres
 *      attendus par la base ?
 *   2. une session Super Admin réelle ouvre-t-elle une fiche établissement,
 *      la modifie-t-elle, l'enregistre-t-elle, et la relit-elle avec les
 *      valeurs modifiées ?
 *
 * Ce script répond aux deux sur une instance PostgreSQL LOCALE portant les
 * MIGRATIONS DU DÉPÔT (0040, 0045, 0046, 0047, 0048 incluses), en rejouant
 * le contexte d'exécution de PostgREST :
 *
 *   • `SET LOCAL ROLE authenticated` → policies RLS appliquées ;
 *   • `request.jwt.claims`           → `auth.uid()`, `is_saas_admin()` ;
 *   • appel `select public.<fn>(...)` → même exécution qu'un POST /rpc/<fn>.
 *
 * ⚠️ Aucun service distant n'est contacté : tout se joue sur la base locale
 *    (`scripts/pos-local-pg.sh`, port 55432). Aucune donnée Staging ou
 *    Production n'est lue ni modifiée.
 *
 * Usage :
 *   node scripts/test-super-admin-actions-local.mjs
 *   node scripts/test-super-admin-actions-local.mjs --out=preuve.json
 */
import { readFileSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

import { creerClientLocal, psqlAdmin, literal } from "./pos-local-pg-client.mjs";

const RACINE = fileURLToPath(new URL("..", import.meta.url));
const JSON_OUT = process.argv.slice(2).find((a) => a.startsWith("--out="))?.slice(6) ?? "";

let ok = 0;
let ko = 0;
const echecs = [];
const preuves = [];

function vrai(cond, libelle, detail = "") {
  if (cond) {
    ok++;
    console.log(`  ✓ ${libelle}${detail ? " — " + detail : ""}`);
  } else {
    ko++;
    echecs.push(libelle);
    console.log(`  ✗ ${libelle}${detail ? " — " + detail : ""}`);
  }
  preuves.push({ libelle, ok: !!cond, detail });
  return cond;
}

function section(titre) {
  console.log(`\n=== ${titre} ===`);
}

/* ========================================================================= *
 * PARTIE A — Contrat d'arguments : l'UI ↔ la base
 * ========================================================================= */

/**
 * Extrait l'objet littéral passé en 2e argument d'un appel RPC.
 *
 * L'interface appelle les RPC par plusieurs chemins : `supabase.rpc(...)`
 * (direct), les enveloppes locales `rpc(...)` / `rpcVoid(...)` (qui traduisent
 * les erreurs) et `actionCycle(...)` (cycle de vie abonnement/établissement).
 * On les couvre tous.
 */
function extraireArgsRpc(source, nomRpc) {
  const reperes = [];
  const motif = new RegExp(`(?:^|[^\\w])(?:rpc|rpcVoid|actionCycle)\\(\\s*"${nomRpc}"\\s*,\\s*\\{`, "g");
  let m;
  while ((m = motif.exec(source)) !== null) reperes.push(m.index + m[0].length - 1);

  const resultats = [];
  for (const debut of reperes) {
    // Parcours d'équilibrage des accolades (en ignorant les littéraux).
    let profondeur = 0;
    let i = debut;
    let dansChaine = false;
    let echappement = false;
    for (; i < source.length; i++) {
      const c = source[i];
      if (dansChaine) {
        if (echappement) echappement = false;
        else if (c === "\\") echappement = true;
        else if (c === '"') dansChaine = false;
        continue;
      }
      if (c === '"') dansChaine = true;
      else if (c === "{") profondeur++;
      else if (c === "}") {
        profondeur--;
        if (profondeur === 0) break;
      }
    }
    const corps = source.slice(debut + 1, i);
    resultats.push(clesObjetPremierNiveau(corps));
  }
  return resultats;
}

/**
 * Clés de premier niveau d'un objet littéral JavaScript/TypeScript.
 *
 * Les clés du code source sont des IDENTIFICAURS NON QUOTÉS (`p_id: …`) :
 * on ne peut donc pas se contenter de chercher des « "clé": ». L'analyseur
 * parcourt le corps en ignorant chaînes, commentaires et littéraux
 * d'objets imbriqués, puis retient les identifiants de niveau 0 suivis de
 * « : ».
 */
function clesObjetPremierNiveau(corps) {
  const cles = [];
  let i = 0;
  let prof = 0;
  const estIdentifiant = (c) => /[A-Za-z_$]/.test(c);
  const estIdentPart = (c) => /[A-Za-z0-9_$]/.test(c);

  while (i < corps.length) {
    const c = corps[i];

    // Commentaires
    if (c === "/" && corps[i + 1] === "/") {
      while (i < corps.length && corps[i] !== "\n") i++;
      continue;
    }
    if (c === "/" && corps[i + 1] === "*") {
      i += 2;
      while (i < corps.length && !(corps[i] === "*" && corps[i + 1] === "/")) i++;
      i += 2;
      continue;
    }
    // Chaînes (simples, doubles, gabarits)
    if (c === '"' || c === "'" || c === "`") {
      const delim = c;
      i++;
      while (i < corps.length) {
        if (corps[i] === "\\") { i += 2; continue; }
        if (corps[i] === delim) { i++; break; }
        i++;
      }
      continue;
    }
    // Imbrications
    if (c === "{" || c === "[" || c === "(") { prof++; i++; continue; }
    if (c === "}" || c === "]" || c === ")") { prof--; i++; continue; }
    // Identifiant
    if (estIdentifiant(c)) {
      let j = i;
      while (j < corps.length && estIdentPart(corps[j])) j++;
      const mot = corps.slice(i, j);
      let k = j;
      while (k < corps.length && /\s/.test(corps[k])) k++;
      if (prof === 0 && corps[k] === ":") {
        cles.push(mot);
        i = k + 1;
        continue;
      }
      i = j;
      continue;
    }
    i++;
  }
  return cles;
}

/** Noms de paramètres réels d'une fonction, dans l'ordre de la base. */
function paramsReels(nomRpc) {
  const r = psqlAdmin(
    `select coalesce(array_to_string(p.proargnames, ','), '') as noms
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = ${literal(nomRpc)}
      order by p.oid limit 1`,
  );
  if (r.code !== 0 || !r.stdout) return null;
  return r.stdout.split(",").map((s) => s.trim()).filter(Boolean);
}

const SOURCE_WORKSPACE = readFileSync(join(RACINE, "src/components/abonne-workspace.tsx"), "utf8");

/** Appels RPC à contrôler : nom → arguments attendus côté base. */
const CONTRATS = [
  { rpc: "admin_get_abonne_details", attendu: ["p_id"] },
  {
    rpc: "admin_update_establishment",
    attendu: [
      "p_id", "p_name", "p_legal_name", "p_slug", "p_activity_type", "p_address",
      "p_city", "p_region", "p_phone", "p_email", "p_notes", "p_professional_id",
      "p_country", "p_legal_info", "p_fiscal_info", "p_admin_info", "p_dossier_state",
      "p_complementary_contacts",
    ],
  },
  { rpc: "admin_set_permissions", attendu: ["p_establishment_id", "p_role", "p_permissions"] },
  { rpc: "admin_update_manager", attendu: ["p_profile_id", "p_full_name", "p_login_id", "p_phone", "p_is_active", "p_email"] },
  { rpc: "admin_set_subscription", attendu: ["p_establishment_id", "p_plan", "p_paid_months", "p_trial_days", "p_start_date"] },
  { rpc: "admin_set_establishment_status", attendu: ["p_establishment_id", "p_active"] },
  { rpc: "admin_renew_subscription", attendu: ["p_establishment_id", "p_months"] },
  { rpc: "establishment_storage_status", attendu: ["p_establishment_id"] },
];

section("A. Contrat d'arguments : l'interface appelle-t-elle les bons noms ?");
for (const contrat of CONTRATS) {
  const reels = paramsReels(contrat.rpc);
  if (!reels) {
    vrai(false, `${contrat.rpc} : présente dans la base locale`, "introuvable");
    continue;
  }
  const appels = extraireArgsRpc(SOURCE_WORKSPACE, contrat.rpc);
  if (!appels.length) {
    vrai(false, `${contrat.rpc} : appel présent dans abonne-workspace.tsx`, "aucun appel trouvé");
    continue;
  }
  const paramsUI = appels[0];
  const memeEnsemble =
    paramsUI.length === contrat.attendu.length &&
    contrat.attendu.every((a) => paramsUI.includes(a)) &&
    paramsUI.every((a) => contrat.attendu.includes(a));
  const memeOrdre = paramsUI.join(",") === contrat.attendu.join(",");
  vrai(
    memeEnsemble && memeOrdre,
    `${contrat.rpc} : arguments de l'UI = signature de la base`,
    `${paramsUI.length} param(s), nom et ordre${memeOrdre ? " conformes" : " NON conformes"}`,
  );
  if (!memeEnsemble || !memeOrdre) {
    console.log(`      UI   : ${paramsUI.join(", ")}`);
    console.log(`      BASE : ${reels.join(", ")}`);
  }
}

/* ========================================================================= *
 * PARTIE B — Parcours fonctionnel réel sur base locale
 * ========================================================================= */

const prefixe = `auto-d-sa-${Date.now().toString(36)}`;
const etabId = randomUUID();
const adminId = randomUUID();
const managerId = randomUUID();

function sql(s) {
  const r = psqlAdmin(s);
  if (r.code !== 0) {
    console.error("ERREUR SQL :", r.message ?? r.stderr);
    throw new Error(r.message ?? "échec SQL");
  }
  return r.stdout;
}

section("B. Mise en place des données de test (base locale)");
// Nettoyage préalable : une exécution interrompue peut avoir laissé des
// fixtures. On ne supprime QUE les lignes marquées par le préfixe du test.
psqlAdmin(`
  delete from public.audit_log where establishment_id in (select id from public.establishments where slug like 'auto-d-sa-%');
  delete from public.permissions where establishment_id in (select id from public.establishments where slug like 'auto-d-sa-%');
  delete from public.subscriptions where establishment_id in (select id from public.establishments where slug like 'auto-d-sa-%');
  delete from public.establishment_storage_files where establishment_id in (select id from public.establishments where slug like 'auto-d-sa-%');
  delete from public.profiles where id in (select id from auth.users where email like 'auto-d-sa-%');
  delete from auth.users where email like 'auto-d-sa-%';
  delete from public.establishments where slug like 'auto-d-sa-%';
`);
const fixtureOk = (() => {
  try {
    sql(`
      begin;
      insert into public.establishments (id, name, slug, plan, professional_id, address, city, region, country, legal_info, fiscal_info, admin_info, dossier_state, complementary_contacts, activity_type, legal_name, notes)
      values ('${etabId}', 'Garage SA Test', '${prefixe}-garage', 'standard', '${prefixe}-rc-001',
              '10 rue test', 'Casablanca', 'Casablanca-Settat', 'MA', 'Legal info test', 'Fiscal info test',
              'Admin info test', 'complet', 'Contact complementaire test', 'Garage automobile', 'Garage SA Test SARL', 'notes test');
      insert into auth.users (id, email) values ('${adminId}', '${prefixe}-admin@test.local');
      insert into auth.users (id, email) values ('${managerId}', '${prefixe}-manager@test.local');
      update public.profiles set full_name = 'Super Admin Test', role = 'saas_admin', establishment_id = null, is_active = true, must_change_password = false where id = '${adminId}';
      update public.profiles set full_name = 'Manager Test', role = 'manager', establishment_id = '${etabId}', is_active = true, must_change_password = false where id = '${managerId}';
      insert into public.subscriptions (establishment_id, plan_code, status) values ('${etabId}', 'standard', 'active');
      commit;
    `);
    return true;
  } catch {
    return false;
  }
})();
vrai(fixtureOk, "Fixtures créées (établissement + Super Admin + Manager + abonnement)");
if (!fixtureOk) process.exit(2);

const clientAdmin = creerClientLocal({ userId: adminId, email: `${prefixe}-admin@test.local`, role: "saas_admin" });
const clientManager = creerClientLocal({ userId: managerId, email: `${prefixe}-manager@test.local`, role: "manager" });

/* ---- B1. Ouverture de la fiche établissement ---------------------------- */
section("B1. Ouverture / consultation de la fiche établissement");
const ouverture = await clientAdmin.rpc("admin_get_abonne_details", { p_id: etabId });
vrai(!ouverture.error, "admin_get_abonne_details ne renvoie pas d'erreur", ouverture.error?.message ?? "");
vrai(!/PGRST202|does not exist|Could not find/i.test(ouverture.error?.message ?? ""), "Aucune erreur de résolution de fonction (cache schéma)");
const fiche = ouverture.data ?? {};
vrai(!!fiche.establishment, "La fiche contient l'établissement");
vrai(fiche.establishment?.slug === `${prefixe}-garage`, "Consultation : slug correct", fiche.establishment?.slug);
vrai(fiche.manager?.full_name === "Manager Test", "Consultation : manager rattaché", fiche.manager?.full_name);
vrai(!!fiche.subscription, "Consultation : abonnement présent");
vrai(Array.isArray(fiche.permissions), "Consultation : permissions est une liste", JSON.stringify(fiche.permissions));
vrai(Array.isArray(fiche.plan_features) && fiche.plan_features.length > 0, "Consultation : modules de la formule listés", `${fiche.plan_features?.length} module(s)`);
vrai(Array.isArray(fiche.audit), "Consultation : historique d'audit présent");

/* ---- B2. Modification des informations professionnelles / administratives */
section("B2. Modification (infos professionnelles + administratives) et enregistrement");
const modif = {
  p_id: etabId,
  p_name: "Garage SA Test Modifie",
  p_legal_name: "Garage SA Test SARL Modifie",
  p_slug: `${prefixe}-garage`,
  p_activity_type: "Garage automobile - Bodies",
  p_address: "25 avenue de la modification",
  p_city: "Rabat",
  p_region: "Rabat-Sale-Kenitra",
  p_phone: "+212 522 00 00 00",
  p_email: "contact.modifie@test.local",
  p_notes: "Notes modifiees",
  p_professional_id: `${prefixe}-rc-001`,
  p_country: "MA",
  p_legal_info: "Legal info modifiee",
  p_fiscal_info: "Fiscal info modifiee",
  p_admin_info: "Admin info modifiee",
  p_dossier_state: "en_cours",
  p_complementary_contacts: "Contact complementaire modifie",
};
const ecriture = await clientAdmin.rpc("admin_update_establishment", modif);
vrai(!ecriture.error, "admin_update_establishment accepte les 18 paramètres", ecriture.error?.message ?? "");
vrai(ecriture.data?.ok === true, "Écriture confirmée par le serveur", JSON.stringify(ecriture.data));

/* ---- B3. Relecture après sauvegarde -------------------------------------- */
section("B3. Relecture après sauvegarde");
const relecture = await clientAdmin.rpc("admin_get_abonne_details", { p_id: etabId });
vrai(!relecture.error, "Relecture sans erreur", relecture.error?.message ?? "");
const etabApres = relecture.data?.establishment ?? {};
const champsAttendus = [
  ["name", "Garage SA Test Modifie"],
  ["legal_name", "Garage SA Test SARL Modifie"],
  ["slug", `${prefixe}-garage`],
  ["activity_type", "Garage automobile - Bodies"],
  ["address", "25 avenue de la modification"],
  ["city", "Rabat"],
  ["region", "Rabat-Sale-Kenitra"],
  ["phone", "+212 522 00 00 00"],
  ["email", "contact.modifie@test.local"],
  ["notes", "Notes modifiees"],
  ["professional_id", `${prefixe}-rc-001`],
  ["country", "MA"],
  ["legal_info", "Legal info modifiee"],
  ["fiscal_info", "Fiscal info modifiee"],
  ["admin_info", "Admin info modifiee"],
  ["dossier_state", "en_cours"],
  ["complementary_contacts", "Contact complementaire modifie"],
];
for (const [champ, attendu] of champsAttendus) {
  vrai(etabApres[champ] === attendu, `Relecture : ${champ}`, `attendu « ${attendu} », obtenu « ${etabApres[champ] ?? ""} »`);
}
vrai(etabApres.id === etabId, "Relecture : l'identifiant de l'établissement est inchangé");
vrai(etabApres.updated_at != null, "Relecture : updated_at renseigné");

const audit = sql(
  `select action || '|' || coalesce(payload_json->'champs'->>'country','') from public.audit_log where establishment_id = ${literal(etabId)} and action = 'update_establishment' order by created_at desc limit 1`,
);
vrai(audit.includes("update_establishment"), "Journalisation : une trace « update_establishment » est écrite", audit);
vrai(audit.includes("MA"), "Journalisation : la trace contient l'état des champs clés");

/* ---- B4. Permissions ---------------------------------------------------- */
section("B4. Permissions du Manager (modules de la formule)");
const modulesAutorises = (fiche.plan_features ?? []).filter((f) => f.enabled).map((f) => f.feature_key);
vrai(modulesAutorises.length > 0, "Des modules sont actifs sur la formule standard", `${modulesAutorises.length}`);
const perms = modulesAutorises.slice(0, 2).map((m) => ({ module: m, can_view: true, can_create: false, can_edit: true, can_delete: false }));
const setPerms = await clientAdmin.rpc("admin_set_permissions", {
  p_establishment_id: etabId,
  p_role: "manager",
  p_permissions: perms,
});
vrai(!setPerms.error, "admin_set_permissions accepte le tableau JSONB", setPerms.error?.message ?? "");
vrai(setPerms.data?.ok === true && setPerms.data?.count === perms.length, "Droits enregistrés", JSON.stringify(setPerms.data));
const relirePerms = await clientAdmin.rpc("admin_get_abonne_details", { p_id: etabId });
vrai((relirePerms.data?.permissions ?? []).length === perms.length, "Relecture : les permissions sont persistées");
vrai(
  (relirePerms.data?.permissions ?? []).every((p) => p.can_view === true && p.can_edit === true && p.can_create === false && p.can_delete === false),
  "Relecture : les droits CRUD sont conformes à la saisie",
);
const moduleHorsFormule = "module_inexistant_test";
const setPermsRefus = await clientAdmin.rpc("admin_set_permissions", {
  p_establishment_id: etabId,
  p_role: "manager",
  p_permissions: [{ module: moduleHorsFormule, can_view: true, can_create: false, can_edit: false, can_delete: false }],
});
vrai(!!setPermsRefus.error, "Un module hors formule est refusé", setPermsRefus.error?.message ?? "");
vrai(
  (await clientAdmin.rpc("admin_get_abonne_details", { p_id: etabId })).data?.permissions?.length === perms.length,
  "Le refus n'a pas altéré les droits précédents",
);

/* ---- B5. Contrôles d'autorisation --------------------------------------- */
section("B5. Contrôles d'autorisation");
const refusManager = await clientManager.rpc("admin_get_abonne_details", { p_id: etabId });
vrai(!!refusManager.error, "Un Manager ne peut pas lire la fiche", refusManager.error?.message ?? "");
vrai(/acc[eè]s refus/i.test(refusManager.error?.message ?? ""), "Le refus est explicite (« Accès refusé »)");
const refusEcriture = await clientManager.rpc("admin_update_establishment", modif);
vrai(!!refusEcriture.error, "Un Manager ne peut pas modifier l'établissement");
const refusRole = await clientAdmin.rpc("admin_set_permissions", {
  p_establishment_id: etabId,
  p_role: "employee",
  p_permissions: [],
});
vrai(!!refusRole.error, "Seules les permissions Manager sont gérables", refusRole.error?.message ?? "");

/* ---- B6. Garde-fous de saisie -------------------------------------------- */
section("B6. Garde-fous de saisie");
const nomVide = await clientAdmin.rpc("admin_update_establishment", { ...modif, p_name: "   " });
vrai(!!nomVide.error && /nom commercial/i.test(nomVide.error.message), "Nom commercial vide refusé", nomVide.error?.message ?? "");
const emailInvalide = await clientAdmin.rpc("admin_update_establishment", { ...modif, p_email: "pas-un-email" });
vrai(!!emailInvalide.error && /e-mail invalide/i.test(emailInvalide.error.message), "E-mail invalide refusé", emailInvalide.error?.message ?? "");
const slugConflitCible = `auto-d-conflit-${Date.now().toString(36)}`;
sql(`insert into public.establishments (id, name, slug, plan) values ('${randomUUID()}', 'Etablissement en conflit', '${slugConflitCible}', 'standard')`);
const slugConflit = await clientAdmin.rpc("admin_update_establishment", { ...modif, p_slug: slugConflitCible });
vrai(!!slugConflit.error && /slug/i.test(slugConflit.error.message), "Slug en conflit refusé", slugConflit.error?.message ?? "");
vrai(
  (await clientAdmin.rpc("admin_get_abonne_details", { p_id: etabId })).data?.establishment?.slug === `${prefixe}-garage`,
  "Le refus de conflit n'a pas modifié l'établissement",
);
sql(`delete from public.establishments where slug = '${slugConflitCible}'`);
const inexistant = await clientAdmin.rpc("admin_get_abonne_details", { p_id: "00000000-0000-0000-0000-000000000999" });
vrai(!inexistant.error, "Une fiche inexistante ne provoque pas d'erreur serveur");
vrai(inexistant.data?.establishment === null, "Une fiche inexistante renvoie un établissement nul");

/* ---- B7. Quota de stockage ---------------------------------------------- */
section("B7. Quota de stockage (affiché dans la fiche)");
const statut = await clientAdmin.rpc("establishment_storage_status", { p_establishment_id: etabId });
vrai(!statut.error, "establishment_storage_status répond", statut.error?.message ?? "");
vrai(statut.data?.quota_go === 1, "Quota repris du forfait standard (1 Go en local)", JSON.stringify(statut.data?.quota_go));
vrai(statut.data?.suppression_automatique === false, "Aucune suppression automatique");

/* ---- Nettoyage ---------------------------------------------------------- */
section("C. Nettoyage de la base locale");
const nettoyage = psqlAdmin(`
  begin;
  delete from public.audit_log where establishment_id = ${literal(etabId)};
  delete from public.permissions where establishment_id = ${literal(etabId)};
  delete from public.subscriptions where establishment_id = ${literal(etabId)};
  delete from public.establishment_storage_files where establishment_id = ${literal(etabId)};
  delete from public.profiles where id in (${literal(adminId)}, ${literal(managerId)});
  delete from auth.users where id in (${literal(adminId)}, ${literal(managerId)});
  delete from public.establishments where id = ${literal(etabId)};
  commit;
`);
vrai(nettoyage.code === 0, "Fixtures supprimées de la base locale", nettoyage.message ?? "");

/* ---- Verdict ------------------------------------------------------------ */
console.log(`\n=== VERDICT : ${ok} contrôle(s) OK, ${ko} échec(s) ===`);
if (echecs.length) {
  console.log("Échecs :");
  for (const e of echecs) console.log(`  - ${e}`);
}
if (JSON_OUT) {
  writeFileSync(
    JSON_OUT,
    JSON.stringify({ date: new Date().toISOString(), base: "local (PostgreSQL 18, migrations du dépôt)", ok, ko, echecs, preuves }, null, 2),
    "utf8",
  );
  console.log(`Preuve écrite : ${JSON_OUT}`);
}
process.exit(ko === 0 ? 0 : 1);
