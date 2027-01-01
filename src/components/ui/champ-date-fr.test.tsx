import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ChampDateFr, normaliserDateFrVersIso } from "./champ-date-fr";

function rendre(props: Partial<React.ComponentProps<typeof ChampDateFr>> = {}) {
  const onChange = vi.fn();
  render(<ChampDateFr label="Date" value="" onChange={onChange} {...props} />);
  return onChange;
}

describe("normaliserDateFrVersIso", () => {
  it("convertit JJ/MM/AAAA en ISO et rejette les dates impossibles", () => {
    expect(normaliserDateFrVersIso("31/12/2026")).toBe("2026-12-31");
    expect(normaliserDateFrVersIso("1/1/2026")).toBe(null); // format strict
    expect(normaliserDateFrVersIso("30/02/2026")).toBe(null);
    expect(normaliserDateFrVersIso("")).toBe("");
  });
});

describe("ChampDateFr — saisie manuelle", () => {
  it("affiche la valeur en JJ/MM/AAAA et émet de l'ISO à la validation", () => {
    const onChange = rendre({ value: "2026-12-31" });
    const champ = screen.getByLabelText("Date") as HTMLInputElement;
    expect(champ.value).toBe("31/12/2026");
    fireEvent.change(champ, { target: { value: "25/12/2026" } });
    fireEvent.blur(champ);
    expect(onChange).toHaveBeenCalledWith("2026-12-25");
  });

  it("rejette une date invalide avec un message d'erreur", () => {
    rendre();
    const champ = screen.getByLabelText("Date") as HTMLInputElement;
    fireEvent.change(champ, { target: { value: "30/02/2026" } });
    fireEvent.blur(champ);
    expect(screen.getByRole("alert")).toHaveTextContent("Date invalide");
  });

  it("applique min et max à la saisie manuelle", () => {
    const onChange = rendre({ min: "2026-01-01", max: "2026-12-31" });
    const champ = screen.getByLabelText("Date") as HTMLInputElement;
    fireEvent.change(champ, { target: { value: "01/01/2027" } });
    fireEvent.blur(champ);
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("postérieure au maximum");
    fireEvent.change(champ, { target: { value: "15/06/2026" } });
    fireEvent.blur(champ);
    expect(onChange).toHaveBeenLastCalledWith("2026-06-15");
  });
});

describe("CalendrierFr — ouverture, navigation, sélection", () => {
  it("s'ouvre via le bouton, navigue mois/années puis sélectionne une date", () => {
    const onChange = rendre({ value: "2026-12-15" });
    fireEvent.click(screen.getByRole("button", { name: "Ouvrir le calendrier" }));

    // Le calendrier affiche le mois de la valeur courante.
    const dialog = screen.getByRole("dialog", { name: /Calendrier/ });
    expect(dialog).toBeTruthy();
    expect(screen.getByText("décembre 2026")).toBeTruthy();

    // Navigation mois suivant → janvier 2027.
    fireEvent.click(screen.getByRole("button", { name: "Mois suivant" }));
    expect(screen.getByText("janvier 2027")).toBeTruthy();

    // Navigation année précédente → janvier 2026.
    fireEvent.click(screen.getByRole("button", { name: "Année précédente" }));
    expect(screen.getByText("janvier 2026")).toBeTruthy();

    // Sélection du 10 janvier 2026.
    fireEvent.click(screen.getByRole("button", { name: "2026-01-10" }));
    expect(onChange).toHaveBeenCalledWith("2026-01-10");
    // Le calendrier se referme après sélection.
    expect(screen.queryByRole("dialog", { name: /Calendrier/ })).toBeNull();
  });

  it("« Aujourd'hui » sélectionne la date locale du jour", () => {
    const onChange = rendre();
    fireEvent.click(screen.getByRole("button", { name: "Ouvrir le calendrier" }));
    fireEvent.click(screen.getByRole("button", { name: "Aujourd’hui" }));
    const appelee = onChange.mock.calls[0]?.[0] as string;
    expect(appelee).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("Escape ferme le calendrier", () => {
    rendre();
    fireEvent.click(screen.getByRole("button", { name: "Ouvrir le calendrier" }));
    expect(screen.getByRole("dialog", { name: /Calendrier/ })).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: /Calendrier/ })).toBeNull();
  });

  it("min/max désactivent les jours hors bornes dans le calendrier", () => {
    rendre({ value: "2026-06-15", min: "2026-06-10", max: "2026-06-20" });
    fireEvent.click(screen.getByRole("button", { name: "Ouvrir le calendrier" }));
    const jour12 = screen.getByRole("button", { name: "2026-06-12" }) as HTMLButtonElement;
    expect(jour12.disabled).toBe(false);
    const jour05 = screen.getByRole("button", { name: "2026-06-05" }) as HTMLButtonElement;
    expect(jour05.disabled).toBe(true);
    const jour25 = screen.getByRole("button", { name: "2026-06-25" }) as HTMLButtonElement;
    expect(jour25.disabled).toBe(true);
  });

  it("la valeur sélectionnée est mise en évidence", () => {
    rendre({ value: "2026-06-15" });
    fireEvent.click(screen.getByRole("button", { name: "Ouvrir le calendrier" }));
    const selectionnee = screen.getByRole("button", { name: "2026-06-15" });
    expect(selectionnee.getAttribute("aria-selected")).toBe("true");
  });
});
