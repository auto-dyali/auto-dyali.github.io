/**
 * Référentiel central des banques et établissements émetteurs de chèques du Maroc.
 *
 * Sources (revue finale du 30/12/2026 — voir docs/cheques/referentiel-banques-maroc-2026-12-30.md) :
 *   - Bank Al-Maghrib (banque centrale) : https://www.bkam.ma/ — page « Agrément »
 *     consultée le 30/12/2026 ; la liste détaillée des établissements agréés n'est
 *     pas accessible au téléchargement depuis cet environnement (limitation documentée).
 *   - Sites officiels des établissements (consultés le 30/12/2026 sauf mention) :
 *     sahambank.com, alakhdarbank.ma, bankassafa.com, creditdumaroc.ma, bmci.ma,
 *     arreda.ma, cdgcapital.ma, afma.ma (contrôle AFMA), bkam.ma.
 *   - Snippets de sites officiels (Bing, 30/12/2026) : attijariwafabank.com,
 *     bankofafrica.ma, cihbank.ma, albaridbank.ma, cfgbank.com, bpnet.gbp.ma.
 *   - Revue précédente du 30/12/2026 (docs/cheques/ocr-et-banques-sources-2026-12-30.md)
 *     pour les sites non reconsultés dans la session finale (CAM, Banque Al-Amal, etc.).
 *
 * Règle d'or : ne JAMAIS supprimer une valeur historique déjà enregistrée en
 * base. Les formulaires affichent toujours la valeur existante en option
 * « valeur existante » même si elle ne correspond plus à une dénomination
 * actuelle (ex. BMCE, SGMB, Chaabi, BTI Bank, AFMA Bank). La normalisation se
 * fait à la saisie et à la recherche, pas par réécriture silencieuse de l'historique.
 *
 * Typage métier (mission CHÈQUES MÉGA PRO §4, finalisation §3) :
 *   - « fenetre_participative » n'est JAMAIS une banque indépendante : l'émission
 *     de chèques relève de la banque mère (Arreda → Crédit du Maroc, Najmah → BMCI,
 *     vérifiés sur sites officiels le 30/12/2026) ;
 *   - « autre_etablissement » (CDG Capital…) n'est pas un établissement émetteur
 *     de chèques au sens bancaire ;
 *   - AUCUNE entrée sélectionnable du référentiel ne porte « a_verifier_externe »
 *     (objectif mission §3 atteint le 30/12/2026) : les établissements dont
 *     l'éligibilité n'a pas pu être démontrée depuis cet environnement sont
 *     ÉCARTÉS de la sélection et tracés dans ETABLISSEMENTS_ECARTE_NON_VERIFIES
 *     (Banque Al-Amal, Bank Al Yousr, Bank Al Karam/ex-BTI, Dar Al Amane),
 *     avec tentatives de vérification datées pour réexamen humain.
 */

export type CategorieBanqueMaroc =
  | "conventionnelle"
  | "participative"
  | "fenetre_participative"
  | "autre_etablissement";

export type StatutVerificationBanque =
  /** Site officiel consulté (page récupérée ou snippet officiel) le 30/12/2026. */
  | "verifie_officiel"
  /** Vérifié lors de la revue précédente du 30/12/2026 (site documenté, non reconsulté). */
  | "verifie_precedent"
  /** Site(s) officiel(s) inaccessible(s) depuis cet environnement : vérification externe requise. */
  | "a_verifier_externe";

export type BanqueMaroc = {
  id: string;
  nom: string;
  /** Mots-clés pour la recherche (anciens noms, abréviations, anciennes appellations). */
  aliases?: string[];
  /** Site officiel de l'établissement (ou régulateur pour « Autre »). */
  siteOfficiel: string;
  categorie: CategorieBanqueMaroc;
  /** Banque mère (fenêtres participatives) — null si non vérifiée. */
  banqueMere?: string | null;
  /** Émetteur de chèques au sens bancaire (oui pour conventionnelles et participatives). */
  emissionCheques: boolean;
  statut: StatutVerificationBanque;
  /** Source de vérification (URL officielle ou revue documentée). */
  source: string;
  /** Date de vérification (ISO). */
  dateVerification: string;
  note?: string;
};

