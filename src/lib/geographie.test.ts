import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { diagnostiquerGeographie } from "./geographie";
import villesParPays from "../../public/data/villes-par-pays.json";

const listes = new Map(
  Object.entries(villesParPays as Record<string, string[]>),
);

/** Vérifie qu'un appel de diagnostic fige le blocage côté appelants. */
function verifieAppelant(chemin: string, fragments: string[]) {
  const source = readFileSync(new URL(chemin, import.meta.url), "utf8");
  for (const fragment of fragments) {
    expect(source).toContain(fragment);
  }
}

describe("diagnostiquerGeographie", () => {
  it("vide quand aucune ville n'est saisie", () => {
    expect(diagnostiquerGeographie("", "", "FR", listes)).toBe("vide");
  });

  it("vide quand le référentiel n'est pas chargé", () => {
    expect(diagnostiquerGeographie("Paris", "", "FR", new Map())).toBe("vide");
  });

  it("ok pour une ville du pays sélectionné", () => {
    expect(diagnostiquerGeographie("Paris", "", "FR", listes)).toBe("ok");
  });

  it("ok pour une ville marocaine de la région sélectionnée", () => {
    expect(
      diagnostiquerGeographie("Casablanca", "Casablanca-Settat", "MA", listes),
    ).toBe("ok");
  });

  it("ok avec le code pays historique « Maroc » (normalisation MA)", () => {
    expect(
      diagnostiquerGeographie("Casablanca", "Casablanca-Settat", "Maroc", listes),
    ).toBe("ok");
  });

  it("recherche insensible à la casse (Casablanca saisi en majuscules)", () => {
    expect(
      diagnostiquerGeographie("cAsAbLaNcA", "Casablanca-Settat", "MA", listes),
    ).toBe("ok");
  });

  it("incohérente quand la ville appartient à un autre pays", () => {
    // Paris existe bien en FR, mais le pays sélectionné est MA.
    expect(diagnostiquerGeographie("Paris", "", "MA", listes)).toBe("incoherent");
  });

  it("incohérente quand la ville appartient à une autre région au Maroc", () => {
    // Casablanca appartient à Casablanca-Settat, pas à Tanger-Tétouan-Al Hoceïma.
    expect(
      diagnostiquerGeographie("Casablanca", "Tanger-Tétouan-Al Hoceïma", "MA", listes),
    ).toBe("incoherent");
  });

  it("hors-reference pour une ville inconnue du référentiel (ancienne adresse conservée)", () => {
    expect(diagnostiquerGeographie("VilleInconnue", "", "FR", listes)).toBe("hors-reference");
  });
});

describe("diagnostiquerGeographie — appelants bloquent sur « incoherent »", () => {
  it("onboarding : appel du diagnostic et blocage", () => {
    verifieAppelant(
      "../app/super-admin/onboarding/page.tsx",
      [
        "diagnostiquerGeographie(",
        'if (diagnosticGeo === "incoherent")',
      ],
    );
  });

  it("abonne-workspace : appel du diagnostic et blocage", () => {
    verifieAppelant(
      "../components/abonne-workspace.tsx",
      [
        "diagnostiquerGeographie(",
        'if (diagnostic === "incoherent")',
      ],
    );
  });
});
