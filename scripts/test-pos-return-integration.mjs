#!/usr/bin/env node
/**
 * AUTO DYALI — Tests d'intégration du parcours de retour POS (T-F-02, T-F-02b).
 *
 * Ce script exerce le VRAI code de production : `retournerVente` du service
 * `src/modules/new-pos/services/sales.service.ts` (le moteur pur
 * `src/modules/new-pos/core/return-engine.ts` est déjà couvert unitairement
 * par `scripts/test-pos-core.mjs` — 68/68).
 *
 * SÉCURITÉ — par défaut ce script ne fait AUCUN appel réseau :
 *   • `--plan` (défaut) : affiche le protocole, les prérequis et la matrice
 *     des tests ; sort avec 0 sans toucher la base.
 *   • `--execute` : exige un GO explicite (`--go`) ET une cible autorisée
 *     (`--allow-host`). La production est refusée sauf `--allow-production`
 *     (qui exige toujours `--go`). Les fixtures créées sont supprimées en
 *     fin d'exécution sauf `--keep`.
 *
 * Variables d'environnement attendues (jamais écrites dans le dépôt) :
 *   SUPABASE_URL ou NEXT_PUBLIC_SUPABASE_URL   — URL du projet visé
 *   SUPABASE_PUBLISHABLE_KEY ou NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
 *   TEST_MANAGER_EMAIL / TEST_MANAGER_PASSWORD — compte manager de test
 *   TEST_EMPLOYEE_EMAIL / TEST_EMPLOYEE_PASSWORD — compte employee de test
 *                                                 (IT-11 ; obligatoire)
 *
 * Exemples :
 *   node --import ./scripts/register-alias.mjs scripts/test-pos-return-integration.mjs
 *   node --import ./scripts/register-alias.mjs scripts/test-pos-return-integration.mjs \
 *        --execute --go --allow-host=<hote-staging>
 */
import { readFileSync, existsSync, writeFileSync } from "node:fs";

const ARGS = process.argv.slice(2);
const aFlag = (nom) => ARGS.includes(`--${nom}`);
const aValeur = (nom, def = "") => {
  const v = ARGS.find((a) => a.startsWith(`--${nom}=`));
  return v ? v.slice(nom.length + 3) : def;
};

const EXECUTE = aFlag("execute");
const GO = aFlag("go");
const ALLOW_PROD = aFlag("allow-production");
const KEEP = aFlag("keep");
const JSON_OUT = aValeur("out");

const HOTE_PRODUCTION = "nxmsqqoflskfajqrqddw.supabase.co";
const HOTE_STAGING = "yocufscgninxiihwiepa.supabase.co";

/* ------------------------------------------------------------------ env --- */
function lireEnvLocal() {
  const f = new URL("../.env.local", import.meta.url);
  if (!existsSync(f)) return {};
  const txt = readFileSync(f, "utf8");
  const out = {};
  for (const ligne of txt.split("\n")) {
    const m = ligne.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) out[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
  }
  return out;
}

const ENV = { ...lireEnvLocal(), ...process.env };
const URL_CIBLE = ENV.SUPABASE_URL || ENV.NEXT_PUBLIC_SUPABASE_URL || "";
const CLE = ENV.SUPABASE_PUBLISHABLE_KEY || ENV.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "";

