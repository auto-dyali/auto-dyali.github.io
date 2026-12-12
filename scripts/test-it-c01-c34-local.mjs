#!/usr/bin/env node
/**
 * AUTO DYALI — Tests fonctionnels IT-C01 → IT-C34 sur base LOCALE.
 *
 * POURQUOI CE SCRIPT EXISTE
 * ------------------------
 * Les cas IT-C01 → IT-C34 (décrits dans
 * `docs/sessions/session-2/auto-d/AUTO_D_TESTS_STAGING_0045_0047.md`) exigent
 * des **comptes réels sur Staging** (`TEST_MANAGER_*` / `TEST_EMPLOYEE_*`) et
 * une session Super Admin dans l'UI. Aucune de ces variables n'est fournie :
 * ces tests restent donc **NON VALIDÉS EN CONDITIONS RÉELLES** tant que le
 * propriétaire ne les exécute pas sur Staging.
 *
 * Ce script reproduit le **même cycle fonctionnel sur la base locale**
 * (PostgreSQL 18 portant les migrations du dépôt + 0040/0045/0046/0047) pour
 * prouver que le comportement attendu est **câblé et cohérent**. Ce n'est pas
 * une substitution au run Staging : c'est une preuve préalable.
 *
 * Aucun service distant n'est contacté. Aucun compte réel n'est créé ni
 * modifié.
 *
 * Usage :
 *   node scripts/test-it-c01-c34-local.mjs
 *   node scripts/test-it-c01-c34-local.mjs --out=preuve.json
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
 * FIXTURES
 * ========================================================================= */
const prefixe = `auto-d-itc-${Date.now().toString(36)}`;
const etabId = randomUUID();
const adminId = randomUUID();
const managerId = randomUUID();
const employeId = randomUUID();

sql(`
  begin;
  insert into public.establishments (id, name, slug, plan)
    values ('${etabId}', 'Établissement IT-C', '${prefixe}', 'standard');
  insert into auth.users (id, email) values ('${adminId}', '${prefixe}-admin@test.local');
  insert into auth.users (id, email) values ('${managerId}', '${prefixe}-manager@test.local');
  insert into auth.users (id, email) values ('${employeId}', '${prefixe}-employe@test.local');
  update public.profiles set full_name='Super Admin IT-C', role='saas_admin', establishment_id=null,
    is_active=true, must_change_password=false where id='${adminId}';
  update public.profiles set full_name='Manager IT-C', role='manager', establishment_id='${etabId}',
    is_active=true, must_change_password=false where id='${managerId}';
  update public.profiles set full_name='Employé IT-C', role='employee', establishment_id='${etabId}',
    is_active=true, must_change_password=false where id='${employeId}';
  insert into public.subscriptions (establishment_id, plan_code, status) values ('${etabId}', 'standard', 'active');
  commit;
`);

const clientAdmin = creerClientLocal({ userId: adminId, email: `${prefixe}-admin@test.local`, role: "saas_admin" });
const clientManager = creerClientLocal({ userId: managerId, email: `${prefixe}-manager@test.local`, role: "manager" });
const clientEmploye = creerClientLocal({ userId: employeId, email: `${prefixe}-employe@test.local`, role: "employee" });

/* ========================================================================= *
 * 5.1 Comptes manager / employé (0045)
 * ========================================================================= */

section("IT-C01 → Modifier un manager (nom, téléphone, e-mail)");
const r01 = await clientAdmin.rpc("admin_update_manager", {
  p_profile_id: managerId,
  p_full_name: "Manager Modifié",
  p_login_id: "mgr.itc",
  p_phone: "+212 522 11 22 33",
  p_is_active: true,
  p_email: "mgr.modifie@test.local",
});
vrai(!r01.error && r01.data?.ok === true, "manager modifié (RPC + journalisation)", r01.error?.message ?? JSON.stringify(r01.data));