const BAM = "https://www.bkam.ma/";
const DATE_REVUE_FINALE = "2026-12-30";
const DATE_REVUE_PRECEDENTE = "2026-12-30";

export const BANQUES_MAROC: BanqueMaroc[] = [
  // --- Banques conventionnelles (émettrices de chèques) ---------------------
  {
    id: "attijariwafa", nom: "Attijariwafa Bank",
    aliases: ["AWB", "Attijari", "Wafabank", "Attijariwafa"],
    siteOfficiel: "https://www.attijariwafabank.com/",
    categorie: "conventionnelle", emissionCheques: true, statut: "verifie_officiel",
    source: "https://www.attijariwafabank.com/ (snippet officiel, 2026-12-30)", dateVerification: DATE_REVUE_FINALE,
  },
  {
    id: "bcp", nom: "Banque Populaire",
    aliases: ["BCP", "Banque Centrale Populaire", "Chaabi", "BP", "Banque Populaire du Maroc"],
    siteOfficiel: "https://www.banquepopulaire.ma/",
    categorie: "conventionnelle", emissionCheques: true, statut: "verifie_officiel",
    source: "https://bpnet.gbp.ma/ CHAABI NET (snippet officiel, 2026-12-30)", dateVerification: DATE_REVUE_FINALE,
    note: "Groupe Banque Populaire : appellations régionales/« Chaabi » conservées en aliases.",
  },
  {
    id: "boa", nom: "Bank of Africa",
    aliases: ["BOA", "BMCE Bank", "BMCE", "BMCE Bank of Africa", "Maroc BCE"],
    siteOfficiel: "https://www.bankofafrica.ma/",
    categorie: "conventionnelle", emissionCheques: true, statut: "verifie_officiel",
    source: "https://www.bankofafrica.ma/fr (snippet officiel, 2026-12-30)", dateVerification: DATE_REVUE_FINALE,
    note: "Ancienne appellation historique : BMCE (Banque Marocaine du Commerce Extérieur).",
  },
  {
    id: "cih", nom: "CIH Bank",
    aliases: ["CIH", "Crédit Immobilier et Hôtelier"],
    siteOfficiel: "https://www.cihbank.ma/",
    categorie: "conventionnelle", emissionCheques: true, statut: "verifie_officiel",
    source: "https://www.cihbank.ma/ (snippet officiel, 2026-12-30)", dateVerification: DATE_REVUE_FINALE,
  },
  {
    id: "saham", nom: "Saham Bank",
    aliases: ["Saham", "SGMB", "SGMA", "Société Générale", "Société Générale Maroc"],
    siteOfficiel: "https://www.sahambank.com/",
    categorie: "conventionnelle", emissionCheques: true, statut: "verifie_officiel",
    source: "https://www.sahambank.com/ (site consulté le 2026-12-30, © 2026)", dateVerification: DATE_REVUE_FINALE,
    note: "Ancienne SGMB / Société Générale Maroc ; application mobile historique « com.sgma.prod ».",
  },
  {
    id: "cdm", nom: "Crédit du Maroc",
    aliases: ["CDM", "Credit du Maroc"],
    siteOfficiel: "https://www.creditdumaroc.ma/",
    categorie: "conventionnelle", emissionCheques: true, statut: "verifie_officiel",
    source: "https://www.creditdumaroc.ma/ (site consulté le 2026-12-30)", dateVerification: DATE_REVUE_FINALE,
  },
  {
    id: "cam", nom: "Crédit Agricole du Maroc",
    aliases: ["CAM", "Crédit Agricole", "Credit Agricole du Maroc"],
    siteOfficiel: "https://www.creditagricole.ma/",
    categorie: "conventionnelle", emissionCheques: true, statut: "verifie_precedent",
    source: "Revue 2026-12-30 (docs/cheques/ocr-et-banques-sources-2026-12-30.md) — site non reconsulté dans la session finale", dateVerification: DATE_REVUE_PRECEDENTE,
  },
  {
    id: "bmci", nom: "BMCI",
    aliases: ["BNP Paribas", "Banque Marocaine pour le Commerce et l'Industrie", "BMCI Bank"],
    siteOfficiel: "https://www.bmci.ma/",
    categorie: "conventionnelle", emissionCheques: true, statut: "verifie_officiel",
    source: "https://www.bmci.ma/ (site consulté le 2026-12-30)", dateVerification: DATE_REVUE_FINALE,
    note: "Groupe BNP Paribas ; exploitation de la fenêtre participative BMCI Najmah.",
  },
  {
    id: "albarid", nom: "Al Barid Bank",
    aliases: ["ABB", "Barid Bank", "Poste", "Al Barid"],
    siteOfficiel: "https://www.albaridbank.ma/",
    categorie: "conventionnelle", emissionCheques: true, statut: "verifie_officiel",
    source: "https://www.albaridbank.ma/fr (snippet officiel daté du 22/12/2026, 2026-12-30)", dateVerification: DATE_REVUE_FINALE,
  },
  {
    id: "cfg", nom: "CFG Bank",
    aliases: ["CFG", "CFG Banque"],
    siteOfficiel: "https://www.cfgbank.com/",
    categorie: "conventionnelle", emissionCheques: true, statut: "verifie_officiel",
    source: "https://www.cfgbank.com/particuliers/ (snippet officiel, 2026-12-30)", dateVerification: DATE_REVUE_FINALE,
  },
  // Banque Al-Amal : ÉCARTÉE de la sélection le 30/12/2026 (éligibilité non
  // démontrée depuis cet environnement — banquealamal.ma inaccessible,
  // alamal.ma = association homonyme non retenue, zéro résultat officiel Bing)
  // — voir ETABLISSEMENTS_ECARTE_NON_VERIFIES.

  // --- Banques participatives (agréées, émettrices de chèques participatifs) -
  {
    id: "bankassafa", nom: "Bank Assafa",
    aliases: ["Assafa", "Bank Assafa Maroc"],
    siteOfficiel: "https://www.bankassafa.com/",
    categorie: "participative", emissionCheques: true, statut: "verifie_officiel",
    source: "https://www.bankassafa.com/fr (site consulté le 2026-12-30 — « Banque participative 100 % marocaine »)", dateVerification: DATE_REVUE_FINALE,
    note: "Domaine officiel .com (l'entrée antérieure indiquait .ma — corrigée sans toucher à l'historique).",
  },
  {
    id: "alakhdar", nom: "Al Akhdar Bank",
    aliases: ["Al Akhdar", "Al Akhdar Bank Maroc"],
    siteOfficiel: "https://www.alakhdarbank.ma/",
    categorie: "participative", emissionCheques: true, statut: "verifie_officiel",
    source: "https://www.alakhdarbank.ma/ (site consulté le 2026-12-30 — « Banque Participative au Maroc »)", dateVerification: DATE_REVUE_FINALE,
  },
  {
    id: "umnia", nom: "Umnia Bank",
    aliases: ["Umnia", "Umnia Bank Maroc", "الأمنية بنك", "أمنية بنك"],
    siteOfficiel: "https://www.umnia.bank.ma/",
    categorie: "participative", emissionCheques: true, statut: "verifie_officiel",
    source: "https://www.umnia.bank.ma/ (snippets officiels 2026-12-30 — « Première banque participative au Maroc », indicators au 30/06/2026, 53 agences)", dateVerification: DATE_REVUE_FINALE,
    note: "Domaine officiel umnia.bank.ma (l'entrée antérieure indiquait umnia.bank — corrigée). Actionnariat (CIH/QIB) rapporté par source secondaire (wafir.ma) uniquement : NON retenu comme vérifié.",
  },
  // Bank Al Yousr et Bank Al Karam (ex-BTI Bank) : ÉCARTÉS de la sélection le
  // 30/12/2026 (aucune source officielle trouvée, domaines inaccessibles) —
  // voir ETABLISSEMENTS_ECARTE_NON_VERIFIES.

  // --- Fenêtres participatives (NON des banques indépendantes) ---------------
  {
    id: "arreda", nom: "Arreda",
    aliases: ["Arreda Finance", "الرضا"],
    siteOfficiel: "https://www.arreda.ma/",
    categorie: "fenetre_participative", banqueMere: "Crédit du Maroc", emissionCheques: false,
    statut: "verifie_officiel",
    source: "https://www.arreda.ma/ (site consulté le 2026-12-30 — branding CDM, contacts @cdm.ma, « نافذة تشاركية »)", dateVerification: DATE_REVUE_FINALE,
    note: "Fenêtre participative du Crédit du Maroc : les chèques sont émis par la banque mère, pas par la fenêtre.",
  },
  {
    id: "najmah", nom: "Najmah",
    aliases: ["BMCI Najmah", "Najma"],
    siteOfficiel: "https://www.bmci.ma/",
    categorie: "fenetre_participative", banqueMere: "BMCI", emissionCheques: false,
    statut: "verifie_officiel",
    source: "https://www.bmci.ma/ (rubrique officielle « NAJMAH — BMCI Najmah », site consulté le 2026-12-30)", dateVerification: DATE_REVUE_FINALE,
    note: "Fenêtre participative de la BMCI : les chèques sont émis par la BMCI.",
  },
  // Dar Al Amane : ÉCARTÉE de la sélection le 30/12/2026 (fenêtre
  // participative dont ni l'existence officielle ni la banque mère n'ont pu
  // être démontrées depuis cet environnement — instruction mission : ne pas
  // présenter une fenêtre comme banque indépendante, et écarter tout
  // établissement dont l'éligibilité n'est pas démontrée) — voir
  // ETABLISSEMENTS_ECARTE_NON_VERIFIES.

  // --- Autres établissements (non émetteurs de chèques) ---------------------
  {
    id: "cdb", nom: "CDG Capital",
    aliases: ["CDG"],
    siteOfficiel: "https://www.cdgcapital.ma/",
    categorie: "autre_etablissement", emissionCheques: false,
    statut: "verifie_officiel",
    source: "https://www.cdgcapital.ma/ (site consulté le 2026-12-30 — « banque des institutionnels », filiale 100 % CDG)", dateVerification: DATE_REVUE_FINALE,
    note: "Société d'investissement/marchés financiers (CDG Capital Bourse, Gestion, Ajarinvest) — PAS un établissement émetteur de chèques.",
  },
  {
    id: "autre", nom: "Autre (banque étrangère / autre)",
    aliases: [],
    siteOfficiel: BAM,
    categorie: "autre_etablissement", emissionCheques: false,
    statut: "verifie_officiel",
    source: BAM, dateVerification: DATE_REVUE_FINALE,
  },
];

