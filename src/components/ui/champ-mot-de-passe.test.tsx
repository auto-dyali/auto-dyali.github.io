import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ChampMotDePasse } from "./champ-mot-de-passe";

describe("ChampMotDePasse — critères et sécurité (mission Phase 4)", () => {
  it("affiche les cinq critères sous le champ", () => {
    render(<ChampMotDePasse value="" onChange={() => {}} minLongueur={8} />);
    const liste = screen.getByRole("list", { name: /Critères de sécurité/i });
    expect(liste).toBeTruthy();
    expect(liste.textContent).toMatch(/8 caractères minimum/);
    expect(liste.textContent).toMatch(/majuscule/i);
    expect(liste.textContent).toMatch(/minuscule/i);
    expect(liste.textContent).toMatch(/chiffre/i);
    expect(liste.textContent).toMatch(/caractère spécial/i);
  });

  it("valide visuellement les critères satisfaits", () => {
    const { container } = render(
      <ChampMotDePasse value="Azerty1!" onChange={() => {}} minLongueur={8} />,
    );
    const valides = container.querySelectorAll("li.text-\\[\\#7FBF9E\\]");
    expect(valides.length).toBe(5);
    expect(container.textContent).toContain("✓");
  });

  it("affiche/masque le mot de passe (œil) sur les deux champs", () => {
    const onChange = vi.fn();
    const onConfirm = vi.fn();
    render(
      <ChampMotDePasse
        value="Azerty1!"
        onChange={onChange}
        confirmation="Azerty1!"
        onConfirmationChange={onConfirm}
        minLongueur={8}
      />,
    );
    // Type password → aucun champ au rôle « textbox » tant qu'il est masqué.
    expect(screen.queryAllByRole("textbox").length).toBe(0);
    const motDePasse = screen.getByLabelText("Mot de passe") as HTMLInputElement;
    expect(motDePasse.type).toBe("password");
    fireEvent.click(screen.getByRole("button", { name: "Afficher le mot de passe" }));
    expect(motDePasse.type).toBe("text");
    fireEvent.click(screen.getByRole("button", { name: "Masquer le mot de passe" }));
    expect(motDePasse.type).toBe("password");

    const confirmation = screen.getByLabelText("Confirmer le mot de passe") as HTMLInputElement;
    fireEvent.click(screen.getByRole("button", { name: "Afficher la confirmation" }));
    expect(confirmation.type).toBe("text");
  });

  it("alerte en live quand la confirmation diffère", () => {
    render(
      <ChampMotDePasse
        value="Azerty1!"
        onChange={() => {}}
        confirmation="Azerty2!"
        onConfirmationChange={() => {}}
        minLongueur={8}
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Les mots de passe ne correspondent pas.",
    );
  });

  it("pas d'alerte de confirmation quand les deux champs sont vides", () => {
    render(
      <ChampMotDePasse value="" onChange={() => {}} confirmation="" onConfirmationChange={() => {}} />,
    );
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("minimum configurable : le critère de longueur suit minLongueur", () => {
    const { container } = render(
      <ChampMotDePasse value="Azerty1!" onChange={() => {}} minLongueur={12} />,
    );
    expect(container.textContent).toMatch(/12 caractères minimum/);
    // "Azerty1!" (8 caractères) ne valide pas le critère longueur à 12.
    const valides = container.querySelectorAll("li.text-\\[\\#7FBF9E\\]");
    expect(valides.length).toBe(4); // majuscule, minuscule, chiffre, spécial — pas longueur
  });

  it("erreur externe affichée sous les champs", () => {
    render(
      <ChampMotDePasse value="x" onChange={() => {}} erreur="Le mot de passe doit contenir au moins une majuscule." />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("majuscule");
  });
});