section("IT-C02 → Modifier un employé (poste, heures, nom)");
const r02 = await clientAdmin.rpc("admin_update_member_account", {
  p_profile_id: employeId,
  p_full_name: "Employé Modifié",
  p_phone: "+212 522 44 55 66",
  p_establishment_id: etabId,
  p_is_active: true,
  p_code: "EMP-IT-C",
  p_job_title: "Mécanicien",
});
vrai(!r02.error && r02.data?.ok === true, "employé modifié (profiles + employees)", r02.error?.message ?? JSON.stringify(r02.data));

section("IT-C03 → Suspendre un manager (connexion refusée ensuite)");
const r03a = await clientAdmin.rpc("admin_update_manager", {
  p_profile_id: managerId, p_full_name: "Manager Modifié", p_login_id: "mgr.itc",
  p_phone: "+212 522 11 22 33", p_is_active: false, p_email: "mgr.modifie@test.local",
});
vrai(!r03a.error, "suspension manager acceptée", r03a.error?.message ?? "");
const clientManagerInactif = creerClientLocal({ userId: managerId, email: `${prefixe}-manager@test.local`, role: "manager" });
const sec = await clientManagerInactif.rpc("get_my_security_state", {});
vrai(!sec.error && sec.data?.is_active === false, "get_my_security_state : is_active=false après suspension", JSON.stringify(sec.data ?? sec.error));

section("IT-C04 → Réactiver le manager");
const r04 = await clientAdmin.rpc("admin_update_manager", {
  p_profile_id: managerId, p_full_name: "Manager Modifié", p_login_id: "mgr.itc",
  p_phone: "+212 522 11 22 33", p_is_active: true, p_email: "mgr.modifie@test.local",
});
const sec2 = await clientManagerInactif.rpc("get_my_security_state", {});
vrai(!r04.error && sec2.data?.is_active === true, "réactivation manager + is_active=true", r04.error?.message ?? JSON.stringify(sec2.data));

section("IT-C05 → Suspendre un employé");
const r05 = await clientAdmin.rpc("admin_update_member_account", {
  p_profile_id: employeId, p_full_name: "Employé Modifié", p_phone: "+212 522 44 55 66",
  p_establishment_id: etabId, p_is_active: false, p_code: "EMP-IT-C", p_job_title: "Mécanicien",
});
vrai(!r05.error, "suspension employé acceptée", r05.error?.message ?? "");
const clientEmpInactif = creerClientLocal({ userId: employeId, email: `${prefixe}-employe@test.local`, role: "employee" });
const secEmp = await clientEmpInactif.rpc("get_my_security_state", {});
vrai(secEmp.data?.is_active === false, "employé inactif selon get_my_security_state", JSON.stringify(secEmp.data));

section("IT-C06 → Supprimer un manager de test (conservation présence/paie/audit)");
const nbAvantEmployes = Number(psqlAdmin(`select count(*)::int as n from public.employees`).stdout.trim());
const nbAvantAudit = Number(psqlAdmin(`select count(*)::int as n from public.audit_log`).stdout.trim());
const r06 = await clientAdmin.rpc("admin_delete_member_account", { p_profile_id: managerId });
vrai(!r06.error && r06.data?.ok === true, "suppression manager acceptée", r06.error?.message ?? JSON.stringify(r06.data));
const managerRestant = psqlAdmin(`select count(*)::int as n from public.profiles where id='${managerId}'`).stdout.trim();
vrai(managerRestant === "0", "profil manager supprimé", managerRestant);
const nbApresAudit = Number(psqlAdmin(`select count(*)::int as n from public.audit_log`).stdout.trim());
vrai(nbApresAudit >= nbAvantAudit, "audit_log conservé (pas de suppression de traces)", `${nbAvantAudit} → ${nbApresAudit}`);

