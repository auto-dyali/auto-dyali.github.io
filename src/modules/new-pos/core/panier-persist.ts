/**
 * NEW POS CORE — persistance locale du panier.
 *
 * Le panier (lignes + règlements) survit à la navigation Mini-POS ↔ POS
 * complet et à la fermeture du poste. Ces fonctions sont extraites du hook
 * `usePos` pour être couvertes par les tests (scripts/test-panier-hydration.mjs).
 *
 * La restauration se fait après le montage (voir `usePos`) afin d'éviter un
 * mismatch d'hydratation : le HTML serveur (panier vide) et le premier
 * rendu client concordent, puis le panier persisté est réinjecté.
 */

import type { Client, Reglement, Vehicule } from "../types";
import type { EtatPanier } from "./cart-engine.ts";
import { panierVide } from "./cart-engine.ts";

export const CLE_PANIER = "auto-dyali-pos-panier";
const CLE_REGLEMENTS = `${CLE_PANIER}-reglements`;

/** Charge le panier persisté (vide si aucune donnée ou données invalides). */
export function chargerPanier(): EtatPanier {
  try {
    const brut = typeof localStorage !== "undefined" ? localStorage.getItem(CLE_PANIER) : null;
    if (!brut) return panierVide();
    const parsed = JSON.parse(brut) as Partial<EtatPanier>;
    if (!Array.isArray(parsed.lignes)) return panierVide();
    return {
      lignes: parsed.lignes as EtatPanier["lignes"],
      remiseGlobale: parsed.remiseGlobale ?? { pourcent: 0, montantCent: 0 },
      client: (parsed.client as Client | null) ?? null,
      vehicule: (parsed.vehicule as Vehicule | null) ?? null,
    };
  } catch {
    return panierVide();
  }
}

/** Charge les règlements persistés (liste vide si aucune donnée). */
export function chargerReglements(): Reglement[] {
  try {
    const brut = typeof localStorage !== "undefined" ? localStorage.getItem(CLE_REGLEMENTS) : null;
    if (!brut) return [];
    const parsed = JSON.parse(brut);
    return Array.isArray(parsed) ? (parsed as Reglement[]) : [];
  } catch {
    return [];
  }
}

/** Écrit le panier et ses règlements (silencieux si le stockage est indisponible). */
export function persisterPanier(panier: EtatPanier, reglements: Reglement[]): void {
  try {
    localStorage.setItem(CLE_PANIER, JSON.stringify(panier));
    localStorage.setItem(CLE_REGLEMENTS, JSON.stringify(reglements));
  } catch {
    // Stockage indisponible : le panier reste valide en mémoire.
  }
}
