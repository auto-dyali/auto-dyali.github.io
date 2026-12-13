/**
 * NEW POS — Cascade catalogue TYPE → MARQUE → MODÈLE / DÉSIGNATION.
 *
 * Logique PURE et unique, partagée par le POS (et testable sans React).
 * Aucune donnée n'est inventée : toutes les valeurs proviennent des produits
 * réels du catalogue (`Produit`). Les types fixes reprennent les familles
 * demandées par la maquette (Lubrifiants, Antigel, Lave-glace, AdBlue,
 * Additifs, Huiles de frein, Pneus, Accessoires, Injecteurs, Bombes) ; les
 * familles réelles supplémentaires du catalogue sont ajoutées automatiquement
 * pour qu'aucun produit ne devienne invisible.
 */

import type { Produit } from "../types";

export type TypePos = {
  /** Clé stable : famille fixe ou `cat:<catégorie réelle>`. */
  cle: string;
  label: string;
  icone: string;
  /** Catégorie réellement stockée dans `products.category`. */
  categorie: string;
  /** Famille imposée par la maquette (toujours affichée, même vide). */
  fixe: boolean;
};

type RegleType = {
  cle: string;
  label: string;
  icone: string;
  categorie: string;
  correspond: (p: Produit) => boolean;
};

function texte(p: Produit): string {
  return `${p.nom} ${p.marque ?? ""} ${p.reference ?? ""} ${p.categorie ?? ""}`.toLowerCase();
}

/**
 * Familles fixes de la maquette. L'ordre est significatif : un produit
 * appartient à la PREMIÈRE famille qui correspond (partition sans doublon).
 */
const TYPES_FIXES: RegleType[] = [
  {
    cle: "lubrifiants",
    label: "Lubrifiants",
    icone: "🛢️",
    categorie: "lubrifiant",
    correspond: (p) =>
      p.categorie === "lubrifiant" ||
      (!/filtre/i.test(p.nom) &&
        /(huile moteur|quartz|gtx|8100|5w[-\s]?30|5w[-\s]?40|10w[-\s]?40|15w[-\s]?40|0w[-\s]?20)/i.test(texte(p))),
  },
  {
    cle: "antigel",
    label: "Antigel",
    icone: "❄️",
    categorie: "refroidissement",
    correspond: (p) => /antigel|glycol|refroidissement/i.test(texte(p)),
  },
  {
    cle: "lave-glace",
    label: "Lave-glace",
    icone: "🪟",
    categorie: "accessoire",
    correspond: (p) => /lave[-\s]?glace/i.test(texte(p)),
  },
  {
    cle: "adblue",
    label: "AdBlue",
    icone: "💧",
    categorie: "autres",
    correspond: (p) => /adblue|ad\s*blue|ur[ée]e/i.test(texte(p)),
  },
  {
    cle: "additifs",
    label: "Additifs",
    icone: "⚗️",
    categorie: "autres",
    correspond: (p) => /additif|traitement\s+(carburant|huile)|nettoyant\s+injecteur/i.test(texte(p)),
  },
  {
    cle: "huiles-frein",
    label: "Huiles de frein",
    icone: "⚙️",
    categorie: "freinage",
    correspond: (p) => /(huile|liquide)\s+de\s+frein|dot\s*[345](\.1)?/i.test(texte(p)),
  },
  {
    cle: "pneus",
    label: "Pneus",
    icone: "🛞",
    categorie: "pneumatique",
    correspond: (p) =>
      p.categorie === "pneumatique" || /pneu|205\s*\/\s*55|\br1[5-9]\b|\br2[0-2]\b/i.test(texte(p)),
  },
  {
    cle: "accessoires",
    label: "Accessoires",
    icone: "🪑",
    categorie: "accessoire",
    correspond: (p) =>
      p.categorie === "accessoire" ||
      /accessoire|ampoule|tapis|chargeur|balai|essuie[-\s]?glace/i.test(texte(p)),
  },
  {
    cle: "injecteurs",
    label: "Injecteurs",
    icone: "💉",
    categorie: "injection",
    correspond: (p) => p.categorie === "injection" || /injecteur/i.test(texte(p)),
  },
  {
    cle: "bombes",
    label: "Bombes",
    icone: "🧴",
    categorie: "autres",
    correspond: (p) => /bombe|a[ée]rosol|spray|peinture/i.test(texte(p)),
  },
];