/* -------------------------------------------------------------- protocole --- */
const CAS = [
  { id: "IT-01", ref: "T-F-02", titre: "Retour d'une vente payée : statut, stock, caisse, motif",
    attendu: "ok=true | sales.status=refunded | sales.paid_total=0 | stock_movements 'in' | products.stock +qty | payments.amount=-encaissé | audit_log(motif)" },
  { id: "IT-02", ref: "T-F-02b", titre: "Second retour sur la même vente : refus sans écriture",
    attendu: "ok=false | refus explicite | 0 nouvelle écriture (sales/payments/stock_movements/audit_log)" },
  { id: "IT-03", ref: "—", titre: "Vente de prestation seule : aucun effet sur le stock",
    attendu: "ok=true | 0 stock_movements | products.stock inchangé | remboursement de l'encaissé" },
  { id: "IT-04", ref: "—", titre: "Vente partielle : remboursement de l'encaissé, jamais du total",
    attendu: "payments.amount = -(paid_total) et non -(total)" },
  { id: "IT-05", ref: "—", titre: "Motif vide : valeur par défaut persistée",
    attendu: "audit_log.payload_json.motif = 'Non précisé'" },
  { id: "IT-06", ref: "—", titre: "Motif sur-long : normalisation et bornage",
    attendu: "motif compacté, longueur ≤ 240, pas d'erreur d'insertion" },
  { id: "IT-07", ref: "—", titre: "Vente annulée : refus",
    attendu: "ok=false | aucune écriture" },
  { id: "IT-08", ref: "—", titre: "Quantité fractionnaire : grand livre exact",
    attendu: "stock_movements.quantity = 2.5 (valeur exacte ; products.stock est integer → dérive documentée)" },
  { id: "IT-09", ref: "—", titre: "Ligne à quantité nulle : aucune unité fantôme",
    attendu: "0 stock_movements pour cette ligne" },
  { id: "IT-10", ref: "—", titre: "Vente non encaissée : statut refunded sans écriture de caisse",
    attendu: "ok=true | 0 payments | stock réintégré" },
  { id: "IT-11", ref: "—", titre: "Rôle employee : blocage du remboursement + fermeture du contournement API direct",
    attendu: "service refusé (42501 / 'réservé au rôle manager') | écriture directe refusée (paiement négatif, statut refunded, mouvement RET-) | suppression de trace refusée | aucune écriture par l'employé" },
];

function afficherProtocole() {
  console.log("╔══════════════════════════════════════════════════════════════════════╗");
  console.log("║ AUTO DYALI — Protocole des tests d'intégration du retour POS        ║");
  console.log("╚══════════════════════════════════════════════════════════════════════╝\n");
  console.log("MODE : plan (aucun appel réseau, aucune écriture)\n");
  console.log("── Prérequis ──────────────────────────────────────────────────────────");
  console.log("  1. Cible : URL Supabase + clé publiable (jamais la clé secrète).");
  console.log("  2. Compte manager de l'établissement de test (email + mot de passe).");
  console.log("     Le compte doit avoir : must_change_password = false et");
  console.log("     permissions(module='pos', can_edit=true) pour son rôle.");
  console.log("  3. Compte employee de test (email + mot de passe) — IT-11.");
  console.log("     Rôle attendu : 'employee', même établissement que le manager,");
  console.log("     must_change_password = false.");
  console.log("  4. Établissement de test : ne jamais utiliser l'établissement de");
  console.log("     vérification RM-GV5 (c396fd8b-5587-4665-829f-875db5f95d1a).");
  console.log("  5. Fenêtre d'exécution annoncée et snapshot des compteurs au départ.");
  console.log("  6. Accord de nettoyage : les fixtures créées sont supprimées en fin");
  console.log("     de run sauf --keep (alors, cleanup manuel obligatoire).");
  console.log("     ⚠ audit_log : seule la policy 'saas_admin_all_audit_log' autorise");
  console.log("     le DELETE → un compte MANAGER ne peut pas effacer les traces");
  console.log("     d'audit qu'il a créées (elles restent en base, sans impact");
  console.log("     fonctionnel). Pour un nettoyage à 100 %, utiliser un compte");
  console.log("     saas_admin de test.\n");
  console.log("── Matrice des tests ───────────────────────────────────────────────────");
  for (const c of CAS) {
    console.log(`  ${c.id}${c.ref !== "—" ? ` (${c.ref})` : ""} — ${c.titre}`);
    console.log(`      attendu : ${c.attendu}`);
  }
  console.log("\n── Commandes ──────────────────────────────────────────────────────────");
  console.log("  Plan (défaut, sans réseau) :");
  console.log("    node --import ./scripts/register-alias.mjs scripts/test-pos-return-integration.mjs");
  console.log("  Exécution (exige --go + cible autorisée) :");
  console.log("    node --import ./scripts/register-alias.mjs scripts/test-pos-return-integration.mjs \\");
  console.log(`         --execute --go --allow-host=${HOTE_STAGING}`);
  console.log("  Production (double autorisation obligatoire) :");
  console.log(`    ... --execute --go --allow-production --allow-host=${HOTE_PRODUCTION}`);
  console.log("\n── Critères de succès ────────────────────────────────────────────────");
  console.log("  • IT-01 et IT-02 : verdict conforme (le parcours réel est validé).");
  console.log("  • IT-03 à IT-10 : verdict conforme ou anomalie documentée.");
  console.log("  • IT-11 : le remboursement est refusé POUR L'EMPLOYÉ et aucune");
  console.log("    écriture directe n'est possible (contournement API fermé).");
  console.log("    ⚠ Sur une base NON migrée (état actuel de Staging), IT-11 doit");
  console.log("    échouer : c'est la démonstration de la faille B-02.");
  console.log("  • Compteurs de tables identiques au snapshot après nettoyage.");
}

