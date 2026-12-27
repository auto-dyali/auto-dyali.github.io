"use client";

import { ReactNode, useEffect } from "react";

/**
 * Modales professionnelles partagées — AUTO DYALI / Fournisseurs & Achats
 * (mission ACHATS PRO V2, P1-B).
 *
 * Remplacent les interactions natives `prompt()` / `confirm()` / `alert()` par
 * des modales homogènes avec la charte du module (classes carte / btn-or /
 * btn-sec / champ) :
 *  - accessibilité : role="dialog", aria-modal, titre, fermeture Échap et ×,
 *    clic sur l'overlay (jamais pendant un traitement) ;
 *  - état de chargement : `busy` → boutons désactivés, libellé « En cours… » ;
 *  - erreurs serveur : `erreur` affichée en role="alert" dans la modale ;
 *  - prévention des doubles clics : `busy` + désactivation ;
 *  - validation de champs : `confirmerDesactive` (ex. motif obligatoire vide).
 */

export type ModaleActionProps = {
  ouvert: boolean;
  titre: string;
  message?: string;
  libelleConfirmer?: string;
  libelleAnnuler?: string;
  danger?: boolean;
  busy?: boolean;
  erreur?: string | null;
  confirmerDesactive?: boolean;
  onConfirmer: () => void;
  onFermer: () => void;
  children?: ReactNode;
};

export function ModaleAction({
  ouvert,
  titre,
  message,
  libelleConfirmer = "Confirmer",
  libelleAnnuler = "Annuler",
  danger = false,
  busy = false,
  erreur = null,
  confirmerDesactive = false,
  onConfirmer,
  onFermer,
  children
}: ModaleActionProps) {
  useEffect(() => {
    if (!ouvert) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy && !e.defaultPrevented) onFermer();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ouvert, busy, onFermer]);

  if (!ouvert) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      role="presentation"
      onClick={() => {
        if (!busy) onFermer();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={titre}
        className="carte apparaitre max-h-[90vh] w-full max-w-lg overflow-y-auto space-y-4 p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <h2 className="titre-or text-base font-extrabold">{titre}</h2>
          <button
            type="button"
            aria-label="Fermer"
            disabled={busy}
            onClick={onFermer}
            className="text-lg leading-none text-[#A7B7A8] hover:text-[#DFE7E2] disabled:opacity-40"
          >
            ×
          </button>
        </div>
        {message && (
          <div className="space-y-2 text-sm text-[#A7B7A8]">
            {message
              .split("\n")
              .filter((l) => l.trim() !== "")
              .map((l, i) => (
                <p key={i}>{l}</p>
              ))}
          </div>
        )}
        {children}
        {erreur && (
          <p role="alert" className="rounded-lg bg-[#C5716B]/15 px-3 py-2 text-xs text-[#C5716B]">
            {erreur}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            className="btn-sec px-4 py-2 text-xs disabled:opacity-40"
            disabled={busy}
            onClick={onFermer}
          >
            {libelleAnnuler}
          </button>
          <button
            type="button"
            className={
              danger
                ? "border border-[#C5716B]/40 bg-[#C5716B]/15 px-4 py-2 text-xs text-[#C5716B] disabled:opacity-40"
                : "btn-or px-4 py-2 text-xs disabled:opacity-40"
            }
            disabled={busy || confirmerDesactive}
            onClick={onConfirmer}
          >
            {busy ? "En cours…" : libelleConfirmer}
          </button>
        </div>
      </div>
    </div>
  );
}

export type ModaleMotifProps = ModaleActionProps & {
  motif?: string;
  onMotifChange: (v: string) => void;
  motifLabel?: string;
  motifPlaceholder?: string;
  motifObligatoire?: boolean;
};

/** Modale de saisie de motif (annulation, archivage, contre-écriture…). */
export function ModaleMotif({
  motif = "",
  onMotifChange,
  motifLabel = "Motif",
  motifPlaceholder = "Saisissez le motif…",
  motifObligatoire = false,
  ...props
}: ModaleMotifProps) {
  return (
    <ModaleAction
      {...props}
      confirmerDesactive={motifObligatoire && motif.trim() === ""}
    >
      <div className="space-y-1">
        <label className="mb-1 block text-xs text-[#A7B7A8]" htmlFor="modale-achats-motif">
          {motifLabel}
          {motifObligatoire ? " *" : " (facultatif)"}
        </label>
        <textarea
          id="modale-achats-motif"
          className="champ min-h-20 w-full py-2 text-sm"
          placeholder={motifPlaceholder}
          rows={3}
          value={motif}
          onChange={(e) => onMotifChange(e.target.value)}
        />
      </div>
    </ModaleAction>
  );
}
