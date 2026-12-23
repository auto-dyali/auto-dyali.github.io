import { describe, it, expect } from 'vitest';
import { CATEGORIES_BDD, libelleCategorie } from '@/modules/new-pos/core/categories';
import { marqueDe } from '@/modules/new-pos/core/catalogue-cascade';
import { marquesPour, modelesPour, produitsPour } from '@/lib/cascade-stock';
import type { Produit } from '@/modules/new-pos/types';

const CATALOGUE_TEST: Produit[] = [
  { id: "p-001", nom: "Filtre à huile MANN", reference: "FIL-HU-001", marque: "MANN", categorie: "filtre", familles: ["filtre"], prixUnitaireCent: 1200, tauxTva: 20, stock: 50, source: "test" },
  { id: "p-002", nom: "Filtre à huile BOSCH", reference: "FIL-HU-002", marque: "BOSCH", categorie: "filtre", familles: ["filtre"], prixUnitaireCent: 1500, tauxTva: 20, stock: 30, source: "test" },
  { id: "p-003", nom: "Plaquettes de frein ATE", reference: "PLA-FRE-001", marque: "ATE", categorie: "freinage", familles: ["freinage"], prixUnitaireCent: 8500, tauxTva: 20, stock: 20, source: "test" },
  { id: "p-004", nom: "Batterie 70Ah VARTA", reference: "BAT-001", marque: "VARTA", categorie: "batterie", familles: ["batterie"], prixUnitaireCent: 15000, tauxTva: 20, stock: 10, source: "test" }
];

describe("Cascade catalogue STOCK — 22 catégories canoniques", () => {
  it("contient exactement 22 catégories techniques", () => {
    expect(CATEGORIES_BDD).toHaveLength(22);
  });

  it("liste les 22 codes techniques canoniques sans doublon ni catégorie inventée", () => {
    const expected = [
      "piece", "accessoire", "lubrifiant", "merchandise", "autrep",
      "pneumatique", "filtre", "moteur", "freinage", "embrayage",
      "suspension", "electricite", "batterie", "refroidissement",
      "climatisation", "jantes", "carrosserie", "eclairage",
      "injection", "outillage", "main_oeuvre", "autres"
    ];
    expect([...CATEGORIES_BDD].sort()).toEqual([...expected].sort());
  });

  it("chaque catégorie a un libellé français distinct", () => {
    for (const cat of CATEGORIES_BDD) {
      const label = libelleCategorie(cat);
      expect(label).toBeDefined();
      expect(label.length).toBeGreaterThan(0);
      expect(label).not.toBe(cat);
    }
  });

  it("marqueDe extrait la marque d'un produit", () => {
    expect(marqueDe({ marque: "MANN" })).toBe("MANN");
    expect(marqueDe({ marque: null })).toBe("Sans marque");
    expect(marqueDe({ marque: undefined })).toBe("Sans marque");
  });

  it("marquesPour retourne une liste vide pour un catalogue vide", () => {
    expect(marquesPour("filtre", [])).toEqual([]);
  });

  it("marquesPour retourne les marques uniques pour une catégorie", () => {
    expect(marquesPour("filtre", CATALOGUE_TEST)).toEqual(["BOSCH", "MANN"]);
    expect(marquesPour("pneumatique", CATALOGUE_TEST)).toEqual([]);
  });

  it("modelesPour retourne les modèles uniques pour une catégorie et une marque", () => {
    expect(modelesPour("filtre", "MANN", CATALOGUE_TEST)).toEqual(["Filtre à huile MANN"]);
    expect(modelesPour("filtre", "BOSCH", CATALOGUE_TEST)).toEqual(["Filtre à huile BOSCH"]);
    expect(modelesPour("filtre", "ATE", CATALOGUE_TEST)).toEqual([]);
  });

  it("produitsPour retourne les produits réels pour catégorie + marque + modèle", () => {
    const produits = produitsPour("filtre", "MANN", "Filtre à huile MANN", CATALOGUE_TEST);
    expect(produits).toHaveLength(1);
    expect(produits[0].id).toBe("p-001");
    expect(produits[0].id).not.toBeNull();
  });

  it("produitsPour retourne vide quand aucun produit ne correspond", () => {
    expect(produitsPour("filtre", "BOSCH", "Filtre X", CATALOGUE_TEST)).toEqual([]);
  });

  it("une catégorie sans marque retourne 'Sans marque'", () => {
    const catalogueSansMarque: Produit[] = [
      { id: "p-x", nom: "Produit X", reference: "X-001", marque: null, categorie: "filtre", familles: ["filtre"], prixUnitaireCent: 1000, tauxTva: 20, stock: 10, source: "test" }
    ];
    expect(marquesPour("filtre", catalogueSansMarque)).toEqual(["Sans marque"]);
  });
});
