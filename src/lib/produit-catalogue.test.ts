import { describe, it, expect } from "vitest";
import { produitBrutVersCatalogue } from "./produit-catalogue";

describe("produitBrutVersCatalogue — mapping mutualisé (colonnes réelles STOCK)", () => {
  it("prix d'achat réel, TVA réelle, stock réel, barcode et unité réels", () => {
    const p = produitBrutVersCatalogue({
      id: "p-1",
      name: "Filtre à huile",
      brand: "MANN",
      manufacturer_ref: "MH-FIL-1",
      sku: "FIL-1",
      category: "FILTRE",
      barcode: "6141234567890",
      unit: "piece",
      purchase_price: "33.33",
      tax_rate: "7.5",
      stock: 12
    });
    expect(p.prixUnitaireCent).toBe(3333); // prix RÉEL en centimes — jamais 0 artificiel
    expect(p.tauxTva).toBe(7.5);           // TVA RÉELLE — jamais 20 codé en dur
    expect(p.stock).toBe(12);              // stock RÉEL de l'établissement
    expect(p.codeBarres).toBe("6141234567890");
    expect(p.unite).toBe("piece");
    expect(p.categorie).toBe("filtre");
    expect(p.source).toBe("bdd");
  });

  it("valeurs nulles : prix 0 honnête, catégorie 'autres', pas de crash", () => {
    const p = produitBrutVersCatalogue({
      id: "p-2", name: "N", brand: null, manufacturer_ref: null, sku: null,
      category: null, purchase_price: null, tax_rate: null, stock: null
    });
    expect(p.prixUnitaireCent).toBe(0);
    expect(p.tauxTva).toBe(0);
    expect(p.stock).toBe(0);
    expect(p.categorie).toBe("autres");
    expect(p.codeBarres).toBeNull();
    expect(p.unite).toBeUndefined(); // type Produit : unite?: string
    expect(p.reference).toBeNull();
  });

  it("référence : SKU sinon manufacturer_ref", () => {
    const a = produitBrutVersCatalogue({ id: "p-3", name: "N", brand: null, manufacturer_ref: "MR-9", sku: "SKU-9", category: "batterie", purchase_price: 1, tax_rate: 20, stock: 1 });
    const b = produitBrutVersCatalogue({ id: "p-4", name: "N", brand: null, manufacturer_ref: "MR-9", sku: null, category: "batterie", purchase_price: 1, tax_rate: 20, stock: 1 });
    expect(a.reference).toBe("SKU-9");
    expect(b.reference).toBe("MR-9");
  });
});
