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
 *   - les établissements dont l'éligibilité n'a pas pu être démontrée depuis
 *     cet environnement (Banque Al-Amal, Bank Al Yousr, Bank Al Karam/ex-BTI,
 *     Dar Al Amane) sont RÉINTÉGRÉS le 30/12/2026 sur décision utilisateur
 *     explicite (mission finalisation §1 : ne pas supprimer un établissement
 *     pour une source momentanément inaccessible), dans un GROUPE DISTINCT
 *     « À vérifier — éligibilité chèque non confirmée » (statut
 *     `a_verifier_externe`, `emissionCheques: false`) : présents et
 *     cherchables, mais JAMAIS présentés comme émetteurs agréés. Tentatives de
 *     vérification datées conservées dans TENTATIVES_VERIFICATION_BANQUES.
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
  {
    // Réintégré le 30/12/2026 sur décision utilisateur explicite (mission
    // finalisation §1) — catégorie distincte « à vérifier », JAMAIS présenté
    // comme émetteur agréé (éligibilité non confirmée depuis cet environnement).
    id: "bab", nom: "Banque Al-Amal",
    aliases: ["Bank Al Amal", "Al Amal", "Alamal", "Banque Al Amal"],
    siteOfficiel: "https://www.banquealamal.ma/",
    categorie: "conventionnelle", emissionCheques: false, statut: "a_verifier_externe",
    source: "Tentatives de vérification 2026-12-30 (banquealamal.ma inaccessible ; alamal.ma = association homonyme NON retenue ; zéro résultat officiel Bing) — voir TENTATIVES_VERIFICATION_BANQUES", dateVerification: DATE_REVUE_FINALE,
    note: "Éligibilité chèque NON confirmée — ne pas présenter comme émetteur agréé. Réintégration demandée par l'utilisateur (30/12/2026).",
  },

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
  {
    // Réintégré le 30/12/2026 sur décision utilisateur explicite (mission
    // finalisation §1) — catégorie distincte « à vérifier ».
    id: "alyousr", nom: "Bank Al Yousr",
    aliases: ["Al Yousr", "Bank Alyousr"],
    siteOfficiel: "https://www.bank-alyousr.ma/",
    categorie: "participative", emissionCheques: false, statut: "a_verifier_externe",
    source: "Tentatives de vérification 2026-12-30 (bank-alyousr.ma, alyousr.ma, bankalyousr.ma inaccessibles ; zéro résultat officiel Bing) — voir TENTATIVES_VERIFICATION_BANQUES", dateVerification: DATE_REVUE_FINALE,
    note: "Éligibilité chèque NON confirmée — ne pas présenter comme émetteur agréé. Réintégration demandée par l'utilisateur (30/12/2026).",
  },
  {
    // Réintégré le 30/12/2026 sur décision utilisateur explicite (mission
    // finalisation §1) — catégorie distincte « à vérifier ».
    id: "bankalkaram", nom: "Bank Al Karam",
    aliases: ["Al Karam", "BTI Bank", "BTI", "Bank Al Karam Maroc"],
    siteOfficiel: "https://www.bankalkaram.ma/",
    categorie: "participative", emissionCheques: false, statut: "a_verifier_externe",
    source: "Tentatives de vérification 2026-12-30 (bankalkaram.ma, bankalkaram.com, btibank.com inaccessibles ; zéro résultat officiel Bing) — voir TENTATIVES_VERIFICATION_BANQUES", dateVerification: DATE_REVUE_FINALE,
    note: "Ancienne appellation : BTI Bank (filiation « ex-BTI Bank » rapportée par l'énoncé de mission — NON confirmée officiellement depuis cet environnement). Éligibilité chèque NON confirmée.",
  },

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
  {
    // Réintégré le 30/12/2026 sur décision utilisateur explicite (mission
    // finalisation §1) — FENÊTRE participative (jamais une banque
    // indépendante), catégorie distincte « à vérifier », banque mère NON
    // inventée (null tant que non vérifiée).
    id: "daralmalk", nom: "Dar Al Amane",
    aliases: ["Dar Al-Amane", "Dar Amane", "Dar Al Amene"],
    siteOfficiel: "https://www.daralaman.ma/",
    categorie: "fenetre_participative", banqueMere: null, emissionCheques: false,
    statut: "a_verifier_externe",
    source: "Tentatives de vérification 2026-12-30 (daralaman.ma, dar-al-amane.ma, daralamane.ma inaccessibles ; zéro résultat officiel Bing) — voir TENTATIVES_VERIFICATION_BANQUES", dateVerification: DATE_REVUE_PRECEDENTE,
    note: "Fenêtre participative — banque mère NON vérifiée (jamais inventée). Éligibilité NON confirmée. Réintégration demandée par l'utilisateur (30/12/2026) ; id et nom conservés pour l'historique.",
  },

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
 * Traçabilité des tentatives de vérification des 4 établissements dont
 * l'éligibilité n'a PAS pu être confirmée depuis cet environnement (sites
 * officiels inaccessibles, zéro résultat officiel — dates et URLs ci-dessous).
 *
 * Historique : écartés de la sélection le 30/12/2026 (règle mission « écarter
 * les établissements dont l'éligibilité n'est pas démontrée »), puis
 * **réintégrés le 30/12/2026 sur décision utilisateur explicite** (mission
 * finalisation §1 : « ne les supprime pas du catalogue sous prétexte qu'une
 * source est momentanément inaccessible ») dans la catégorie distincte
 * « À vérifier » : statut `a_verifier_externe`, `emissionCheques: false` —
 * présents dans le référentiel, cherchables (nom/alias/anciennes appellations),
 * mais JAMAIS présentés comme émetteurs agréés.
 *
 * Cette liste conserve pour chacun les tentatives (URL + résultat + date) afin
 * d'un réexamen humain ultérieur : une vérification officielle (Bank Al-Maghrib
 * / site officiel de l'établissement) permettra de passer le statut à
 * `verifie_officiel` et, le cas échéant, l'éligibilité (`emissionCheques: true`)
 * — ou de confirmer l'écartement définitif.
 */
