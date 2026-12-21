/**
 * NEW POS CORE — Moteur de règlement des crédits clients (pur).
 *
 * Cœur métier SANS dépendance Supabase : répartition d'un règlement sur des
 * ventes non soldées, validation des allocations. Ce moteur est partagé par la
 * Gestion Clients et le POS via le service
 * `customer-credit-settlement.service.ts`, afin qu'il n'existe QU'UN seul
 * système de règlement (interdiction de deux moteurs indépendants).
 *
 * Règles métier :
 *  - un règlement peut cibler UN, DEUX, PLUSIEURS ou TOUS les véhicules ;
 *  - règlement partiel ou total ;
 *  - jamais de montant nul, négatif ou supérieur au reste dû d'une vente ;
 *  - chaque paiement est rattaché à une vente précise (allocation explicite).
 */

/** Vente recevable au règlement (montants en centimes entiers). */
export type VenteReglable = {
  saleId: string;
  reference: string;
  vehicleId: string | null;
  resteCent: number;
  totalCent: number;
  payeCent: number;
  createdAt?: string;
};

/** Allocation explicite : un montant affecté à UNE vente. */
export type Allocation = {
  saleId: string;
  montantCent: number;
};

/** Résultat de validation d'un jeu d'allocations. */
export type ValidationAllocations = {
  ok: boolean;
  erreurs: string[];
};

/**
 * Répartit un montant de règlement sur des ventes, du plus ANCIEN au plus
 * récent, en respectant le reste dû de chaque vente (règlement « ancien dû
 * d'abord »). Le montant total alloué est plafonné au reste total : un
 * dépassement n'est jamais créé.
 *
 * Retourne une allocation par vente (montant > 0), dans l'ordre de traitement.
 */
export function repartirReglement(
  ventes: VenteReglable[],
  montantCent: number,
): Allocation[] {
  const total = Math.max(0, Math.round(montantCent));
  if (total <= 0) return [];
  const trie = [...ventes].sort((a, b) =>
    (a.createdAt ?? "").localeCompare(b.createdAt ?? ""),
  );
  let reste = total;
  const allocations: Allocation[] = [];
  for (const v of trie) {
    if (reste <= 0) break;
    const capable = Math.max(0, Math.round(v.resteCent));
    const part = Math.min(reste, capable);
    if (part > 0) {
      allocations.push({ saleId: v.saleId, montantCent: part });
      reste -= part;
    }
  }
  return allocations;
}

/**
 * Valide un jeu d'allocations explicites (montants saisis par l'utilisateur).
 * Retourne la liste des erreurs ; `ok` est vrai si la liste est vide.
 */
export function validerAllocations(
  ventes: VenteReglable[],
  allocations: Allocation[],
): ValidationAllocations {
  const erreurs: string[] = [];
  const parId = new Map(ventes.map((v) => [v.saleId, v]));
  const vus = new Set<string>();
  for (const a of allocations) {
    if (!Number.isFinite(a.montantCent) || Math.round(a.montantCent) <= 0) {
      erreurs.push(`Montant invalide (nul ou négatif) pour la vente ${a.saleId}.`);
      continue;
    }
    const v = parId.get(a.saleId);
    if (!v) {
      erreurs.push(`Vente inconnue ou hors périmètre : ${a.saleId}.`);
      continue;
    }
    if (vus.has(a.saleId)) {
      erreurs.push(`Vente en double dans le règlement : ${v.reference}.`);
    }
    vus.add(a.saleId);
    if (Math.round(a.montantCent) > Math.round(v.resteCent) + 0.5) {
      erreurs.push(
        `Montant supérieur au reste dû sur la vente ${v.reference} (reste ${v.resteCent} cent).`,
      );
    }
  }
  return { ok: erreurs.length === 0, erreurs };
}

/** Somme des montants alloués (centimes). */
export function totalAlloue(allocations: Allocation[]): number {
  return allocations.reduce((s, a) => s + Math.max(0, Math.round(a.montantCent)), 0);
}

/**
 * Alloue par défaut le reste dû de chaque vente sélectionnée (règlement total
 * de la sélection). Utile pour « Régler la sélection » / « Régler tous ».
 */
export function allocaterTotal(ventes: VenteReglable[]): Allocation[] {
  return ventes
    .filter((v) => Math.round(v.resteCent) > 0)
    .map((v) => ({ saleId: v.saleId, montantCent: Math.round(v.resteCent) }));
}