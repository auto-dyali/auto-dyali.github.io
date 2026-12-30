import { describe, it, expect } from "vitest";
import {
  BANQUES_MAROC,
  NOMS_BANQUES_MAROC,
  SOURCE_REFERENTIEL_BANQUES,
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

describe("Référentiel bancaire marocain unique", () => {
  it("expose les principales banques marocaines avec une URL officielle https", () => {
    expect(BANQUES_MAROC.length).toBeGreaterThan(10);
    for (const b of BANQUES_MAROC) {
      expect(b.nom.trim().length).toBeGreaterThan(0);
      expect(b.siteOfficiel).toMatch(/^https:\/\//);
    }
    expect(NOMS_BANQUES_MAROC).toContain("Attijariwafa Bank");
    expect(NOMS_BANQUES_MAROC).toContain("CIH Bank");
    expect(SOURCE_REFERENTIEL_BANQUES).toBe("https://www.bam.ma/");
  });

  it("conserve les valeurs historiques hors référentiel sans réécriture silencieuse", () => {
    const legacy = optionsBanqueAvecHistorique("BMCE");
    expect(legacy.valeurHistorique).toBe("BMCE");
    expect(legacy.noms).toContain("Bank of Africa");
    const known = optionsBanqueAvecHistorique("CIH Bank");
    expect(known.valeurHistorique).toBeNull();
  });

  it("recherche par alias (BMCE -> Bank of Africa, SGMB -> Saham)", () => {
    expect(rechercherBanques("BMCE").some((b) => b.id === "boa")).toBe(true);
    expect(rechercherBanques("SGMB").some((b) => b.id === "saham")).toBe(true);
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
