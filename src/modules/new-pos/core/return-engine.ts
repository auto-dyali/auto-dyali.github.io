/**
 * NEW POS CORE — Moteur de retour / remboursement.
 *
 * Fonctions PURES (aucun accès réseau) : le service `sales.service.ts` et
 * l'interface ne décident plus, elles appliquent ce que le moteur calcule.
 * Conforme au principe « l'UI ne calcule jamais, elle délègue aux moteurs purs ».
 *
 * Corrige :
 *   - F-02 / R-05 (MEGA_POS_05 et MEGA_POS_07) : le motif de retour n'était
 *     jamais persisté (`void motif`) — il est ici normalisé puis journalisé
 *     par le service dans `audit_log` ;
 *   - le sur-stock artificiel du service (`Math.max(1, …)` : une quantité nulle
 *     ou fractionnaire réintégrait une unité fantôme) ;
 *   - le doublon de logique entre `sales.service.ts` et l'interface
 *     « Historique des ventes » (deux implémentations divergentes).
 *
 * Règles :
 *   - symétrie avec la vente : le stock décrémenté par la RPC serveur l'est de
 *     la quantité EXACTE (`sale_items.quantity`), le retour réintègre donc la
 *     même quantité exacte, sans arrondi ni minimum artificiel ;
 *   - une prestation (`product_id` null) ne touche jamais au stock ;
 *   - aucun « faux succès » : un refus est un refus, jamais un retour partiel
 *     annoncé comme réussi.
 */

import { versCentimes } from "./money.ts";

/** Ligne de vente exploitable pour un retour (produit + quantité). */
export type LigneRetour = {
  product_id: string | null | undefined;
  quantity: number | string | null | undefined;
};

/** Statuts de vente qui autorisent un retour / remboursement. */
export const STATUTS_RETOURABLES = ["open", "paid", "partial"] as const;

/** Motif de refus unifié (vente déjà annulée / remboursée). */
export const REFUS_DEJA_REMBOURSE = "Cette vente est déjà annulée/remboursée.";

/** Longueur maximale du motif persisté (colonne `text`, lisibilité). */
export const MOTIF_MAX = 240;

/** Le statut de la vente autorise-t-il un retour ? */
export function estRetourable(statut: string | null | undefined): boolean {
  const s = String(statut ?? "").trim().toLowerCase();
  return (STATUTS_RETOURABLES as readonly string[]).includes(s);
}

/**
 * Motif de retour normalisé : espaces compactés, longueur bornée, valeur
 * par défaut explicite (jamais de motif vide en base).
 */
export function motifNormalise(motif: string | null | undefined, max = MOTIF_MAX): string {
  const t = String(motif ?? "").replace(/\s+/g, " ").trim();
  if (!t) return "Non précisé";
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

/**
 * Quantité à réintégrer en stock : strictement positive, exacte à 2 décimales,
 * 0 pour une valeur invalide ou nulle (jamais d'unité fantôme).
 */
export function quantiteReappro(quantity: number | string | null | undefined): number {
  const n =
    typeof quantity === "number"
      ? quantity
      : Number.parseFloat(String(quantity ?? "").replace(",", "."));
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n * 100) / 100;
}

/** Plan de retour : ce qui doit être fait, calculé une seule fois. */
export type PlanRetour = {
  ok: boolean;
  /** Motif du refus (présent uniquement si `ok` est faux). */
  refus?: string;
  /** Motif normalisé, destiné au journal. */
  motif: string;
  /** Réintégrations de stock à effectuer (produits uniquement). */
  reappro: { product_id: string; quantity: number }[];
  /** Nombre d'articles réintégrés. */
  articles: number;
  /** Nombre de lignes de vente examinées. */
  lignes: number;
  /** Quantité totale réintégrée. */
  quantites: number;
  /** Montant à rembourser, en centimes (0 si rien n'a été encaissé). */
  remboursementCent: number;
};

/**
 * Calcule le plan de retour à partir de la vente, de ses lignes et du motif.
 * Ne modifie rien : l'appelant applique le plan et journalise le motif.
 */
export function planifierRetour(params: {
  statut: string | null | undefined;
  paidTotal: number | string | null | undefined;
  items: LigneRetour[];
  motif: string | null | undefined;
}): PlanRetour {
  const motif = motifNormalise(params.motif);
  const items = Array.isArray(params.items) ? params.items : [];

  if (!estRetourable(params.statut)) {
    return {
      ok: false,
      refus: REFUS_DEJA_REMBOURSE,
      motif,
      reappro: [],
      articles: 0,
      lignes: items.length,
      quantites: 0,
      remboursementCent: 0,
    };
  }

  const reappro: { product_id: string; quantity: number }[] = [];
  let quantites = 0;
  for (const item of items) {
    const productId = item?.product_id ? String(item.product_id) : "";
    if (!productId) continue; // prestation : jamais de stock
    const quantity = quantiteReappro(item?.quantity);
    if (quantity <= 0) continue; // ligne vide : aucune unité fantôme
    reappro.push({ product_id: productId, quantity });
    quantites += quantity;
  }

  return {
    ok: true,
    motif,
    reappro,
    articles: reappro.length,
    lignes: items.length,
    quantites: Math.round(quantites * 100) / 100,
    // On rembourse ce qui a été encaissé, jamais le total théorique.
    remboursementCent: Math.max(0, versCentimes(params.paidTotal ?? 0)),
  };
}

/** Entrée d'audit du retour (motif persisté + preuves chiffrées). */
export function entreeAuditRetour(params: {
  reference: string;
  motif: string;
  articles: number;
  lignes: number;
  quantites: number;
  remboursementCent: number;
}): Record<string, unknown> {
  return {
    source: "new_pos",
    reference: params.reference,
    motif: params.motif,
    articles: params.articles,
    lignes: params.lignes,
    quantites: params.quantites,
    remboursement: Math.round(params.remboursementCent) / 100,
  };
}
