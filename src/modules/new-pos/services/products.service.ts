/**
 * NEW POS — Service catalogue (produits + prestations).
 * Une seule source de vérité pour Mini-POS et POS complet.
 * Repli catalogue de test EXPLICITEMENT marqué `source: "test"` —
 * jamais présenté comme donnée réelle.
 */

import type { Prestation, Produit } from "../types";
import { versCentimes } from "../core/money.ts";
import { CATEGORIES_BDD, estCategorieBdd, libelleCategorie } from "../core/categories.ts";
import { catalogueTest } from "../../../lib/catalogue-test.ts";
import { supabase } from "../../../lib/supabase-browser.ts";

/** La liste canonique reste exportée depuis products.service.ts pour compatibilité. */
export { CATEGORIES_BDD };

export type ResultatCatalogue = {
  produits: Produit[];
  prestations: Prestation[];
  mode: "bdd" | "test";
  erreur?: string | null;
  /** Familles dérivées des catégories réelles. */
  familles: { cle: string; libelle: string }[];
};

/** Libellés legacy (hors contrainte 0021) : jamais utilisés pour créer une catégorie. */
const LIBELLES_LEGACY: Record<string, string> = {
  vidange: "Vidange",
  entretien: "Vidange et entretien",
  pompes: "Pompes et alimentation",
  diagnostic: "Diagnostic électronique",
  mecanique: "Mécanique générale",
  distribution: "Distribution",
  peinture: "Peinture",
  piece_occasion: "Pièces occasion",
  prestations: "Prestations et forfaits",
  equilibrage: "Jantes et équilibrage",
  transmission: "Embrayage et transmission",
};

function libelleFamille(cle: string): string {
  const connu = LIBELLES_LEGACY[cle] ?? libelleCategorie(cle);
  return connu && connu !== cle ? connu : cle.charAt(0).toUpperCase() + cle.slice(1);
}

/** Sous-catégorie extensible d'un produit (logique pure, sans changement de schéma). */
export function sousCategorie(p: { categorie: string; nom: string }): string {
  const cat = (p.categorie ?? "").toLowerCase();
  const nom = (p.nom ?? "").toLowerCase();
  if (cat.includes("filtre")) {
    if (nom.includes("huile")) return "Filtre à huile";
    if (nom.includes("air")) return "Filtre à air";
    if (nom.includes("carburant") || nom.includes("fioul")) return "Filtre à carburant";
    if (nom.includes("habitacle")) return "Filtre habitacle";
    return "Filtres";
  }
  if (cat.includes("lubrifiant")) {
    if (nom.includes("5w") || nom.includes("10w") || nom.includes("15w") || nom.includes("0w")) return "Huiles moteur";
    return "Lubrifiants";
  }
  if (cat.includes("pneu")) return "Pneus";
  if (cat.includes("jante")) return "Jantes et équilibrage";
  if (cat.includes("frein")) return "Freinage";
  if (cat.includes("batterie")) return "Batteries";
  if (cat.includes("injection")) return "Injection et injecteurs";
  if (cat.includes("climatisation")) return "Climatisation";
  if (cat.includes("refroidissement")) return "Refroidissement";
  if (cat.includes("main_oeuvre") || cat.includes("service")) return "Main-d'œuvre";
  return libelleFamille(cat);
}

/** Règles métier produit : pas de doublon SKU/code-barres dans la liste. */
export function doublonsProduits(produits: { reference?: string | null; codeBarres?: string | null }[]): string[] {
  const refs = new Set<string>();
  const codes = new Set<string>();
  const doublons: string[] = [];
  for (const p of produits) {
    const r = (p.reference ?? "").trim().toUpperCase();
    if (r) {
      if (refs.has(r)) doublons.push(`reference dupliquée : ${r}`);
      refs.add(r);
    }
    const c = (p.codeBarres ?? "").trim();
    if (c) {
      if (codes.has(c)) doublons.push(`code-barres dupliqué : ${c}`);
      codes.add(c);
    }
  }
  return doublons;
}

/** Établissement courant (filtrage explicite en plus du RLS ; jamais d'écriture). */
export async function establishmentIdCourant(): Promise<string | null> {
  if (!supabase) return null;
  try {
    const { data } = await supabase.rpc("get_my_profile");
    return ((data as Array<{ establishment_id?: string }> | null)?.[0]?.establishment_id) ?? null;
  } catch {
    return null; // RLS reste le garde-fou ; le catalogue reste lisible.
  }
}

