#!/usr/bin/env node
/**
 * AUTO_D — Tests d'intégration du parcours de retour POS contre une VRAIE base.
 *
 * Ce harness exécute le VRAI code de production (`retournerVente` de
 * `src/modules/new-pos/services/sales.service.ts`) contre une instance
 * PostgreSQL locale migrée avec les migrations DU DÉPÔT (RLS, policies
 * restrictives, RPC SECURITY DEFINER, contraintes : tout est réel).
 *
 * Aucun contact réseau distant : la base vit dans le répertoire temporaire
 * local (`scripts/pos-local-pg.sh`).
 *
 * Deux modes, exécutés successivement par le script appelant :
 *   • « RPC »   : la migration B-02 est appliquée → le service passe par
 *                 `refund_pos_sale` (contrôle de rôle serveur, atomique) ;
 *   • « REPLI » : la migration B-02 est retirée → le service utilise le
 *                 repli client (défense en profondeur) — c'est le mode
 *                 « base non migrée » d'une cible existante.
 *
 * IT-11 (rôle employee) est exécuté dans les DEUX modes : il mesure l'écart
 * entre « base migrée » et « base non migrée » — c'est la démonstration
 * chiffrée de la faille B-02 et de sa fermeture.
 *
 * Usage :
 *   node --import ./scripts/register-alias.mjs scripts/test-pos-return-local.mjs
 *   node --import ./scripts/register-alias.mjs scripts/test-pos-return-local.mjs --out=preuve.json
 */
import { writeFileSync } from "node:fs";
import { creerClientLocal, creerFixtures, nettoyerFixtures, psqlAdmin } from "./pos-local-pg-client.mjs";

const { retournerVente } = await import("@/modules/new-pos/services/sales.service");

const ARGS = process.argv.slice(2);
const JSON_OUT = ARGS.find((a) => a.startsWith("--out="))?.slice(6) ?? "";

let ok = 0, ko = 0;
const echecs = [];
const preuves = [];

function vrai(cond, libelle, detail = "") {
  if (cond) { ok++; console.log(`  ✓ ${libelle}${detail ? ` — ${detail}` : ""}`); }
  else { ko++; echecs.push(libelle); console.log(`  ✗ ${libelle}${detail ? ` — ${detail}` : ""}`); }
  return cond;
}
function egal(obtenu, attendu, libelle) {
  const a = JSON.stringify(obtenu), b = JSON.stringify(attendu);
  if (a === b) { ok++; console.log(`  ✓ ${libelle} (${a})`); }
  else { ko++; echecs.push(`${libelle} — attendu ${b}, obtenu ${a}`); console.log(`  ✗ ${libelle} — attendu ${b}, obtenu ${a}`); }
  return a === b;
}

/* --------------------------------------------------------------- contexte --- */
const rpcDisponible = (() => {
  const r = psqlAdmin(
    "select count(*)::int as n from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='refund_pos_sale'",
  );
  return r.code === 0 && Number(r.stdout.split("\n")[0]) > 0;
})();
/** Type RÉEL de `products.stock` (B-03) : integer ou numeric(12,2). */
const TYPE_STOCK = (() => {
  const r = psqlAdmin(
    `select format_type(a.atttypid, a.atttypmod)
       from pg_attribute a
      where a.attrelid = 'public.products'::regclass
        and a.attname = 'stock' and not a.attisdropped`,
  );
  return (r.stdout || "inconnu").trim();
})();
const STOCK_EXACT = TYPE_STOCK.startsWith("numeric");
const MODE = rpcDisponible ? "RPC" : "REPLI";
console.log(`\n═══ AUTO_D — tests d'intégration du retour POS (base PostgreSQL locale) ═══`);
console.log(`Mode : ${MODE} — ${MODE === "RPC" ? "RPC serveur refund_pos_sale appliquée" : "RPC absente → repli client"}`);
console.log(`Type products.stock : ${TYPE_STOCK} — ${STOCK_EXACT ? "compteur exact (B-03 appliqué)" : "compteur entier (dérive mesurée)"}\n`);

