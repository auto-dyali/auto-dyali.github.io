import { describe, it, expect } from "vitest";
import {
  BANQUES_MAROC,
  LIBELLE_GROUPE_A_VERIFIER,
  NOMS_BANQUES_MAROC,
  SOURCE_REFERENTIEL_BANQUES,
  TENTATIVES_VERIFICATION_BANQUES,
  banqueParAlias,
  banquePourSelect,
  estBanqueConnue,
  normaliserRechercheBanque,
  optionsBanqueAvecHistorique,
  rechercherBanques,
} from "./banques-maroc";
import {
  CHEQUE_PHOTO_MAX_BYTES,
  assertChequePhotoFile,
  champsPhotoDepuisUpload,
  estDataUrl,
} from "./cheque-photo";
import {
  MESSAGE_LECTEUR_INDISPONIBLE,
  getFournisseurLectureCheque,
  reconnaitreCheque,
  statutLectureCheque,
} from "./cheque-ocr";
import { normaliserDateFrVersIso } from "@/components/ui/champ-date-fr";

describe("Référentiel bancaire marocain unique — exhaustivité et traçabilité", () => {
  it("expose les principales banques marocaines avec une URL officielle https", () => {
    expect(BANQUES_MAROC.length).toBe(21);
    for (const b of BANQUES_MAROC) {
      expect(b.nom.trim().length).toBeGreaterThan(0);
      expect(b.siteOfficiel).toMatch(/^https:\/\//);
      expect(b.categorie).toMatch(/^(conventionnelle|participative|fenetre_participative|autre_etablissement)$/);
      expect(b.statut).toMatch(/^(verifie_officiel|verifie_precedent|a_verifier_externe)$/);
      expect(b.dateVerification).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(b.source.length).toBeGreaterThan(0);
      // Aucun établissement non vérifié présenté comme agréé : le statut
      // « verifie_officiel » exige une source http explicite ; un établissement
      // « a_verifier_externe » n'est JAMAIS un émetteur de chèques confirmé.
      if (b.statut === "verifie_officiel") expect(b.source).toMatch(/^https:\/\//);
      if (b.statut === "a_verifier_externe") expect(b.emissionCheques).toBe(false);
    }
    expect(NOMS_BANQUES_MAROC).toContain("Attijariwafa Bank");
    expect(NOMS_BANQUES_MAROC).toContain("CIH Bank");
    expect(SOURCE_REFERENTIEL_BANQUES).toBe("https://www.bkam.ma/");
  });

  it("identifiants et noms normalisés uniques (pas de doublons)", () => {
    const ids = BANQUES_MAROC.map((b) => b.id);
    expect(new Set(ids).size).toBe(ids.length);
    const nomsNormalises = BANQUES_MAROC.map((b) => normaliserRechercheBanque(b.nom));
    expect(new Set(nomsNormalises).size).toBe(nomsNormalises.length);
    // BTI Bank : alias de Bank Al Karam (réintégré), plus d'entrée dupliquée séparée.
    expect(ids).not.toContain("bti");
    expect(ids).toContain("bankalkaram");
    // AFMA est une société d'assurance (afma.ma consulté le 30/12/2026), pas une banque.
    expect(ids).not.toContain("afma");
    expect(estBanqueConnue("AFMA Bank")).toBe(false);
  });

  it("comptes exacts par catégorie (référentiel complet — 4 réintégrés « à vérifier »)", () => {
    const par = (c: string) => BANQUES_MAROC.filter((b) => b.categorie === c).length;
    expect(par("conventionnelle")).toBe(11);
    expect(par("participative")).toBe(5);
    expect(par("fenetre_participative")).toBe(3);
    expect(par("autre_etablissement")).toBe(2);
    expect(BANQUES_MAROC.length).toBe(21);
    // Émetteurs de chèques CONFIRMÉS : conventionnelles + participatives vérifiées uniquement.
    expect(BANQUES_MAROC.filter((b) => b.emissionCheques).length).toBe(13);
    // Les 4 établissements réintégrés sur décision utilisateur (30/12/2026) :
    // présents, mais éligibilité NON confirmée (jamais présentés comme agréés).
    const aVerifier = BANQUES_MAROC.filter((b) => b.statut === "a_verifier_externe");
    expect(aVerifier.length).toBe(4);
    expect(aVerifier.map((b) => b.id).sort()).toEqual(["alyousr", "bab", "bankalkaram", "daralmalk"]);
    for (const b of aVerifier) expect(b.emissionCheques).toBe(false);
    for (const b of BANQUES_MAROC.filter((x) => x.categorie === "fenetre_participative")) {
      expect(b.emissionCheques).toBe(false);
    }
  });

  it("fenêtres participatives distinguées des banques (Arreda→CDM, Najmah→BMCI vérifiés)", () => {
    const arreda = banqueParAlias("Arreda");
    const najmah = banqueParAlias("Najmah");
    expect(arreda?.categorie).toBe("fenetre_participative");
    expect(arreda?.banqueMere).toBe("Crédit du Maroc");
    expect(najmah?.categorie).toBe("fenetre_participative");
    expect(najmah?.banqueMere).toBe("BMCI");
    const groupes = banquePourSelect();
    const fenetres = groupes.find((g) => g.categorie === "fenetre_participative");
    expect(fenetres?.options.some((o) => o.label.includes("fenêtre participative") && o.label.includes("Crédit du Maroc"))).toBe(true);
    // Dar Al Amane : FENÊTRE participative réintégrée « à vérifier », banque
    // mère NON inventée (null), jamais présentée comme banque indépendante.
    const dar = banqueParAlias("Dar Al Amane");
    expect(dar?.categorie).toBe("fenetre_participative");
    expect(dar?.statut).toBe("a_verifier_externe");
    expect(dar?.emissionCheques).toBe(false);
    expect(dar?.banqueMere ?? null).toBe(null);
    const groupeAVerifier = groupes.find((g) => g.categorie === "a_verifier");
    expect(groupeAVerifier?.options.some((o) => o.label.includes("Dar Al Amane") && o.label.includes("fenêtre participative") && o.label.includes("À VÉRIFIER"))).toBe(true);
  });

  it("recherche par alias et anciennes appellations, sans casse ni accents", () => {
    expect(banqueParAlias("BMCE")?.id).toBe("boa");
    expect(banqueParAlias("Chaabi")?.id).toBe("bcp");
    expect(banqueParAlias("SGMB")?.id).toBe("saham");
    expect(banqueParAlias("SGMA")?.id).toBe("saham");
    expect(banqueParAlias("Wafabank")?.id).toBe("attijariwafa");
    expect(banqueParAlias("BMCI Najmah")?.id).toBe("najmah");
    expect(banqueParAlias("الأمنية بنك")?.id).toBe("umnia");
    // Réintégrés : alias et anciennes appellations résolus (compatibilité historique).
    expect(banqueParAlias("BTI Bank")?.id).toBe("bankalkaram");
    expect(banqueParAlias("BTI")?.id).toBe("bankalkaram");
    expect(banqueParAlias("Bank Al Amal")?.id).toBe("bab");
    expect(banqueParAlias("Al Yousr")?.id).toBe("alyousr");
    // Sans accents ni casse : « credit du maroc » trouve « Crédit du Maroc ».
    expect(rechercherBanques("credit du maroc").some((b) => b.id === "cdm")).toBe(true);
    expect(rechercherBanques("CREDIT DU MAROC").some((b) => b.id === "cdm")).toBe(true);
    expect(rechercherBanques("banque pop").some((b) => b.id === "bcp")).toBe(true);
    expect(rechercherBanques("attijariwafa").some((b) => b.id === "attijariwafa")).toBe(true);
    expect(estBanqueConnue("Crédit du Maroc")).toBe(true);
    expect(estBanqueConnue("credit du maroc")).toBe(true);
    expect(estBanqueConnue("Bank Al Yousr")).toBe(true);
    expect(estBanqueConnue("BTI Bank")).toBe(true);
    expect(estBanqueConnue("Banque Inexistante 123")).toBe(false);
  });

  it("conserve les valeurs historiques hors référentiel sans réécriture silencieuse", () => {
    const legacy = optionsBanqueAvecHistorique("BMCE");
    expect(legacy.valeurHistorique).toBe("BMCE");
    expect(legacy.noms).toContain("Bank of Africa");
    const known = optionsBanqueAvecHistorique("CIH Bank");
    expect(known.valeurHistorique).toBeNull();
    // Alias historiques : conservés tels quels (jamais remplacés en silence).
    expect(optionsBanqueAvecHistorique("BTI Bank").valeurHistorique).toBe("BTI Bank");
    // Entrée retirée du référentiel (AFMA = assurance) : l'historique survit.
    expect(optionsBanqueAvecHistorique("AFMA Bank").valeurHistorique).toBe("AFMA Bank");
    // Noms officiels réintégrés : plus besoin d'option « valeur existante ».
    expect(optionsBanqueAvecHistorique("Bank Al Yousr").valeurHistorique).toBeNull();
    expect(optionsBanqueAvecHistorique("Dar Al Amane").valeurHistorique).toBeNull();
    expect(optionsBanqueAvecHistorique("Banque Al-Amal").valeurHistorique).toBeNull();
    expect(optionsBanqueAvecHistorique("Bank Al Karam").valeurHistorique).toBeNull();
  });

  it("Banque Assafa : domaine officiel .com (corrigé le 30/12/2026)", () => {
    const assafa = banqueParAlias("Bank Assafa");
    expect(assafa?.siteOfficiel).toBe("https://www.bankassafa.com/");
    expect(assafa?.categorie).toBe("participative");
  });

  it("Umnia Bank : domaine officiel umnia.bank.ma, statut vérifié officiellement", () => {
    const umnia = banqueParAlias("Umnia Bank");
    expect(umnia?.siteOfficiel).toBe("https://www.umnia.bank.ma/");
    expect(umnia?.statut).toBe("verifie_officiel");
    expect(umnia?.categorie).toBe("participative");
    expect(umnia?.emissionCheques).toBe(true);
  });

  it("groupe select « À vérifier » distinct : les 4 réintégrés jamais mélangés aux émetteurs confirmés", () => {
    const groupes = banquePourSelect();
    const groupeAVerifier = groupes.find((g) => g.categorie === "a_verifier");
    expect(groupeAVerifier).toBeDefined();
    expect(groupeAVerifier?.label).toBe(LIBELLE_GROUPE_A_VERIFIER);
    expect(groupeAVerifier?.options.length).toBe(4);
    expect(groupeAVerifier?.label).toMatch(/non confirmée/i);
    // Les groupes métier ne contiennent AUCUN établissement à vérifier.
    for (const g of groupes.filter((x) => x.categorie !== "a_verifier")) {
      const noms = g.options.map((o) => o.value);
      for (const id of ["bab", "alyousr", "bankalkaram", "daralmalk"]) {
        const b = BANQUES_MAROC.find((x) => x.id === id);
        expect(noms).not.toContain(b?.nom);
      }
    }
    // Ordre : le groupe « À vérifier » est en dernier.
    expect(groupes[groupes.length - 1]?.categorie).toBe("a_verifier");
  });

  it("établissements réintégrés « à vérifier » : traçabilité complète (tentatives datées, décision utilisateur)", () => {
    expect(TENTATIVES_VERIFICATION_BANQUES.length).toBe(4);
    const ids = TENTATIVES_VERIFICATION_BANQUES.map((e) => e.id);
    expect(ids.sort()).toEqual(["alyousr", "bab", "bankalkaram", "daralmalk"]);
    for (const e of TENTATIVES_VERIFICATION_BANQUES) {
      expect(e.raisonNonVerification.length).toBeGreaterThan(0);
      expect(e.decision).toContain("RÉINTÉGRÉE");
      expect(e.dateDecision).toBe("2026-12-30");
      expect(e.tentatives.length).toBeGreaterThanOrEqual(3);
      for (const t of e.tentatives) {
        expect(t.date).toBe("2026-12-30");
        expect(t.resultat.length).toBeGreaterThan(0);
      }
      // Chaque id tracé existe bien dans le référentiel (réintégration effective).
      expect(BANQUES_MAROC.some((b) => b.id === e.id)).toBe(true);
    }
  });
});

describe("Cheque photo privée — validation sans data URL", () => {
  it("accepte JPG/PNG/WEBP/HEIC sous 8 Mo et refuse le reste", () => {
    expect(() => assertChequePhotoFile({ type: "image/jpeg", size: 1024 } as File)).not.toThrow();
    expect(() => assertChequePhotoFile({ type: "image/heic", size: 1024 } as File)).not.toThrow();
    expect(() => assertChequePhotoFile({ type: "application/pdf", size: 1024 } as File)).toThrow(/Format/);
    expect(() => assertChequePhotoFile({ type: "image/png", size: 0 } as File)).toThrow(/volumineuse/);
    expect(() => assertChequePhotoFile({ type: "image/png", size: CHEQUE_PHOTO_MAX_BYTES + 1 } as File)).toThrow(/volumineuse/);
  });

  it("détecte les data URL et mappe les métadonnées privées", () => {
    expect(estDataUrl("data:image/png;base64,AAAA")).toBe(true);
    expect(estDataUrl("https://exemple.test/scan.png")).toBe(false);
    expect(champsPhotoDepuisUpload(null)).toEqual({
      photo_storage_bucket: null,
      photo_storage_path: null,
      photo_captured_at: null,
    });
    expect(champsPhotoDepuisUpload({
      bucket: "cheque-docs",
      storagePath: "etab-1/cheques/a.jpg",
      signedUrl: "https://signed",
      capturedAt: "2026-12-30T10:00:00.000Z",
    })).toEqual({
      photo_storage_bucket: "cheque-docs",
      photo_storage_path: "etab-1/cheques/a.jpg",
      photo_captured_at: "2026-12-30T10:00:00.000Z",
    });
  });
});

describe("Lecture automatique chèques — aucune simulation", () => {
  it("aucun fournisseur configuré et message explicite", async () => {
    expect(getFournisseurLectureCheque()).toBeNull();
    const statut = statutLectureCheque();
    expect(statut.disponible).toBe(false);
    expect(statut.raison).toBe(MESSAGE_LECTEUR_INDISPONIBLE);
    expect(statut.fournisseursEtudies.map((f) => f.id)).toEqual(["scanbot", "mitek", "4cheque", "ocr-interne"]);
    await expect(reconnaitreCheque({} as File)).rejects.toThrow(/Aucun lecteur automatique/);
  });
});

describe("ChampDateFr — conversion JJ/MM/AAAA vers ISO", () => {
  it("accepte une date postdatée valide et rejette une date impossible", () => {
    expect(normaliserDateFrVersIso("31/12/2027")).toBe("2027-12-31");
    expect(normaliserDateFrVersIso("31/02/2026")).toBeNull();
    expect(normaliserDateFrVersIso("")).toBe("");
  });
});
