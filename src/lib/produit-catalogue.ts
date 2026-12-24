import type { Produit } from "@/modules/new-pos/types";

/**
 * Mapping produit STOCK (base `products`) → `Produit` (type POS) — PARTAGÉ
 * (mission ACHATS PRO V2, P0-B : mutualisation entre Demandes d'achat et
 * Fournisseurs & Achats — une seule règle, zéro valeur artificielle).
 *
 * Règles métier :
 *  - Le prix par défaut est le PRIX D'ACHAT RÉEL (`purchase_price`), jamais
 *    une initialisation artificielle à zéro lorsqu'un prix réel existe.
 *    Conversion en centimes (unité du type `Produit`).
 *  - La TVA (`tax_rate`), le stock (`stock`), l'unité (`unit`) et le code-barres
 *    (`barcode`) proviennent des colonnes RÉELLES du catalogue STOCK.
 *  - La catégorie est normalisée en minuscules (contrainte base = 22 valeurs
 *    CATEGORIES_BDD).
 */

/** Ligne brute telle que retournée par la table `products` (colonnes réelles). */
export type ProduitBrutDb = {
  id: string;
  name: string | null;
  brand: string | null;
  manufacturer_ref: string | null;
  sku: string | null;
  category: string | null;
  barcode?: string | null;
  unit?: string | null;
  /** Prix d'achat réel (numeric 10,2 — colonne purchase_price). */
  purchase_price?: number | string | null;
  /** Taux de TVA réel (colonne tax_rate). */
  tax_rate?: number | string | null;
  /** Stock réel (colonne stock). */
  stock?: number | null;
  is_active?: boolean;
};

export function produitBrutVersCatalogue(p: ProduitBrutDb): Produit {
  const categorie = String(p.category ?? "autres").toLowerCase();
  const prix = Number(p.purchase_price ?? 0);
  return {
    id: String(p.id),
    nom: String(p.name ?? ""),
    marque: p.brand ?? null,
    modele: p.manufacturer_ref ?? null,
    reference: (p.sku ? String(p.sku) : null) ?? p.manufacturer_ref ?? null,
    codeBarres: p.barcode ?? null,
    unite: p.unit ?? undefined,
    categorie,
    familles: [categorie],
    prixUnitaireCent: Math.round((Number.isFinite(prix) ? prix : 0) * 100),
    tauxTva: Number(p.tax_rate ?? 0),
    stock: Number(p.stock ?? 0),
    source: "bdd"
  };
}
