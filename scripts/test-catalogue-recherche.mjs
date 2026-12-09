// NEW POS — la recherche propose plusieurs produits ET les prestations.
// Exécution : node scripts/test-catalogue-recherche.mjs

import { cleElement, nomElement, prixElementCent, rechercherCatalogue } from "../src/modules/new-pos/core/catalogue-recherche.ts";

let ok = 0, ko = 0;
function test(nom, fn) {
  try { fn(); ok++; console.log(`  ✓ ${nom}`); }
  catch (e) { ko++; console.log(`  ✗ ${nom} — ${e.message}`); }
}
function egal(a, b, msg) { if (a !== b) throw new Error(`${msg} : attendu ${b}, obtenu ${a}`); }
function vrai(c, msg) { if (!c) throw new Error(msg); }

const produit = (id, nom, extra = {}) => ({
  id, nom, categorie: "piece", familles: [], prixUnitaireCent: 10000,
  tauxTva: 20, stock: 5, source: "bdd", ...extra,
});
const service = (id, nom, prix = 5000) => ({ id, nom, prixUnitaireCent: prix, tauxTva: 20, source: "bdd" });

const produits = [
  produit("p1", "Plaquettes de frein", { marque: "Bosch" }),
  produit("p2", "Filtre à huile"),
  produit("p3", "Pneu 205/55 R16"),
];
const services = [service("s1", "Vidange moteur"), service("s2", "Montage pneu")];

test("sans recherche : plusieurs produits ET des services", () => {
  const r = rechercherCatalogue(produits, services, "");
  vrai(r.length > 1, "plusieurs éléments");
  vrai(r.some((e) => e.type === "service"), "au moins un service");
});

test("recherche produit : plusieurs résultats correspondants", () => {
  const r = rechercherCatalogue(produits, services, "pneu");
  vrai(r.length >= 2, "produit + service montage pneu");
  vrai(r.some((e) => e.type === "produit" && e.produit.id === "p3"), "pneu produit");
  vrai(r.some((e) => e.type === "service" && e.prestation.id === "s2"), "montage pneu");
});

test("recherche service : le service est proposé", () => {
  const r = rechercherCatalogue(produits, services, "vidange");
  egal(r.length, 1, "un résultat");
  egal(r[0].type, "service", "type service");
});

test("limites d'affichage respectées", () => {
  const r = rechercherCatalogue(produits, services, "", 2, 1);
  egal(r.filter((e) => e.type === "produit").length, 2, "2 produits max");
  egal(r.filter((e) => e.type === "service").length, 1, "1 service max");
});

test("aucun résultat", () => {
  const r = rechercherCatalogue(produits, services, "introuvable-xyz");
  egal(r.length, 0, "liste vide");
});

test("accesseurs homogènes produit/service", () => {
  const p = rechercherCatalogue(produits, services, "plaquettes")[0];
  const s = rechercherCatalogue(produits, services, "montage")[0];
  egal(nomElement(p), "Plaquettes de frein", "nom produit");
  egal(prixElementCent(s), 5000, "prix service");
  vrai(cleElement(p).startsWith("produit:"), "clé produit");
  vrai(cleElement(s).startsWith("service:"), "clé service");
});

console.log(`\nRÉSULTAT : ${ok} réussi(s), ${ko} échec(s)`);
if (ko > 0) process.exit(1);