/**
 * Établissements ÉCARTÉS de la sélection chèques le 30/12/2026 parce que
 * leur éligibilité (agrément/activité) n'a PAS pu être démontrée depuis cet
 * environnement, conformément à l'instruction mission (« écarter de la
 * sélection les établissements dont l'éligibilité n'est pas démontrée » ;
 * « ne jamais inventer un agrément ou une source »).
 *
 * Ils ne sont PAS présentés comme banques agréées dans l'application. Les
 * chèques historiques portant leur nom restent affichés via l'option
 * « valeur existante » (compatibilité historique) et cette liste trace les
 * tentatives de vérification pour un réexamen humain ultérieur (réintégration
 * possible après vérification officielle — Bank Al-Maghrib / site officiel).
 */
export type EtablissementEcarte = {
  nom: string;
  idAnterieur?: string;
  categorieAnterieure?: CategorieBanqueMaroc;
  aliases?: string[];
  raison: string;
  tentatives: { url: string; resultat: string; date: string }[];
  decision: string;
  dateDecision: string;
};

export const ETABLISSEMENTS_ECARTE_NON_VERIFIES: EtablissementEcarte[] = [
  {
    nom: "Banque Al-Amal",
    idAnterieur: "bab",
    categorieAnterieure: "conventionnelle",
    aliases: ["Bank Al Amal", "Al Amal", "Alamal"],
    raison: "Éligibilité non démontrée : site officiel inaccessible et aucune source officielle trouvée depuis cet environnement.",
    tentatives: [
      { url: "https://www.banquealamal.ma/", resultat: "inaccessible (échec de connexion)", date: "2026-12-30" },
      { url: "https://www.alamal.ma/", resultat: "site NON concordant : « Association Féminine Alamal » (ONG de Tétouan), pas une banque", date: "2026-12-30" },
      { url: "Bing : «Banque Al Amal» Maroc banque site officiel", resultat: "aucun résultat officiel pertinent", date: "2026-12-30" },
    ],
    decision: "Écartée de la sélection ; historique préservé via « valeur existante » ; réintégration après vérification officielle possible.",
    dateDecision: "2026-12-30",
  },
  {
    nom: "Bank Al Yousr",
    idAnterieur: "alyousr",
    categorieAnterieure: "participative",
    aliases: ["Al Yousr", "Bank Alyousr"],
    raison: "Éligibilité non démontrée : aucun résultat officiel trouvé et tous les domaines présumés inaccessibles.",
    tentatives: [
      { url: "https://www.bank-alyousr.ma/", resultat: "inaccessible (échec de connexion)", date: "2026-12-30" },
      { url: "https://www.alyousr.ma/", resultat: "inaccessible (échec de connexion)", date: "2026-12-30" },
      { url: "https://www.bankalyousr.ma/", resultat: "inaccessible (échec de connexion)", date: "2026-12-30" },
      { url: "Bing : «Bank Al Yousr» Maroc", resultat: "aucun résultat officiel pertinent (banques génériques uniquement)", date: "2026-12-30" },
    ],
    decision: "Écartée de la sélection ; historique préservé via « valeur existante » ; réintégration après vérification officielle possible.",
    dateDecision: "2026-12-30",
  },
  {
    nom: "Bank Al Karam (ex-BTI Bank)",
    idAnterieur: "bankalkaram",
    categorieAnterieure: "participative",
    aliases: ["Al Karam", "BTI Bank", "BTI", "Bank Al Karam Maroc"],
    raison: "Éligibilité non démontrée : aucun résultat officiel trouvé et tous les domaines présumés inaccessibles. La consolidation « Bank Al Karam = ex-BTI Bank » provient de l'énoncé de mission (base de vérification, PAS une source d'agrément) : elle n'est donc pas confirmée officiellement ici.",
    tentatives: [
      { url: "https://www.bankalkaram.ma/", resultat: "inaccessible (échec de connexion)", date: "2026-12-30" },
      { url: "https://www.bankalkaram.com/", resultat: "inaccessible (échec de connexion)", date: "2026-12-30" },
      { url: "https://www.btibank.com/", resultat: "inaccessible (échec de connexion)", date: "2026-12-30" },
      { url: "Bing : «Bank Al Karam» OR «BTI Bank» Maroc", resultat: "aucun résultat officiel pertinent", date: "2026-12-30" },
    ],
    decision: "Écartée de la sélection ; les noms historiques « BTI Bank »/« BTI » restent affichés via « valeur existante » ; réintégration après vérification officielle possible.",
    dateDecision: "2026-12-30",
  },
  {
    nom: "Dar Al Amane",
    idAnterieur: "daralmalk",
    categorieAnterieure: "fenetre_participative",
    aliases: ["Dar Al-Amane", "Dar Amane", "Dar Al Amene"],
    raison: "Fenêtre participative (reclassée selon l'instruction mission) dont ni l'existence officielle ni la banque mère n'ont pu être démontrées depuis cet environnement.",
    tentatives: [
      { url: "https://www.daralaman.ma/", resultat: "inaccessible (échec de connexion)", date: "2026-12-30" },
      { url: "https://www.dar-al-amane.ma/", resultat: "inaccessible (échec de connexion)", date: "2026-12-30" },
      { url: "https://www.daralamane.ma/", resultat: "inaccessible (échec de connexion)", date: "2026-12-30" },
      { url: "Bing : «Dar Al Amane» OR «Dar Amane» banque participative Maroc", resultat: "aucun résultat officiel pertinent", date: "2026-12-30" },
    ],
    decision: "Écartée de la sélection (jamais présentée comme banque indépendante ni comme fenêtre vérifiée) ; historique « Dar Al Amane » préservé via « valeur existante » ; réintégration après vérification officielle possible.",
    dateDecision: "2026-12-30",
  },
];

