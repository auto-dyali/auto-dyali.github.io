// NEW POS — Rendu de monnaie : les paiements envoyés au serveur ne doivent
// jamais dépasser le total de la vente. Le surplus d'espèces est la monnaie
// rendue, pas un règlement (sinon create_pos_sale_v2 refuse la vente).
// Exécution : node scripts/test-pos-rendu.mjs

import { panierVide, ajouterPrestationLibre } from "../src/modules/new-pos/core/cart-engine.ts";
import { construirePayloadVente, payloadValide, repartirPaiements } from "../src/modules/new-pos/core/sales-engine.ts";

let ok = 0, ko = 0;
function test(nom, fn) {
  try { fn(); ok++; console.log(`  ✓ ${nom}`); }
  catch (e) { ko++; console.log(`  ✗ ${nom} — ${e.message}`); }
}
function egal(a, b, msg) { if (a !== b) throw new Error(`${msg} : attendu ${b}, obtenu ${a}`); }
function vrai(c, msg) { if (!c) throw new Error(msg); }

test("espèces 400 pour 360 : le paiement envoyé est 360", () => {
  const p = repartirPaiements([{ mode: "especes", montantCent: 40000 }], 36000);
  egal(p.length, 1, "un paiement");
  egal(p[0].method, "cash", "mode cash");
  egal(p[0].amount, 360, "montant plafonné au total");
});

test("rendu : carte 200 + espèces 400 pour 360", () => {
  const p = repartirPaiements([
    { mode: "especes", montantCent: 40000 },
    { mode: "visa", montantCent: 20000 },
  ], 36000);
  const somme = p.reduce((s, x) => s + x.amount, 0);
  egal(somme, 360, "somme = total");
  egal(p.find((x) => x.method === "card")?.amount, 200, "carte encaissée en entier");
  egal(p.find((x) => x.method === "cash")?.amount, 160, "espèces appliquées après la carte");
});

test("paiement exact : aucun plafonnement", () => {
  const p = repartirPaiements([{ mode: "especes", montantCent: 36000 }], 36000);
  egal(p[0].amount, 360, "montant exact");
});

test("paiement partiel : conservé tel quel", () => {
  const p = repartirPaiements([{ mode: "especes", montantCent: 10000 }], 36000);
  egal(p[0].amount, 100, "acompte conservé");
});

test("montants nuls/négatifs ignorés", () => {
  const p = repartirPaiements([
    { mode: "especes", montantCent: 0 },
    { mode: "visa", montantCent: -500 },
    { mode: "especes", montantCent: 36000 },
  ], 36000);
  egal(p.length, 1, "un seul paiement utile");
  egal(p[0].amount, 360, "montant");
});

test("intégration : payload 360 payé 400 espèces", () => {
  let e = panierVide();
  e = ajouterPrestationLibre(e, "Prestation 360", 30000, 20); // 300 HT + 20 % = 360 TTC
  const built = construirePayloadVente(e, [{ mode: "especes", montantCent: 40000 }], { payeCent: 40000, soldeAvoirCent: 0 });
  vrai("payload" in built, "payload construite");
  const p = built.payload;
  egal(p.total, 360, "total TTC");
  egal(p.paid_total, 360, "paid_total plafonné");
  egal(p.payments.length, 1, "un règlement");
  egal(p.payments[0].amount, 360, "règlement = total, pas 400");
  egal(payloadValide(p).length, 0, "payload valide");
});

console.log(`\nRÉSULTAT : ${ok} réussi(s), ${ko} échec(s)`);
if (ko > 0) process.exit(1);
