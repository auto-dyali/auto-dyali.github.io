/**
 * NEW POS CORE — ventes suspendues (mise en attente / reprise).
 *
 * Permet de mettre un panier de côté SANS valider l'encaissement, de servir
 * une autre vente (autre caisse / autre client), puis de reprendre la vente
 * suspendue pour valider son encaissement.
 *
 * Les ventes suspendues sont persistées localement pour survivre à la
 * navigation et à la fermeture du poste.
 */

import type { Reglement } from "../types";
import type { EtatPanier } from "./cart-engine.ts";

export type VenteSuspendue = {
  id: string;
  date: string;
  panier: EtatPanier;
  /** Règlements déjà saisis mais non encore validés (encaissement en attente). */
  reglements: Reglement[];
};

export const CLE_VENTES_SUSPENDUES = "auto-dyali-pos-ventes-suspendues";

/** Charge les ventes suspendues persistées (liste vide si absente/invalide). */
export function chargerVentesSuspendues(): VenteSuspendue[] {
  try {
    const brut =
      typeof localStorage !== "undefined"
        ? localStorage.getItem(CLE_VENTES_SUSPENDUES)
        : null;
    if (!brut) return [];
    const parsed = JSON.parse(brut);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (v): v is VenteSuspendue =>
        !!v &&
        typeof v === "object" &&
        typeof (v as VenteSuspendue).id === "string" &&
        !!(v as VenteSuspendue).panier &&
        Array.isArray((v as VenteSuspendue).panier.lignes),
    );
  } catch {
    return [];
  }
}

/** Écrit les ventes suspendues (silencieux si le stockage est indisponible). */
export function sauvegarderVentesSuspendues(liste: VenteSuspendue[]): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(CLE_VENTES_SUSPENDUES, JSON.stringify(liste));
  } catch {
    // Stockage indisponible : la liste reste valide en mémoire.
  }
}
