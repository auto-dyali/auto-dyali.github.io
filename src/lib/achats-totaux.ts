/**
 * Règles financières CANONIQUES — AUTO DYALI / Achats Pro (mission V2, P0-B).
 *
 * Convention unique, identique côté client et serveur (SQL) :
 *  - arrondi PAR LIGNE : tout montant est arrondi au centime (demi-en-haut,
 *    convention PostgreSQL `round(numeric,2)`) AVANT sommation ;
 *  - HT ligne   = quantité × PU brut × (1 − remise%/100) ;
 *  - TTC ligne  = quantité × PU brut × (1 − remise%/100) × (1 + TVA%/100) ;
 *  - TVA ligne  = TTC ligne − HT ligne (identité exacte, sans double arrondi) ;
 *  - total en-tête = Σ TTC (conventions `creer_bon_commande` (0079),
 *    `compute_request_total` (0093), `creer_facture_fournisseur` (0095),
 *    `creer_commande_directe` (0079)) ;
 *  - `purchase_order_items.unit_price` = net UNITAIRE arrondi (convention BC) :
 *    pour une ligne stockée, TTC = round2(qté × unit_price_net × (1 + TVA%/100)).
 *
 * Le serveur (RPC) reste la source de vérité ; ces fonctions garantissent
 * l'alignement EXACT au centime des affichages et recalculs client
 * (formulaire BC, édition de lignes BC, factures, retours).
 */

/** Arrondi au centime, demi-en-haut, sûr sur les flottants binaires. */
export function round2(n: number): number {
  if (!Number.isFinite(n)) return 0;
  const scaled = n * 100;
  const r = Math.sign(scaled) * Math.round(Math.abs(scaled) + Number.EPSILON * Math.abs(scaled));
  return r / 100;
}

const num = (v: number | string | undefined | null): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

/** Prix net UNITAIRE arrondi (convention `purchase_order_items.unit_price`). */
export function ligneNetUnitaire(pu: number, remPct: number): number {
  return round2(num(pu) * (1 - num(remPct) / 100));
}

/** HT de LIGNE arrondi (quantité incluse). */
export function ligneHT(qty: number, pu: number, remPct: number): number {
  return round2(num(qty) * num(pu) * (1 - num(remPct) / 100));
}

/** TTC de LIGNE arrondi d'un seul bloc (quantité, remise et TVA incluses). */
export function ligneTTC(qty: number, pu: number, remPct: number, tvaPct: number): number {
  return round2(num(qty) * num(pu) * (1 - num(remPct) / 100) * (1 + num(tvaPct) / 100));
}

/** TVA de LIGNE = TTC − HT (identité exacte au centime). */
export function ligneTVA(qty: number, pu: number, remPct: number, tvaPct: number): number {
  return round2(ligneTTC(qty, pu, remPct, tvaPct) - ligneHT(qty, pu, remPct));
}

export type LigneBrute = {
  quantity?: number | string | null;
  unit_price?: number | string | null;
  discount_pct?: number | string | null;
  tva_pct?: number | string | null;
};

/** Σ HT des lignes — PU BRUT avec remise (formules de création BC/CD/facture). */
export function totalHT(lignes: LigneBrute[]): number {
  return round2(lignes.reduce((s, l) => s + ligneHT(num(l.quantity), num(l.unit_price), num(l.discount_pct)), 0));
}

/** Σ TTC des lignes — PU BRUT avec remise et TVA (total en-tête canonique). */
export function totalTTC(lignes: LigneBrute[]): number {
  return round2(lignes.reduce((s, l) => s + ligneTTC(num(l.quantity), num(l.unit_price), num(l.discount_pct), num(l.tva_pct)), 0));
}

/** Σ TVA des lignes (= totalTTC − totalHT, identité exacte). */
export function totalTVA(lignes: LigneBrute[]): number {
  return round2(totalTTC(lignes) - totalHT(lignes));
}

/**
 * Σ TTC à partir de PRIX NETS stockés (`purchase_order_items.unit_price`)
 * avec le % TVA de ligne — recalcul exact d'un BC édité (la remise est déjà
 * incorporée au net unitaire stocké, convention BC).
 */
export function totalTTCFromPrixNet(lignes: LigneBrute[]): number {
  return round2(lignes.reduce((s, l) => s + round2(num(l.quantity) * num(l.unit_price) * (1 + num(l.tva_pct) / 100)), 0));
}

/** TTC d'une ligne à partir d'un net unitaire stocké + TVA%. */
export function ttcDepuisPrixNet(qty: number, puNet: number, tvaPct: number): number {
  return round2(num(qty) * num(puNet) * (1 + num(tvaPct) / 100));
}