export const SOURCE_REFERENTIEL_BANQUES = BAM;

export const NOMS_BANQUES_MAROC: string[] = BANQUES_MAROC.map((b) => b.nom);

/** Libellés de catégorie pour les <optgroup> et affichages métier. */
export const LIBELLES_CATEGORIES_BANQUES: Record<CategorieBanqueMaroc, string> = {
  conventionnelle: "Banques conventionnelles",
  participative: "Banques participatives",
  fenetre_participative: "Fenêtres participatives (non banques indépendantes)",
  autre_etablissement: "Autres établissements (non émetteurs de chèques)",
};

export function normaliserNomBanque(value: string | null | undefined): string {
  return (value ?? "").trim();
}

/**
 * Normalisation pour la RECHERCHE : minuscules, sans accents (NFD),
 * espaces normalisés. « Crédit du Maroc » ⇔ « credit du maroc ».
 */
export function normaliserRechercheBanque(value: string | null | undefined): string {
  return (value ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ");
}

/** Toutes les chaînes cherchables d'une banque (nom + aliases + banque mère). */
function chainesRecherche(b: BanqueMaroc): string[] {
  return [b.nom, b.banqueMere ?? "", ...(b.aliases ?? [])].filter(Boolean);
}

export function estBanqueConnue(value: string | null | undefined): boolean {
  const v = normaliserRechercheBanque(value);
  if (!v) return false;
  return BANQUES_MAROC.some((b) =>
    chainesRecherche(b).some((c) => normaliserRechercheBanque(c) === v),
  );
}

/**
 * Recherche par nom, alias ou ancienne appellation, sans distinction de
 * casse ni d'accents, avec tolérance partielle (« pop » → Banque Populaire).
 */
export function rechercherBanques(query: string): BanqueMaroc[] {
  const q = normaliserRechercheBanque(query);
  if (!q) return BANQUES_MAROC;
  return BANQUES_MAROC.filter((b) =>
    chainesRecherche(b).some((c) => normaliserRechercheBanque(c).includes(q)),
  );
}

export function banqueParAlias(value: string | null | undefined): BanqueMaroc | null {
  const v = normaliserRechercheBanque(value);
  if (!v) return null;
  return BANQUES_MAROC.find((b) =>
    chainesRecherche(b).some((c) => normaliserRechercheBanque(c) === v),
  ) ?? null;
}

/**
 * Options d'un <select> banque : référentiel central groupé par catégorie
 * (<optgroup>) + valeur historique éventuelle conservée telle quelle
 * (jamais perdue ni réécrite en silence). Retourne la liste des noms à
 * afficher et un booléen indiquant si la valeur courante est hors référentiel.
 *
 * La détection « valeur historique » reste une comparaison EXACTE au nom du
 * référentiel : une valeur alias (ex. « BMCE ») doit rester affichée telle
 * quelle plutôt que d'être silencieusement remplacée par le nom actuel.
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

export type OptionBanqueSelect = { value: string; label: string };
export type GroupeBanquesSelect = { categorie: CategorieBanqueMaroc; label: string; options: OptionBanqueSelect[] };

function libelleOption(b: BanqueMaroc): string {
  if (b.categorie === "fenetre_participative") {
    return `${b.nom} — fenêtre participative${b.banqueMere ? ` (${b.banqueMere})` : " (banque mère à vérifier)"}`;
  }
  if (b.categorie === "autre_etablissement" && b.id !== "autre") {
    return `${b.nom} — non émetteur de chèques`;
  }
  return b.nom;
}

/**
 * Groupes prêts pour un <select> avec <optgroup> : catégories dans l'ordre
 * métier, fenêtre participative explicitement distinguée de la banque mère,
 * valeur = nom officiel stocké en base (compatibilité historique).
 */
export function banquePourSelect(): GroupeBanquesSelect[] {
  const ordre: CategorieBanqueMaroc[] = ["conventionnelle", "participative", "fenetre_participative", "autre_etablissement"];
  return ordre
    .map((categorie) => ({
      categorie,
      label: LIBELLES_CATEGORIES_BANQUES[categorie],
      options: BANQUES_MAROC
        .filter((b) => b.categorie === categorie)
        .map((b) => ({ value: b.nom, label: libelleOption(b) })),
    }))
    .filter((g) => g.options.length > 0);
}
