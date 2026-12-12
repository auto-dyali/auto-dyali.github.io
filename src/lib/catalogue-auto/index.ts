/**
 * AUTO DYALI — Catalogue automobile international : API publique.
 *
 * Source unique de vérité pour toutes les sélections véhicule de
 * l'application (véhicules, fiche client, POS client, devis…).
 * Index mémoïsés : les recherches sont O(1) après le premier accès.
 */

import { MARQUES } from "./marques.ts";
import { MODELES } from "./modeles.ts";
import { GENERATIONS, MOTORISATIONS } from "./fiches.ts";
import type { Generation, Marque, Modele, Motorisation } from "./types";

export * from "./types.ts";

export const CATALOGUE_ANNEE_COURANTE = new Date().getFullYear();
export const ANNEE_MIN = 1950;
export const ANNEE_MAX = CATALOGUE_ANNEE_COURANTE + 1;

export const VALEUR_AUTRE = "__autre__";

// ------------------------------------------------------------------ indexes
let indexMarques: Map<string, Marque> | null = null;
let indexModelesParMarque: Map<string, Modele[]> | null = null;
let indexModeles: Map<string, Modele> | null = null;
let indexGenerationsParModele: Map<string, Generation[]> | null = null;
let indexMotorisationsParModele: Map<string, Motorisation[]> | null = null;

function marqueIndex(): Map<string, Marque> {
  indexMarques ??= new Map(MARQUES.map((m) => [m.id, m]));
  return indexMarques;
}

function modelesIndex(): Map<string, Modele> {
  indexModeles ??= new Map(MODELES.map((m) => [m.id, m]));
  return indexModeles;
}

function modelesParMarque(): Map<string, Modele[]> {
  indexModelesParMarque ??= (() => {
    const map = new Map<string, Modele[]>();
    for (const modele of MODELES) {
      map.set(modele.marqueId, [...(map.get(modele.marqueId) ?? []), modele]);
    }
    for (const liste of map.values()) liste.sort((a, b) => a.nom.localeCompare(b.nom, "fr"));
    return map;
  })();
  return indexModelesParMarque;
}

function generationsParModele(): Map<string, Generation[]> {
  indexGenerationsParModele ??= (() => {
    const map = new Map<string, Generation[]>();
    for (const gen of GENERATIONS) {
      map.set(gen.modeleId, [...(map.get(gen.modeleId) ?? []), gen]);
    }
    for (const liste of map.values()) liste.sort((a, b) => a.anneeDebut - b.anneeDebut);
    return map;
  })();
  return indexGenerationsParModele;
}

function motorisationsParModele(): Map<string, Motorisation[]> {
  indexMotorisationsParModele ??= (() => {
    const map = new Map<string, Motorisation[]>();
    for (const mot of MOTORISATIONS) {
      map.set(mot.modeleId, [...(map.get(mot.modeleId) ?? []), mot]);
    }
    return map;
  })();
  return indexMotorisationsParModele;
}

// ----------------------------------------------------------------- lecture
export function listerMarques(): Marque[] {
  return [...MARQUES].sort((a, b) => a.nom.localeCompare(b.nom, "fr"));
}

export function obtenirMarque(marqueId: string): Marque | null {
  return marqueIndex().get(marqueId) ?? null;
}

export function listerModeles(marqueId: string): Modele[] {
  return modelesParMarque().get(marqueId) ?? [];
}

export function obtenirModele(modeleId: string): Modele | null {
  return modelesIndex().get(modeleId) ?? null;
}

/** Génération en production pour une année-modèle donnée (peut être vide). */
export function listerGenerations(modeleId: string, annee?: number): Generation[] {
  const liste = generationsParModele().get(modeleId) ?? [];
  if (!annee) return liste;
  const filtrées = liste.filter((g) => annee >= g.anneeDebut && (g.anneeFin === null || annee <= g.anneeFin));
  return filtrées.length > 0 ? filtrées : liste;
}

export function listerMotorisations(modeleId: string): Motorisation[] {
  return motorisationsParModele().get(modeleId) ?? [];
}

/** Motorisations filtrées par énergie (utile aux filtres carburant). */
export function listerMotorisationsParEnergie(modeleId: string, energie: Motorisation["energie"]): Motorisation[] {
  return listerMotorisations(modeleId).filter((m) => m.energie === energie);
}

/** Années plausibles pour un modèle : borne par sa génération si connue. */
export function anneesPlausibles(modeleId: string): { debut: number; fin: number } {
  const liste = generationsParModele().get(modeleId) ?? [];
  if (liste.length === 0) return { debut: ANNEE_MIN, fin: ANNEE_MAX };
  const debut = Math.min(...liste.map((g) => g.anneeDebut));
  const fins = liste.map((g) => g.anneeFin ?? CATALOGUE_ANNEE_COURANTE);
  return { debut: Math.min(debut, ANNEE_MIN), fin: Math.max(...fins, CATALOGUE_ANNEE_COURANTE) };
}

/** Vrai si l'année est cohérente avec la génération choisie (sinon alerte douce). */
export function anneeHorsGeneration(generationId: string, annee: number): boolean {
  const gen = GENERATIONS.find((g) => g.id === generationId);
  if (!gen) return false;
  return annee < gen.anneeDebut || (gen.anneeFin !== null && annee > gen.anneeFin);
}

/** Recherche insensible aux accents : marques et modèles confondus. */
export function rechercherVehicules(requete: string, limite = 20): { marque: Marque; modele: Modele }[] {
  const normaliser = (v: string) =>
    v.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const q = normaliser(requete.trim());
  if (!q) return [];
  const resultats: { marque: Marque; modele: Modele }[] = [];
  for (const modele of MODELES) {
    const marque = marqueIndex().get(modele.marqueId);
    if (!marque) continue;
    if (normaliser(modele.nom).includes(q) || normaliser(marque.nom).includes(q)) {
      resultats.push({ marque, modele });
      if (resultats.length >= limite) break;
    }
  }
  return resultats;
}
