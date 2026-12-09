/**
 * AUTO DYALI — Stock / Achats (logique pure).
 * Contrôles de réception : une quantité reçue ne peut jamais être négative
 * ni supérieure à la quantité commandée. Une commande n'est « entièrement
 * reçue » que si chaque ligne est entièrement reçue.
 */

export function validerReceptionItem(commande: number, recue: number): string[] {
  const erreurs: string[] = [];
  if (!Number.isFinite(commande) || commande < 0) erreurs.push("Quantité commandée invalide.");
  if (!Number.isFinite(recue) || recue < 0) erreurs.push("Quantité reçue invalide (négative).");
  if (recue > commande) erreurs.push("Quantité reçue supérieure à la quantité commandée.");
  return erreurs;
}

/** Statut dérivé après réception d'une ligne. */
export function statutLigneReception(commande: number, recue: number): "non_recue" | "partielle" | "recue" {
  if (recue <= 0) return "non_recue";
  if (recue >= commande) return "recue";
  return "partielle";
}

/** Une commande est entièrement reçue seulement si chaque ligne l'est. */
export function commandeEntièrementRecue(lignes: { quantity: number; received_quantity: number }[]): boolean {
  return lignes.length > 0 && lignes.every((l) => Number(l.received_quantity) >= Number(l.quantity) && Number(l.quantity) > 0);
}

/* -------------------------------------------------------------------------
 * Disponible à la vente (POS)
 * `products.stock` est la quantité réellement disponible : c'est la valeur
 * contrôlée par la caisse (create_pos_sale_v2) et affichée sur la page Stock.
 * `product_lots` ne sert qu'au coût d'achat. Ne jamais additionner les lots
 * pour afficher un disponible : les ventes ne les décrémentent pas.
 * ---------------------------------------------------------------------- */

/** Quantité de stock normalisée (entier >= 0), quel que soit le type reçu. */
export function stockNormalise(valeur: unknown): number {
  const nombre = Number(valeur);
  if (!Number.isFinite(nombre)) return 0;
  return Math.max(0, Math.round(nombre));
}

export type MouvementAjustement = {
  direction: "in" | "out";
  quantite: number;
};

/**
 * Calcule le mouvement à journaliser lors d'un ajustement manuel
 * (inventaire) entre le stock actuel et le stock physique constaté.
 * Retourne null si la valeur ne change pas.
 */
export function calculerAjustementStock(
  actuel: unknown,
  cible: unknown,
): MouvementAjustement | null {
  const delta = stockNormalise(cible) - stockNormalise(actuel);
  if (delta === 0) return null;
  return { direction: delta > 0 ? "in" : "out", quantite: Math.abs(delta) };
}