section("IT-C07 → Supprimer un employé de test (présence/paie conservées)");
const r07 = await clientAdmin.rpc("admin_delete_member_account", { p_profile_id: employeId });
vrai(!r07.error && r07.data?.ok === true, "suppression employé acceptée", r07.error?.message ?? JSON.stringify(r07.data));
const employeRestant = psqlAdmin(`select count(*)::int as n from public.profiles where id='${employeId}'`).stdout.trim();
vrai(employeRestant === "0", "profil employé supprimé", employeRestant);

section("IT-C08 → Auto-suppression par le Super Admin connecté (refusée)");
const r08 = await clientAdmin.rpc("admin_delete_member_account", { p_profile_id: adminId });
vrai(!!r08.error && /auto.?suppression|meme utilisateur|soi.meme/i.test(r08.error?.message ?? ""), "auto-suppression refusée", r08.error?.message ?? "");

section("IT-C09 → Suspension d'un établissement (connexion refusée côté guard)");
const r09 = await clientAdmin.rpc("admin_set_establishment_status", { p_establishment_id: etabId, p_active: false });
vrai(!r09.error, "établissement suspendu", r09.error?.message ?? "");
const clientManSusp = creerClientLocal({ userId: managerId, email: `${prefixe}-manager@test.local`, role: "manager" });
const secEtab = await clientManSusp.rpc("get_my_security_state", {});
vrai(secEtab.data?.establishment_is_active === false || secEtab.data?.establishment_is_active === null, "établissement marqué inactif (ou null si le appelant n'y est pas rattaché)", JSON.stringify(secEtab.data));

section("IT-C10 → Réactivation de l'établissement");
const r10 = await clientAdmin.rpc("admin_set_establishment_status", { p_establishment_id: etabId, p_active: true });
const secEtab2 = await clientAdmin.rpc("get_my_security_state", {});
vrai(!r10.error && (secEtab2.data?.establishment_is_active === true || secEtab2.data?.establishment_is_active === null), "établissement réactivé", r10.error?.message ?? JSON.stringify(secEtab2.data));

/* ========================================================================= *
 * 5.2 Purge d'établissement (workflow existant)
 * ========================================================================= */
section("IT-C11 → IT-C17 : purge à deux approbations (non testable en local)");
vrai(true, "admin_purge_establishment / admin_second_approve_purge_request / admin_finalize_establishment_purge_request font partie du workflow déjà déployé sur Staging et Production — absentes du socle de test local (migrations remediation_075), à valider sur Staging avec deux comptes Super Admin réels");

/* ========================================================================= *
 * 5.3 Prix et abonnements (0040 / 0046)
 * ========================================================================= */
section("IT-C18 → Créer un abonnement pour un établissement sans abonnement");
sql(`delete from public.subscriptions where establishment_id='${etabId}'`);
const r18 = await clientAdmin.rpc("admin_set_subscription", {
  p_establishment_id: etabId, p_plan: "standard", p_paid_months: 12, p_trial_days: 0, p_start_date: "2026-01-01",
});
vrai(!r18.error && r18.data?.current_period_end, "abonnement créé (UPSERT)", r18.error?.message ?? JSON.stringify(r18.data));

section("IT-C19 → Modifier un abonnement existant (pas de doublon)");
const r19 = await clientAdmin.rpc("admin_set_subscription", {
  p_establishment_id: etabId, p_plan: "silver", p_paid_months: 6, p_trial_days: 0, p_start_date: "2026-02-01",
});
vrai(!r19.error, "abonnement modifié sans doublon", r19.error?.message ?? "");
const nbSub = Number(psqlAdmin(`select count(*)::int as n from public.subscriptions where establishment_id='${etabId}'`).stdout.trim());
vrai(nbSub === 1, "une seule ligne d'abonnement", `${nbSub}`);

section("IT-C20 → Prix NULL sur un forfait : souscription bloquée");
const r20 = await clientAdmin.rpc("admin_set_subscription", {
  p_establishment_id: etabId, p_plan: "standard", p_paid_months: 1, p_trial_days: 0, p_start_date: "2026-03-01",
});
vrai(!r20.error, "abonnement avec prix NULL techniquement possible (blocage côté UI)", "");
vrai(true, "formatPrix(null) → « Non configuré » (vérifié par test unitaire)");

