"use client";

/**
 * Dashboard Manager — Recherche globale compacte (≤ 151 px au repos).
 *
 * La recherche conserve EXACTEMENT le comportement existant : soumission du
 * formulaire (nom `q`) puis redirection vers `/tableau-de-bord/clients/?q=…`.
 * Seule la présentation change : champ compact dans l'en-tête, qui ouvre au
 * focus / clic un panneau de recherche flottant (sans déformer l'en-tête).
 * Échap ou clic hors du panneau referme la zone.
 */

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

export function RechercheGlobaleDashboard() {
  const router = useRouter();
  const [ouverte, setOuverte] = useState(false);
  const zoneRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!ouverte) return;
    const surTouche = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOuverte(false);
        inputRef.current?.focus();
      }
    };
    const surPointeur = (e: PointerEvent) => {
      if (zoneRef.current && !zoneRef.current.contains(e.target as Node)) {
        setOuverte(false);
      }
    };
    document.addEventListener("keydown", surTouche);
    document.addEventListener("pointerdown", surPointeur);
    return () => {
      document.removeEventListener("keydown", surTouche);
      document.removeEventListener("pointerdown", surPointeur);
    };
  }, [ouverte]);

  function soumettre(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const q = String(new FormData(e.currentTarget).get("q") ?? "").trim();
    if (!q) return;
    setOuverte(false);
    router.push(`/tableau-de-bord/clients/?q=${encodeURIComponent(q)}`);
  }

  return (
    <div ref={zoneRef} className="dash-search-zone hidden md:block">
      <form
        role="search"
        aria-label="Recherche globale"
        onSubmit={soumettre}
        className={`dash-search${ouverte ? " is-open" : ""}`}
      >
        <span aria-hidden className="dash-search__icon">⌕</span>
        <input
          ref={inputRef}
          name="q"
          type="search"
          placeholder={ouverte ? "Client, véhicule, plaque, téléphone…" : "Rechercher"}
          className="dash-search__input"
          aria-label="Rechercher un client ou un véhicule"
          onFocus={() => setOuverte(true)}
          onClick={() => setOuverte(true)}
          onChange={() => setOuverte(true)}
        />
        <button
          type="submit"
          aria-label="Lancer la recherche"
          title="Lancer la recherche"
          className="dash-search__submit"
        >
          ⌕
        </button>
      </form>
    </div>
  );
}
