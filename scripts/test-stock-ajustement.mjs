// STOCK — le disponible affiché/géré est products.stock (entier >= 0).
// Un ajustement manuel doit produire un mouvement de journal cohérent.
// Exécution : node scripts/test-stock-ajustement.mjs

import { calculerAjustementStock, stockNormalise } from "../src/lib/stock.ts";

let ok = 0, ko = 0;
function test(nom, fn) {
  try { fn(); ok++; console.log(`  ✓ ${nom}`); }
  catch (e) { ko++; console.log(`  ✗ ${nom} — ${e.message}`); }
}
function egal(a, b, msg) { if (a !== b) throw new Error(`${msg} : attendu ${b}, obtenu ${a}`); }
function vrai(c, msg) { if (!c) throw new Error(msg); }

test("stock normalisé : entier positif conservé", () => {
  egal(stockNormalise(10), 10, "10");
  egal(stockNormalise("7"), 7, "chaîne numérique");
});

test("stock normalisé : jamais négatif, arrondi à l'unité", () => {
  egal(stockNormalise(-5), 0, "négatif");
  egal(stockNormalise(2.6), 3, "arrondi supérieur");
  egal(stockNormalise(2.4), 2, "arrondi inférieur");
  egal(stockNormalise(null), 0, "null");
  egal(stockNormalise("abc"), 0, "non numérique");
});

test("ajustement à la hausse : mouvement in", () => {
  const m = calculerAjustementStock(0, 10);
  vrai(m, "mouvement attendu");
  egal(m.direction, "in", "direction");
  egal(m.quantite, 10, "quantité");
});

test("ajustement à la baisse : mouvement out", () => {
  const m = calculerAjustementStock(12, 7);
  vrai(m, "mouvement attendu");
  egal(m.direction, "out", "direction");
  egal(m.quantite, 5, "quantité");
});

test("stock inchangé : aucun mouvement", () => {
  egal(calculerAjustementStock(10, 10), null, "aucun mouvement");
  egal(calculerAjustementStock(10, "10"), null, "même valeur en texte");
});

test("cible négative ramenée à zéro", () => {
  const m = calculerAjustementStock(4, -3);
  vrai(m, "mouvement attendu");
  egal(m.direction, "out", "direction");
  egal(m.quantite, 4, "quantité");
});

test("valeurs invalides : stock nul, aucun mouvement sur 0 → 0", () => {
  egal(stockNormalise(undefined), 0, "undefined");
  egal(calculerAjustementStock("abc", 0), null, "aucun mouvement");
});

console.log(`\nRÉSULTAT : ${ok} réussi(s), ${ko} échec(s)`);
if (ko > 0) process.exit(1);
