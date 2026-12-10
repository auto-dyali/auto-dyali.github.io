// AUTO DYALI — garde-fou de stock des devis (logique pure).
// Exécution : node --test scripts/test-stock-guard.mjs

import test from "node:test";
import assert from "node:assert/strict";
import { messageRuptures, rupturesStock } from "../src/lib/stock-guard.ts";

const produits = [
  { id: "p1", nom: "Filtre à huile", stock: 5 },
  { id: "p2", nom: "Plaquettes", stock: 2 },
];

test("stock suffisant : aucune rupture", () => {
  const ruptures = rupturesStock(
    [{ productId: "p1", quantite: 2 }, { productId: "p2", quantite: 2 }],
    produits,
  );
  assert.deepEqual(ruptures, []);
});

test("quantités agrégées par produit sur plusieurs lignes", () => {
  const ruptures = rupturesStock(
    [{ productId: "p1", quantite: 3 }, { productId: "p1", quantite: 3 }],
    produits,
  );
  assert.equal(ruptures.length, 1);
  assert.deepEqual(ruptures[0], {
    productId: "p1",
    nom: "Filtre à huile",
    demande: 6,
    disponible: 5,
  });
});

test("les prestations sans produit ne consomment pas de stock", () => {
  const ruptures = rupturesStock(
    [{ productId: null, quantite: 10 }, { productId: "p1", quantite: 1 }],
    produits,
  );
  assert.deepEqual(ruptures, []);
});

test("produit introuvable = conversion refusée", () => {
  const ruptures = rupturesStock([{ productId: "inconnu", quantite: 1 }], produits);
  assert.equal(ruptures.length, 1);
  assert.equal(ruptures[0].nom, "Produit introuvable");
  assert.equal(ruptures[0].disponible, 0);
});

test("stock null ou absent traité comme zéro", () => {
  const ruptures = rupturesStock(
    [{ productId: "p3", quantite: 1 }],
    [{ id: "p3", nom: "Batterie", stock: null }],
  );
  assert.equal(ruptures.length, 1);
  assert.equal(ruptures[0].disponible, 0);
});

test("quantités nulles, négatives ou non numériques ignorées", () => {
  const ruptures = rupturesStock(
    [
      { productId: "p1", quantite: 0 },
      { productId: "p1", quantite: -2 },
      { productId: "p1", quantite: Number.NaN },
    ],
    produits,
  );
  assert.deepEqual(ruptures, []);
});

test("quantité décimale comparée au stock entier", () => {
  const ruptures = rupturesStock([{ productId: "p1", quantite: 5.5 }], produits);
  assert.equal(ruptures.length, 1);
  assert.equal(ruptures[0].demande, 5.5);
  assert.equal(ruptures[0].disponible, 5);
});

test("message lisible, une rupture par produit", () => {
  const message = messageRuptures([
    { productId: "p1", nom: "Filtre", demande: 6, disponible: 5 },
    { productId: "p2", nom: "Plaquettes", demande: 3, disponible: 2 },
  ]);
  assert.equal(message, "Filtre : demandé 6, disponible 5 · Plaquettes : demandé 3, disponible 2");
  assert.equal(messageRuptures([]), "");
});
