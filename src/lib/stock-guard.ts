/**
 * AUTO DYALI — Garde-fou de stock (logique pure, testable).
 *
 * Toute conversion de devis en vente doit vérifier le stock *avant* de créer
 * la vente. Ce module ne dépend ni de React ni de Supabase : il agrège les
 * quantités demandées par produit puis les compare au disponible.
 */

export type LigneStockDemandee = {
  productId: string | null;
  quantite: number;
};

export type ProduitStockDisponible = {
  id: string;
  nom: string;
  /** `products.stock` est un entier, mais on accepte toute valeur numérique. */
  stock: number | null;
};

export type RuptureStock = {
  productId: string;
  nom: string;
  demande: number;
  disponible: number;
};

const EPSILON = 1e-9;

function arrondi2(valeur: number): number {
  return Math.round(valeur * 100) / 100;
}

/** Produits dont la quantité demandée dépasse le stock disponible. */
export function rupturesStock(
  lignes: LigneStockDemandee[],
  produits: ProduitStockDisponible[],
): RuptureStock[] {
  const demandes = new Map<string, number>();
  for (const ligne of lignes) {
    if (!ligne.productId) continue;
    const quantite = Number(ligne.quantite);
    if (!Number.isFinite(quantite) || quantite <= 0) continue;
    demandes.set(ligne.productId, (demandes.get(ligne.productId) ?? 0) + quantite);
  }

  const parId = new Map(produits.map((p) => [p.id, p]));
  const ruptures: RuptureStock[] = [];

  for (const [productId, demande] of demandes) {
    const produit = parId.get(productId);
    if (!produit) {
      ruptures.push({
        productId,
        nom: "Produit introuvable",
        demande: arrondi2(demande),
        disponible: 0,
      });
      continue;
    }
    const disponible = Number(produit.stock ?? 0);
    if (demande > disponible + EPSILON) {
      ruptures.push({
        productId,
        nom: produit.nom || "Produit sans nom",
        demande: arrondi2(demande),
        disponible: arrondi2(Number.isFinite(disponible) ? disponible : 0),
      });
    }
  }

  return ruptures;
}

/** Message utilisateur synthétique et lisible (une ligne par rupture). */
export function messageRuptures(ruptures: RuptureStock[]): string {
  if (ruptures.length === 0) return "";
  return ruptures
    .map((r) => `${r.nom} : demandé ${r.demande}, disponible ${r.disponible}`)
    .join(" · ");
}
