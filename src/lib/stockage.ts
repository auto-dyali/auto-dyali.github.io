/**
 * AUTO DYALI — Stockage par établissement
 *
 * Règles produit (aucune invention, aucun arrondi trompeur) :
 *  - la base stocke `plans.storage_mb` en mégaoctets (colonne historique) ;
 *  - l'interface Super Admin parle exclusivement en Go ;
 *  - la liste standard va de 5 à 30 Go, avec une saisie personnalisée ;
 *  - une valeur absente reste « Non configuré » (jamais 0, jamais un défaut) ;
 *  - les alertes sont informative à 80 % et 95 % : AUCUNE suppression
 *    automatique de document n'est déclenchée par ce module.
 */

export const GO_MIN = 5;
export const GO_MAX = 30;

/** 5, 6, 7 … 30 Go. */
export const OPTIONS_GO: readonly number[] = Array.from(
  { length: GO_MAX - GO_MIN + 1 },
  (_, i) => GO_MIN + i,
);

export const SEUIL_ALERTE_80 = 80;
export const SEUIL_ALERTE_95 = 95;

/** Capacité maximale acceptée en saisie personnalisée (garde-fou de saisie). */
export const GO_SAISIE_MAX = 10_000;

/**
 * Catégories couvertes par le quota. Elles correspondent au registre
 * `establishment_storage_files.category` (migration 0047).
 */
export const CATEGORIES_STOCKAGE = [
  { cle: "photos_vehicules", label: "Photos des véhicules et avant/après réparation" },
  { cle: "documents_clients", label: "Documents des clients" },
  { cle: "devis", label: "Devis et leurs PDF" },
  { cle: "factures", label: "Factures et justificatifs" },
  { cle: "fournisseurs", label: "Fournisseurs, bons de commande et factures fournisseurs" },
  { cle: "cheques", label: "Chèques reçus ou remis, et leurs justificatifs" },
  { cle: "autres", label: "Autres pièces jointes de l'établissement" },
] as const;

export type CategorieStockage = (typeof CATEGORIES_STOCKAGE)[number]["cle"];
export type NiveauAlerteStockage = "non_configure" | "ok" | "alerte_80" | "alerte_95";

const MO_PAR_GO = 1024;
const OCTETS_PAR_MO = 1024 * 1024;

/** Convertit des Mo (base) en Go, sans jamais inventer de valeur. */
export function mbVersGo(mb: number | null | undefined): number | null {
  if (mb === null || mb === undefined || !Number.isFinite(mb)) return null;
  return mb / MO_PAR_GO;
}

/** Convertit une saisie en Go vers la colonne `storage_mb` (entier de Mo). */
export function goVersMo(go: number): number {
  return Math.round(go * MO_PAR_GO);
}

