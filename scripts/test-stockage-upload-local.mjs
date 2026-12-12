#!/usr/bin/env node
/**
 * AUTO DYALI — Test FONCTIONNEL du raccordement Storage ↔ registre (0049).
 *
 * POURQUOI CE SCRIPT EXISTE
 * ------------------------
 * La migration 0049 est « préparée » : elle n'est PAS appliquée en
 * Staging ni en Production (un GO est requis pour écrire dans le schéma
 * `storage`). On ne peut donc pas la prouver là-bas, et le dire « OK »
 * sans preuve serait faux.
 *
 * Ce script la prouve en LOCAL sur une instance PostgreSQL portant les
 * migrations du dépôt, avec une émulation minimale du schéma `storage`
 * (`scripts/pos-local-pg-bootstrap.sql`). Il rejoue :
 *
 *   • la policy INSERT : un établissement ne peut écrire QUE dans son
 *     propre dossier (premier segment du chemin) ;
 *   • l'INTERDICTION de suppression physique : aucune policy DELETE ;
 *   • le branchement complet : upload → `register_establishment_storage_file`
 *     → `establishment_storage_status` (occupation réelle) ;
 *   • le retrait LOGIQUE : `retire_establishment_storage_file` pose
 *     `deleted_at` mais l'objet physique reste dans `storage.objects`.
 *
 * Aucun service distant n'est contacté.
 *
 * Usage :
 *   node scripts/test-stockage-upload-local.mjs
 *   node scripts/test-stockage-upload-local.mjs --out=preuve.json
 */
import { writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";

import { creerClientLocal, psqlAdmin, psql, literal } from "./pos-local-pg-client.mjs";
import {
  BUCKET_ETABLISSEMENTS,
  uploadFichierStockage,
  verifierQuota,
} from "../src/lib/stockage-upload.ts";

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
function section(t) {
  console.log(`\n=== ${t} ===`);
}

/* --------------------------------------------------------------- contexte --- */
const bucketExiste = psqlAdmin(`select count(*)::int as n from storage.buckets where id = '${BUCKET_ETABLISSEMENTS}'`);
if (bucketExiste.code !== 0 || Number(bucketExiste.stdout.split("\n")[0]) === 0) {
  console.error(
    `ABANDON : le bucket « ${BUCKET_ETABLISSEMENTS} » n'existe pas en local.\n` +
      `Appliquer d'abord : bash scripts/pos-local-pg.sh psql -f supabase/migrations/0049_storage_bucket_etablissements.sql`,
  );
  process.exit(2);
}

/* --------------------------------------------------------------- fixtures --- */
const prefixe = `auto-d-st-${Date.now().toString(36)}`;
const etabA = randomUUID();
const etabB = randomUUID();
const adminId = randomUUID();
const managerAId = randomUUID();
const managerBId = randomUUID();

function sql(s) {
  const r = psqlAdmin(s);
  if (r.code !== 0) throw new Error(r.message ?? r.stderr);
  return r.stdout;
}

psqlAdmin(`
  delete from public.audit_log where establishment_id in (select id from public.establishments where slug like 'auto-d-st-%');
  delete from public.permissions where establishment_id in (select id from public.establishments where slug like 'auto-d-st-%');
  delete from public.subscriptions where establishment_id in (select id from public.establishments where slug like 'auto-d-st-%');
  delete from public.establishment_storage_files where establishment_id in (select id from public.establishments where slug like 'auto-d-st-%');
  delete from storage.objects where name like 'auto-d-st-%';
  delete from public.profiles where id in (select id from auth.users where email like 'auto-d-st-%');
  delete from auth.users where email like 'auto-d-st-%';
  delete from public.establishments where slug like 'auto-d-st-%';
`);

sql(`
  begin;
  insert into public.establishments (id, name, slug, plan) values ('${etabA}', 'Etab A', '${prefixe}-a', 'standard');
  insert into public.establishments (id, name, slug, plan) values ('${etabB}', 'Etab B', '${prefixe}-b', 'standard');
  insert into auth.users (id, email) values ('${adminId}', '${prefixe}-admin@test.local');
  insert into auth.users (id, email) values ('${managerAId}', '${prefixe}-manager-a@test.local');
  insert into auth.users (id, email) values ('${managerBId}', '${prefixe}-manager-b@test.local');
  update public.profiles set full_name='Admin ST', role='saas_admin', establishment_id=null, is_active=true, must_change_password=false where id='${adminId}';
  update public.profiles set full_name='Manager A', role='manager', establishment_id='${etabA}', is_active=true, must_change_password=false where id='${managerAId}';
  update public.profiles set full_name='Manager B', role='manager', establishment_id='${etabB}', is_active=true, must_change_password=false where id='${managerBId}';
  insert into public.subscriptions (establishment_id, plan_code, status) values ('${etabA}', 'standard', 'active');
  commit;
`);

const clientAdmin = creerClientLocal({ userId: adminId, email: `${prefixe}-admin@test.local`, role: "saas_admin" });
const clientA = creerClientLocal({ userId: managerAId, email: `${prefixe}-manager-a@test.local`, role: "manager" });
const clientB = creerClientLocal({ userId: managerBId, email: `${prefixe}-manager-b@test.local`, role: "manager" });

/* --------------------------------------------------- transport local (RLS) --- */
/**
 * Reproduit l'API Storage : le dépôt se fait dans le rôle `authenticated`,
 * donc les policies RLS de `storage.objects` s'appliquent exactement comme
 * en production. Le JWT est positionné comme PostgREST le fait.
 */
function transportLocal(client) {
  const exec = (statement) => {
    const claims = JSON.stringify({
      sub: client.__userId,
      role: "authenticated",
      app_metadata: { role: client.__role },
      user_metadata: { role: client.__role },
    });
    return psql(
      `begin;
       set local role authenticated;
       set local request.jwt.claims = ${literal(claims)};
       ${statement};
       commit;`,
    );
  };
  return {
    async upload(bucket, chemin, fichier) {
      void fichier;
      const r = exec(
        `insert into storage.objects (bucket_id, name, owner) values (${literal(bucket)}, ${literal(chemin)}, ${literal(client.__userId)})`,
      );
      if (r.code !== 0) return { ok: false, error: r.message ?? r.stderr };
      return { ok: true, id: "objet-local" };
    },
    async statut(establishmentId) {
      const r = await client.rpc("establishment_storage_status", { p_establishment_id: establishmentId });
      if (r.error) return { ok: false, error: r.error.message };
      return { ok: true, data: r.data ?? null };
    },
    async register(args) {
      const r = await client.rpc("register_establishment_storage_file", {
        p_establishment_id: args.establishmentId,
        p_category: args.categorie,
        p_bucket_id: args.bucket,
        p_object_path: args.chemin,
        p_size_bytes: args.taille,
      });
      if (r.error) return { ok: false, error: r.error.message };
      return { ok: true, id: String(r.data ?? "") };
    },
    async retire(bucket, chemin) {
      const r = await client.rpc("retire_establishment_storage_file", {
        p_bucket_id: bucket,
        p_object_path: chemin,
      });
      if (r.error) return { ok: false, error: r.error.message };
      return { ok: true, id: String(r.data ?? "") };
    },
  };
}

/* `creerClientLocal` n'expose pas l'identifiant : on le capture ici. */
for (const [client, uid, role] of [
  [clientAdmin, adminId, "saas_admin"],
  [clientA, managerAId, "manager"],
  [clientB, managerBId, "manager"],
]) {
  client.__userId = uid;
  client.__role = role;
}

/* ------------------------------------------------------------ 1. policies --- */
section("1. Policies du bucket (isolation et interdiction de suppression)");
const policies = psqlAdmin(
  `select policyname || '|' || cmd from pg_policies where schemaname='storage' and tablename='objects' order by policyname`,
).stdout.split("\n").filter(Boolean);
vrai(policies.some((p) => p === "etablissements_insert_own|INSERT"), "Policy INSERT présente", policies.join(", "));
vrai(policies.some((p) => p === "etablissements_select_own|SELECT"), "Policy SELECT présente");
vrai(policies.some((p) => p === "etablissements_update_own|UPDATE"), "Policy UPDATE présente");
vrai(!policies.some((p) => p.endsWith("|DELETE")), "AUCUNE policy DELETE (suppression physique interdite)");
const bucket = psqlAdmin(`select public::text from storage.buckets where id='${BUCKET_ETABLISSEMENTS}'`).stdout.trim();
vrai(bucket === "false", "Le bucket est privé", `public=${bucket}`);

/* ------------------------------------------------ 2. dépôt dans son dossier --- */
section("2. Un établissement ne peut déposer que dans SON dossier");
const transportA = transportLocal(clientA);
const fichier = { nom: "Devis Client 2026.pdf", taille: 2048, corps: new Uint8Array([1, 2, 3]) };

const depotA = await transportA.upload(BUCKET_ETABLISSEMENTS, `${etabA}/devis/1700000000-devis.pdf`, fichier);
vrai(depotA.ok, "Le Manager A dépose dans son propre dossier", depotA.error ?? "");

const depotBInterdit = await transportA.upload(BUCKET_ETABLISSEMENTS, `${etabB}/devis/1700000000-intrusion.pdf`, fichier);
vrai(!depotBInterdit.ok, "Le Manager A ne peut PAS déposer dans le dossier de l'établissement B", depotBInterdit.error ?? "");
vrai(
  Number(psqlAdmin(`select count(*)::int as n from storage.objects where name like '${etabB}/%'`).stdout.split("\n")[0]) === 0,
  "Aucun objet n'a été créé dans le dossier de l'établissement B",
);

/* ------------------------------------------------ 3. parcours complet --- */
section("3. Parcours complet : upload → registre → occupation");
const statutAvant = await clientA.rpc("establishment_storage_status", { p_establishment_id: etabA });
const avant = statutAvant.data ?? {};
vrai(avant.used_bytes === 0, "Avant : aucune occupation enregistrée", String(avant.used_bytes));

const resultat = await uploadFichierStockage(transportA, {
  establishmentId: etabA,
  categorie: "devis",
  fichier: { nom: "Facture Chèque 42.pdf", taille: 4096, corps: new Uint8Array([9]) },
});
vrai(resultat.ok, "Upload via le module de raccordement", JSON.stringify(resultat).slice(0, 160));
if (resultat.ok) {
  vrai(resultat.bucket === BUCKET_ETABLISSEMENTS, "Le bucket utilisé est le bucket privé", resultat.bucket);
  vrai(resultat.chemin.startsWith(`${etabA}/devis/`), "Le chemin respecte le format {etab}/{catégorie}/{fichier}", resultat.chemin);
  vrai(resultat.alerte === "ok", "Aucune alerte à 4 Ko sur 1 Go", resultat.alerte);
}

const statutApres = await clientA.rpc("establishment_storage_status", { p_establishment_id: etabA });
const apres = statutApres.data ?? {};
vrai(apres.used_bytes === 4096, "Le registre compte exactement la taille réelle", String(apres.used_bytes));
vrai(apres.categories?.devis === 4096, "L'occupation est ventilée par catégorie", JSON.stringify(apres.categories));
vrai(apres.suppression_automatique === false, "Le serveur confirme qu'aucune suppression automatique n'est active");

const registre = psqlAdmin(
  `select category || '|' || bucket_id || '|' || size_bytes::text from public.establishment_storage_files where establishment_id='${etabA}'`,
).stdout.split("\n").filter(Boolean);
vrai(registre.length === 1, "Une seule ligne au registre", registre.join(", "));
vrai(registre[0]?.startsWith("devis|etablissements|4096"), "La ligne contient catégorie, bucket et taille", registre[0] ?? "");

/* ---------------------------------------------- 4. quota : refus AVANT dépôt --- */
section("4. Le quota est contrôlé AVANT le dépôt");
const petitQuota = {
  quota_go: 1,
  quota_mb: 1024,
  used_bytes: 1024 * 1024 * 1024,
  used_go: 1,
  percent: 100,
  alert: "alerte_95",
  categories: {},
  seuils: { alerte_80: 80, alerte_95: 95 },
  suppression_automatique: false,
};
const refus = verifierQuota(petitQuota, 1024);
vrai(!refus.ok && refus.refus.code === "QUOTA_DEPASSE", "Un dépôt qui dépasse le quota est refusé", refus.ok ? "accepté" : refus.refus.code);
const refusNonConfigure = verifierQuota({ ...petitQuota, quota_mb: null }, 10);
vrai(!refusNonConfigure.ok && refusNonConfigure.refus.code === "QUOTA_NON_CONFIGURE", "Un quota non configuré bloque le dépôt", refusNonConfigure.ok ? "accepté" : refusNonConfigure.refus.code);

const avantDepot = Number(psqlAdmin(`select count(*)::int as n from storage.objects`).stdout.split("\n")[0]);
const resultatRefus = await uploadFichierStockage(transportA, {
  establishmentId: etabA,
  categorie: "photos_vehicules",
  fichier: { nom: "photo.jpg", taille: 10, corps: new Uint8Array([1]) },
  statut: petitQuota,
});
const apresDepot = Number(psqlAdmin(`select count(*)::int as n from storage.objects`).stdout.split("\n")[0]);
vrai(!resultatRefus.ok && resultatRefus.code === "QUOTA_DEPASSE", "Le module refuse le dépôt hors quota", resultatRefus.ok ? "accepté" : resultatRefus.code);
vrai(avantDepot === apresDepot, "AUCUN objet n'a été déposé lors du refus", `${avantDepot} → ${apresDepot}`);

/* ------------------------------------------- 5. alerte 95 % sans blocage --- */
section("5. Les seuils 80 / 95 % alertent sans rien supprimer");
// L'alerte est calculée sur l'occupation APRÈS le dépôt (c'est l'état que
// l'utilisateur verra), pas sur l'occupation avant.
const quotaOctets = 1024 * 1024 * 1024;
const tailleTest = 1024;
const statut = (usedBytes) => ({
  quota_go: 1,
  quota_mb: 1024,
  used_bytes: usedBytes,
  used_go: usedBytes / (1024 * 1024 * 1024),
  percent: (usedBytes / quotaOctets) * 100,
  alert: "ok",
  categories: {},
  seuils: { alerte_80: 80, alerte_95: 95 },
  suppression_automatique: false,
});
const alerte95 = verifierQuota(statut(Math.floor(0.95 * quotaOctets) - tailleTest), tailleTest);
vrai(
  alerte95.ok && alerte95.alerte === "alerte_95",
  "À 95 % après dépôt, l'upload est accepté mais signalé",
  alerte95.ok ? `${alerte95.alerte} (${alerte95.projetPercent} %)` : "refusé",
);
vrai(alerte95.ok && Number(alerte95.projetPercent) === 95, "Le pourcentage projeté vaut exactement 95 %", String(alerte95.ok ? alerte95.projetPercent : "—"));
const alerte80 = verifierQuota(statut(Math.floor(0.8 * quotaOctets) - tailleTest), tailleTest);
vrai(
  alerte80.ok && alerte80.alerte === "alerte_80",
  "À 80 % après dépôt, l'upload est accepté mais signalé",
  alerte80.ok ? `${alerte80.alerte} (${alerte80.projetPercent} %)` : "refusé",
);
const normal = verifierQuota(statut(10 * 1024 * 1024), tailleTest);
vrai(normal.ok && normal.alerte === "ok", "Sous 80 %, aucune alerte", normal.ok ? normal.alerte : "refusé");
const alerte100 = verifierQuota(statut(quotaOctets - 512), tailleTest);
vrai(
  !alerte100.ok && alerte100.refus.code === "QUOTA_DEPASSE",
  "Au-delà de 100 %, le dépôt est refusé (aucun fichier déposé)",
  alerte100.ok ? "accepté" : alerte100.refus.code,
);

/* ----------------------------------------------- 6. retrait logique --- */
section("6. Le retrait est LOGIQUE : le document physique est conservé");
const cheminRetire = resultat.ok ? resultat.chemin : "";
const retire = await transportA.retire(BUCKET_ETABLISSEMENTS, cheminRetire);
vrai(retire.ok, "Le retrait logique est accepté");
const ligne = psqlAdmin(
  `select (deleted_at is not null)::text from public.establishment_storage_files where bucket_id='${BUCKET_ETABLISSEMENTS}' and object_path=${literal(cheminRetire)}`,
).stdout.trim();
vrai(ligne === "true", "La ligne du registre est marquée retirée (deleted_at)");
const objetPhysique = psqlAdmin(
  `select count(*)::int as n from storage.objects where bucket_id='${BUCKET_ETABLISSEMENTS}' and name=${literal(cheminRetire)}`,
).stdout.split("\n")[0];
vrai(Number(objetPhysique) === 1, "Le fichier physique est TOUJOURS présent : rien n'est supprimé", `${objetPhysique} objet(s)`);
const occupationApresRetrait = await clientA.rpc("establishment_storage_status", { p_establishment_id: etabA });
vrai((occupationApresRetrait.data ?? {}).used_bytes === 0, "L'occupation ne compte plus le fichier retiré", String((occupationApresRetrait.data ?? {}).used_bytes));

/* ------------------------------------- 7. aucune suppression automatique --- */
section("7. Aucune suppression automatique n'existe");
const policiesDelete = psqlAdmin(
  `select count(*)::int as n from pg_policies where schemaname='storage' and tablename='objects' and cmd='DELETE'`,
).stdout.split("\n")[0];
vrai(Number(policiesDelete) === 0, "Aucune policy DELETE sur storage.objects");
const deleteRegistre = psqlAdmin(
  `select count(*)::int as n from pg_policies where schemaname='public' and tablename='establishment_storage_files' and cmd='DELETE'`,
).stdout.split("\n")[0];
vrai(Number(deleteRegistre) === 0, "Aucune policy DELETE sur le registre des quotas");
const privilegeDelete = psqlAdmin(
  `select has_table_privilege('authenticated','public.establishment_storage_files','DELETE')::text`,
).stdout.trim();
vrai(privilegeDelete === "false", "Le rôle authenticated ne peut pas supprimer une ligne du registre", privilegeDelete);

/* ---------------------------------------------- 8. Super Admin : périmètre --- */
section("8. Le Super Admin conserve un accès transversal");
const transportAdmin = transportLocal(clientAdmin);
const depotAdmin = await transportAdmin.upload(BUCKET_ETABLISSEMENTS, `${etabB}/autres/1700000001-admin.pdf`, fichier);
vrai(depotAdmin.ok, "Le Super Admin peut déposer dans n'importe quel dossier", depotAdmin.error ?? "");

/* ----------------------------------------------------------- nettoyage --- */
section("9. Nettoyage de la base locale");
const nettoyage = psqlAdmin(`
  begin;
  delete from public.audit_log where establishment_id in (select id from public.establishments where slug like 'auto-d-st-%');
  delete from public.permissions where establishment_id in (select id from public.establishments where slug like 'auto-d-st-%');
  delete from public.subscriptions where establishment_id in (select id from public.establishments where slug like 'auto-d-st-%');
  delete from public.establishment_storage_files where establishment_id in (select id from public.establishments where slug like 'auto-d-st-%');
  delete from storage.objects where name like '${etabA}/%' or name like '${etabB}/%';
  delete from public.profiles where id in (select id from auth.users where email like 'auto-d-st-%');
  delete from auth.users where email like 'auto-d-st-%';
  delete from public.establishments where slug like 'auto-d-st-%';
  commit;
`);
vrai(nettoyage.code === 0, "Fixtures supprimées", nettoyage.message ?? "");

console.log(`\n=== VERDICT : ${ok} contrôle(s) OK, ${ko} échec(s) ===`);
if (echecs.length) {
  console.log("Échecs :");
  for (const e of echecs) console.log(`  - ${e}`);
}
if (JSON_OUT) {
  writeFileSync(JSON_OUT, JSON.stringify({ date: new Date().toISOString(), base: "local (PostgreSQL 18, migrations du dépôt + émulation storage)", ok, ko, echecs, preuves }, null, 2), "utf8");
  console.log(`Preuve écrite : ${JSON_OUT}`);
}
process.exit(ko === 0 ? 0 : 1);
