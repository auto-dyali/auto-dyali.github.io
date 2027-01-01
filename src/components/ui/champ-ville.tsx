"use client";

/**
 * AUTO DYALI — Champ ville avec autocomplétion (composant MUTUALISÉ, Phase 2).
 *
 * Même moteur géographique que `ChampGeographieMaroc` (référentiel GeoNames
 * chargé à la demande, recherche insensible aux accents et à la casse) pour
 * les formulaires qui ne saisissent QUE la ville (clients, fournisseurs,
 * POS, atelier, pré-achat) : aucune colonne région/pays n'existe pour ces
 * entités, on n'impose donc pas de structure inexistante.
 *
 * - suggestions uniquement pendant la saisie (≥ 1 caractère) : le dropdown
 *   n'intercepte jamais un clic (compatible POS / tactile) ;
 * - anciennes adresses conservées : la saisie libre reste autorisée, aucune
 *   valeur existante n'est effacée ni bloquée ;
 * - états chargement / vide / prêt avec message honnête ;
 * - cible tactile ≥ 44 px, aucune troncature.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import {
  chargerVillesParPays,
  rechercherVilles,
} from "@/lib/geographie";

export type ChampVilleProps = {
  value: string;
  onChange: (valeur: string) => void;
  label?: string;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  className?: string;
  inputClassName?: string;
  ariaLabel?: string;
  name?: string;
  id?: string;
  /** Code pays du référentiel (défaut « MA » — marché principal AUTO DYALI). */
  paysCode?: string;
};

export function ChampVille({
  value,
  onChange,
  label,
  placeholder = "Rechercher ou saisir une ville…",
  disabled,
  required,
  className,
  inputClassName = "champ min-h-11 w-full",
  ariaLabel,
  name,
  id,
  paysCode = "MA",
}: ChampVilleProps) {
  const [villes, setVilles] = useState<string[] | null>(null);
  const [focus, setFocus] = useState(false);
  const conteneurRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let actif = true;
    chargerVillesParPays()
      .then((donnees) => {
        if (actif) setVilles(donnees.get(paysCode) ?? []);
      })
      .catch(() => {
        if (actif) setVilles([]);
      });
    return () => {
      actif = false;
    };
  }, [paysCode]);

  /* Clic hors du champ : le dropdown se referme. */
  useEffect(() => {
    if (!focus) return;
    const surMouseDown = (e: MouseEvent) => {
      if (conteneurRef.current && !conteneurRef.current.contains(e.target as Node)) {
        setFocus(false);
      }
    };
    document.addEventListener("mousedown", surMouseDown);
    return () => document.removeEventListener("mousedown", surMouseDown);
  }, [focus]);

  /* Suggestions uniquement pendant la saisie : jamais de dropdown au simple
     focus (n'intercepte aucun clic, y compris au POS). */
  const suggestions = useMemo(() => {
    if (!villes || !value.trim()) return [];
    return rechercherVilles(villes, value);
  }, [villes, value]);

  const etat = villes === null ? "chargement" : villes.length === 0 ? "vide" : "pret";

  return (
    <div className={className} ref={conteneurRef}>
      {label ? (
        <label htmlFor={id} className="mb-1 block text-xs font-semibold text-[#A7B7A8]">
          {label}
          {required ? " *" : ""}
        </label>
      ) : null}
      <div className="relative">
        <input
          id={id}
          name={name}
          type="text"
          value={value}
          disabled={disabled}
          required={required}
          autoComplete="off"
          aria-label={ariaLabel ?? label}
          onChange={(e) => onChange(e.target.value)}
          onFocus={() => setFocus(true)}
          onBlur={() => window.setTimeout(() => setFocus(false), 150)}
          placeholder={
            etat === "chargement"
              ? "Chargement des villes…"
              : etat === "vide"
                ? placeholder
                : placeholder
          }
          className={inputClassName}
        />
        {focus && suggestions.length > 0 && !disabled ? (
          <ul
            role="listbox"
            aria-label="Suggestions de villes"
            className="absolute z-30 mt-1 max-h-48 w-full overflow-y-auto rounded-lg border border-[#8FB59B]/30 bg-[#1a2420] shadow-lg"
          >
            {suggestions.map((v) => (
              <li
                key={`${paysCode}-${v}`}
                role="option"
                aria-selected={v === value}
                onClick={() => {
                  onChange(v);
                  setFocus(false);
                }}
                className="min-h-11 cursor-pointer px-3 py-2 text-sm text-[#F2F7F3] hover:bg-[#8FB59B]/15"
              >
                {v}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      {etat === "vide" ? (
        <p role="status" className="mt-1 text-[10px] text-[#A7B7A8]">
          Aucune donnée de ville disponible — saisie libre possible.
        </p>
      ) : null}
    </div>
  );
}