const NOMBRE_FR = new Intl.NumberFormat("fr-FR", {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

/** Formate une valeur en Go : « 10 Go », « 12,5 Go ». `null` → « Non configuré ». */
export function formaterGo(go: number | null | undefined): string {
  if (go === null || go === undefined || !Number.isFinite(go)) return "Non configuré";
  return `${NOMBRE_FR.format(go)} Go`;
}

/** Formate un quota exprimé en Mo vers l'affichage Go. */
export function formaterQuotaMo(mb: number | null | undefined): string {
  return formaterGo(mbVersGo(mb));
}

/** Formate une taille en octets pour l'occupation réelle. */
export function formaterOctets(octets: number | null | undefined): string {
  if (octets === null || octets === undefined || !Number.isFinite(octets) || octets < 0) {
    return "Non disponible";
  }
  if (octets < 1024) return `${octets} o`;
  if (octets < OCTETS_PAR_MO) return `${NOMBRE_FR.format(octets / 1024)} Ko`;
  if (octets < OCTETS_PAR_MO * 1024) return `${NOMBRE_FR.format(octets / OCTETS_PAR_MO)} Mo`;
  return `${NOMBRE_FR.format(octets / (OCTETS_PAR_MO * 1024))} Go`;
}

export type ValidationGo =
  | { ok: true; valeur: number }
  | { ok: false; message: string };

/**
 * Valide une saisie personnalisée en Go : strictement positive, finie,
 * raisonnable, avec au plus deux décimales.
 */
export function validerGo(saisie: string | number | null | undefined): ValidationGo {
  if (saisie === null || saisie === undefined) {
    return { ok: false, message: "Saisissez une capacité en Go." };
  }
  const texte = String(saisie).trim().replace(",", ".");
  if (texte === "") return { ok: false, message: "Saisissez une capacité en Go." };
  if (!/^\d+(\.\d{1,2})?$/.test(texte)) {
    return { ok: false, message: "Capacité invalide : utilisez un nombre positif (deux décimales maximum)." };
  }
  const valeur = Number(texte);
  if (!Number.isFinite(valeur) || valeur <= 0) {
    return { ok: false, message: "La capacité doit être strictement positive." };
  }
  if (valeur > GO_SAISIE_MAX) {
    return { ok: false, message: `La capacité ne peut pas dépasser ${NOMBRE_FR.format(GO_SAISIE_MAX)} Go.` };
  }
  return { ok: true, valeur };
}

export type ModeStockage = "liste" | "personnalise";

export type ChoixStockage = {
  mode: ModeStockage;
  /** Valeur en Go à afficher dans le champ. */
  go: string;
  /** Valeur de liste (5…30) ou null si personnalisée. */
  optionListe: number | null;
};

/**
 * Détermine la présentation d'un quota existant : une valeur exactement
 * dans la liste 5–30 est proposée dans la liste, sinon en « Personnalisé ».
 */
export function choixStockageDepuisMo(mb: number | null | undefined): ChoixStockage {
  const go = mbVersGo(mb);
  if (go !== null && Number.isInteger(go) && go >= GO_MIN && go <= GO_MAX) {
    return { mode: "liste", go: String(go), optionListe: go };
  }
  return {
    mode: "personnalise",
    go: go === null ? "" : String(Number(go.toFixed(2))).replace(".", ","),
    optionListe: null,
  };
}

/** Pourcentage d'occupation, borné à [0, 100] ; null si quota inconnu. */
export function pourcentageStockage(octetsUtilises: number | null | undefined, quotaMo: number | null | undefined): number | null {
  if (octetsUtilises === null || octetsUtilises === undefined || !Number.isFinite(octetsUtilises)) return null;
  if (quotaMo === null || quotaMo === undefined || !Number.isFinite(quotaMo) || quotaMo <= 0) return null;
  const quotaOctets = quotaMo * OCTETS_PAR_MO;
  const pct = (octetsUtilises / quotaOctets) * 100;
  if (!Number.isFinite(pct)) return null;
  return Math.min(100, Math.max(0, Number(pct.toFixed(1))));
}

/** Niveau d'alerte dérivé du pourcentage ; ne supprime jamais rien. */
export function niveauAlerteStockage(pourcentage: number | null | undefined): NiveauAlerteStockage {
  if (pourcentage === null || pourcentage === undefined || !Number.isFinite(pourcentage)) {
    return "non_configure";
  }
  if (pourcentage >= SEUIL_ALERTE_95) return "alerte_95";
  if (pourcentage >= SEUIL_ALERTE_80) return "alerte_80";
  return "ok";
}

export function libelleAlerteStockage(niveau: NiveauAlerteStockage): string {
  switch (niveau) {
    case "alerte_95":
      return "Quota critique (95 % ou plus) : prévenez l'établissement. Aucun document n'est supprimé automatiquement.";
    case "alerte_80":
      return "Quota bientôt atteint (80 % ou plus) : invitez l'établissement à faire le ménage. Aucun document n'est supprimé automatiquement.";
    case "ok":
      return "Occupation dans le quota.";
    default:
      return "Quota non configuré ou occupation non disponible.";
  }
}

export type StatutStockage = {
  quota_go: number | null;
  quota_mb: number | null;
  used_bytes: number;
  used_go: number;
  percent: number | null;
  alert: NiveauAlerteStockage;
  categories: Record<string, number>;
  seuils: { alerte_80: number; alerte_95: number };
  suppression_automatique: false;
};