export async function chargerCatalogue(): Promise<ResultatCatalogue> {
  if (!supabase) {
    return catalogueTestResultat("Supabase non configuré — catalogue de démonstration uniquement.");
  }
  const etablissementId = await establishmentIdCourant();
  // 1) Produits — colonnes 0021 d'abord, repli colonnes de base.
  type ProduitRow = {
    id: string; sku: string; barcode: string | null; name: string; category: string;
    brand?: string | null; manufacturer_ref?: string | null; oem_ref?: string | null;
    image_url?: string | null; sale_price: number; stock: number; tax_rate: number; unit?: string;
  };
  let query = supabase
    .from("products")
    .select("id, sku, barcode, name, category, brand, manufacturer_ref, oem_ref, image_url, sale_price, stock, tax_rate, unit")
    .eq("is_active", true);
  if (etablissementId) query = query.eq("establishment_id", etablissementId);
  let req: { data: ProduitRow[] | null; error: { message: string } | null } = await query.order("name");
  if (req.error && /does not exist|column/i.test(req.error.message)) {
    let repli = supabase
      .from("products")
      .select("id, sku, barcode, name, category, sale_price, stock, tax_rate")
      .eq("is_active", true);
    if (etablissementId) repli = repli.eq("establishment_id", etablissementId);
    req = (await repli.order("name")) as { data: ProduitRow[] | null; error: { message: string } | null };
  }
  if (req.error) {
    return catalogueTestResultat(`Chargement produits impossible : ${req.error.message}`);
  }
  // 2) Prestations (seconde source de vente : jamais touchée au stock).
  let queryServices = supabase
    .from("services")
    .select("id, name, price")
    .eq("is_active", true);
  if (etablissementId) queryServices = queryServices.eq("establishment_id", etablissementId);
  const reqServices = await queryServices.order("name");

  const produits: Produit[] = (req.data ?? []).map((p: Record<string, unknown>) => {
    const categorie = String(p.category ?? "autres").toLowerCase();
    return {
      id: String(p.id),
      nom: String(p.name ?? ""),
      marque: (p.brand as string | null) ?? null,
      modele: (p.manufacturer_ref as string | null) ?? null,
      reference: String(p.sku ?? "") || (p.manufacturer_ref as string | null),
      referenceOem: (p.oem_ref as string | null) ?? null,
      codeBarres: (p.barcode as string | null) ?? null,
      categorie,
      familles: [categorie],
      prixUnitaireCent: versCentimes(Number(p.sale_price ?? 0)),
      tauxTva: Number(p.tax_rate ?? 20),
      stock: Number(p.stock ?? 0),
      unite: (p.unit as string) ?? undefined,
      image: (p.image_url as string | null) ?? null,
      source: "bdd",
    };
  });

  const prestations: Prestation[] = (reqServices.data ?? []).map((s: Record<string, unknown>) => ({
    id: String(s.id),
    nom: String(s.name ?? ""),
    prixUnitaireCent: versCentimes(Number(s.price ?? 0)),
    tauxTva: 20,
    source: "bdd",
  }));

  const familles = [...new Set(produits.map((p) => p.categorie))]
    .sort()
    .map((cle) => ({ cle, libelle: libelleFamille(cle) }));

  return { produits, prestations, mode: "bdd", familles, erreur: null };
}

function catalogueTestResultat(erreur: string): ResultatCatalogue {
  const produits: Produit[] = catalogueTest.map((p, i) => {
    const cle = p.categorie === "Filtre" ? "filtre" : p.categorie === "Lubrifiant" ? "lubrifiant"
      : p.categorie === "Pneumatique" ? "pneumatique" : p.categorie === "Pièce" ? "piece"
        : p.categorie === "Accessoire" ? "accessoire" : "autres";
    return {
      id: `test-${i}`,
      nom: p.nom,
      marque: p.marque,
      reference: p.sku,
      codeBarres: p.barcode ?? null,
      categorie: cle,
      familles: [cle],
      prixUnitaireCent: versCentimes(p.prix),
      tauxTva: 20,
      stock: p.stock,
      source: "test",
    };
  });
  return {
    produits,
    prestations: [],
    mode: "test",
    familles: [...new Set(produits.map((p) => p.categorie))].sort().map((cle) => ({ cle, libelle: libelleFamille(cle) })),
    erreur,
  };
}

/** Recherche instantanée : nom, réf, OEM, marque, dimensions pneu, code-barres. */
export function rechercherProduits(produits: Produit[], q: string): Produit[] {
  const termes = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (termes.length === 0) return produits;
  return produits.filter((p) => {
    const cible = `${p.nom} ${p.marque ?? ""} ${p.reference ?? ""} ${p.referenceOem ?? ""} ${p.codeBarres ?? ""} ${p.categorie}`.toLowerCase();
    return termes.every((t) => cible.includes(t));
  });
}

export type NouveauProduit = {
  /** Type POS choisi (label affiché) — sert uniquement au message. */
  typeLabel?: string;
  /** Catégorie réelle stockée dans `products.category`. */
  category: string;
  sku: string;
  name: string;
  brand?: string;
  /** Modèle / variante : stocké dans manufacturer_ref (colonne réelle). */
  model?: string;
  barcode?: string;
  manufacturerRef?: string;
  oemRef?: string;
  imageUrl?: string;
  /** Persistés uniquement si les colonnes existent (migration préparée). */
  location?: string;
  description?: string;
  salePrice: number | string;
  purchasePrice?: number | string;
  stock?: number | string;
  minStock?: number | string;
  taxRate?: number | string;
  unit?: string;
};

export type ResultatCreationProduit = {
  produitId: string | null;
  erreur: string | null;
  /** Le produit existait déjà (même SKU) : aucun doublon créé. */
  dejaExistant?: boolean;
  /** Champs non persistés faute de colonnes dans le schéma courant. */
  avertissement?: string | null;
};

