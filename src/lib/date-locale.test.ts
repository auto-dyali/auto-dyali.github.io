import { describe, expect, it } from "vitest";
import {
  ajouterJoursIso,
  comparerIso,
  construireGrilleMois,
  dateIsoLongueFr,
  dateLocaleIso,
  estIsoValide,
  JOURS_FR_COURTS,
  libelleMoisAnnee,
  MOIS_FR,
} from "./date-locale";

describe("estIsoValide", () => {
  it("accepte les dates réelles", () => {
    expect(estIsoValide("2026-12-31")).toBe(true);
    expect(estIsoValide("2024-02-29")).toBe(true); // année bissextile
    expect(estIsoValide("1900-01-01")).toBe(true);
  });

  it("rejette les dates impossibles ou mal formatées", () => {
    expect(estIsoValide("2026-02-30")).toBe(false);
    expect(estIsoValide("2025-02-29")).toBe(false); // 2025 non bissextile
    expect(estIsoValide("2026-13-01")).toBe(false);
    expect(estIsoValide("2026-00-10")).toBe(false);
    expect(estIsoValide("31/12/2026")).toBe(false);
    expect(estIsoValide("2026-12-31T00:00:00Z")).toBe(false);
    expect(estIsoValide("")).toBe(false);
  });
});

describe("dateLocaleIso", () => {
  it("produit la date locale (et non UTC) au format ISO", () => {
    // Fuseau fixé pour rendre le test indépendant de la machine : UTC+1 en décembre.
    const tzPrecedent = process.env.TZ;
    process.env.TZ = "Europe/Paris";
    try {
      const minuit = new Date(2026, 11, 31, 0, 30, 0); // 00h30 locales le 31/12
      expect(dateLocaleIso(minuit)).toBe("2026-12-31"); // jour civil local
      expect(minuit.toISOString().slice(0, 10)).toBe("2026-12-30"); // l'ancien défaut UTC donnait J-1
      const soir = new Date(2026, 11, 31, 23, 30, 0);
      expect(dateLocaleIso(soir)).toBe("2026-12-31");
    } finally {
      if (tzPrecedent === undefined) delete process.env.TZ;
      else process.env.TZ = tzPrecedent;
    }
  });
});

describe("ajouterJoursIso", () => {
  it("additionne des jours sans dérive UTC ni de franchissement de mois", () => {
    expect(ajouterJoursIso("2026-12-31", 1)).toBe("2027-01-01");
    expect(ajouterJoursIso("2026-01-01", -1)).toBe("2025-12-31");
    expect(ajouterJoursIso("2024-02-28", 1)).toBe("2024-02-29"); // bissextile
    expect(ajouterJoursIso("2026-03-31", 1)).toBe("2026-04-01");
    expect(ajouterJoursIso("2026-12-31", 0)).toBe("2026-12-31");
  });

  it("corrige le bug échéance effective : minuit local + 1 jour ne recule pas", () => {
    // Ancien comportement fautif : new Date(minuit local).toISOString() en UTC+1
    // donnait J-1. L'arithmétique ISO pure est stable quel que soit le fuseau.
    expect(ajouterJoursIso("2026-12-30", 2)).toBe("2027-01-01");
  });

  it("laisse intacte une chaîne invalide", () => {
    expect(ajouterJoursIso("invalide", 3)).toBe("invalide");
  });
});

describe("construireGrilleMois", () => {
  it("produit 42 cellules avec la semaine commençant le lundi", () => {
    const grille = construireGrilleMois(2026, 11); // décembre 2026
    expect(grille).toHaveLength(42);
    // 1er décembre 2026 = mardi → décalage 1 depuis le lundi.
    expect(grille[0].iso).toBe("2026-11-30");
    expect(grille[1].iso).toBe("2026-12-01");
    expect(grille[1].dansMois).toBe(true);
    expect(grille[0].dansMois).toBe(false);
  });

  it("couvre tous les jours du mois, sans doublon ni oubli", () => {
    for (let mois = 0; mois < 12; mois += 1) {
      const grille = construireGrilleMois(2026, mois);
      const joursDuMois = grille.filter((c) => c.dansMois).map((c) => c.iso);
      expect(new Set(joursDuMois).size).toBe(joursDuMois.length);
      expect(joursDuMois.length).toBe(new Date(Date.UTC(2026, mois + 1, 0)).getUTCDate());
    }
  });

  it("gère janvier et décembre sans dérive d'année", () => {
    const janvier = construireGrilleMois(2026, 0);
    expect(janvier[41].iso === "2026-01-31" || janvier[41].dansMois === false).toBe(true);
    const decembre = construireGrilleMois(2025, 11);
    expect(decembre.some((c) => c.iso === "2025-12-31" && c.dansMois)).toBe(true);
  });
});

describe("comparerIso", () => {
  it("compare chronologiquement des dates ISO", () => {
    expect(comparerIso("2026-01-01", "2026-01-02")).toBe(-1);
    expect(comparerIso("2026-01-02", "2026-01-01")).toBe(1);
    expect(comparerIso("2026-01-01", "2026-01-01")).toBe(0);
  });
});

describe("libellés français", () => {
  it("mois français et jours français", () => {
    expect(MOIS_FR).toHaveLength(12);
    expect(JOURS_FR_COURTS).toHaveLength(7);
    expect(JOURS_FR_COURTS[0]).toBe("Lun");
    expect(libelleMoisAnnee(2026, 11)).toBe("décembre 2026");
    expect(dateIsoLongueFr("2026-12-31")).toBe("jeudi 31 décembre 2026");
    expect(dateIsoLongueFr("invalide")).toBe("");
  });
});