export type TentativeVerificationBanque = {
  nom: string;
  id: string;
  raisonNonVerification: string;
  tentatives: { url: string; resultat: string; date: string }[];
  decision: string;
  dateDecision: string;
};

export const TENTATIVES_VERIFICATION_BANQUES: TentativeVerificationBanque[] = [
  {
    nom: "Banque Al-Amal",
    id: "bab",
    raisonNonVerification: "Éligibilité non démontrée : site officiel inaccessible et aucune source officielle trouvée depuis cet environnement.",
    tentatives: [
      { url: "https://www.banquealamal.ma/", resultat: "inaccessible (échec de connexion) — réessayé le 30/12/2026 (phase finalisation)", date: "2026-12-30" },
      { url: "https://www.alamal.ma/", resultat: "site NON concordant : « Association Féminine Alamal » (ONG de Tétouan), pas une banque", date: "2026-12-30" },
      { url: "Bing : «Banque Al Amal» Maroc banque site officiel", resultat: "aucun résultat officiel pertinent", date: "2026-12-30" },
    ],
    decision: "Écartée puis RÉINTÉGRÉE le 30/12/2026 sur décision utilisateur explicite dans la catégorie « À vérifier » (jamais présentée comme émetteur agréé) ; vérification officielle à réaliser.",
    dateDecision: "2026-12-30",
  },
  {
    nom: "Bank Al Yousr",
    id: "alyousr",
    raisonNonVerification: "Éligibilité non démontrée : aucun résultat officiel trouvé et tous les domaines présumés inaccessibles.",
    tentatives: [
      { url: "https://www.bank-alyousr.ma/", resultat: "inaccessible (échec de connexion)", date: "2026-12-30" },
      { url: "https://www.alyousr.ma/", resultat: "inaccessible (échec de connexion)", date: "2026-12-30" },
      { url: "https://www.bankalyousr.ma/", resultat: "inaccessible (échec de connexion)", date: "2026-12-30" },
      { url: "Bing : «Bank Al Yousr» Maroc", resultat: "aucun résultat officiel pertinent (banques génériques uniquement)", date: "2026-12-30" },
    ],
    decision: "Écartée puis RÉINTÉGRÉE le 30/12/2026 sur décision utilisateur explicite dans la catégorie « À vérifier » (jamais présentée comme émetteur agréé) ; vérification officielle à réaliser.",
    dateDecision: "2026-12-30",
  },
  {
    nom: "Bank Al Karam (ex-BTI Bank)",
    id: "bankalkaram",
    raisonNonVerification: "Éligibilité non démontrée : aucun résultat officiel trouvé et tous les domaines présumés inaccessibles. La filiation « ex-BTI Bank » provient de l'énoncé de mission (base de vérification, PAS une source d'agrément) : non confirmée officiellement ici.",
    tentatives: [
      { url: "https://www.bankalkaram.ma/", resultat: "inaccessible (échec de connexion) — réessayé le 30/12/2026 (phase finalisation)", date: "2026-12-30" },
      { url: "https://www.bankalkaram.com/", resultat: "inaccessible (échec de connexion)", date: "2026-12-30" },
      { url: "https://www.btibank.com/", resultat: "inaccessible (échec de connexion)", date: "2026-12-30" },
      { url: "Bing : «Bank Al Karam» OR «BTI Bank» Maroc", resultat: "aucun résultat officiel pertinent", date: "2026-12-30" },
    ],
    decision: "Écartée puis RÉINTÉGRÉE le 30/12/2026 sur décision utilisateur explicite dans la catégorie « À vérifier » ; alias historiques « BTI Bank »/« BTI » conservés (compatibilité) ; vérification officielle à réaliser.",
    dateDecision: "2026-12-30",
  },
  {
    nom: "Dar Al Amane",
    id: "daralmalk",
    raisonNonVerification: "Fenêtre participative (reclassée selon l'instruction mission) dont ni l'existence officielle ni la banque mère n'ont pu être démontrées depuis cet environnement.",
    tentatives: [
      { url: "https://www.daralaman.ma/", resultat: "inaccessible (échec de connexion) — réessayé le 30/12/2026 (phase finalisation)", date: "2026-12-30" },
      { url: "https://www.dar-al-amane.ma/", resultat: "inaccessible (échec de connexion)", date: "2026-12-30" },
      { url: "https://www.daralamane.ma/", resultat: "inaccessible (échec de connexion)", date: "2026-12-30" },
      { url: "Bing : «Dar Al Amane» OR «Dar Amane» banque participative Maroc", resultat: "aucun résultat officiel pertinent", date: "2026-12-30" },
    ],
    decision: "Écartée puis RÉINTÉGRÉE le 30/12/2026 sur décision utilisateur explicite dans la catégorie « À vérifier » — FENÊTRE participative (jamais une banque indépendante), banque mère NON inventée (null) ; vérification officielle à réaliser.",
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
export type GroupeBanquesSelect = {
  /** Catégorie métier, ou « a_verifier » pour le groupe distinct des non confirmés. */
  categorie: CategorieBanqueMaroc | "a_verifier";
  label: string;
  options: OptionBanqueSelect[];
};

/** Libellé du groupe distinct des établissements à éligibilité non confirmée. */
export const LIBELLE_GROUPE_A_VERIFIER =
  "À vérifier — éligibilité chèque non confirmée (ne pas présenter comme émetteurs agréés)";

function libelleNature(b: BanqueMaroc): string {
  if (b.categorie === "fenetre_participative") {
    return `fenêtre participative${b.banqueMere ? ` (${b.banqueMere})` : " (banque mère à vérifier)"}`;
  }
  if (b.categorie === "participative") return "banque participative";
  if (b.categorie === "conventionnelle") return "banque conventionnelle";
  return "autre établissement";
}

function libelleOption(b: BanqueMaroc): string {
  // Établissements réintégrés « à vérifier » (décision utilisateur 30/12/2026) :
  // nature explicite + avertissement, JAMAIS présentés comme émetteurs agréés.
  if (b.statut === "a_verifier_externe") {
    return `${b.nom} — ${libelleNature(b)} — À VÉRIFIER (éligibilité non confirmée)`;
  }
  if (b.categorie === "fenetre_participative") {
    return `${b.nom} — fenêtre participative${b.banqueMere ? ` (${b.banqueMere})` : " (banque mère à vérifier)"}`;
  }
  if (b.categorie === "autre_etablissement" && b.id !== "autre") {
    return `${b.nom} — non émetteur de chèques`;
  }
  return b.nom;
}

/**
 * Groupes prêts pour un <select> avec <optgroup> : catégories métier dans
 * l'ordre (seulement les établissements À VERIFICATION FAITE), puis un groupe
 * DISTINCT « À vérifier » pour les établissements réintégrés sur décision
 * utilisateur mais dont l'éligibilité n'est pas confirmée (jamais mélangés
 * aux émetteurs agréés). Fenêtre participative explicitement distinguée de la
 * banque mère ; valeur = nom officiel stocké en base (compatibilité historique).
 */
export function banquePourSelect(): GroupeBanquesSelect[] {
  const ordre: CategorieBanqueMaroc[] = ["conventionnelle", "participative", "fenetre_participative", "autre_etablissement"];
  const confirmes = ordre
    .map((categorie) => ({
      categorie,
      label: LIBELLES_CATEGORIES_BANQUES[categorie],
      options: BANQUES_MAROC
        .filter((b) => b.categorie === categorie && b.statut !== "a_verifier_externe")
        .map((b) => ({ value: b.nom, label: libelleOption(b) })),
    }))
    .filter((g) => g.options.length > 0);
  const aVerifier = BANQUES_MAROC
    .filter((b) => b.statut === "a_verifier_externe")
    .map((b) => ({ value: b.nom, label: libelleOption(b) }));
  return aVerifier.length > 0
    ? [...confirmes, { categorie: "a_verifier" as const, label: LIBELLE_GROUPE_A_VERIFIER, options: aVerifier }]
    : confirmes;
}
