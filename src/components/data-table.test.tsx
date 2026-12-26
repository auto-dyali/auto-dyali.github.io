import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { CartesMobileDataTable, type ColonneDataTable } from "./data-table";

/**
 * Tests du composant réutilisable `CartesMobileDataTable` (vue smartphone des
 * tableaux bruts). Composant purement présentationnel : aucune donnée réelle,
 * fixtures fictives uniquement.
 */

type Ligne = { id: string; nom: string; ville: string; montant: number };

const COLONNES: ColonneDataTable<Ligne>[] = [
  { cle: "nom", libelle: "Nom", cartePrimaire: true },
  { cle: "ville", libelle: "Ville" },
  { cle: "montant", libelle: "Montant", numerique: true },
];

const LIGNES: Ligne[] = [
  { id: "a", nom: "Alpha", ville: "Casablanca", montant: 100 },
  { id: "b", nom: "Beta", ville: "Rabat", montant: 200 },
];

describe("CartesMobileDataTable", () => {
  it("rend une carte par ligne avec champ primaire et champs secondaires", () => {
    render(<CartesMobileDataTable colonnes={COLONNES} lignes={LIGNES} />);
    expect(screen.getByText("Alpha")).toBeTruthy();
    expect(screen.getByText("Beta")).toBeTruthy();
    expect(screen.getByText("Casablanca")).toBeTruthy();
    expect(screen.getByText("Rabat")).toBeTruthy();
    // libellé « Montant » présent une fois par carte (2 lignes)
    expect(screen.getAllByText("Montant").length).toBe(2);
  });

  it("le conteneur est masqué au-delà du smartphone (classe sm:hidden)", () => {
    const { container } = render(<CartesMobileDataTable colonnes={COLONNES} lignes={LIGNES} />);
    const wrap = container.firstChild as HTMLElement;
    expect(wrap.className).toContain("sm:hidden");
  });

  it("affiche des squelettes animés pendant le chargement", () => {
    const { container } = render(<CartesMobileDataTable colonnes={COLONNES} lignes={[]} chargement />);
    expect(container.querySelectorAll(".animate-pulse").length).toBeGreaterThan(0);
  });

  it("affiche l'état vide fourni quand aucune ligne", () => {
    render(<CartesMobileDataTable colonnes={COLONNES} lignes={[]} vide={{ titre: "Aucun résultat" }} />);
    expect(screen.getByText("Aucun résultat")).toBeTruthy();
  });

  it("rend le slot actions pour chaque ligne", () => {
    render(
      <CartesMobileDataTable
        colonnes={COLONNES}
        lignes={LIGNES}
        actions={(l) => <button key={l.id} type="button">Voir {l.nom}</button>}
      />,
    );
    expect(screen.getByText("Voir Alpha")).toBeTruthy();
    expect(screen.getByText("Voir Beta")).toBeTruthy();
  });

  it("respecte dansCarte:false en excluant une colonne de la carte", () => {
    const colonnes: ColonneDataTable<Ligne>[] = [
      { cle: "nom", libelle: "Nom", cartePrimaire: true },
      { cle: "ville", libelle: "Ville", dansCarte: false },
    ];
    render(<CartesMobileDataTable colonnes={colonnes} lignes={LIGNES} />);
    expect(screen.getByText("Alpha")).toBeTruthy();
    expect(screen.queryByText("Casablanca")).toBeNull();
  });
});