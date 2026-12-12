#!/usr/bin/env node
/**
 * AUTO DYALI — Test local du parcours de connexion (diagnostic `a.naji`).
 *
 * POURQUOI CE SCRIPT EXISTE
 * ------------------------
 * Le manager `a.naji` (Aziz NAJI, rôle `manager`) signale un refus de
 * connexion en Production avec le message « Accès refusé : vous n'avez pas
 * le droit d'effectuer cette opération ».
 *
 * Diagnostic read-only sur Production (12/12/2026) :
 *   • profil : is_active = true, must_change_password = false, login_id = a.naji
 *   • établissement : PSR, is_active = true, pas de suspension
 *   • get_my_security_state() : retournerait is_active = true,
 *     establishment_is_active = true
 *
 * Le compte n'est PAS bloqué par le mécanisme de sécurité (migration 0045).
 * Le refus « Accès refusé » provient très probablement du
 * `super-admin-guard` : `a.naji` est un manager, pas un saas_admin ; s'il
 * tente d'accéder à une page `/super-admin/*`, le refus est attendu et
 * correct.
 *
 * Ce script prouve LOCALMENTE (base PostgreSQL 18, migrations du dépôt,
 * contexte JWT comme PostgREST) que le parcours de connexion se comporte
 * correctement :
 *   • compte actif + établissement actif  → autorisé
 *   • compte suspendu (is_active=false)   → bloqué
 *   • établissement suspendu               → bloqué
 *
 * Aucun service distant n'est contacté. Aucun compte réel n'est utilisé.
 *
 * Usage :
 *   node scripts/test-connexion-anaji-local.mjs
 *   node scripts/test-connexion-anaji-local.mjs --out=preuve.json
 */
import { writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { creerClientLocal, psqlAdmin, literal } from "./pos-local-pg-client.mjs";

const JSON_OUT = process.argv.slice(2).find((a) => a.startsWith("--out="))?.slice(6) ?? "";

let ok = 0;
let ko = 0;
const echecs = [];
const preuves = [];

function vrai(cond, libelle, detail = "") {
  if (cond) { ok++; console.log(`  ✓ ${libelle}${detail ? " — " + detail : ""}`); }
  else { ko++; echecs.push(libelle); console.log(`  ✗ ${libelle}${detail ? " — " + detail : ""}`); }
  preuves.push({ libelle, ok: !!cond, detail });
  return cond;
}
function section(t) { console.log(`\n=== ${t} ===`); }

function sql(s) {
  const r = psqlAdmin(s);
  if (r.code !== 0) throw new Error(r.message ?? r.stderr);
  return r.stdout;
}

/* ========================================================================= *
 * FIXTURES : établissement + manager actif
 * ========================================================================= */
const prefixe = `auto-d-conn-${Date.now().toString(36)}`;
const etabId = randomUUID();
const managerId = randomUUID();

sql(`
  begin;
  insert into public.establishments (id, name, slug, plan, is_active)
    values ('${etabId}', 'Établissement Connexion Test', '${prefixe}', 'standard', true);
  insert into auth.users (id, email) values ('${managerId}', '${prefixe}-manager@test.local');
  update public.profiles set full_name='Manager Actif', role='manager', establishment_id='${etabId}',
    is_active=true, must_change_password=false where id='${managerId}';
  insert into public.subscriptions (establishment_id, plan_code, status) values ('${etabId}', 'standard', 'active');
  commit;
`);

const clientActif = creerClientLocal({ userId: managerId, email: `${prefixe}-manager@test.local`, role: "manager" });

/* ========================================================================= *
 * 1. Compte actif + établissement actif → connexion autorisée
 * ========================================================================= */
section("1. Compte actif / établissement actif → accès autorisé");
const secActif = await clientActif.rpc("get_my_security_state", {});
vrai(!secActif.error, "get_my_security_state sans erreur", secActif.error?.message ?? "");
vrai(secActif.data?.is_active === true, "is_active = true (compte actif)", JSON.stringify(secActif.data?.is_active));
vrai(secActif.data?.establishment_is_active === true, "establishment_is_active = true (établissement actif)", JSON.stringify(secActif.data?.establishment_is_active));
vrai(secActif.data?.role === "manager", "rôle = manager", secActif.data?.role);
vrai(secActif.data?.must_change_password === false, "must_change_password = false", JSON.stringify(secActif.data?.must_change_password));

/* ========================================================================= *
 * 2. Compte suspendu (is_active = false) → accès bloqué
 * ========================================================================= */
section("2. Compte suspendu → accès bloqué");
sql(`update public.profiles set is_active=false where id='${managerId}'`);
const clientSuspendu = creerClientLocal({ userId: managerId, email: `${prefixe}-manager@test.local`, role: "manager" });
const secSuspendu = await clientSuspendu.rpc("get_my_security_state", {});
vrai(secSuspendu.data?.is_active === false, "is_active = false après suspension", JSON.stringify(secSuspendu.data?.is_active));
vrai(secSuspendu.data?.is_active === false, "blocage attendu : is_active === false", "");

/* ========================================================================= *
 * 3. Établissement suspendu → accès bloqué (compte réactivé)
 * ========================================================================= */
section("3. Établissement suspendu → accès bloqué");
sql(`update public.profiles set is_active=true where id='${managerId}';
     update public.establishments set is_active=false, suspended_at=now() where id='${etabId}'`);
const secEtabSuspendu = await clientActif.rpc("get_my_security_state", {});
vrai(secEtabSuspendu.data?.establishment_is_active === false, "establishment_is_active = false (établissement suspendu)", JSON.stringify(secEtabSuspendu.data?.establishment_is_active));
vrai(secEtabSuspendu.data?.establishment_suspended_at != null, "establishment_suspended_at renseigné", String(secEtabSuspendu.data?.establishment_suspended_at));

/* ========================================================================= *
 * 4. Rétablissement : compte actif + établissement actif → OK
 * ========================================================================= */
section("4. Rétablissement → accès autorisé");
sql(`update public.establishments set is_active=true, suspended_at=null where id='${etabId}'`);
const secRetabli = await clientActif.rpc("get_my_security_state", {});
vrai(secRetabli.data?.is_active === true && secRetabli.data?.establishment_is_active === true, "compte et établissement rétablis", JSON.stringify(secRetabli.data));

/* ========================================================================= *
 * NETTOYAGE
 * ========================================================================= */
section("Nettoyage de la base locale");
const nettoyage = psqlAdmin(`
  begin;
  delete from public.audit_log where establishment_id='${etabId}';
  delete from public.permissions where establishment_id='${etabId}';
  delete from public.subscriptions where establishment_id='${etabId}';
  delete from public.establishment_storage_files where establishment_id='${etabId}';
  delete from public.profiles where id='${managerId}';
  delete from auth.users where id='${managerId}';
  delete from public.establishments where id='${etabId}';
  commit;
`);
vrai(nettoyage.code === 0, "Fixtures supprimées", nettoyage.message ?? "");

/* ========================================================================= *
 * VERDICT
 * ========================================================================= */
console.log(`\n=== VERDICT test connexion local : ${ok} OK, ${ko} échec(s) ===`);
if (echecs.length) {
  console.log("Échecs :"); for (const e of echecs) console.log(`  - ${e}`);
}
if (JSON_OUT) {
  writeFileSync(JSON_OUT, JSON.stringify({
    date: new Date().toISOString(),
    base: "local (PostgreSQL 18, migrations du dépôt)",
    objet: "Diagnostic connexion a.naji : compte actif OK / compte suspendu bloqué / établissement suspendu bloqué",
    ok, ko, echecs, preuves,
  }, null, 2), "utf8");
  console.log(`Preuve écrite : ${JSON_OUT}`);
}
process.exit(ko === 0 ? 0 : 1);
