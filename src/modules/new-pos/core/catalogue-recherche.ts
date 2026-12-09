/**
 * NEW POS — Recherche unifiée produits + prestations.
 * Le POS doit proposer plusieurs articles ET les services (main-d'œuvre),
 * pas un seul résultat. Logique pure, testable sans Supabase.
 */

import type { Prestation, Produit } from "../types.ts";

export type ElementCatalogue =
  | { type: "produit"; produit: Produit }
  | { type: "service"; prestation: Prestation };

export function cleElement(element: ElementCatalogue): string {
  return element.type === "produit"
    ? `produit:${element.produit.id}`
    : `service:${element.prestation.id}`;
}

export function nomElement(element: ElementCatalogue): string {
  return element.type === "produit" ? element.produit.nom : element.prestation.nom;
}

export function prixElementCent(element: ElementCatalogue): number {
  return element.type === "produit"
    ? element.produit.prixUnitaireCent
    : element.prestation.prixUnitaireCent;
}

function texteProduit(produit: Produit): string {
  return [
    produit.nom,
    produit.marque ?? "",
    produit.reference ?? "",
    produit.referenceOem ?? "",
    produit.codeBarres ?? "",
    produit.categorie,
  ].join(" ").toLowerCase();
}

/**
 * Recherche dans les produits et les prestations.
 * `maxProduits` / `maxServices` bornent l'affichage (listes courtes du Mini-POS).
 */
export function rechercherCatalogue(
  produits: Produit[],
  prestations: Prestation[],
  recherche: string,
  maxProduits = 5,
  maxServices = 3,
): ElementCatalogue[] {
  const q = recherche.trim().toLowerCase();
  const produitsTrouves = produits
    .filter((produit) => !q || texteProduit(produit).includes(q))
    .slice(0, maxProduits)
    .map<ElementCatalogue>((produit) => ({ type: "produit", produit }));
  const servicesTrouves = prestations
    .filter((prestation) => !q || prestation.nom.toLowerCase().includes(q))
    .slice(0, maxServices)
    .map<ElementCatalogue>((prestation) => ({ type: "service", prestation }));
  return [...produitsTrouves, ...servicesTrouves];
}
