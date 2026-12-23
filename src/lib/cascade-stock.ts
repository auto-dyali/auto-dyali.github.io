import { marqueDe } from "@/modules/new-pos/core/catalogue-cascade";
import type { Produit } from "@/modules/new-pos/types";

/**
 * Retourne les marques uniques disponibles pour une catégorie donnée.
 * Les marques proviennent exclusivement du catalogue STOCK de l'établissement.
 */
export function marquesPour(categorie: string, catalogue: Produit[]): string[] {
  return [
    ...new Set(
      catalogue
        .filter((p) => p.categorie === categorie)
        .map((p) => marqueDe(p))
        .filter(Boolean)
    ),
  ].sort((a, b) => a.localeCompare(b, "fr"));
}

/**
 * Retourne les modèles/designations uniques pour une catégorie et une marque données.
 */
export function modelesPour(
  categorie: string,
  marque: string,
  catalogue: Produit[]
): string[] {
  return [
    ...new Set(
      catalogue
        .filter((p) => p.categorie === categorie && marqueDe(p) === marque)
        .map((p) => p.nom)
        .filter(Boolean)
    ),
  ].sort((a, b) => a.localeCompare(b, "fr"));
}

/**
 * Retourne les produits réels pour une catégorie, marque et modèle donnés.
 * Chaque produit possède son véritable id du catalogue STOCK.
 */
export function produitsPour(
  categorie: string,
  marque: string,
  modele: string,
  catalogue: Produit[]
): Produit[] {
  return catalogue.filter(
    (p) => p.categorie === categorie && marqueDe(p) === marque && p.nom === modele
  );
}