/* ---------------------------------------------------------------- état --- */
let client = null;
let etabId = null;
let ok = 0, ko = 0;
const echecs = [];

function vrai(cond, libelle) {
  if (cond) { ok++; console.log(`  ✓ ${libelle}`); }
  else { ko++; echecs.push(libelle); console.log(`  ✗ ${libelle}`); }
  return cond;
}
function egal(obtenu, attendu, libelle) {
  const a = JSON.stringify(obtenu), b = JSON.stringify(attendu);
  if (a === b) { ok++; console.log(`  ✓ ${libelle} (${a})`); }
  else { ko++; echecs.push(`${libelle} — attendu ${b}, obtenu ${a}`); console.log(`  ✗ ${libelle} — attendu ${b}, obtenu ${a}`); }
  return a === b;
}

/* ------------------------------------------------------------- exécution --- */
async function executer() {
  if (!GO) {
    console.error("✗ REFUS : l'exécution exige --go (autorisation explicite).");
    process.exit(2);
  }
  if (!URL_CIBLE || !CLE) {
    console.error("✗ REFUS : URL Supabase et clé publiable absentes (SUPABASE_URL / SUPABASE_PUBLISHABLE_KEY).");
    process.exit(2);
  }
  const hote = new URL(URL_CIBLE).host;
  const allowHost = aValeur("allow-host");
  const cibleAutorisee =
    /^(127\.0\.0\.1|localhost)/.test(hote) ||
    hote === HOTE_STAGING ||
    (hote === HOTE_PRODUCTION && ALLOW_PROD);
  if (!cibleAutorisee || (allowHost && allowHost !== hote)) {
    console.error(`✗ REFUS : cible ${hote} non autorisée (--allow-host, --allow-production).`);
    process.exit(2);
  }

  process.env.NEXT_PUBLIC_SUPABASE_URL = URL_CIBLE;
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = CLE;

  const { supabase } = await import("@/lib/supabase-browser");
  client = supabase;
  const { retournerVente } = await import("@/modules/new-pos/services/sales.service");

  console.log(`\nCible : ${hote} — exécuté le ${new Date().toISOString()}\n`);

  // 1) Authentification manager
  const email = ENV.TEST_MANAGER_EMAIL, motDePasse = ENV.TEST_MANAGER_PASSWORD;
  if (!email || !motDePasse) {
    console.error("✗ REFUS : TEST_MANAGER_EMAIL / TEST_MANAGER_PASSWORD absents.");
    process.exit(2);
  }
  const { data: session, error: eAuth } = await client.auth.signInWithPassword({ email, password: motDePasse });
  if (eAuth || !session?.user) {
    console.error(`✗ Authentification échouée : ${eAuth?.message ?? "session absente"}`);
    process.exit(2);
  }
  const { data: profil } = await client.rpc("get_my_profile");
  etabId = profil?.[0]?.establishment_id ?? null;
  const role = profil?.[0]?.role;
  console.log(`Compte : ${email} | rôle=${role} | établissement=${etabId}`);
  if (!etabId) { console.error("✗ Établissement introuvable pour ce compte."); process.exit(2); }
  if (role !== "manager" && role !== "saas_admin") {
    console.error("✗ REFUS : le compte de test doit être manager ou saas_admin.");
    process.exit(2);
  }

  // 2) Snapshot
  const snapshot = await compteurs();
  const snapshotHorodatage = new Date(Date.now() - 5000).toISOString();
  console.log(`Snapshot : ${JSON.stringify(snapshot)}\n`);

  const produits = [];
  const ventes = [];
  const prefixe = `IT-${Date.now()}`;

  try {
    /* ---------------- IT-01 : retour d'une vente payée ---------------- */
    console.log("IT-01 (T-F-02) — retour d'une vente payée");
    const p1 = await creerProduit(`${prefixe}-P1`, "Produit test retour A", 10);
    produits.push(p1);
    const v1 = await creerVente(`${prefixe}-V1`, [{ product_id: p1.id, quantity: 2, label: "Produit test retour A", unit_price: 50 }], 100, 100, "paid");
    ventes.push(v1);
    const res1 = await retournerVente(v1.id, v1.reference, "  Produit   défectueux  ");
    vrai(res1.ok, "retour accepté");
    egal(res1.motif, "Produit défectueux", "motif normalisé renvoyé");
    const v1bis = await lireVente(v1.id);
    egal(v1bis.status, "refunded", "statut refunded");
    egal(Number(v1bis.paid_total), 0, "paid_total remis à 0");
    const mvt1 = await mouvements(v1.reference);
    egal(mvt1.length, 1, "1 mouvement de stock");
    egal(Number(mvt1[0]?.quantity), 2, "quantité réintégrée exacte");
    egal(mvt1[0]?.direction, "in", "direction 'in'");
    egal(mvt1[0]?.establishment_id, etabId, "establishment_id renseigné");
    egal((await lireProduit(p1.id)).stock, 12, "stock réintégré (10 -> 12)");
    const pay1 = await paiements(v1.id);
    egal(pay1.filter((p) => Number(p.amount) < 0).length, 1, "1 remboursement tracé");
    egal(Number(pay1.find((p) => Number(p.amount) < 0)?.amount), -100, "remboursement = encaissé (100)");
    egal(pay1.find((p) => Number(p.amount) < 0)?.establishment_id, etabId, "paiement avec establishment_id");
    const aud1 = await audits(v1.id);
    egal(aud1.length, 1, "1 entrée d'audit");
    egal(aud1[0]?.action, "pos_sale_refund", "action d'audit");
    egal(aud1[0]?.payload_json?.motif, "Produit défectueux", "motif persisté en base");

    /* ---------------- IT-02 : second retour refusé ---------------- */
    console.log("\nIT-02 (T-F-02b) — second retour refusé");
    const avant = await compteurs();
    const res2 = await retournerVente(v1.id, v1.reference, "second essai");
    vrai(res2.ok === false, "second retour refusé");
    vrai(/déjà|annulée|refunded/i.test(res2.erreur ?? ""), `motif de refus explicite (${res2.erreur})`);
    const apres = await compteurs();
    egal(apres.sales, avant.sales, "0 écriture supplémentaire (sales)");
    egal(apres.payments, avant.payments, "0 écriture supplémentaire (payments)");
    egal(apres.stock_movements, avant.stock_movements, "0 écriture supplémentaire (stock_movements)");
    egal(apres.audit_log, avant.audit_log, "0 écriture supplémentaire (audit_log)");

    /* ---------------- IT-03 : prestation seule ---------------- */
    console.log("\nIT-03 — prestation seule : aucun stock");
    const p3 = await creerProduit(`${prefixe}-P3`, "Produit test retour C", 5);
    produits.push(p3);
    const v3 = await creerVente(`${prefixe}-V3`, [{ product_id: null, quantity: 1, label: "Prestation", unit_price: 80 }], 80, 80, "paid");
    ventes.push(v3);
    const res3 = await retournerVente(v3.id, v3.reference, "prestation annulée");
    vrai(res3.ok, "retour accepté");
    egal((await mouvements(v3.reference)).length, 0, "aucun mouvement de stock");
    egal((await lireProduit(p3.id)).stock, 5, "stock inchangé");
    egal(Number((await paiements(v3.id)).find((p) => Number(p.amount) < 0)?.amount), -80, "remboursement de l'encaissé");

    /* ---------------- IT-04 : vente partielle ---------------- */
    console.log("\nIT-04 — vente partielle : remboursement de l'encaissé");
    const p4 = await creerProduit(`${prefixe}-P4`, "Produit test retour D", 5);
    produits.push(p4);
    const v4 = await creerVente(`${prefixe}-V4`, [{ product_id: p4.id, quantity: 1, label: "Produit test retour D", unit_price: 100 }], 100, 60, "partial");
    ventes.push(v4);
    const res4 = await retournerVente(v4.id, v4.reference, "partial");
    vrai(res4.ok, "retour accepté");
    egal(Number((await paiements(v4.id)).find((p) => Number(p.amount) < 0)?.amount), -60, "remboursement = 60 encaissés (pas 100)");

    /* ---------------- IT-05 : motif vide ---------------- */
    console.log("\nIT-05 — motif vide");
    const p5 = await creerProduit(`${prefixe}-P5`, "Produit test retour E", 5);
    produits.push(p5);
    const v5 = await creerVente(`${prefixe}-V5`, [{ product_id: p5.id, quantity: 1, label: "Produit test retour E", unit_price: 20 }], 20, 20, "paid");
    ventes.push(v5);
    const res5 = await retournerVente(v5.id, v5.reference, "   ");
    vrai(res5.ok, "retour accepté");
    egal((await audits(v5.id))[0]?.payload_json?.motif, "Non précisé", "motif par défaut persisté");

    /* ---------------- IT-06 : motif sur-long ---------------- */
    console.log("\nIT-06 — motif sur-long");
    const p6 = await creerProduit(`${prefixe}-P6`, "Produit test retour F", 5);
    produits.push(p6);
    const v6 = await creerVente(`${prefixe}-V6`, [{ product_id: p6.id, quantity: 1, label: "Produit test retour F", unit_price: 20 }], 20, 20, "paid");
    ventes.push(v6);
    const res6 = await retournerVente(v6.id, v6.reference, "X".repeat(400));
    vrai(res6.ok, "retour accepté");
    const motif6 = (await audits(v6.id))[0]?.payload_json?.motif ?? "";
    vrai(motif6.length <= 240, `motif borné (${motif6.length} caractères)`);

    /* ---------------- IT-07 : vente annulée ---------------- */
    console.log("\nIT-07 — vente annulée");
    const v7 = await creerVente(`${prefixe}-V7`, [{ product_id: null, quantity: 1, label: "Prestation", unit_price: 10 }], 10, 0, "cancelled");
    ventes.push(v7);
    const res7 = await retournerVente(v7.id, v7.reference, "annulee");
    vrai(res7.ok === false, "retour refusé");

    /* ---------------- IT-08 : quantité fractionnaire ---------------- */
    console.log("\nIT-08 — quantité fractionnaire");
    const p8 = await creerProduit(`${prefixe}-P8`, "Produit test retour H", 10);
    produits.push(p8);
    const v8 = await creerVente(`${prefixe}-V8`, [{ product_id: p8.id, quantity: 2.5, label: "Produit test retour H", unit_price: 40 }], 100, 100, "paid");
    ventes.push(v8);
    const res8 = await retournerVente(v8.id, v8.reference, "fractionnaire");
    vrai(res8.ok, "retour accepté");
    egal(Number((await mouvements(v8.reference))[0]?.quantity), 2.5, "grand livre exact (2.5)");

    /* ---------------- IT-09 : quantité nulle ---------------- */
    console.log("\nIT-09 — quantité nulle");
    const p9 = await creerProduit(`${prefixe}-P9`, "Produit test retour I", 10);
    produits.push(p9);
    const v9 = await creerVente(`${prefixe}-V9`, [{ product_id: p9.id, quantity: 0, label: "Produit test retour I", unit_price: 10 }], 10, 10, "paid");
    ventes.push(v9);
    const res9 = await retournerVente(v9.id, v9.reference, "ligne vide");
    vrai(res9.ok, "retour accepté");
    egal((await mouvements(v9.reference)).length, 0, "aucune réintégration");

    /* ---------------- IT-10 : vente non encaissée ---------------- */
    console.log("\nIT-10 — vente non encaissée");
    const p10 = await creerProduit(`${prefixe}-PA`, "Produit test retour J", 10);
    produits.push(p10);
    const v10 = await creerVente(`${prefixe}-VA`, [{ product_id: p10.id, quantity: 1, label: "Produit test retour J", unit_price: 30 }], 30, 0, "open");
    ventes.push(v10);
    const res10 = await retournerVente(v10.id, v10.reference, "non encaisse");
    vrai(res10.ok, "retour accepté");
    egal((await paiements(v10.id)).filter((p) => Number(p.amount) < 0).length, 0, "aucun remboursement (rien encaissé)");
    egal((await lireVente(v10.id)).status, "refunded", "statut refunded");

    /* ---------------- IT-11 : rôle employee ------------------------------- */
    console.log("\nIT-11 — rôle « employee » : remboursement refusé + contournement API direct");
    const p11 = await creerProduit(`${prefixe}-PE`, "Produit test retour K", 10);
    produits.push(p11);
    const v11 = await creerVente(`${prefixe}-VE`, [{ product_id: p11.id, quantity: 1, label: "Produit test retour K", unit_price: 40 }], 40, 40, "paid");
    ventes.push(v11);

    const emailEmp = ENV.TEST_EMPLOYEE_EMAIL, mdpEmp = ENV.TEST_EMPLOYEE_PASSWORD;
    if (!emailEmp || !mdpEmp) {
      console.error("  ⚠ IT-11 NON EXÉCUTÉ : TEST_EMPLOYEE_EMAIL / TEST_EMPLOYEE_PASSWORD absents.");
      echecs.push("IT-11 non exécuté (compte employee de test absent)");
      ko++;
    } else {
      // Client séparé : la session manager ne doit pas être polluée.
      const { createClient } = await import("@supabase/supabase-js");
      const clientEmp = createClient(URL_CIBLE, CLE, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      });
      const { data: sessEmp, error: eAuthEmp } = await clientEmp.auth.signInWithPassword({
        email: emailEmp, password: mdpEmp,
      });
      if (eAuthEmp || !sessEmp?.user) {
        console.error(`  ✗ Authentification employé échouée : ${eAuthEmp?.message ?? "session absente"}`);
        echecs.push("IT-11 : authentification employee impossible");
        ko++;
      } else {
        const { data: profilEmp } = await clientEmp.rpc("get_my_profile");
        const roleEmp = profilEmp?.[0]?.role;
        const etabEmp = profilEmp?.[0]?.establishment_id ?? null;
        console.log(`  Compte employé : ${emailEmp} | rôle=${roleEmp} | établissement=${etabEmp}`);
        vrai(roleEmp === "employee", "le compte de test a bien le rôle « employee »");
        vrai(etabEmp === etabId, "l'employé est dans le même établissement que le manager");

        // 11.a — l'employé appelle le service de remboursement
        const res11 = await retournerVente(v11.id, v11.reference, "tentative employé", clientEmp);
        vrai(res11.ok === false, "service de remboursement refusé pour l'employé");
        vrai(/manager|42501/i.test(res11.erreur ?? ""), `message de refus explicite (${res11.erreur})`);
        egal((await lireVente(v11.id)).status, "paid", "la vente n'a pas été touchée");

        // 11.b — contournement : écriture DIRECTE via l'API REST
        const avant11 = await compteurs();
        const stockAvant = (await lireProduit(p11.id)).stock;

        const payDirect = await clientEmp.from("payments").insert({
          establishment_id: etabId, sale_id: v11.id, method: "cash", amount: -40,
          received_by: sessEmp.user.id,
        });
        const updDirect = await clientEmp.from("sales")
          .update({ status: "refunded", paid_total: 0 }).eq("id", v11.id);
        const mvtDirect = await clientEmp.from("stock_movements").insert({
          establishment_id: etabId, product_id: p11.id, direction: "in", quantity: 1,
          reference: `RET-${v11.reference}`, actor_id: sessEmp.user.id,
        });
        vrai(!!payDirect.error, `paiement négatif direct REFUSÉ (${payDirect.error?.message ?? ""})`);
        vrai(!!updDirect.error, `passage direct à 'refunded' REFUSÉ (${updDirect.error?.message ?? ""})`);
        vrai(!!mvtDirect.error, `mouvement de retour direct REFUSÉ (${mvtDirect.error?.message ?? ""})`);
        const apres11 = await compteurs();
        egal(apres11.payments, avant11.payments, "0 paiement créé par l'employé");
        egal(apres11.stock_movements, avant11.stock_movements, "0 mouvement créé par l'employé");
        egal((await lireProduit(p11.id)).stock, stockAvant, "stock inchangé");
        egal((await lireVente(v11.id)).status, "paid", "vente inchangée");

        // 11.c — suppression directe de traces (effacement de la caisse)
        // NB : en PostgreSQL, une policy DELETE violée FILTRE la ligne
        // (aucune erreur, 0 ligne supprimée) — le critère est « la trace
        // existe encore ».
        const mvtRef = await client.from("stock_movements").insert({
          establishment_id: etabId, product_id: p11.id, direction: "in", quantity: 1,
          reference: `TRACE-${v11.reference}`, actor_id: (await client.auth.getSession()).data?.session?.user?.id ?? null,
        });
        vrai(!mvtRef.error, "trace de stock de référence créée par le manager");

        await clientEmp.from("payments").delete().eq("sale_id", v11.id);
        await clientEmp.from("stock_movements").delete().eq("reference", `TRACE-${v11.reference}`);
        await clientEmp.from("sales").delete().eq("id", v11.id);

        const tracesRestantes = await paiements(v11.id);
        const mvtRestant = await client.from("stock_movements").select("*")
          .eq("reference", `TRACE-${v11.reference}`).then((r) => r.data ?? []);
        const venteRestante = await client.from("sales").select("*").eq("id", v11.id).then((r) => r.data ?? []);
        vrai(tracesRestantes.length >= 1, "suppression d'une trace de caisse REFUSÉE — la trace est toujours là");
        egal(mvtRestant.length, 1, "suppression d'un mouvement de stock REFUSÉE");
        egal(venteRestante.length, 1, "suppression de la vente REFUSÉE");

        // 11.d — pas de régression pour le manager
        const payMgr = await client.from("payments").insert({
          establishment_id: etabId, sale_id: v11.id, method: "cash", amount: 5,
          received_by: (await client.auth.getSession()).data?.session?.user?.id ?? null,
        });
        vrai(!payMgr.error, "le manager peut toujours enregistrer un règlement (pas de régression)");
      }
    }

    /* ---------------- IT-12 (non numéroté) : cohérence globale ------------- */
    console.log("\nCohérence globale d'une vente remboursée (vente / paiement / stock / audit)");
    const vCoherent = await lireVente(v1.id);
    const pCoherent = await paiements(v1.id);
    const mCoherent = await mouvements(v1.reference);
    const aCoherent = await audits(v1.id);
    const sommeEncaisse = pCoherent.filter((p) => Number(p.amount) > 0).reduce((s, p) => s + Number(p.amount), 0);
    const sommeRembourse = Math.abs(pCoherent.filter((p) => Number(p.amount) < 0).reduce((s, p) => s + Number(p.amount), 0));
    egal(vCoherent.status, "refunded", "cohérence : vente = refunded");
    egal(Number(vCoherent.paid_total), 0, "cohérence : vente soldée (paid_total = 0)");
    egal(sommeEncaisse, sommeRembourse, "cohérence : remboursement = encaissement");
    egal(mCoherent.length, 1, "cohérence : 1 mouvement de stock");
    egal(aCoherent.length, 1, "cohérence : 1 audit");
  } finally {
    if (!KEEP) {
      console.log("\nNettoyage des fixtures…");
      for (const v of ventes) await nettoyerVente(v);
      for (const p of produits) await nettoyerProduit(p.id);
      const apresNettoyage = await compteurs();
      console.log(`Compteurs après nettoyage : ${JSON.stringify(apresNettoyage)}`);
      // audit_log : traces résiduelles attendues si le compte n'est pas
      // saas_admin (policy de suppression réservé au rôle saas_admin).
      const { count: auditsResiduels } = await client
        .from("audit_log").select("*", { count: "exact", head: true })
        .gte("created_at", snapshotHorodatage);
      if (auditsResiduels && auditsResiduels > 0) {
        console.log(`⚠ ${auditsResiduels} trace(s) d'audit résiduelle(s) — suppressedibles uniquement par un compte saas_admin.`);
      }
    } else {
      console.log("\n--keep : fixtures CONSERVÉES (nettoyage manuel obligatoire).");
    }
  }

  console.log(`\nRÉSULTAT : ${ok} réussi(s), ${ko} échec(s)`);
  if (echecs.length) console.log(`Échecs :\n - ${echecs.join("\n - ")}`);
  if (JSON_OUT) {
    writeFileSync(JSON_OUT, JSON.stringify({ cible: hote, date: new Date().toISOString(), ok, ko, echecs }, null, 2));
    console.log(`Rapport JSON : ${JSON_OUT}`);
  }
  if (ko > 0) process.exit(1);
}

