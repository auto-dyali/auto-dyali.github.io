"use client";

/**
 * AUTO DYALI — Sélecteur recherchable (combobox) réutilisable.
 *
 * Remplace les `<select>` des listes longues (clients, produits, fournisseurs)
 * par un contrôle réellement utilisable au clavier, à la souris et au tactile :
 *   - recherche insensible à la casse et aux accents ;
 *   - ouverture / fermeture explicites, fermeture au clic extérieur ;
 *   - navigation ArrowUp / ArrowDown / Home / End / Enter / Escape ;
 *   - valeur conservée après validation, état vide et erreur lisibles ;
 *   - panneau rendu DANS le flux (aucun débordement ni découpe dans une modale) ;
 *   - cible tactile de 44 px minimum.
 *
 * Le composant ne stocke ni ne transmet autre chose que la valeur choisie.
 */

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";

export type ComboOption = {
  value: string;
  label: string;
  hint?: string;
  disabled?: boolean;
};

function normaliser(texte: string): string {
  return texte
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function ComboRecherche({
  options,
  value,
  onChange,
  placeholder = "Sélectionner…",
  ariaLabel,
  disabled = false,
  required = false,
  name,
  vide = "Aucun résultat.",
  className = "",
  panneauSuperpose = false,
}: {
  options: ComboOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  disabled?: boolean;
  required?: boolean;
  name?: string;
  vide?: string;
  className?: string;
  /** Panneau en superposition (position absolue) pour ne jamais décaler les champs voisins. */
  panneauSuperpose?: boolean;
}) {
  const id = useId();
  const [ouvert, setOuvert] = useState(false);
  const [recherche, setRecherche] = useState("");
  const [actif, setActif] = useState(0);
  const racine = useRef<HTMLDivElement | null>(null);
  const champ = useRef<HTMLInputElement | null>(null);
  const [versLeHaut, setVersLeHaut] = useState(false);

  const selection = useMemo(() => options.find((o) => o.value === value) ?? null, [options, value]);

  const filtrees = useMemo(() => {
    const q = normaliser(recherche);
    if (!q) return options;
    return options.filter((o) => normaliser(`${o.label} ${o.hint ?? ""}`).includes(q));
  }, [options, recherche]);

  // Fermeture au clic extérieur (souris et tactile).
  useEffect(() => {
    if (!ouvert) return;
    function surClic(e: MouseEvent | TouchEvent) {
      if (!racine.current?.contains(e.target as Node)) setOuvert(false);
    }
    document.addEventListener("mousedown", surClic);
    document.addEventListener("touchstart", surClic);
    return () => {
      document.removeEventListener("mousedown", surClic);
      document.removeEventListener("touchstart", surClic);
    };
  }, [ouvert]);

  useEffect(() => {
    if (!ouvert) return;
    const timer = setTimeout(() => champ.current?.focus(), 0);
    return () => clearTimeout(timer);
  }, [ouvert]);

  // Placement adaptatif : ouvre au-dessus si l'espace inférieur est insuffisant
  // (jamais de liste coupée par le bas du viewport / d'une modale).
  useLayoutEffect(() => {
    if (!ouvert) return;
    const rect = racine.current?.getBoundingClientRect();
    if (!rect) return;
    const espaceBas = window.innerHeight - rect.bottom;
    setVersLeHaut(espaceBas < 260 && rect.top > espaceBas);
  }, [ouvert, filtrees.length]);

  function choisir(option: ComboOption) {
    if (option.disabled) return;
    onChange(option.value);
    setOuvert(false);
    setRecherche("");
  }

  function surTouche(e: React.KeyboardEvent<HTMLElement>) {
    if (!ouvert && (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      setOuvert(true);
      return;
    }
    if (!ouvert) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setOuvert(false);
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActif((i) => Math.min(filtrees.length - 1, i + 1));
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      setActif((i) => Math.max(0, i - 1));
      return;
    }
    if (e.key === "Home") {
      e.preventDefault();
      setActif(0);
      return;
    }
    if (e.key === "End") {
      e.preventDefault();
      setActif(Math.max(0, filtrees.length - 1));
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      const option = filtrees[actif];
      if (option) choisir(option);
    }
  }

  const libelle = selection?.label ?? placeholder;

  return (
    <div ref={racine} className={`relative ${className}`}>
      {name && <input type="hidden" name={name} value={value} required={required} />}
      <button
        type="button"
        id={`${id}-bouton`}
        className="champ select-premium-compact flex min-h-11 items-center justify-between gap-2 text-left"
        aria-haspopup="listbox"
        aria-expanded={ouvert}
        aria-label={ariaLabel}
        aria-controls={`${id}-liste`}
        disabled={disabled}
        onClick={() => setOuvert((v) => !v)}
        onKeyDown={surTouche}
        title={libelle}
      >
        <span className={`min-w-0 flex-1 truncate ${selection ? "" : "text-[#A7AEA8]"}`}>{libelle}</span>
        <span aria-hidden className={`shrink-0 text-xs text-[#A7AEA8] transition-transform ${ouvert ? "rotate-180" : ""}`}>▾</span>
      </button>

      {ouvert && (
        <div
          className={
            panneauSuperpose
              ? `combo-panneau absolute left-0 z-50 w-max min-w-[151px] max-w-[min(24rem,calc(100vw-2rem))] rounded-xl border border-[#C6AA78]/30 bg-[#1d2823] p-2 shadow-2xl ${versLeHaut ? "bottom-full mb-1" : "top-full mt-1"}`
              : "combo-panneau mt-1 rounded-xl border border-[#C6AA78]/25 bg-[#1d2823] p-2 shadow-xl"
          }
        >
          <input
            ref={champ}
            type="search"
            value={recherche}
            onChange={(e) => {
              setRecherche(e.target.value);
              setActif(0);
            }}
            onKeyDown={surTouche}
            placeholder="Rechercher…"
            aria-label={`Rechercher dans ${ariaLabel ?? "la liste"}`}
            aria-controls={`${id}-liste`}
            className="champ champ--long min-h-11 w-full text-sm"
          />
          <ul id={`${id}-liste`} role="listbox" aria-labelledby={`${id}-bouton`} className="combo-liste mt-2 max-h-80 overflow-y-auto overscroll-contain pr-1" aria-activedescendant={filtrees[actif] ? `${id}-option-${actif}` : undefined}>
            {filtrees.length === 0 && (
              <li className="px-3 py-3 text-xs text-[#A7AEA8]">{vide}</li>
            )}
            {filtrees.map((option, index) => {
              const choisi = option.value === value;
              return (
                <li key={option.value} id={`${id}-option-${index}`} role="option" aria-selected={choisi} aria-disabled={option.disabled || undefined}>
                  <button
                    type="button"
                    tabIndex={-1}
                    disabled={option.disabled}
                    onClick={() => choisir(option)}
                    onMouseEnter={() => setActif(index)}
                    className={`flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm ${index === actif ? "bg-[#323d37]" : ""} ${choisi ? "text-[#ecd9ae]" : "text-[#D8DAD5] disabled:opacity-40"}`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block whitespace-normal break-words">{option.label}</span>
                      {option.hint && <span className="block whitespace-normal break-words text-[11px] text-[#A7AEA8]">{option.hint}</span>}
                    </span>
                    {choisi && <span aria-hidden className="text-[#C6AA78]">✓</span>}
                  </button>
                </li>
              )}
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