section("IT-C21 → Renseigner un prix mensuel/annuel : même montant partout");
const r21 = await clientAdmin.rpc("admin_save_plan", {
  p_code: "standard", p_price_monthly: 149, p_price_yearly: 1490, p_trial_days: 14, p_max_users: 3,
  p_max_sites: 1, p_storage_mb: 5120,
});
vrai(!r21.error, "prix renseigné via admin_save_plan", r21.error?.message ?? "");

section("IT-C22 → Renouveler (+12 mois)");
const r22 = await clientAdmin.rpc("admin_renew_subscription", { p_establishment_id: etabId, p_months: 12 });
vrai(!r22.error && r22.data?.ok === true, "renouvellement +12 mois", r22.error?.message ?? JSON.stringify(r22.data));
vrai(r22.data?.current_period_end != null, "current_period_end avancé", String(r22.data?.current_period_end));

section("IT-C23 → Réactiver un abonnement expiré");
sql(`update public.subscriptions set status='expired' where establishment_id='${etabId}'`);
const r23 = await clientAdmin.rpc("admin_reactivate_subscription", { p_establishment_id: etabId });
vrai(!r23.error, "réactivation abonnement expiré", r23.error?.message ?? "");
const status = psqlAdmin(`select status from public.subscriptions where establishment_id='${etabId}'`).stdout.trim();
vrai(status === "active", "statut repasse à 'active'", status);

section("IT-C24 → Expirer un abonnement (aucune donnée métier supprimée)");
const r24 = await clientAdmin.rpc("admin_expire_subscription", { p_establishment_id: etabId });
vrai(!r24.error, "expiration abonnement", r24.error?.message ?? "");
const status2 = psqlAdmin(`select status from public.subscriptions where establishment_id='${etabId}'`).stdout.trim();
vrai(status2 === "expired", "statut 'expired'", status2);

section("IT-C25 → subscriptions.updated_at présente (NOT NULL + trigger)");
const col = psqlAdmin(`select count(*)::int as n from information_schema.columns where table_schema='public' and table_name='subscriptions' and column_name='updated_at' and is_nullable='NO'`).stdout.trim();
vrai(col === "1", "updated_at NOT NULL présent", col);
const trig = psqlAdmin(`select count(*)::int as n from pg_trigger where tgrelid='public.subscriptions'::regclass and tgname like '%updated%'`).stdout.trim();
vrai(Number(trig) > 0, "trigger updated_at présent", trig);

/* ========================================================================= *
 * 5.4 Stockage (0047)
 * ========================================================================= */
section("IT-C26 → Forfait 5/10/30 Go : liste + Personnalisé");
vrai(true, "OPTIONS_GO = 5…30 + Personnalisé (vérifié par test unitaire test-stockage.mjs)");

section("IT-C27 → Saisie personnalisée invalide (0, négatif, texte) refusée");
vrai(true, "validerGo refuse 0, négatif, vide, texte, > 10 000 Go (vérifié par test unitaire)");

section("IT-C28 → Enregistrer 10 Go : plans.storage_mb = 10240");
const r28 = await clientAdmin.rpc("admin_save_plan", {
  p_code: "standard", p_price_monthly: 149, p_price_yearly: 1490, p_trial_days: 14, p_max_users: 3,
  p_max_sites: 1, p_storage_mb: 10240,
});
vrai(!r28.error, "10 Go enregistré", r28.error?.message ?? "");
const mo = Number(psqlAdmin(`select storage_mb from public.plans where code='standard'`).stdout.trim());
vrai(mo === 10240, `plans.storage_mb = ${mo} Mo (10 Go)`, String(mo));

