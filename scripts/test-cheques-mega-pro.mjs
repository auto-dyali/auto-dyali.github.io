/**
 * AUTO DYALI — Tests STATIQUES (aucune application distante) du chantier
 * Chèques MEGA PRO : migrations 0052/0053/0054, helper photo privée,
 * câblage UI/TS sans data URL persistée, RPC fournisseur atomique.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const racine = join(here, "..");
const lire = (p) => readFileSync(join(racine, p), "utf8");

const m0052 = lire("supabase/migrations/0052_cheques_mega_pro_PREPARED_NOT_APPLIED.sql");
const m0053 = lire("supabase/migrations/0053_supplier_payment_cheque_atomic_PREPARED_NOT_APPLIED.sql");
const m0054 = lire("supabase/migrations/0054_cheque_photo_storage_private_PREPARED_NOT_APPLIED.sql");
const m0055 = lire("supabase/migrations/0055_cheques_acl_hardening_PREPARED_NOT_APPLIED.sql");
const suppliers = lire("src/components/suppliers-module.tsx");
const pos = lire("src/components/pos/PosMaquette.tsx");
const cheques = lire("src/components/cheques-module.tsx");
const liaison = lire("src/modules/new-pos/services/cheques-liaison.ts");
const photo = lire("src/lib/cheque-photo.ts");

function argsSignature(sql, nom) {
  const re = new RegExp(`create or replace function public\\.${nom}\\(([\\s\\S]*?)\\)\\s*returns`, "i");
  const m = re.exec(sql);
  assert.ok(m, `signature ${nom} introuvable`);
  return m[1].split(",").map((x) => x.trim()).filter(Boolean);
}

test("0053 : RPC atomique fournisseur — signature sans p_client_id, photo privée, dates dépôt", () => {
  const args = argsSignature(m0053, "registrer_paiement_facture_avec_cheque");
  assert.equal(args.length, 18, `18 paramètres attendus, reçu ${args.length}`);
  assert.equal(args.some((a) => /\bp_client_id\b/.test(a)), false);
  for (const attendu of [
    "p_cheque_photo_bucket text",
    "p_cheque_photo_path text",
    "p_cheque_photo_captured_at timestamptz",
    "p_cheque_deposit_planned_date date",
    "p_cheque_deposit_actual_date date",
  ]) {
    assert.ok(args.includes(attendu), `paramètre manquant: ${attendu}`);
  }
  assert.equal(/p_cheque_photo_url/.test(m0053), false, "aucune URL/data URL photo acceptée");
  assert.match(m0053, /security definer/);
  assert.match(m0053, /set search_path = pg_catalog, public/);
  assert.match(m0053, /supplier_invoice_id = v_inv\.id/);
  assert.match(m0053, /direction = 'emis_fournisseur'/);
  assert.match(m0053, /for update/);
  assert.match(m0053, /contestee/);
  assert.match(m0053, /already_recorded/);
  assert.match(m0053, /v_profile\.role not in \('manager','saas_admin'\)/);
});

test("0053 : grants alignés sur la signature exacte (18 args) et pas d'EXECUTE public", () => {
  const sig = "uuid, numeric, date, text, text, text, text, text, text, date, date, text, text, text, timestamptz, date, date, text";
  assert.ok(m0053.includes(`revoke all on function public.registrer_paiement_facture_avec_cheque(${sig}) from public`));
  assert.ok(m0053.includes(`revoke execute on function public.registrer_paiement_facture_avec_cheque(${sig}) from anon`));
  assert.ok(m0053.includes(`grant execute on function public.registrer_paiement_facture_avec_cheque(${sig}) to authenticated`));
  const nbArgsSig = sig.split(",").length;
  const nbArgsRpc = argsSignature(m0053, "registrer_paiement_facture_avec_cheque").length;
  assert.equal(nbArgsSig, nbArgsRpc);
});

test("0053 : validation photo privée (bucket cheque-docs + chemin établissement) et pas d'image_url", () => {
  assert.match(m0053, /v_bucket <> 'cheque-docs'/);
  assert.match(m0053, /v_path not like \(v_profile\.establishment_id::text \|\| '\/cheques\/%'\)/);
  const callInsert = m0053.slice(m0053.indexOf("insert into public.cheques"));
  assert.equal(/p_cheque_photo_url/.test(callInsert), false);
  assert.match(callInsert, /photo_storage_bucket, photo_storage_path, photo_captured_at/);
  assert.match(callInsert, /image_url, notes, created_by, direction/);
  assert.match(callInsert, /'emis_fournisseur', p_cheque_deposit_planned_date, p_cheque_deposit_actual_date, v_uid/);
});

test("0053 : drop de l'ancienne RPC sur la signature EXACTE 18 args (pas 15)", () => {
  const sig18 = "uuid, numeric, date, text, text, text, text, text, text, date, date, text, text, text, timestamptz, date, date, text";
  assert.ok(
    m0053.includes(`drop function if exists public.registrer_paiement_facture_avec_cheque(${sig18});`),
    "drop function doit utiliser la signature exacte de 18 args",
  );
  assert.equal(/drop function if exists public\.registrer_paiement_facture_avec_cheque\(uuid, numeric, date, text, text, text, text, text, text, date, date, text, text, text, uuid\)/.test(m0053), false);
});

test("0053 : enveloppes POS atomiques (vente + chèque central, intervention)", () => {
  assert.match(m0053, /create or replace function public\.create_pos_sale_v2_avec_cheques\(/);
  assert.match(m0053, /create or replace function public\.pos_checkout_intervention_avec_cheques\(/);
  assert.match(m0053, /create or replace function public\._cheques_pos_inserer\(/);
  // helper interne JAMAIS exposé aux rôles applicatifs
  assert.ok(m0053.includes("revoke execute on function public._cheques_pos_inserer(uuid, uuid, uuid, jsonb) from anon, authenticated"));
  assert.equal(/grant execute on function public\._cheques_pos_inserer/.test(m0053), false, "_cheques_pos_inserer ne doit recevoir aucun EXECUTE");
  // RPC publiques accordées à authenticated uniquement
  assert.ok(m0053.includes("grant execute on function public.create_pos_sale_v2_avec_cheques(text, uuid, uuid, uuid, jsonb, jsonb) to authenticated"));
  assert.ok(m0053.includes("grant execute on function public.pos_checkout_intervention_avec_cheques(uuid, text, jsonb) to authenticated"));
  // atomicité : la vente appelle la RPC existante PUIS insère les chèques
  assert.match(m0053, /v_sale := public\.create_pos_sale_v2\(/);
  assert.match(m0053, /v_nb := public\._cheques_pos_inserer\(v_sale, v_est, p_client_id, p_payments\)/);
  assert.match(m0053, /v_res := public\.pos_checkout_intervention\(p_intervention_id, p_reference, p_payments\)/);
  // rejeu idempotent intervention : jamais de doublon de chèque
  assert.match(m0053, /coalesce\(\(v_res->>'idempotent'\)::boolean, false\) is true/);
  // anti-doublon normalisé + photo privée contrôlée côté serveur
  assert.match(m0053, /lower\(btrim\(c\.number\)\) = lower\(v_numero\)/);
  assert.match(m0053, /lower\(btrim\(c\.number\)\) = lower\(v_num\)/);
  assert.match(m0053, /v_path not like \(p_establishment_id::text \|\| '\/cheques\/%'\)/);
  assert.match(m0053, /v_bucket <> 'cheque-docs'/);
  // aucun chèque inséré => erreur (jamais de vente sans chèque central)
  assert.match(m0053, /if v_nb < 1 then/);
  // rollback préparé pour les 3 nouvelles fonctions
  assert.match(m0053, /drop function if exists public\.pos_checkout_intervention_avec_cheques\(uuid, text, jsonb\)/);
  assert.match(m0053, /drop function if exists public\.create_pos_sale_v2_avec_cheques\(text, uuid, uuid, uuid, jsonb, jsonb\)/);
  assert.match(m0053, /drop function if exists public\._cheques_pos_inserer\(uuid, uuid, uuid, jsonb\)/);
});

test("0054 : index unique GLOBAL des chèques émis fournisseur (anti-course)", () => {
  assert.match(m0054, /cheques_emis_fournisseur_number_unique/);
  assert.match(m0054, /on public\.cheques\(establishment_id, lower\(btrim\(number\)\)\)/);
  assert.match(m0054, /where direction = 'emis_fournisseur' and btrim\(coalesce\(number, ''\)\) <> ''/);
  // pré-contrôle doublons AVANT création de l'index
  assert.match(m0054, /ARRÊT 0054 : doublons de numéro de chèque émis par établissement/);
  assert.match(m0054, /having count\(\*\) > 1/);
});

test("Client POS : chemin atomique 0053 privilégié, repli legacy documenté, file offline complète", () => {
  const sales = lire("src/modules/new-pos/services/sales.service.ts");
  assert.match(sales, /create_pos_sale_v2_avec_cheques/);
  assert.match(sales, /aReglementCheque/);
  assert.match(sales, /paiementsPourRpcAtomique/);
  assert.match(sales, /photoStorageBucket/);
  // rejeu idempotent sur référence dupliquée
  assert.match(sales, /deja_enregistree/);
  // la file offline conserve les détails chèque COMPLETS (pas de stripping)
  assert.match(sales, /empiler\(p\)/);
  assert.equal(/empiler\(\{ \.\.\.p, payments: paiementsRpc \}\)/.test(sales), false);

  const inter = lire("src/modules/interventions/services/intervention.service.ts");
  assert.match(inter, /pos_checkout_intervention_avec_cheques/);
  assert.match(inter, /PGRST202/);
  assert.match(inter, /photoStoragePath/);

  // le détail du chèque (photo privée incluse) est transmis au checkout intervention
  assert.match(pos, /cheque: r\.cheque/);
  assert.match(pos, /mode === 'cheque' && r\.cheque/);
});

test("0052 : colonnes et statuts chèques fournisseurs préparés, non appliqués", () => {
  for (const col of ["direction", "supplier_id", "supplier_invoice_id", "supplier_payment_id", "photo_storage_bucket", "photo_storage_path", "photo_captured_at", "series"]) {
    assert.match(m0052, new RegExp(`add column if not exists ${col}\\b`));
  }
  for (const st of ["prepare", "emis", "remis", "en_attente_debit", "debite", "remis_fournisseur"]) {
    assert.ok(m0052.includes(`'${st}'`), `statut ${st} manquant`);
  }
  assert.match(m0052, /PREPARED_NOT_APPLIED/);
});

test("0054 : bucket cheque-docs privé, policies par établissement et anti-doublon", () => {
  assert.match(m0054, /values \(\s*'cheque-docs', 'cheque-docs', false, 8388608/);
  for (const policy of ["cheque_docs_select_own", "cheque_docs_insert_own", "cheque_docs_update_own", "cheque_docs_delete_own"]) {
    assert.match(m0054, new RegExp(`create policy ${policy} on storage\\.objects`));
  }
  assert.match(m0054, /public\.current_establishment_id\(\)::text/);
  assert.match(m0054, /public\.is_saas_admin\(\)/);
  assert.match(m0054, /cheques_supplier_payment_unique/);
  assert.match(m0054, /cheques_supplier_invoice_number_unique/);
  assert.match(m0054, /cheques_no_data_url_image/);
  assert.match(m0054, /not ilike 'data:%'/);
  assert.match(m0054, /PREPARED_NOT_APPLIED/);
});

test("Photo privée : plus de persistance data URL ni FileReader dans les flux chèques", () => {
  for (const [nom, src] of [["suppliers", suppliers], ["pos", pos], ["cheques", cheques], ["liaison", liaison]]) {
    assert.equal(/readAsDataURL/.test(src), false, `${nom} utilise encore FileReader.readAsDataURL`);
    assert.equal(/photoDataUrl/.test(src), false, `${nom} référence encore photoDataUrl`);
  }
  assert.match(liaison, /photo_storage_bucket/);
  assert.match(liaison, /photo_storage_path/);
  assert.match(liaison, /photo_captured_at/);
  assert.match(liaison, /deleteChequePhoto/);
  assert.match(photo, /CHEQUE_DOCS_BUCKET = "cheque-docs"/);
  assert.match(photo, /createSignedUrl/);
});

test("Fournisseur : appel RPC 0053 avec bucket/path/captured_at et nettoyage si échec", () => {
  assert.match(suppliers, /supabase\.rpc\("registrer_paiement_facture_avec_cheque"/);
  assert.match(suppliers, /p_cheque_photo_bucket: uploaded\?\.bucket \?\? null/);
  assert.match(suppliers, /p_cheque_photo_path: uploaded\?\.storagePath \?\? null/);
  assert.match(suppliers, /p_cheque_photo_captured_at: uploaded\?\.capturedAt \?\? null/);
  assert.match(suppliers, /p_cheque_deposit_planned_date: chequeDetails\.dateRemise/);
  assert.match(suppliers, /p_cheque_deposit_actual_date: chequeDetails\.dateDebit/);
  assert.match(suppliers, /if \(uploaded\) await deleteChequePhoto\(uploaded\.storagePath, uploaded\.bucket\)/);
  assert.match(suppliers, /RPC atomique 0053 non déployé/);
});

test("Registre chèques : statuts 0052, photo privée + URL signée, filtres dates FR", () => {
  for (const st of ["prepare", "emis", "remis", "en_attente_debit", "debite"]) {
    assert.ok(cheques.includes(`"${st}"`), `statut UI ${st} manquant`);
  }
  assert.match(cheques, /signedUrlForChequePhoto/);
  assert.match(cheques, /uploadChequePhoto/);
  assert.match(cheques, /deleteChequePhoto/);
  assert.match(cheques, /Période du/);
  assert.equal(/<input type="date"/.test(cheques), false);
});

test("0055 : durcissement ACL fonctions chèques (préparé, non appliqué, sans DML)", () => {
  assert.match(m0055, /PREPARED/);
  // generate_cheque_reminders : service_role uniquement (Edge Function cheque-reminders)
  assert.ok(m0055.includes("revoke execute on function public.generate_cheque_reminders(uuid) from public, anon, authenticated"));
  assert.ok(m0055.includes("grant execute on function public.generate_cheque_reminders(uuid) to service_role"));
  // cheques_echeances_proches : app authentifiée + service_role, anon retiré
  assert.ok(m0055.includes("revoke execute on function public.cheques_echeances_proches() from public, anon"));
  assert.ok(m0055.includes("grant execute on function public.cheques_echeances_proches() to authenticated, service_role"));
  // guard_cheque_sensitive_update : trigger uniquement, EXECUTE appelant retiré
  assert.ok(m0055.includes("revoke execute on function public.guard_cheque_sensitive_update() from public, anon, authenticated"));
  // Aucun DML : la migration ne touche qu'aux ACL (les commentaires sont exclus)
  assert.equal(/^\s*(insert\s+into|update\s|delete\s+from)/im.test(m0055), false, "0055 ne doit contenir aucun DML");
  // Rollback associé présent
  const rb = lire("supabase/rollbacks/auto-d/0055_cheques_acl_hardening_PREPARED_NOT_APPLIED.sql");
  assert.match(rb, /ROLLBACK 0055/);
});

test("Banques Maroc : catalogue typé (catégories, fenêtres, aliases) + optgroups UI", () => {
  const banques = lire("src/lib/banques-maroc.ts");
  // Catégories métier + statuts de vérification honnêtes
  assert.match(banques, /"conventionnelle"/);
  assert.match(banques, /"participative"/);
  assert.match(banques, /"fenetre_participative"/);
  assert.match(banques, /"autre_etablissement"/);
  assert.match(banques, /verifie_officiel/);
  assert.match(banques, /verifie_precedent/);
  assert.match(banques, /a_verifier_externe/);
  // Fenêtres participatives rattachées à leur banque mère (sites officiels, 30/12/2026)
  assert.match(banques, /banqueMere: "Crédit du Maroc"/);
  assert.match(banques, /banqueMere: "BMCI"/);
  // Recherche tolérante aux accents et à la casse
  assert.match(banques, /normaliserRechercheBanque/);
  assert.match(banques, /normalize\("NFD"\)/);
  // Entrées non bancaires retirées : AFMA (assurance, afma.ma consulté) et BTI dupliqué
  assert.equal(/id: "afma"/.test(banques), false, "AFMA n'est pas une banque — entrée retirée");
  assert.equal(/id: "bti"/.test(banques), false, "BTI Bank — entrée dupliquée retirée");
  // Domaine officiel Bank Assafa corrigé (.com)
  assert.match(banques, /https:\/\/www\.bankassafa\.com\//);
  // Umnia Bank : domaine officiel umnia.bank.ma vérifié (snippets officiels 30/12/2026)
  assert.match(banques, /https:\/\/www\.umnia\.bank\.ma\//);
  // Réintégration (décision utilisateur 30/12/2026) : les 4 établissements sont
  // PRÉSENTS dans le référentiel, en statut « a_verifier_externe » distinct.
  const nbAVerifier = (banques.match(/statut: "a_verifier_externe"/g) ?? []).length;
  assert.equal(nbAVerifier, 4, "exactement 4 établissements en statut « à vérifier »");
  for (const id of ["bab", "alyousr", "bankalkaram", "daralmalk"]) {
    assert.match(banques, new RegExp(`id: "${id}"`), `id ${id} manquant du référentiel`);
  }
  // Traçabilité des tentatives de vérification (décision utilisateur tracée)
  assert.match(banques, /TENTATIVES_VERIFICATION_BANQUES/);
  for (const nom of ["Banque Al-Amal", "Bank Al Yousr", "Bank Al Karam", "Dar Al Amane"]) {
    assert.ok(banques.includes(`nom: "${nom}`), `${nom} doit figurer dans la traçabilité des tentatives`);
  }
  const nbDateDecision = (banques.match(/dateDecision: "2026-12-30"/g) ?? []).length;
  assert.equal(nbDateDecision, 4, "4 établissements tracés avec date de décision");
  assert.ok((banques.match(/RÉINTÉGRÉE/g) ?? []).length >= 4, "décision de réintégration tracée");
  // Groupe select « À vérifier » distinct (jamais mélangé aux émetteurs confirmés)
  assert.match(banques, /LIBELLE_GROUPE_A_VERIFIER/);
  assert.match(banques, /categorie: "a_verifier"/);
  assert.match(banques, /À VÉRIFIER \(éligibilité non confirmée\)/);
  // Les 4 sélecteurs banque UI rendent des <optgroup> par catégorie
  for (const [nom, src] of [["pos", pos], ["cheques", cheques], ["suppliers", suppliers]]) {
    assert.match(src, /banquePourSelect\(\)\.map/, `${nom} n'utilise pas banquePourSelect()`);
    assert.match(src, /<optgroup key=\{g\.categorie\} label=\{g\.label\}>/, `${nom} n'utilise pas d'optgroup`);
  }
});

test("Dates métier : tous les champs hors exceptions justifiées passent par ChampDateFr", () => {
  for (const p of [
    "src/components/crm-module.tsx",
    "src/components/quotes-module.tsx",
    "src/components/atelier-module.tsx",
    "src/components/suppliers-module.tsx",
  ]) {
    const src = lire(p);
    assert.equal(/type="date"/.test(src), false, `${p} contient encore un input date natif`);
    assert.match(src, /ChampDateFr/);
  }
});