/* ------------------------------------------------------- helpers (REST) --- */
async function compteurs() {
  const t = async (nom) => {
    const { count } = await client.from(nom).select("*", { count: "exact", head: true });
    return count ?? 0;
  };
  return {
    sales: await t("sales"), sale_items: await t("sale_items"), payments: await t("payments"),
    stock_movements: await t("stock_movements"), audit_log: await t("audit_log"),
  };
}

async function creerProduit(sku, name, stock) {
  const { data, error } = await client.from("products").insert({
    establishment_id: etabId, sku, name, category: "piece", unit: "unité",
    sale_price: 50, tax_rate: 20, min_stock: 0, is_active: true, stock,
  }).select().single();
  if (error) throw new Error(`création produit : ${error.message}`);
  return data;
}

async function creerVente(reference, items, total, paid, status) {
  const { data: vente, error: eV } = await client.from("sales").insert({
    establishment_id: etabId, reference, status, subtotal: total, discount: 0,
    tax_total: 0, total, paid_total: paid,
  }).select().single();
  if (eV) throw new Error(`création vente : ${eV.message}`);
  const lignes = items.map((i) => ({
    establishment_id: etabId, sale_id: vente.id, product_id: i.product_id, service_id: null,
    label: i.label, quantity: i.quantity, unit_price: i.unit_price, tax_rate: 20, discount: 0,
  }));
  const { error: eI } = await client.from("sale_items").insert(lignes);
  if (eI) throw new Error(`création lignes : ${eI.message}`);
  if (paid > 0) {
    const { data: sess } = await client.auth.getSession();
    const { error: eP } = await client.from("payments").insert({
      establishment_id: etabId, sale_id: vente.id, method: "cash", amount: paid,
      received_by: sess?.session?.user?.id ?? null,
    });
    if (eP) throw new Error(`création paiement : ${eP.message}`);
  }
  return vente;
}