const LIBELLES_EXTRA: Record<string, { label: string; icone: string }> = {
  piece: { label: "Pièces", icone: "🔧" },
  filtre: { label: "Filtres", icone: "▦" },
  moteur: { label: "Moteur", icone: "🔧" },
  freinage: { label: "Freinage", icone: "⭕" },
  batterie: { label: "Batteries", icone: "🔋" },
  embrayage: { label: "Embrayage", icone: "⚙️" },
  suspension: { label: "Suspension", icone: "🔩" },
  electricite: { label: "Électricité", icone: "⚡" },
  climatisation: { label: "Climatisation", icone: "❄️" },
  refroidissement: { label: "Refroidissement", icone: "🌡️" },
  jantes: { label: "Jantes", icone: "🛞" },
  carrosserie: { label: "Carrosserie", icone: "🚗" },
  eclairage: { label: "Éclairage", icone: "💡" },
  injection: { label: "Injection", icone: "💉" },
  outillage: { label: "Outillage", icone: "🧰" },
  merchandise: { label: "Merchandising", icone: "🏷️" },
  autrep: { label: "Divers", icone: "📦" },
  autres: { label: "Divers", icone: "📦" },
  main_oeuvre: { label: "Services", icone: "🔧" },
};

/** Clé de type d'un produit (famille fixe prioritaire, sinon catégorie réelle). */
export function typeDeProduit(p: Produit): string {
  const regle = TYPES_FIXES.find((r) => r.correspond(p));
  return regle ? regle.cle : `cat:${p.categorie || "autres"}`;
}

/**
 * Types proposés : les 10 familles fixes (toujours présentes) puis les
 * familles réelles supplémentaires trouvées dans le catalogue.
 */
export function typesPos(
  produits: Produit[],
  familles: { cle: string; libelle: string }[] = [],
): TypePos[] {
  const libelles = new Map(familles.map((f) => [f.cle, f.libelle]));
  const presents = new Set(produits.map(typeDeProduit));
  const types: TypePos[] = TYPES_FIXES.map((r) => ({
    cle: r.cle,
    label: r.label,
    icone: r.icone,
    categorie: r.categorie,
    fixe: true,
  }));
  const extras = [...presents]
    .filter((cle) => cle.startsWith("cat:"))
    .map((cle) => cle.slice(4))
    .sort((a, b) => (libelles.get(a) ?? a).localeCompare(libelles.get(b) ?? b, "fr"));
  for (const categorie of extras) {
    types.push({
      cle: `cat:${categorie}`,
      label: libelles.get(categorie) ?? LIBELLES_EXTRA[categorie]?.label ?? majuscule(categorie),
      icone: LIBELLES_EXTRA[categorie]?.icone ?? "🔧",
      categorie,
      fixe: false,
    });
  }
  return types;
}

function majuscule(v: string): string {
  return v ? v.charAt(0).toUpperCase() + v.slice(1) : "Divers";
}

/** Nombre de produits réels par type (badge de la maquette). */
export function compterParType(produits: Produit[]): Record<string, number> {
  const compte: Record<string, number> = {};
  for (const p of produits) {
    const cle = typeDeProduit(p);
    compte[cle] = (compte[cle] ?? 0) + 1;
  }
  return compte;
}

/** Marque normalisée d'un produit (jamais inventée). */
export function marqueDe(p: { marque?: string | null }): string {
  return (p.marque ?? "").trim() || "Sans marque";
}

/** Marques réelles disponibles pour un type (ordre alphabétique). */
export function marquesDisponibles(produits: Produit[], type: string): string[] {
  const liste = produits
    .filter((p) => type === "tout" || typeDeProduit(p) === type)
    .map(marqueDe);
  return [...new Set(liste)].sort((a, b) => a.localeCompare(b, "fr"));
}

/** Modèles / désignations réels disponibles pour un type et une marque. */
export function modelesDisponibles(produits: Produit[], type: string, marque: string): string[] {
  const liste = produits
    .filter((p) => type === "tout" || typeDeProduit(p) === type)
    .filter((p) => !marque || marqueDe(p) === marque)
    .map((p) => p.nom)
    .filter(Boolean);
  return [...new Set(liste)].sort((a, b) => a.localeCompare(b, "fr"));
}

export type FiltresCatalogue = {
  type: string;
  marque: string;
  modele: string;
  recherche: string;
};

/** Filtre final du catalogue : type → marque → modèle/désignation → recherche. */
export function filtrerProduits(produits: Produit[], filtres: FiltresCatalogue): Produit[] {
  const q = filtres.recherche.trim().toLowerCase();
  const termes = q.split(/\s+/).filter(Boolean);
  return produits.filter((p) => {
    if (filtres.type !== "tout" && typeDeProduit(p) !== filtres.type) return false;
    if (filtres.marque && marqueDe(p) !== filtres.marque) return false;
    if (filtres.modele && p.nom !== filtres.modele) return false;
    if (termes.length > 0) {
      const cible = `${p.nom} ${p.marque ?? ""} ${p.reference ?? ""} ${p.referenceOem ?? ""} ${p.codeBarres ?? ""} ${p.categorie}`.toLowerCase();
      if (!termes.every((t) => cible.includes(t))) return false;
    }
    return true;
  });
}