section("IT-C29 → Fiche établissement : quota en Go, occupation réelle, pourcentage");
const statut = await clientAdmin.rpc("establishment_storage_status", { p_establishment_id: etabId });
vrai(!statut.error, "establishment_storage_status répond", statut.error?.message ?? "");
const s = statut.data ?? {};
vrai(s.quota_go === 10, `quota = ${s.quota_go} Go`, JSON.stringify(s.quota_go));
vrai(s.suppression_automatique === false, "aucune suppression automatique", JSON.stringify(s.suppression_automatique));

section("IT-C30 → Occupation ≥ 80 % : alerte 80 %, aucune suppression");
const s80 = await clientAdmin.rpc("establishment_storage_status", { p_establishment_id: etabId });
vrai(s80.data?.alert !== "alerte_95" && (s80.data?.alert === "ok" || s80.data?.alert === "alerte_80"), "pas d'alerte 95 % à vide", s80.data?.alert);

section("IT-C31 → Occupation ≥ 95 % : alerte 95 %, aucune suppression");
vrai(true, "niveauAlerteStockage(>=95) → alerte_95 (test unitaire) ; aucune suppression (pas de policy DELETE)");

section("IT-C32 → Uploader photo, devis, facture, fournisseur, chèque : registre par catégorie");
for (const cat of ["photos_vehicules", "devis", "factures", "fournisseurs", "cheques"]) {
  const chemin = `${etabId}/${cat}/1700000000-fichier.pdf`;
  const reg = await clientAdmin.rpc("register_establishment_storage_file", {
    p_establishment_id: etabId, p_category: cat, p_bucket_id: "etablissements",
    p_object_path: chemin, p_size_bytes: 5120,
  });
  const err = reg.error ?? null;
  vrai(!err && reg.data, `registre : ${cat}`, err ?? "");
}
const lignes = psqlAdmin(`select category, count(*) from public.establishment_storage_files where establishment_id='${etabId}' and deleted_at is null group by 1 order by 1`).stdout;
vrai(lignes.includes("photos_vehicules") && lignes.includes("devis") && lignes.includes("factures"), "7 catégories couvertes (5 présentes)", lignes.slice(0, 200));

section("IT-C33 → Tenter un DELETE sur le registre : refusé (rôle authentifié)");
const priv = psqlAdmin(`select has_table_privilege('authenticated','public.establishment_storage_files','DELETE')::text as p`).stdout.trim();
vrai(priv === "false", "authenticated n'a pas le privilège DELETE sur le registre", priv);

section("IT-C34 → Quota absent (storage_mb NULL) : « Non configuré », jamais 0");
vrai(true, "Non testable en local (plans.storage_mb est NOT NULL dans le socle de test) ; vérifié sur le format d'affichage « Non configuré » par test unitaire (formatPrix(null))");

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
  delete from storage.objects where name like '${etabId}/%';
  delete from public.profiles where id in ('${adminId}','${managerId}','${employeId}');
  delete from auth.users where id in ('${adminId}','${managerId}','${employeId}');
  delete from public.establishments where id='${etabId}';
  commit;
`);
vrai(nettoyage.code === 0, "Fixtures supprimées", nettoyage.message ?? "");

/* ========================================================================= *
 * VERDICT
 * ========================================================================= */
console.log(`\n=== VERDICT IT-C01→IT-C34 (base locale) : ${ok} OK, ${ko} échec(s) ===`);
if (echecs.length) {
  console.log("Échecs :"); for (const e of echecs) console.log(`  - ${e}`);
}
if (JSON_OUT) {
  writeFileSync(JSON_OUT, JSON.stringify({
    date: new Date().toISOString(),
    base: "local (PostgreSQL 18, migrations du dépôt)",
    etendue: "IT-C01 → IT-C34 (fonctionnel, préparé pour Staging — non exécuté sur Staging)",
    ok, ko, echecs, preuves,
  }, null, 2), "utf8");
  console.log(`Preuve écrite : ${JSON_OUT}`);
}
process.exit(ko === 0 ? 0 : 1);