function entierPositif(valeur: unknown): number {
  const n = Number(valeur);
  return Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0;
}

/** Détecte les colonnes optionnelles de présentation sans écrire ni migrer. */
async function colonnesPresentation(): Promise<{ location: boolean; description: boolean }> {
  const [loc, desc] = await Promise.all([
    supabase!.from("products").select("location").limit(1),
    supabase!.from("products").select("description").limit(1),
  ]);
  return { location: !loc.error, description: !desc.error };
}

/**
 * Crée un produit réel dans le catalogue partagé (produits + stock initial +
 * lot d'achat). Aucune valeur inventée, aucun doublon : le SKU est unique par
 * établissement et on vérifie explicitement avant l'insertion.
 */
export async function creerProduitCatalogue(nouveau: NouveauProduit): Promise<ResultatCreationProduit> {
  if (!supabase) return { produitId: null, erreur: "Supabase non configuré." };
  const sku = nouveau.sku.trim();
  const name = nouveau.name.trim();
  if (!sku) return { produitId: null, erreur: "La référence / SKU est obligatoire." };
  if (!name) return { produitId: null, erreur: "La désignation du produit est obligatoire." };
  if (!estCategorieBdd(nouveau.category)) {
    return { produitId: null, erreur: `Catégorie inconnue : ${nouveau.category}.` };
  }
  const prixVente = Number(nouveau.salePrice);
  if (!Number.isFinite(prixVente) || prixVente < 0) {
    return { produitId: null, erreur: "Prix de vente invalide." };
  }

  const { data: profil, error: erreurProfil } = await supabase.rpc("get_my_profile");
  const establishmentId = profil?.[0]?.establishment_id as string | undefined;
  if (erreurProfil || !establishmentId) {
    return { produitId: null, erreur: "Impossible de retrouver l'établissement du Manager." };
  }

  const { data: existant } = await supabase
    .from("products")
    .select("id")
    .eq("establishment_id", establishmentId)
    .eq("sku", sku)
    .maybeSingle();
  if (existant?.id) {
    return { produitId: null, erreur: `La référence ${sku} existe déjà dans le catalogue.`, dejaExistant: true };
  }

  const stock = entierPositif(nouveau.stock);
  const prixAchat = Number(nouveau.purchasePrice);
  const presentation = await colonnesPresentation();
  const nonPersistes: string[] = [];
  const insertion: Record<string, unknown> = {
    establishment_id: establishmentId,
    sku,
    name,
    brand: nouveau.brand?.trim() || null,
    barcode: nouveau.barcode?.trim() || null,
    manufacturer_ref: (nouveau.model ?? nouveau.manufacturerRef)?.trim() || null,
    oem_ref: nouveau.oemRef?.trim() || null,
    image_url: nouveau.imageUrl?.trim() || null,
    category: nouveau.category,
    sale_price: prixVente,
    purchase_price: Number.isFinite(prixAchat) && prixAchat >= 0 ? prixAchat : prixVente,
    tax_rate: Number.isFinite(Number(nouveau.taxRate)) ? Number(nouveau.taxRate) : 20,
    unit: nouveau.unit?.trim() || "unité",
    min_stock: entierPositif(nouveau.minStock ?? 2),
    stock,
  };
  if (presentation.location) insertion.location = nouveau.location?.trim() || null;
  else if (nouveau.location?.trim()) nonPersistes.push("emplacement");
  if (presentation.description) insertion.description = nouveau.description?.trim() || null;
  else if (nouveau.description?.trim()) nonPersistes.push("description");
  const avertissement = nonPersistes.length > 0
    ? `${nonPersistes.join(" et ")} non enregistré(s) : colonne(s) absente(s) du schéma actuel (migration 20261213190000 préparée, non appliquée).`
    : null;
  const { data: produit, error } = await supabase
    .from("products")
    .insert(insertion)
    .select("id")
    .single();
  if (error || !produit) {
    return {
      produitId: null,
      erreur: error?.message ?? "Le produit n'a pas pu être créé.",
      dejaExistant: /duplicate|unique/i.test(error?.message ?? ""),
    };
  }

  const produitId = String(produit.id);
  if (stock > 0) {
    const { error: erreurMouvement } = await supabase.from("stock_movements").insert({
      establishment_id: establishmentId,
      product_id: produitId,
      direction: "in",
      quantity: stock,
      reference: "STOCK INITIAL",
    });
    const { error: erreurLot } = await supabase.from("product_lots").insert({
      establishment_id: establishmentId,
      product_id: produitId,
      quantity: stock,
      unit_cost: Number.isFinite(prixAchat) && prixAchat >= 0 ? prixAchat : prixVente,
    });
    if (erreurMouvement || erreurLot) {
      return {
        produitId,
        erreur:
          erreurMouvement?.message ??
          erreurLot?.message ??
          "Produit créé, mais le journal de stock n'a pas pu être enregistré.",
      };
    }
  }

  return { produitId, erreur: null, avertissement };
}
