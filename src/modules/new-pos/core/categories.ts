/**
 * SOURCE UNIQUE — catégories autorisées par la contrainte `products.category`.
 *
 * Ces 22 valeurs techniques sont celles de la migration 0021. Elles sont
 * partagées par le STOCK (création / filtres) et le POS (affichage), sans
 * liste parallèle. Aucune valeur n'est renommée ni retirée.
 */

export const CATEGORIES_BDD = [
  "piece",
  "accessoire",
  "lubrifiant",
  "merchandise",
  "autrep",
  "pneumatique",
  "filtre",
  "moteur",
  "freinage",
  "embrayage",
  "suspension",
  "electricite",
  "batterie",
  "refroidissement",
  "climatisation",
  "jantes",
  "carrosserie",
  "eclairage",
  "injection",
  "outillage",
  "main_oeuvre",
  "autres",
] as const;

export type CategorieBdd = (typeof CATEGORIES_BDD)[number];

export function estCategorieBdd(valeur: string): valeur is CategorieBdd {
  return (CATEGORIES_BDD as readonly string[]).includes(valeur);
}

/** Libellés français presentés dans le formulaire STOCK et les filtres. */
export const LIBELLES_CATEGORIES: Record<string, string> = {
  piece: "Pièces",
  accessoire: "Accessoires",
  lubrifiant: "Lubrifiants",
  merchandise: "Merchandising",
  autrep: "Divers (autrep)",
  pneumatique: "Pneumatiques",
  filtre: "Filtres",
  moteur: "Moteur",
  freinage: "Freinage",
  embrayage: "Embrayage",
  suspension: "Suspension",
  electricite: "Électricité",
  batterie: "Batteries",
  refroidissement: "Refroidissement",
  climatisation: "Climatisation",
  jantes: "Jantes",
  carrosserie: "Carrosserie",
  eclairage: "Éclairage",
  injection: "Injection",
  outillage: "Outillage",
  main_oeuvre: "Services / main-d'œuvre",
  autres: "Autres produits",
};

export const ICONES_CATEGORIES: Record<string, string> = {
  piece: "🔧",
  accessoire: "🪑",
  lubrifiant: "🛢️",
  merchandise: "🏷️",
  autrep: "📦",
  pneumatique: "🛞",
  filtre: "▦",
  moteur: "🔧",
  freinage: "⭕",
  embrayage: "⚙️",
  suspension: "🔩",
  electricite: "⚡",
  batterie: "🔋",
  refroidissement: "🌡️",
  climatisation: "❄️",
  jantes: "🛞",
  carrosserie: "🚗",
  eclairage: "💡",
  injection: "💉",
  outillage: "🧰",
  main_oeuvre: "🔧",
  autres: "📦",
};

export function libelleCategorie(categorie: string): string {
  return LIBELLES_CATEGORIES[categorie] ?? categorie;
}

export function iconeCategorie(categorie: string): string {
  return ICONES_CATEGORIES[categorie] ?? "🔧";
}
