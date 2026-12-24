import { describe, it, expect } from "vitest";
import {
  round2,
  ligneNetUnitaire,
  ligneHT,
  ligneTTC,
  ligneTVA,
  totalHT,
  totalTTC,
  totalTVA,
  totalTTCFromPrixNet,
  ttcDepuisPrixNet
} from "./achats-totaux";

/*
 * Les valeurs attendues ci-dessous ont été VÉRIFIÉES en PostgreSQL (STAGING) :
 *  - cas A : smoke financier 0093 (3 lignes, remises 5/10/0, TVA 20/10/5.5)
 *    → TTC total 254.75, HT net 227.04 (mesures réelles base) ;
 *  - cas B : smoke 4 opérations post-0095 (facture 2×50 TVA20 + 1×30 rem10 TVA10)
 *    → TVA 22.70, TTC 149.70, total facture 149.70 (mesures réelles base).
 */

describe("achats-totaux — convention canonique (arrondi par ligne)", () => {
  it("round2 : demi-en-haut, sûr sur les flottants binaires", () => {
    expect(round2(1.005)).toBe(1.01);
    expect(round2(2.675)).toBe(2.68);
    expect(round2(94.9905)).toBe(94.99);
    expect(round2(0)).toBe(0);
    expect(round2(NaN)).toBe(0);
    expect(round2(-1.005)).toBe(-1.01); // demi-en-haut des DEUX côtés (convention PG)
  });

  it("cas A — 3 lignes remises 5/10/0 et TVA 20/10/5.5 (vérifié PostgreSQL)", () => {
    const lignes = [
      { quantity: 3, unit_price: 33.33, discount_pct: 5, tva_pct: 20 },
      { quantity: 2, unit_price: 17.75, discount_pct: 10, tva_pct: 10 },
      { quantity: 1, unit_price: 100.1, discount_pct: 0, tva_pct: 5.5 }
    ];
    expect(ligneTTC(3, 33.33, 5, 20)).toBe(113.99);
    expect(ligneTTC(2, 17.75, 10, 10)).toBe(35.15);
    expect(ligneTTC(1, 100.1, 0, 5.5)).toBe(105.61);
    expect(totalTTC(lignes)).toBe(254.75);
    expect(totalHT(lignes)).toBe(227.04);
    expect(totalTVA(lignes)).toBe(27.71);
    // identité exacte : TTC = HT + TVA
    expect(round2(totalHT(lignes) + totalTVA(lignes))).toBe(totalTTC(lignes));
  });

  it("cas B — facture 0095 : 2×50 TVA20 + 1×30 rem10 TVA10 (vérifié PostgreSQL)", () => {
    const lignes = [
      { quantity: 2, unit_price: 50, discount_pct: 0, tva_pct: 20 },
      { quantity: 1, unit_price: 30, discount_pct: 10, tva_pct: 10 }
    ];
    expect(ligneTTC(2, 50, 0, 20)).toBe(120);
    expect(ligneTTC(1, 30, 10, 10)).toBe(29.7);
    expect(totalTTC(lignes)).toBe(149.7);
    expect(ligneNetUnitaire(50, 0)).toBe(50);
    expect(ligneNetUnitaire(30, 10)).toBe(27);
    expect(ligneTVA(2, 50, 0, 20)).toBe(20);
    expect(ligneTVA(1, 30, 10, 10)).toBe(2.7);
  });

  it("la quantité est TOUJOURS incluse (régression du bug facture 0095)", () => {
    // Le corps 0088 de creer_facture_fournisseur omettait la quantité :
    // 2×50€ TVA20 donnait 60 au lieu de 120.
    expect(ligneTTC(2, 50, 0, 20)).not.toBe(60);
    expect(ligneTTC(2, 50, 0, 20)).toBe(120);
    expect(ligneHT(7, 12.49, 0)).toBe(87.43);
  });

  it("recalcul depuis un net unitaire stocké (édition BC — purchase_order_items)", () => {
    // unit_price stocké = net unitaire arrondi (convention BC) ; la remise est
    // déjà incorporée : on ne la réapplique PAS.
    expect(ttcDepuisPrixNet(3, 31.66, 20)).toBe(113.98); // 3×31.66×1.2 = 113.976 → 113.98
    // Écart d'un centime ASSUMÉ vs formule brute (113.99) : inhérent au stockage
    // du net unitaire arrondi (convention BC identique creer_bon_commande/0093).
    expect(ligneTTC(3, 33.33, 5, 20)).toBe(113.99);
    expect(totalTTCFromPrixNet([
      { quantity: 3, unit_price: 31.66, tva_pct: 20 },   // → 113.98
      { quantity: 2, unit_price: 15.98, tva_pct: 10 },   // 2×15.98×1.1 = 35.156 → 35.16
      { quantity: 1, unit_price: 100.1, tva_pct: 5.5 }   // → 105.61
    ])).toBe(254.75); // Σ des arrondis par ligne — exact au centime
  });

  it("cas limites : remise 100 %, TVA 0, quantités/chaînes vides, lignes vides", () => {
    expect(ligneTTC(5, 40, 100, 20)).toBe(0);
    expect(ligneTTC(1, 10, 0, 0)).toBe(10);
    expect(totalTTC([])).toBe(0);
    expect(totalTTC([{ quantity: "", unit_price: "", discount_pct: "", tva_pct: "" }])).toBe(0);
    expect(totalTTC([{ quantity: null, unit_price: undefined }])).toBe(0);
    expect(totalTTC([{ quantity: "1", unit_price: "12.5", discount_pct: "10", tva_pct: "0" }])).toBe(11.25); // chaînes numériques acceptées
  });

  it("TVA par ligne = TTC − HT exactement (aucun dérapé d'arrondi cumulé)", () => {
    const lignes = [
      { quantity: 3, unit_price: 7.77, discount_pct: 3, tva_pct: 7.5 },
      { quantity: 11, unit_price: 0.03, discount_pct: 0, tva_pct: 20 },
      { quantity: 1, unit_price: 999.99, discount_pct: 12.5, tva_pct: 5.5 }
    ];
    for (const l of lignes) {
      expect(round2(ligneHT(l.quantity!, l.unit_price!, l.discount_pct!) + ligneTVA(l.quantity!, l.unit_price!, l.discount_pct!, l.tva_pct!)))
        .toBe(ligneTTC(l.quantity!, l.unit_price!, l.discount_pct!, l.tva_pct!));
    }
  });
});
