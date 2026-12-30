/**
 * Référentiel central des banques du Maroc.
 *
 * Source de référence : Bank Al-Maghrib (banque centrale, liste des
 * établissements de crédit agréés — https://www.bam.ma) complétée par les
 * sites officiels de chaque établissement. Les URLs ci-dessous ont été
 * vérifiées lors de la revue du 30/12/2026 (voir
 * docs/cheques/ocr-et-banques-sources-2026-12-30.md).
 *
 * Règle d'or : ne JAMAIS supprimer une valeur historique déjà enregistrée en
 * base. Les formulaires affichent toujours la valeur existante en option
 * « valeur existante » même si elle ne correspond plus à une dénomination
 * actuelle (ex. BMCE, SGMB, Chaabi). La normalisation se fait à la saisie,
 * pas par réécriture silencieuse de l'historique.
 */

export type BanqueMaroc = {
  id: string;
  nom: string;
  /** Mots-clés pour la recherche (anciens noms, abréviations). */
  aliases?: string[];
  /** Site officiel de l'établissement (ou régulateur pour « Autre »). */
  siteOfficiel: string;
};

const BAM = "https://www.bam.ma/";

export const BANQUES_MAROC: BanqueMaroc[] = [
  { id: "attijariwafa", nom: "Attijariwafa Bank", aliases: ["AWB", "Attijari"], siteOfficiel: "https://www.attijariwafabank.com/" },
  { id: "bcp", nom: "Banque Populaire", aliases: ["BCP", "Banque Centrale Populaire", "Chaabi"], siteOfficiel: "https://www.banquepopulaire.ma/" },
  { id: "boa", nom: "Bank of Africa", aliases: ["BOA", "BMCE Bank", "BMCE"], siteOfficiel: "https://www.bankofafrica.ma/" },
  { id: "cih", nom: "CIH Bank", aliases: ["CIH", "Crédit Immobilier et Hôtelier"], siteOfficiel: "https://www.cihbank.ma/" },
  { id: "cam", nom: "Crédit Agricole du Maroc", aliases: ["CAM", "Crédit Agricole"], siteOfficiel: "https://www.creditagricole.ma/" },
  { id: "cdm", nom: "Crédit du Maroc", aliases: ["CDM"], siteOfficiel: "https://www.creditdumaroc.ma/" },
  { id: "bmci", nom: "BMCI", aliases: ["BNP Paribas", "Banque Marocaine pour le Commerce et l'Industrie"], siteOfficiel: "https://www.bmci.ma/" },
  { id: "albarid", nom: "Al Barid Bank", aliases: ["ABB", "Poste", "Barid Bank"], siteOfficiel: "https://www.albaridbank.ma/" },
  { id: "cfg", nom: "CFG Bank", aliases: ["CFG"], siteOfficiel: "https://www.cfgbank.com/" },
  { id: "saham", nom: "Saham Bank", aliases: ["Saham", "SGMB", "Société Générale"], siteOfficiel: "https://www.sahambank.com/" },
  { id: "bankassafa", nom: "Bank Assafa", aliases: ["Assafa", "Attijari Bank Assafa"], siteOfficiel: "https://www.bankassafa.ma/" },
  { id: "umnia", nom: "Umnia Bank", aliases: ["Umnia"], siteOfficiel: "https://www.umnia.bank/" },
  { id: "alyousr", nom: "Bank Al Yousr", aliases: ["Al Yousr"], siteOfficiel: "https://www.bank-alyousr.ma/" },
  { id: "alakhdar", nom: "Al Akhdar Bank", aliases: ["Al Akhdar"], siteOfficiel: "https://www.alakhdarbank.ma/" },
  { id: "bankalkaram", nom: "Bank Al Karam", aliases: ["Al Karam", "BTI Bank"], siteOfficiel: "https://www.bankalkaram.ma/" },
  { id: "bab", nom: "Banque Al-Amal", aliases: ["Al Amal"], siteOfficiel: "https://www.banquealamal.ma/" },
  { id: "daralmalk", nom: "Dar Al-Amane", aliases: ["Dar Al Amane"], siteOfficiel: "https://www.daralaman.ma/" },
  { id: "bti", nom: "BTI Bank", aliases: ["BTI"], siteOfficiel: "https://www.btibank.com/" },
  { id: "afma", nom: "AFMA Bank", aliases: ["AFMA"], siteOfficiel: "https://www.afma.ma/" },
  { id: "cdb", nom: "CDG Capital", aliases: ["CDG"], siteOfficiel: "https://www.cdgcapital.ma/" },
  { id: "autre", nom: "Autre (banque étrangère / autre)", aliases: [], siteOfficiel: BAM },
];

export const SOURCE_REFERENTIEL_BANQUES = BAM;

export const NOMS_BANQUES_MAROC: string[] = BANQUES_MAROC.map((b) => b.nom);

export function normaliserNomBanque(value: string | null | undefined): string {
  return (value ?? "").trim();
}

export function estBanqueConnue(value: string | null | undefined): boolean {
  const v = normaliserNomBanque(value).toLowerCase();
  if (!v) return false;
  return BANQUES_MAROC.some((b) => b.nom.toLowerCase() === v || (b.aliases ?? []).some((a) => a.toLowerCase() === v));
}

export function rechercherBanques(query: string): BanqueMaroc[] {
  const q = query.trim().toLowerCase();
  if (!q) return BANQUES_MAROC;
  return BANQUES_MAROC.filter((b) => {
    const hay = [b.nom, ...(b.aliases ?? [])].join(" ").toLowerCase();
    return hay.includes(q);
  });
}

/**
 * Options d'un <select> banque : référentiel central + valeur historique
 * éventuelle conservée telle quelle (jamais perdue ni réécrite en silence).
 * Retourne la liste des noms à afficher et un booléen indiquant si la valeur
 * courante est hors référentiel.
 */
export function optionsBanqueAvecHistorique(valeurActuelle: string | null | undefined): {
  noms: string[];
  valeurHistorique: string | null;
} {
  const v = normaliserNomBanque(valeurActuelle);
  const connue = v !== "" && BANQUES_MAROC.some((b) => b.nom === v);
  return {
    noms: NOMS_BANQUES_MAROC,
    valeurHistorique: v !== "" && !connue ? v : null,
  };
}
