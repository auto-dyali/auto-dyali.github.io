// AUTO DYALI — persistance/restauration du panier (localStorage).
// Exécution : node --experimental-strip-types --test scripts/test-panier-hydration.mjs
// Couvre : la restauration SSR-sûre du panier (state vide au premier rendu,
// puis réinjection depuis localStorage), sans perte ni duplication.

import test from "node:test";
import assert from "node:assert/strict";

// Mock localStorage (Node n'en a pas).
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};

const { chargerPanier, chargerReglements, persisterPanier, CLE_PANIER } =
  await import("../src/modules/new-pos/core/panier-persist.ts");
const { panierVide } = await import("../src/modules/new-pos/core/cart-engine.ts");

const ligne = {
  id: "l1",
  productId: "p1",
  serviceId: null,
  libelle: "Huile 5W-30 5L",
  quantite: 2,
  prixUnitaireCent: 2000,
  remisePourcent: 0,
  remiseCent: 0,
  tauxTva: 20,
};
const etatPersist = {
  lignes: [ligne],
  remiseGlobale: { pourcent: 0, montantCent: 0 },
  client: null,
  vehicule: null,
};

test("aucune donnée persistée → panier vide", () => {
  assert.equal(chargerPanier().lignes.length, 0);
  assert.deepEqual(chargerReglements(), []);
});

test("la restauration charge exactement les lignes persistées (aucune duplication)", () => {
  persisterPanier(etatPersist, []);
  const rerecupere = chargerPanier();
  assert.equal(rerecupere.lignes.length, 1, "une seule ligne");
  assert.equal(rerecupere.lignes[0].id, "l1");
  assert.equal(rerecupere.lignes[0].libelle, "Huile 5W-30 5L");
  assert.equal(rerecupere.lignes[0].quantite, 2);
});

test("le cycle restore → persister est stable (idempotent)", () => {
  const etat = chargerPanier();
  persisterPanier(etat, chargerReglements());
  const apres = chargerPanier();
  assert.equal(apres.lignes.length, 1, "toujours une seule ligne");
  assert.equal(apres.lignes[0].id, "l1");
  assert.equal(localStorage.getItem(CLE_PANIER), JSON.stringify(apres));
});

test("la restauration d'un panier vide ne crée aucune ligne fantôme", () => {
  persisterPanier(panierVide(), []);
  assert.equal(chargerPanier().lignes.length, 0);
  assert.equal(chargerReglements().length, 0);
});
