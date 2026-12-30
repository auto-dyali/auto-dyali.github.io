/**
 * Lecture automatique des chèques — interface technique unique.
 *
 * ÉTAT RÉEL (30/12/2026) : AUCUN fournisseur OCR/MICR/CMC7 n'est configuré,
 * licencié ou validé pour les chèques marocains dans ce projet. Aucune
 * reconnaissance n'est simulée : toute tentative renvoie une erreur explicite
 * et l'UI impose la saisie/vérification humaine.
 *
 * Pourquoi : les chèques marocains utilisent principalement la ligne CMC7
 * (caractères magnétiques) et parfois le format MICR E-13B ; les SDK
 * commerciaux (Scanbot, Mitek, 4Cheque/Base Digitale, etc.) nécessitent une
 * licence, un contrat de traitement des données et une validation sur des
 * échantillons réels marocains. Voir docs/cheques/ocr-et-banques-sources-2026-12-30.md.
 */

export type ChampsChequeLus = {
  banque?: string;
  numero?: string;
  serie?: string;
  montant?: number;
  dateEmission?: string;
  echeance?: string;
  titulaire?: string;
  beneficiaire?: string;
  rawLine?: string;
};

export type ResultatLectureCheque = {
  provider: string;
  providerVersion: string;
  champs: ChampsChequeLus;
  confiance: number; // 0..100
  brut: unknown;
  /** Toujours vrai : aucune écriture comptable sans validation humaine. */
  validationHumaineRequise: true;
};

export type FournisseurLectureCheque = {
  id: string;
  label: string;
  technologies: ("micr" | "cmc7" | "ocr" | "barres")[];
  /** Un fournisseur réel n'est retourné que si licence + endpoint configurés. */
  configure: boolean;
  reconnaitre: (file: File) => Promise<ResultatLectureCheque>;
};

export type StatutLectureCheque = {
  disponible: boolean;
  raison: string;
  fournisseursEtudies: { id: string; label: string; statut: "non_configure" | "non_valide_maroc" }[];
};

/** Fournisseurs étudiés — aucun n'est activé sans licence/validation explicite. */
export const FOURNISSEURS_ETUDIES: StatutLectureCheque["fournisseursEtudies"] = [
  { id: "scanbot", label: "Scanbot SDK (Check Scanning / Data Capture)", statut: "non_configure" },
  { id: "mitek", label: "Mitek Mobile Deposit / Check Automation", statut: "non_configure" },
  { id: "4cheque", label: "4Cheque (Base Digitale) — OCR chèques", statut: "non_configure" },
  { id: "ocr-interne", label: "OCR interne / open source (CMC7/MICR)", statut: "non_valide_maroc" },
];

export const MESSAGE_LECTEUR_INDISPONIBLE =
  "Aucun lecteur automatique de chèques marocains (CMC7/MICR/OCR) n'est configuré ou validé. " +
  "Aucune reconnaissance n'est simulée : renseignez et vérifiez manuellement les champs du chèque.";

export function getFournisseurLectureCheque(): FournisseurLectureCheque | null {
  // Volontairement aucun provider par défaut : pas de simulation, pas de fallback silencieux.
  return null;
}

export function statutLectureCheque(): StatutLectureCheque {
  return {
    disponible: false,
    raison: MESSAGE_LECTEUR_INDISPONIBLE,
    fournisseursEtudies: FOURNISSEURS_ETUDIES,
  };
}

export async function reconnaitreCheque(
  _file: File,
  _options?: { fournisseur?: FournisseurLectureCheque },
): Promise<ResultatLectureCheque> {
  const provider = _options?.fournisseur ? getFournisseurLectureCheque() : getFournisseurLectureCheque();
  if (!provider) throw new Error(MESSAGE_LECTEUR_INDISPONIBLE);
  return provider.reconnaitre(_file);
}