const fx = creerFixtures({ prefixe: `auto-d-${Date.now()}` });
const clientMgr = creerClientLocal({ userId: fx.managerId, email: "manager@test.local", role: "manager" });
const clientEmp = creerClientLocal({ userId: fx.employeId, email: "employee@test.local", role: "employee" });

/* --------------------------------------------------------------- helpers --- */
const prefixe = `IT-${Date.now()}`;
const produits = [];
const ventes = [];

async function creerProduit(sku, name, stock) {
  const { data, error } = await clientMgr.from("products").insert({
    establishment_id: fx.etabId, sku, name, category: "piece", unit: "unité",
    sale_price: 50, tax_rate: 20, min_stock: 0, is_active: true, stock,
  }).select("*").single();
  if (error) throw new Error(`création produit : ${error.message}`);
  produits.push(data.id);
  return data;
}

async function creerVente(reference, items, total, paid, status) {
  const { data: vente, error: eV } = await clientMgr.from("sales").insert({
    establishment_id: fx.etabId, reference, status, subtotal: total, discount: 0,
    tax_total: 0, total, paid_total: paid,
  }).select("*").single();
  if (eV) throw new Error(`création vente : ${eV.message}`);
  ventes.push(vente.id);
  const lignes = items.map((i) => ({
    establishment_id: fx.etabId, sale_id: vente.id, product_id: i.product_id, service_id: null,
    label: i.label, quantity: i.quantity, unit_price: i.unit_price, tax_rate: 20, discount: 0,
  }));
  const { error: eI } = await clientMgr.from("sale_items").insert(lignes);
  if (eI) throw new Error(`création lignes : ${eI.message}`);
  if (paid > 0) {
    const { error: eP } = await clientMgr.from("payments").insert({
      establishment_id: fx.etabId, sale_id: vente.id, method: "cash", amount: paid,
      received_by: fx.managerId,
    });
    if (eP) throw new Error(`création paiement : ${eP.message}`);
  }
  return vente;
}

const lireVente = (id) => clientMgr.from("sales").select("*").eq("id", id).single().then((r) => r.data);
const lireProduit = (id) => clientMgr.from("products").select("stock").eq("id", id).single().then((r) => r.data);
const mouvements = (reference) => clientMgr.from("stock_movements").select("*").eq("reference", `RET-${reference}`).then((r) => r.data ?? []);
const paiements = (saleId) => clientMgr.from("payments").select("*").eq("sale_id", saleId).then((r) => r.data ?? []);
const audits = (saleId) => clientMgr.from("audit_log").select("*").eq("entity_id", saleId).then((r) => r.data ?? []);

async function compteurs() {
  const t = async (nom) => {
    const r = await clientMgr.from(nom).select("*", { count: "exact", head: true });
    return r.count ?? 0;
  };
  return {
    sales: await t("sales"), sale_items: await t("sale_items"), payments: await t("payments"),
    stock_movements: await t("stock_movements"), audit_log: await t("audit_log"),
  };
}

