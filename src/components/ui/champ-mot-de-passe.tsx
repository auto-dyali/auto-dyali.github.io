"use client";

/**
 * AUTO DYALI — Champ mot de passe sécurisé (composant MUTUALISÉ, Phase 4).
 *
 * - affichage / masquage du mot de passe (œil) sur les deux champs ;
 * - critères de sécurité affichés sous le champ avec validation visuelle
 *   (✓ vert dès qu'un critère est satisfait) ;
 * - confirmation du mot de passe avec alerte live en cas de différence ;
 * - `minLongueur` configurable : la règle de référence (8 caractères +
 *   majuscule + minuscule + chiffre + caractère spécial) est un plancher —
 *   les parcours existants plus stricts (10, 12) conservent leur minimum.
 *
 * La validation JavaScript n'est jamais la seule barrière : le même contrat
 * est revalidé côté serveur (contrat partagé + Edge Functions).
 */

import { useState } from "react";
import {
  MOT_DE_PASSE_MIN,
  criteresMotDePasse,
} from "@/lib/mot-de-passe";

export type ChampMotDePasseProps = {
  value: string;
  onChange: (valeur: string) => void;
  /** Confirmation : si fournie, un second champ + alerte live sont rendus. */
  confirmation?: string;
  onConfirmationChange?: (valeur: string) => void;
  label?: string;
  labelConfirmation?: string;
  minLongueur?: number;
  /** Erreur externe (formulaire / contrat serveur), affichée sous les champs. */
  erreur?: string | null;
  disabled?: boolean;
  obligatoire?: boolean;
  autoComplete?: string;
  inputClassName?: string;
  placeholder?: string;
  placeholderConfirmation?: string;
  id?: string;
};

function IconeOeil({ visible }: { visible: boolean }) {
  return visible ? (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 3l18 18" />
      <path d="M10.5 5.2A9.8 9.8 0 0 1 12 5c5 0 9 4.5 9 7 0 .9-.6 2-1.6 3.1M6.6 6.8C4.3 8.2 3 10.4 3 12c0 2.5 4 7 9 7 1.4 0 2.7-.4 3.8-1" />
      <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
    </svg>
  ) : (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2 12s3.7-7 10-7 10 7 10 7-3.7 7-10 7-10-7-10-7Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

export function ChampMotDePasse({
  value,
  onChange,
  confirmation,
  onConfirmationChange,
  label = "Mot de passe",
  labelConfirmation = "Confirmer le mot de passe",
  minLongueur = MOT_DE_PASSE_MIN,
  erreur,
  disabled,
  obligatoire,
  autoComplete = "new-password",
  inputClassName = "champ min-h-11 w-full",
  placeholder,
  placeholderConfirmation = "Répétez le mot de passe",
  id,
}: ChampMotDePasseProps) {
  const [visible, setVisible] = useState(false);
  const [visibleConfirmation, setVisibleConfirmation] = useState(false);
  const criteres = criteresMotDePasse(value, minLongueur);
  const avecConfirmation =
    confirmation !== undefined && onConfirmationChange !== undefined;
  const desaccord =
    avecConfirmation &&
    value.length > 0 &&
    (confirmation ?? "").length > 0 &&
    value !== confirmation;

  return (
    <div className="grid gap-1">
      <label htmlFor={id} className="text-xs font-semibold text-[#A7B7A8]">
        {label}
        {obligatoire ? " *" : ""}
      </label>
      <div className="relative">
        <input
          id={id}
          type={visible ? "text" : "password"}
          required={obligatoire}
          autoComplete={autoComplete}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          aria-label={label}
          aria-invalid={desaccord ? true : undefined}
          className={`${inputClassName} pr-11`}
          placeholder={placeholder ?? `Au moins ${minLongueur} caractères`}
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          disabled={disabled}
          aria-label={visible ? "Masquer le mot de passe" : "Afficher le mot de passe"}
          aria-pressed={visible}
          title={visible ? "Masquer le mot de passe" : "Afficher le mot de passe"}
          className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-[#A7B7A8] hover:bg-[#8FB59B]/15 hover:text-[#F2F7F3] disabled:opacity-40"
        >
          <IconeOeil visible={visible} />
        </button>
      </div>

      {/* Critères de sécurité — validation visuelle par critère. */}
      <ul className="mt-0.5 grid gap-0.5" aria-label="Critères de sécurité du mot de passe">
        {criteres.map((critere) => (
          <li
            key={critere.cle}
            className={
              critere.valide
                ? "flex items-center gap-1.5 text-[11px] text-[#7FBF9E]"
                : "flex items-center gap-1.5 text-[11px] text-[#8A9891]"
            }
          >
            <span aria-hidden="true" className="w-3 shrink-0 text-center">
              {critere.valide ? "✓" : "○"}
            </span>
            <span>
              {critere.libelle}
              {critere.valide ? <span className="sr-only"> (validé)</span> : null}
            </span>
          </li>
        ))}
      </ul>

      {avecConfirmation ? (
        <div className="mt-1 grid gap-1">
          <label htmlFor={id ? `${id}-confirmation` : undefined} className="text-xs font-semibold text-[#A7B7A8]">
            {labelConfirmation} *
          </label>
          <div className="relative">
            <input
              id={id ? `${id}-confirmation` : undefined}
              type={visibleConfirmation ? "text" : "password"}
              required={obligatoire}
              autoComplete={autoComplete}
              value={confirmation}
              disabled={disabled}
              onChange={(e) => onConfirmationChange!(e.target.value)}
              aria-label={labelConfirmation}
              aria-invalid={desaccord ? true : undefined}
              className={`${inputClassName} pr-11`}
              placeholder={placeholderConfirmation}
            />
            <button
              type="button"
              onClick={() => setVisibleConfirmation((v) => !v)}
              disabled={disabled}
              aria-label={visibleConfirmation ? "Masquer la confirmation" : "Afficher la confirmation"}
              aria-pressed={visibleConfirmation}
              title={visibleConfirmation ? "Masquer la confirmation" : "Afficher la confirmation"}
              className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-[#A7B7A8] hover:bg-[#8FB59B]/15 hover:text-[#F2F7F3] disabled:opacity-40"
            >
              <IconeOeil visible={visibleConfirmation} />
            </button>
          </div>
          {desaccord ? (
            <p role="alert" className="text-[11px] text-[#F0A8A4]">
              Les mots de passe ne correspondent pas.
            </p>
          ) : null}
        </div>
      ) : null}

      {erreur ? (
        <p role="alert" className="text-[11px] text-[#F0A8A4]">
          {erreur}
        </p>
      ) : null}
    </div>
  );
}
