/**
 * Référentiel central des banques du Maroc (dénominations usuelles/officielles
 * à vérifier côté sources Bank Al-Maghrib / établissement). Source unique pour
 * POS, module Chèques, paiements fournisseurs, trésorerie et formulaires.
 *
 * Ne pas supprimer les anciennes valeurs déjà enregistrées en base : les
 * formulaires affichent toujours la valeur existante même si elle n'est pas
 * dans la liste (option "legacy" dynamique côté UI).
 */

export type BanqueMaroc = {
  id: string;
  nom: string;
  /** Mots-clés pour la recherche (anciens noms, abréviations). */
  aliases?: string[];
};

export const BANQUES_MAROC: BanqueMaroc[] = [
  { id: "attijariwafa", nom: "Attijariwafa Bank", aliases: ["AWB", "Attijari"] },
  { id: "bcp", nom: "Banque Populaire", aliases: ["BCP", "Banque Centrale Populaire", "Chaabi"] },
  { id: "boa", nom: "Bank of Africa", aliases: ["BOA", "BMCE Bank", "BMCE"] },
  { id: "cih", nom: "CIH Bank", aliases: ["CIH", "Crédit Immobilier et Hôtelier"] },
  { id: "cam", nom: "Crédit Agricole du Maroc", aliases: ["CAM", "Crédit Agricole"] },
  { id: "cdm", nom: "Crédit du Maroc", aliases: ["CDM"] },
  { id: "bmci", nom: "BMCI", aliases: ["BNP Paribas"] },
  { id: "albarid", nom: "Al Barid Bank", aliases: ["ABB", "Poste"] },
  { id: "cfg", nom: "CFG Bank", aliases: ["CFG"] },
  { id: "saham", nom: "Saham Bank", aliases: ["Saham", "SGMB", "Société Générale"] },
  { id: "bankassafa", nom: "Bank Assafa", aliases: ["Assafa"] },
  { id: "umnia", nom: "Umnia Bank", aliases: ["Umnia"] },
  { id: "alyousr", nom: "Bank Al Yousr", aliases: ["Al Yousr"] },
  { id: "alakhdar", nom: "Al Akhdar Bank", aliases: ["Al Akhdar"] },
  { id: "bankalkaram", nom: "Bank Al Karam", aliases: ["Al Karam", "BTI Bank"] },
  { id: "bab", nom: "Banque Al-Amal", aliases: ["Al Amal"] },
  { id: "daralmalk", nom: "Dar Al-Amane", aliases: ["Dar Al Amane"] },
  { id: "bti", nom: "BTI Bank", aliases: ["BTI"] },
  { id: "afma", nom: "AFMA Bank", aliases: ["AFMA"] },
  { id: "cdb", nom: "CDG Capital", aliases: ["CDG"] },
  { id: "autre", nom: "Autre (banque étrangère / autre)", aliases: [] },
];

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
