/**
 * NEW POS CORE — Discount Engine.
 * Remises par ligne (% ou montant fixe HT) + remise globale du ticket
 * répartie proportionnellement sur les lignes (sans perte de centime).
 * Pure : aucune dépendance UI, base de données ou React.
 */

import type { LignePanier, RemiseGlobale } from "../types";
import { repartir } from "./money.ts";

/** Montant exact de la remise d'une ligne (base brute ligne), centimes HT. */
export function remiseLigneCent(ligne: LignePanier): number {
  const brut = Math.round(ligne.quantite * ligne.prixUnitaireCent);
  const pct = Math.round((brut * Math.max(0, Math.min(100, ligne.remisePourcent))) / 100);
  const fixe = Math.max(0, Math.min(brut - pct, Math.max(0, Math.round(ligne.remiseCent))));
  return Math.min(brut, pct + fixe);
}

/** Base HT nette d'une ligne, après remise ligne (avant remise globale). */
export function baseLigneNetteCent(ligne: LignePanier): number {
  return Math.round(ligne.quantite * ligne.prixUnitaireCent) - remiseLigneCent(ligne);
}

/** Clamorise la remise globale pour ne jamais dépasser le total HT brut. */
export function remiseGlobaleEffectiveCent(
  lignes: LignePanier[],
  remise: RemiseGlobale,
): number {
  // La main-d'œuvre n'est JAMAIS remisée : la remise existante porte
  // strictement sur les produits/prestations remisables du panier.
  const remisables = lignes.filter((l) => !l.mainOeuvre);
  const brut = remisables.reduce((s, l) => s + Math.round(l.quantite * l.prixUnitaireCent), 0);
  const remLignes = remisables.reduce((s, l) => s + remiseLigneCent(l), 0);
  const dispo = Math.max(0, brut - remLignes);
  const pct = Math.round((brut * Math.max(0, Math.min(100, remise.pourcent))) / 100);
  return Math.min(dispo, pct + Math.max(0, Math.round(remise.montantCent)));
}

/**
 * Répartition de la remise globale par ligne (proportionnel à la base nette
 * ligne). La dernière ligne absorbe le reste d'arrondi : somme = total exact.
 * Les lignes de main-d'œuvre reçoivent toujours 0 (hors remise).
 */
export function repartitionRemiseGlobale(lignes: LignePanier[], remise: RemiseGlobale): number[] {
  const indices = lignes
    .map((l, i) => (l.mainOeuvre ? -1 : i))
    .filter((i) => i >= 0);
  const remisables = indices.map((i) => lignes[i]);
  const total = remiseGlobaleEffectiveCent(remisables, remise);
  if (total === 0 || remisables.length === 0) return lignes.map(() => 0);
  const basesNettes = remisables.map((l) => baseLigneNetteCent(l));
  const parts = repartir(total, basesNettes);
  // Garde-fou : jamais une part > base nette de la ligne.
  const plafonnees: number[] = [];
  let trop = 0;
  for (let i = 0; i < parts.length; i++) {
    const admis = Math.min(Math.max(0, parts[i]), Math.max(0, basesNettes[i]));
    plafonnees.push(admis);
    trop += parts[i] - admis;
  }
  if (trop > 0) {
    for (let i = 0; i < plafonnees.length && trop > 0; i++) {
      const marge = basesNettes[i] - plafonnees[i];
      const ajout = Math.min(marge, trop);
      plafonnees[i] += ajout;
      trop -= ajout;
    }
  }
  const parLigne = new Map<number, number>();
  indices.forEach((indexLigne, k) => parLigne.set(indexLigne, plafonnees[k]));
  return lignes.map((l, i) => (l.mainOeuvre ? 0 : parLigne.get(i) ?? 0));
}
