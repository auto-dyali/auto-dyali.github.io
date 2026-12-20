/**
 * AUTO DYALI — Catalogue automobile international : types.
 *
 * Hiérarchie : Constructeur (groupe) → Marque → Modèle → Génération → Motorisation.
 * Le groupe (propriétaire), la marque commerciale et le pays sont trois
 * notions distinctes : BYD est un constructeur, Denza une marque de son groupe.
 */

export type StatutMarque = "active" | "announcée" | "historique" | "arrêtée";

export type Energie =
  | "essence"
  | "diesel"
  | "gpl"
  | "gnv"
  | "hybride"
  | "hybride_rechargeable"
  | "electrique"
  | "hydrogene"
  | "erev";

export const ENERGIES: { valeur: Energie; libelle: string }[] = [
  { valeur: "essence", libelle: "Essence" },
  { valeur: "diesel", libelle: "Diesel" },
  { valeur: "gpl", libelle: "GPL" },
  { valeur: "gnv", libelle: "GNV" },
  { valeur: "hybride", libelle: "Hybride (HEV)" },
  { valeur: "hybride_rechargeable", libelle: "Hybride rechargeable (PHEV)" },
  { valeur: "electrique", libelle: "Électrique (BEV)" },
  { valeur: "hydrogene", libelle: "Hydrogène (FCEV)" },
  { valeur: "erev", libelle: "Électrique à prolongateur (EREV)" },
];

export type Categorie =
  | "citadine"
  | "compacte"
  | "berline"
  | "break"
  | "suv"
  | "4x4"
  | "coupé"
  | "cabriolet"
  | "monospace"
  | "utilitaire"
  | "pick-up"
  | "sport";

export type TypeVehicule =
  | "tourisme"
  | "suv"
  | "4x4"
  | "utilitaire"
  | "pickup";

export interface DefinitionTypeVehicule {
  valeur: TypeVehicule;
  libelle: string;
  /** Catégories de modèles rattachées à ce type. */
  categories: Categorie[];
}

export const TYPES_VEHICULE: DefinitionTypeVehicule[] = [
  { valeur: "tourisme", libelle: "Voiture particulière", categories: ["citadine", "compacte", "berline", "break", "coupé", "cabriolet", "monospace", "sport"] },
  { valeur: "suv", libelle: "SUV / Crossover", categories: ["suv"] },
  { valeur: "4x4", libelle: "4x4 / Tout-terrain", categories: ["4x4"] },
  { valeur: "utilitaire", libelle: "Utilitaire / Fourgon", categories: ["utilitaire"] },
  { valeur: "pickup", libelle: "Pick-up", categories: ["pick-up"] },
];

export interface Marque {
  /** Identifiant stable (slug). */
  id: string;
  /** Nom officiel de la marque commerciale. */
  nom: string;
  /** Pays d'origine de la marque. */
  pays: string;
  /** Constructeur ou groupe propriétaire (distinct de la marque). */
  groupe: string;
  statut: StatutMarque;
}

export interface Modele {
  /** Identifiant stable : `${marqueId}-${slug(nom)}`. */
  id: string;
  marqueId: string;
  nom: string;
  categorie?: Categorie;
  /** Appellations commerciales / alias marchés locaux. */
  alias?: string[];
}

export interface Generation {
  id: string;
  modeleId: string;
  /** Libellé de génération : « Clio V », « Golf VII », « B8 ». */
  nom: string;
  anneeDebut: number;
  /** null = toujours en production. */
  anneeFin: number | null;
}

export interface Motorisation {
  id: string;
  modeleId: string;
  /** Génération concernée, si la fiche est connue. */
  generationId?: string;
  energie: Energie;
  /** Libellé commercial : « 1.5 Blue dCi 115 ». */
  libelle: string;
  cylindree?: number;
  puissance?: number;
  codeMoteur?: string;
  transmission?: "traction" | "propulsion" | "4x4";
  boite?: string;
}
