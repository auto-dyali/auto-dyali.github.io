import { describe, it, expect } from "vitest";
import {
  BANQUES_MAROC,
  NOMS_BANQUES_MAROC,
  SOURCE_REFERENTIEL_BANQUES,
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
    expect(BANQUES_MAROC.length).toBeGreaterThanOrEqual(21);
    for (const b of BANQUES_MAROC) {
      expect(b.nom.trim().length).toBeGreaterThan(0);
      expect(b.siteOfficiel).toMatch(/^https:\/\//);
      expect(b.categorie).toMatch(/^(conventionnelle|participative|fenetre_participative|autre_etablissement)$/);
      expect(b.statut).toMatch(/^(verifie_officiel|verifie_precedent|a_verifier_externe)$/);
      expect(b.dateVerification).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(b.source.length).toBeGreaterThan(0);
      // Aucun établissement non vérifié présenté comme agréé : le statut
      // « verifie_officiel » exige une source http explicite.
      if (b.statut === "verifie_officiel") expect(b.source).toMatch(/^https:\/\//);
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
    // Consolidation BTI Bank → Bank Al Karam : plus d'entrée dupliquée.
    expect(ids).not.toContain("bti");
    expect(ids).toContain("bankalkaram");
    // AFMA est une société d'assurance (afma.ma consulté le 30/12/2026), pas une banque.
    expect(ids).not.toContain("afma");
    expect(estBanqueConnue("AFMA Bank")).toBe(false);
  });

  it("comptes exacts par catégorie (rapport final)", () => {
    const par = (c: string) => BANQUES_MAROC.filter((b) => b.categorie === c).length;
    expect(par("conventionnelle")).toBe(11);
    expect(par("participative")).toBe(5);
    expect(par("fenetre_participative")).toBe(3);
    expect(par("autre_etablissement")).toBe(2);
    // Émetteurs de chèques : conventionnelles + participatives uniquement.
    expect(BANQUES_MAROC.filter((b) => b.emissionCheques).length).toBe(16);
    for (const b of BANQUES_MAROC.filter((x) => x.categorie === "fenetre_participative")) {
      expect(b.emissionCheques).toBe(false);
    }
  });

  it("fenêtres participatives distinguées des banques (Arreda→CDM, Najmah→BMCI vérifiés)", () => {
    const arreda = banqueParAlias("Arreda");
    const najmah = banqueParAlias("Najmah");
    const dar = banqueParAlias("Dar Al Amane");
    expect(arreda?.categorie).toBe("fenetre_participative");
    expect(arreda?.banqueMere).toBe("Crédit du Maroc");
    expect(najmah?.categorie).toBe("fenetre_participative");
    expect(najmah?.banqueMere).toBe("BMCI");
    expect(dar?.categorie).toBe("fenetre_participative");
    // Banque mère non vérifiée depuis cet environnement : jamais inventée.
    expect(dar?.banqueMere ?? null).toBe(null);
    const groupes = banquePourSelect();
    const fenetres = groupes.find((g) => g.categorie === "fenetre_participative");
    expect(fenetres?.options.some((o) => o.label.includes("fenêtre participative") && o.label.includes("Crédit du Maroc"))).toBe(true);
  });

  it("recherche par alias et anciennes appellations, sans casse ni accents", () => {
    expect(banqueParAlias("BMCE")?.id).toBe("boa");
    expect(banqueParAlias("Chaabi")?.id).toBe("bcp");
    expect(banqueParAlias("SGMB")?.id).toBe("saham");
    expect(banqueParAlias("SGMA")?.id).toBe("saham");
    expect(banqueParAlias("BTI Bank")?.id).toBe("bankalkaram");
    expect(banqueParAlias("BTI")?.id).toBe("bankalkaram");
    expect(banqueParAlias("Wafabank")?.id).toBe("attijariwafa");
    expect(banqueParAlias("BMCI Najmah")?.id).toBe("najmah");
    // Sans accents ni casse : « credit du maroc » trouve « Crédit du Maroc ».
    expect(rechercherBanques("credit du maroc").some((b) => b.id === "cdm")).toBe(true);
    expect(rechercherBanques("CREDIT DU MAROC").some((b) => b.id === "cdm")).toBe(true);
    expect(rechercherBanques("banque pop").some((b) => b.id === "bcp")).toBe(true);
    expect(rechercherBanques("attijariwafa").some((b) => b.id === "attijariwafa")).toBe(true);
    expect(estBanqueConnue("Crédit du Maroc")).toBe(true);
    expect(estBanqueConnue("credit du maroc")).toBe(true);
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
  });

  it("Banque Assafa : domaine officiel .com (corrigé le 30/12/2026)", () => {
    const assafa = banqueParAlias("Bank Assafa");
    expect(assafa?.siteOfficiel).toBe("https://www.bankassafa.com/");
    expect(assafa?.categorie).toBe("participative");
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
