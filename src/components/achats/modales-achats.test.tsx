import { useState } from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ModaleAction, ModaleMotif } from "./modales-achats";

const base = {
  ouvert: true,
  titre: "Titre de test",
  onConfirmer: () => {},
  onFermer: () => {}
};

describe("ModaleAction — modale de confirmation professionnelle (P1-B)", () => {
  it("ne rend rien quand ouvert=false", () => {
    const { container } = render(<ModaleAction {...base} ouvert={false} />);
    expect(container.innerHTML).toBe("");
  });

  it("affiche titre, message (paragraphes séparés par \\n) et boutons", async () => {
    render(<ModaleAction {...base} message={"Ligne 1\nLigne 2"} libelleConfirmer="Annuler la commande" />);
    expect(screen.getByRole("dialog", { name: "Titre de test" })).toBeInTheDocument();
    expect(screen.getByText("Ligne 1")).toBeInTheDocument();
    expect(screen.getByText("Ligne 2")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Annuler la commande" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Annuler" })).toBeInTheDocument();
  });

  it("confirmer appelle onConfirmer ; annuler/×/overlay/Échap appelle onFermer", async () => {
    const user = userEvent.setup();
    const onConfirmer = vi.fn();
    const onFermer = vi.fn();
    render(<ModaleAction {...base} onConfirmer={onConfirmer} onFermer={onFermer} />);
    await user.click(screen.getByRole("button", { name: "Confirmer" }));
    expect(onConfirmer).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: "Annuler" }));
    expect(onFermer).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: "Fermer" }));
    expect(onFermer).toHaveBeenCalledTimes(2);
    await user.keyboard("{Escape}");
    expect(onFermer).toHaveBeenCalledTimes(3);
  });

  it("busy : boutons désactivés, libellé « En cours… », Échap/× inertes", async () => {
    const user = userEvent.setup();
    const onFermer = vi.fn();
    render(<ModaleAction {...base} busy onFermer={onFermer} />);
    const confirmer = screen.getByRole("button", { name: "En cours…" });
    expect(confirmer).toBeDisabled();
    expect(screen.getByRole("button", { name: "Annuler" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Fermer" })).toBeDisabled();
    await user.keyboard("{Escape}");
    expect(onFermer).not.toHaveBeenCalled();
  });

  it("erreur affichée en role=alert", () => {
    render(<ModaleAction {...base} erreur="RPC indisponible." />);
    expect(screen.getByRole("alert")).toHaveTextContent("RPC indisponible.");
  });

  it("danger : bouton de confirmation en style rouge", () => {
    render(<ModaleAction {...base} danger libelleConfirmer="Supprimer" />);
    expect(screen.getByRole("button", { name: "Supprimer" }).className).toContain("C5716B");
  });

  it("confirmerDesactive : bouton désactivé (validation champ)", () => {
    render(<ModaleAction {...base} confirmerDesactive />);
    expect(screen.getByRole("button", { name: "Confirmer" })).toBeDisabled();
  });

  it("children rendus dans la modale", () => {
    render(
      <ModaleAction {...base}>
        <p>Champ additionnel</p>
      </ModaleAction>
    );
    expect(screen.getByText("Champ additionnel")).toBeInTheDocument();
  });
});

describe("ModaleMotif — saisie de motif (P1-B)", () => {
  function HarnessMotif({ onConfirmer }: { onConfirmer: () => void }) {
    const [motif, setMotif] = useState("");
    return (
      <ModaleMotif {...base} motifObligatoire motif={motif} onMotifChange={setMotif} onConfirmer={onConfirmer} />
    );
  }

  it("motif obligatoire : confirmer désactivé tant que vide, actif dès saisie", async () => {
    const user = userEvent.setup();
    const onConfirmer = vi.fn();
    render(<HarnessMotif onConfirmer={onConfirmer} />);
    expect(screen.getByRole("button", { name: "Confirmer" })).toBeDisabled();
    const zone = screen.getByLabelText(/Motif \*/);
    await user.type(zone, "motif saisi");
    expect(screen.getByRole("button", { name: "Confirmer" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Confirmer" }));
    expect(onConfirmer).toHaveBeenCalledTimes(1);
  });

  it("motif facultatif : libellé « (facultatif) », confirmation active même vide", () => {
    render(<ModaleMotif {...base} motif="" onMotifChange={() => {}} />);
    expect(screen.getByLabelText(/Motif \(facultatif\)/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Confirmer" })).toBeEnabled();
  });

  it("onMotifChange appelé à la saisie ; valeur contrôlée", async () => {
    const user = userEvent.setup();
    const onMotifChange = vi.fn();
    render(<ModaleMotif {...base} motif="abc" onMotifChange={onMotifChange} />);
    await user.type(screen.getByLabelText(/Motif/), "d");
    expect(onMotifChange).toHaveBeenCalled();
  });
});