/* ------------------------------------------------------------------- Tests --- */
try {
  /* ---------------- IT-01 : retour d'une vente payée ---------------- */
  console.log("IT-01 (T-F-02) — retour d'une vente payée");
  const p1 = await creerProduit(`${prefixe}-P1`, "Produit test retour A", 10);
  const v1 = await creerVente(`${prefixe}-V1`, [{ product_id: p1.id, quantity: 2, label: "Produit test retour A", unit_price: 50 }], 100, 100, "paid");
  const res1 = await retournerVente(v1.id, v1.reference, "  Produit   défectueux  ", clientMgr);
  vrai(res1.ok, "retour accepté");
  egal(res1.motif, "Produit défectueux", "motif normalisé renvoyé");
  if (MODE === "RPC") vrai(res1.viaRpc === true, "passage par la RPC serveur (contrôle de rôle)");
  const v1bis = await lireVente(v1.id);
  egal(v1bis.status, "refunded", "statut refunded");
  egal(Number(v1bis.paid_total), 0, "paid_total remis à 0");
  const mvt1 = await mouvements(v1.reference);
  egal(mvt1.length, 1, "1 mouvement de stock");
  egal(Number(mvt1[0]?.quantity), 2, "quantité réintégrée exacte");
  egal(mvt1[0]?.direction, "in", "direction 'in'");
  egal(mvt1[0]?.establishment_id, fx.etabId, "establishment_id renseigné");
  egal(mvt1[0]?.actor_id, fx.managerId, "actor_id renseigné");
  egal((await lireProduit(p1.id)).stock, 12, "stock réintégré (10 -> 12)");
  const pay1 = await paiements(v1.id);
  egal(pay1.filter((p) => Number(p.amount) < 0).length, 1, "1 remboursement tracé");
  egal(Number(pay1.find((p) => Number(p.amount) < 0)?.amount), -100, "remboursement = encaissé (100)");
  egal(pay1.find((p) => Number(p.amount) < 0)?.establishment_id, fx.etabId, "paiement avec establishment_id");
  const aud1 = await audits(v1.id);
  egal(aud1.length, 1, "1 entrée d'audit");
  egal(aud1[0]?.action, "pos_sale_refund", "action d'audit");
  egal(aud1[0]?.payload_json?.motif, "Produit défectueux", "motif persisté en base");
  egal(aud1[0]?.entity, "sale", "entité auditée = sale");
  preuves.push({ test: "IT-01", via: MODE === "RPC" ? "RPC" : "repli", ok: res1.ok });

  /* ---------------- IT-02 : second retour refusé ---------------- */
  console.log("\nIT-02 (T-F-02b) — second retour refusé");
  const avant = await compteurs();
  const res2 = await retournerVente(v1.id, v1.reference, "second essai", clientMgr);
  vrai(res2.ok === false, "second retour refusé");
  vrai(/déjà|annulée|refunded|remboursée/i.test(res2.erreur ?? ""), `motif de refus explicite (${res2.erreur})`);
  const apres = await compteurs();
  egal(apres.sales, avant.sales, "0 écriture supplémentaire (sales)");
  egal(apres.payments, avant.payments, "0 écriture supplémentaire (payments)");
  egal(apres.stock_movements, avant.stock_movements, "0 écriture supplémentaire (stock_movements)");
  egal(apres.audit_log, avant.audit_log, "0 écriture supplémentaire (audit_log)");

  /* ---------------- IT-03 : prestation seule ---------------- */
  console.log("\nIT-03 — prestation seule : aucun stock");
  const p3 = await creerProduit(`${prefixe}-P3`, "Produit test retour C", 5);
  const v3 = await creerVente(`${prefixe}-V3`, [{ product_id: null, quantity: 1, label: "Prestation", unit_price: 80 }], 80, 80, "paid");
  const res3 = await retournerVente(v3.id, v3.reference, "prestation annulée", clientMgr);
  vrai(res3.ok, "retour accepté");
  egal((await mouvements(v3.reference)).length, 0, "aucun mouvement de stock");
  egal((await lireProduit(p3.id)).stock, 5, "stock inchangé");
  egal(Number((await paiements(v3.id)).find((p) => Number(p.amount) < 0)?.amount), -80, "remboursement de l'encaissé");

  /* ---------------- IT-04 : vente partielle ---------------- */
  console.log("\nIT-04 — vente partielle : remboursement de l'encaissé");
  const p4 = await creerProduit(`${prefixe}-P4`, "Produit test retour D", 5);
  const v4 = await creerVente(`${prefixe}-V4`, [{ product_id: p4.id, quantity: 1, label: "Produit test retour D", unit_price: 100 }], 100, 60, "partial");
  const res4 = await retournerVente(v4.id, v4.reference, "partial", clientMgr);
  vrai(res4.ok, "retour accepté");
  egal(Number((await paiements(v4.id)).find((p) => Number(p.amount) < 0)?.amount), -60, "remboursement = 60 encaissés (pas 100)");
  egal((await lireVente(v4.id)).paid_total, 0, "paid_total remis à 0");

  /* ---------------- IT-05 : motif vide ---------------- */
  console.log("\nIT-05 — motif vide");
  const p5 = await creerProduit(`${prefixe}-P5`, "Produit test retour E", 5);
  const v5 = await creerVente(`${prefixe}-V5`, [{ product_id: p5.id, quantity: 1, label: "Produit test retour E", unit_price: 20 }], 20, 20, "paid");
  const res5 = await retournerVente(v5.id, v5.reference, "   ", clientMgr);
  vrai(res5.ok, "retour accepté");
  egal((await audits(v5.id))[0]?.payload_json?.motif, "Non précisé", "motif par défaut persisté");

  /* ---------------- IT-06 : motif sur-long ---------------- */
  console.log("\nIT-06 — motif sur-long");
  const p6 = await creerProduit(`${prefixe}-P6`, "Produit test retour F", 5);
  const v6 = await creerVente(`${prefixe}-V6`, [{ product_id: p6.id, quantity: 1, label: "Produit test retour F", unit_price: 20 }], 20, 20, "paid");
  const res6 = await retournerVente(v6.id, v6.reference, "X".repeat(400), clientMgr);
  vrai(res6.ok, "retour accepté");
  const motif6 = (await audits(v6.id))[0]?.payload_json?.motif ?? "";
  vrai(motif6.length <= 240, `motif borné (${motif6.length} caractères)`);

  /* ---------------- IT-07 : vente annulée ---------------- */
  console.log("\nIT-07 — vente annulée");
  const v7 = await creerVente(`${prefixe}-V7`, [{ product_id: null, quantity: 1, label: "Prestation", unit_price: 10 }], 10, 0, "cancelled");
  const res7 = await retournerVente(v7.id, v7.reference, "annulee", clientMgr);
  vrai(res7.ok === false, "retour refusé");
  egal((await mouvements(v7.reference)).length, 0, "aucun mouvement de stock");

  /* ---------------- IT-08 : quantité fractionnaire ---------------- */
  console.log("\nIT-08 — quantité fractionnaire (B-03)");
  const p8 = await creerProduit(`${prefixe}-P8`, "Produit test retour H", 10);
  const v8 = await creerVente(`${prefixe}-V8`, [{ product_id: p8.id, quantity: 2.5, label: "Produit test retour H", unit_price: 40 }], 100, 100, "paid");
  const res8 = await retournerVente(v8.id, v8.reference, "fractionnaire", clientMgr);
  vrai(res8.ok, "retour accepté");
  egal((await mouvements(v8.reference))[0]?.quantity, 2.5, "grand livre exact (2.5)");
  if (STOCK_EXACT) {
    // B-03 appliqué : le compteur physique porte la fraction → cycle exact.
    egal((await lireProduit(p8.id)).stock, 12.5, "stock exact (10 + 2.5)");
    egal(Number(res8.deriveStock ?? 0), 0, "dérive d'arrondi nulle (compteur numeric)");
    egal(Number((await audits(v8.id))[0]?.payload_json?.derive_stock ?? 0), 0, "dérive journalisée = 0");
  } else {
    // B-03 non appliqué : le compteur est entier → arrondi + dérive mesurée.
    egal((await lireProduit(p8.id)).stock, 13, "stock integer arrondi (10 -> 13, delta arrondi = 3)");
    // Convention de la dérive : « grand livre − delta appliqué sur le stock
    // entier » → 2.5 − 3 = −0.5 (le stock physique est 0.5 au-dessus du
    // grand livre). Valeur identique côté RPC et côté repli client.
    egal(Number(res8.deriveStock ?? 0), -0.5, "dérive d'arrondi mesurée et retournée (-0.5)");
    egal(Number((await audits(v8.id))[0]?.payload_json?.derive_stock ?? 0), -0.5, "dérive journalisée dans audit_log");
  }

  /* ---------------- IT-09 : quantité nulle ---------------- */
  console.log("\nIT-09 — quantité nulle");
  const p9 = await creerProduit(`${prefixe}-P9`, "Produit test retour I", 10);
  const v9 = await creerVente(`${prefixe}-V9`, [{ product_id: p9.id, quantity: 0, label: "Produit test retour I", unit_price: 10 }], 10, 10, "paid");
  const res9 = await retournerVente(v9.id, v9.reference, "ligne vide", clientMgr);
  vrai(res9.ok, "retour accepté");
  egal((await mouvements(v9.reference)).length, 0, "aucune réintégration");

  /* ---------------- IT-10 : vente non encaissée ---------------- */
  console.log("\nIT-10 — vente non encaissée");
  const p10 = await creerProduit(`${prefixe}-PA`, "Produit test retour J", 10);
  const v10 = await creerVente(`${prefixe}-VA`, [{ product_id: p10.id, quantity: 1, label: "Produit test retour J", unit_price: 30 }], 30, 0, "open");
  const res10 = await retournerVente(v10.id, v10.reference, "non encaisse", clientMgr);
  vrai(res10.ok, "retour accepté");
  egal((await paiements(v10.id)).filter((p) => Number(p.amount) < 0).length, 0, "aucun remboursement (rien encaissé)");
  egal((await lireVente(v10.id)).status, "refunded", "statut refunded");
  egal((await lireProduit(p10.id)).stock, 11, "stock réintégré (10 -> 11)");

  /* ---------------- IT-11 : rôle employee ---------------- */
  console.log("\nIT-11 — rôle « employee » : le contournement direct est-il possible ?");
  const p11 = await creerProduit(`${prefixe}-PE`, "Produit test retour K", 10);
  const v11 = await creerVente(`${prefixe}-VE`, [{ product_id: p11.id, quantity: 1, label: "Produit test retour K", unit_price: 40 }], 40, 40, "paid");

  // 11.a — l'employé appelle le service de remboursement
  const res11 = await retournerVente(v11.id, v11.reference, "tentative employé", clientEmp);
  vrai(res11.ok === false, "service de remboursement refusé pour l'employé");
  vrai(/manager/i.test(res11.erreur ?? ""), `message de refus explicite (${res11.erreur})`);
  egal((await lireVente(v11.id)).status, "paid", "la vente n'a pas été touchée");

  // 11.b — l'employé tente d'écrire DIRECTEMENT via l'API (contournement)
  const avant11 = await compteurs();
  const stockAvant = (await lireProduit(p11.id)).stock;

  const payDirect = await clientEmp.from("payments").insert({
    establishment_id: fx.etabId, sale_id: v11.id, method: "cash", amount: -40, received_by: fx.employeId,
  });
  const updDirect = await clientEmp.from("sales").update({ status: "refunded", paid_total: 0 }).eq("id", v11.id);
  const mvtDirect = await clientEmp.from("stock_movements").insert({
    establishment_id: fx.etabId, product_id: p11.id, direction: "in", quantity: 1,
    reference: `RET-${v11.reference}`, actor_id: fx.employeId,
  });

  if (MODE === "RPC") {
    vrai(!!payDirect.error, "paiement négatif direct REFUSÉ (guard RLS payments_refund_guard)");
    vrai(!!updDirect.error, "passage direct à 'refunded' REFUSÉ (guard RLS sales_refund_guard)");
    vrai(!!mvtDirect.error, "mouvement de retour direct REFUSÉ (guard RLS stock_movements_refund_guard)");
    const apres11 = await compteurs();
    egal(apres11.payments, avant11.payments, "0 paiement créé par l'employé");
    egal(apres11.stock_movements, avant11.stock_movements, "0 mouvement créé par l'employé");
    egal((await lireProduit(p11.id)).stock, stockAvant, "stock inchangé");
    egal((await lireVente(v11.id)).status, "paid", "vente inchangée");
  } else {
    // Sans la migration : le contournement direct est POSSIBLE → preuve de la faille.
    vrai(!payDirect.error, "FAILLE : le paiement négatif direct passe (migration B-02 absente)");
    vrai(!updDirect.error, "FAILLE : le passage direct à 'refunded' passe (migration B-02 absente)");
    vrai(!mvtDirect.error, "FAILLE : le mouvement de retour direct passe (migration B-02 absente)");
    console.log("  ⚠ FAILLE B-02 CONFIRMÉE sur une base non migrée : l'employé écrit directement dans les tables.");
    preuves.push({ test: "IT-11", constat: "faille B-02 reproduite (base sans migration)" });
  }

  // 11.c — un manager n'est pas bloqué (pas de régression)
  const payMgr = await clientMgr.from("payments").insert({
    establishment_id: fx.etabId, sale_id: v11.id, method: "cash", amount: 5, received_by: fx.managerId,
  });
  vrai(!payMgr.error, "le manager peut toujours enregistrer un règlement (pas de régression)");

  // 11.d — suppression directe de traces (effacement de la caisse / de la vente)
  // NB PostgreSQL : une policy DELETE violée FILTRE la ligne (0 ligne
  // supprimée, aucune erreur) — seule l'écriture viole WITH CHECK et
  // remonte 42501. Le critère de sécurité est donc « la trace existe encore ».
  const mvtRef = await clientMgr.from("stock_movements").insert({
    establishment_id: fx.etabId, product_id: p11.id, direction: "in", quantity: 1,
    reference: `TRACE-${v11.reference}`, actor_id: fx.managerId,
  });
  vrai(!mvtRef.error, "trace de stock de référence créée par le manager");

  await clientEmp.from("payments").delete().eq("sale_id", v11.id);
  await clientEmp.from("stock_movements").delete().eq("reference", `TRACE-${v11.reference}`);
  await clientEmp.from("sales").delete().eq("id", v11.id);

  const tracesRestantes = await paiements(v11.id);
  const mvtRestant = await clientMgr.from("stock_movements").select("*").eq("reference", `TRACE-${v11.reference}`).then((r) => r.data ?? []);
  const venteRestante = await clientMgr.from("sales").select("*").eq("id", v11.id).then((r) => r.data ?? []);

  if (MODE === "RPC") {
    vrai(tracesRestantes.length >= 1, "suppression d'une trace de caisse REFUSÉE (guard RLS payments_delete_guard) — la trace est toujours là");
    vrai(tracesRestantes.some((p) => Number(p.amount) === 40), "le règlement original de 40 est intact");
    egal(mvtRestant.length, 1, "suppression d'un mouvement de stock REFUSÉE (guard RLS stock_movements_delete_guard)");
    egal(venteRestante.length, 1, "suppression de la vente REFUSÉE (guard RLS sales_delete_guard)");
  } else {
    vrai(tracesRestantes.length === 0, "FAILLE : la suppression d'une trace de caisse passe (migration B-02 absente)");
    egal(mvtRestant.length, 0, "FAILLE : la suppression d'un mouvement de stock passe (migration B-02 absente)");
    egal(venteRestante.length, 0, "FAILLE : la suppression de la vente passe (migration B-02 absente)");
  }

  // 11.e — cohérence globale d'une vente remboursée (vente / paiement / stock / audit)
  const vCoherent = await lireVente(v1.id);
  const pCoherent = await paiements(v1.id);
  const mCoherent = await mouvements(v1.reference);
  const aCoherent = await audits(v1.id);
  const sommeEncaisse = pCoherent.filter((p) => Number(p.amount) > 0).reduce((s, p) => s + Number(p.amount), 0);
  const sommeRembourse = Math.abs(pCoherent.filter((p) => Number(p.amount) < 0).reduce((s, p) => s + Number(p.amount), 0));
  egal(vCoherent.status, "refunded", "cohérence : vente = refunded");
  egal(vCoherent.paid_total, 0, "cohérence : vente soldée (paid_total = 0)");
  egal(sommeEncaisse, sommeRembourse, "cohérence : remboursement = encaissement");
  egal(mCoherent.length, 1, "cohérence : 1 mouvement de stock");
  egal(aCoherent.length, 1, "cohérence : 1 audit");
} finally {
  console.log("\nNettoyage des fixtures locales…");
  const r = nettoyerFixtures(fx);
  console.log(r.code === 0 ? "Fixtures supprimées." : `⚠ nettoyage incomplet : ${r.message ?? r.stderr}`);
}

console.log(`\nRÉSULTAT [${MODE}] : ${ok} réussi(s), ${ko} échec(s)`);
if (echecs.length) console.log(`Échecs :\n - ${echecs.join("\n - ")}`);

if (JSON_OUT) {
  writeFileSync(JSON_OUT, JSON.stringify({
    mode: MODE, date: new Date().toISOString(), ok, ko, echecs, preuves,
  }, null, 2));
  console.log(`Rapport JSON : ${JSON_OUT}`);
}
process.exit(ko > 0 ? 1 : 0);