const lireVente = (id) => client.from("sales").select("*").eq("id", id).single().then((r) => r.data);
const lireProduit = (id) => client.from("products").select("stock").eq("id", id).single().then((r) => r.data);
const mouvements = (reference) => client.from("stock_movements").select("*").eq("reference", `RET-${reference}`).then((r) => r.data ?? []);
const paiements = (saleId) => client.from("payments").select("*").eq("sale_id", saleId).then((r) => r.data ?? []);
const audits = (saleId) => client.from("audit_log").select("*").eq("entity_id", saleId).then((r) => r.data ?? []);

async function nettoyerVente(vente) {
  // audit_log : seule la policy `saas_admin_all_audit_log` autorise le
  // DELETE → avec un compte manager, la suppression échoue (traces
  // résiduelles, sans impact fonctionnel). Le retour est vérifié.
  const delAudit = await client.from("audit_log").delete().eq("entity_id", vente.id);
  if (delAudit.error) {
    console.log(`  ⚠ traces d'audit résiduelles pour ${vente.reference} : ${delAudit.error.message}`);
  }
  await client.from("payments").delete().eq("sale_id", vente.id);
  await client.from("sale_items").delete().eq("sale_id", vente.id);
  await client.from("stock_movements").delete().eq("reference", `RET-${vente.reference}`);
  await client.from("stock_movements").delete().eq("reference", `TRACE-${vente.reference}`);
  await client.from("sales").delete().eq("id", vente.id);
}
async function nettoyerProduit(id) {
  await client.from("stock_movements").delete().eq("product_id", id);
  await client.from("products").delete().eq("id", id);
}

/* ------------------------------------------------------------------ main --- */
if (!EXECUTE) {
  afficherProtocole();
  process.exit(0);
}
await executer();
