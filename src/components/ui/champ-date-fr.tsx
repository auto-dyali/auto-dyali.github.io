"use client";

/**
 * AUTO DYALI — Champ date français JJ/MM/AAAA (composant MUTUALISÉ).
 *
 * Phase 3 mission formulaires : le calendrier natif du navigateur (non
 * harmonisé, illisible en FR, variable selon l'OS) est remplacé par le
 * calendrier professionnel maison `CalendrierFr` (navigation jours/mois/
 * années, min/max, « Aujourd'hui », Escape, cible tactile 40 px).
 *
 * - Saisie manuelle JJ/MM/AAAA conservée (rapide pour les professionnels) ;
 * - valeur interne toujours ISO `YYYY-MM-DD` (aucun changement de contrat
 *   pour les formulaires appelants) ;
 * - validation stricte via Date.UTC : aucun décalage UTC/fuseau ;
 * - min/max appliqués à la saisie comme au calendrier.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { CalendrierFr } from "@/components/ui/calendrier-fr";

type Props = {
  value: string; // ISO YYYY-MM-DD ou ""
  onChange: (iso: string) => void;
  label?: string;
  id?: string;
  name?: string;
  required?: boolean;
  disabled?: boolean;
  min?: string; // ISO
  max?: string; // ISO
  className?: string;
  inputClassName?: string;
  placeholder?: string;
  ariaLabel?: string;
};

function isoToFr(iso: string): string {
  const m = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec((iso || "").trim());
  if (!m) return "";
  return `${m[3]}/${m[2]}/${m[1]}`;
}

function frToIso(fr: string): string | null {
  const m = /^([0-9]{2})\/([0-9]{2})\/([0-9]{4})$/.exec((fr || "").trim());
  if (!m) return null;
  const dd = Number(m[1]);
  const mm = Number(m[2]);
  const yyyy = Number(m[3]);
  if (yyyy < 1900 || yyyy > 2200 || mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
  const d = new Date(Date.UTC(yyyy, mm - 1, dd));
  if (d.getUTCFullYear() !== yyyy || d.getUTCMonth() !== mm - 1 || d.getUTCDate() !== dd) return null;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

export function normaliserDateFrVersIso(fr: string): string | null {
  const t = (fr || "").trim();
  if (!t) return "";
  return frToIso(t);
}

export function ChampDateFr({
  value,
  onChange,
  label,
  id,
  name,
  required,
  disabled,
  min,
  max,
  className,
  inputClassName,
  placeholder = "JJ/MM/AAAA",
  ariaLabel,
}: Props) {
  const [texte, setTexte] = useState(() => isoToFr(value));
  const [erreur, setErreur] = useState<string | null>(null);
  const [ouvert, setOuvert] = useState(false);
  const lastIso = useRef(value);
  const conteneurRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (value !== lastIso.current) {
      lastIso.current = value;
      setTexte(isoToFr(value));
      setErreur(null);
    }
  }, [value]);

  /* Clic hors du champ : le calendrier se referme. */
  useEffect(() => {
    if (!ouvert) return;
    const surMouseDown = (e: MouseEvent) => {
      if (conteneurRef.current && !conteneurRef.current.contains(e.target as Node)) {
        setOuvert(false);
      }
    };
    document.addEventListener("mousedown", surMouseDown);
    return () => document.removeEventListener("mousedown", surMouseDown);
  }, [ouvert]);

  const minFr = useMemo(() => isoToFr(min ?? ""), [min]);
  const maxFr = useMemo(() => isoToFr(max ?? ""), [max]);

  function commitTexte(raw: string) {
    const t = raw.trim();
    if (!t) {
      setErreur(null);
      lastIso.current = "";
      onChange("");
      return;
    }
    const iso = frToIso(t);
    if (!iso) {
      setErreur("Date invalide. Format attendu : JJ/MM/AAAA.");
      return;
    }
    if (min && iso < min) {
      setErreur(`Date antérieure au minimum autorisé (${minFr || min}).`);
      return;
    }
    if (max && iso > max) {
      setErreur(`Date postérieure au maximum autorisé (${maxFr || max}).`);
      return;
    }
    setErreur(null);
    lastIso.current = iso;
    setTexte(isoToFr(iso));
    onChange(iso);
  }

  function selectionCalendrier(iso: string) {
    setErreur(null);
    lastIso.current = iso;
    setTexte(isoToFr(iso));
    onChange(iso);
    setOuvert(false);
  }

  return (
    <div className={className}>
      {label ? <span className="mb-1 block text-xs font-semibold text-[#A7B7A8]">{label}{required ? " *" : ""}</span> : null}
      <div className="relative flex items-center gap-1" ref={conteneurRef}>
        <input
          id={id}
          name={name}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          placeholder={placeholder}
          value={texte}
          disabled={disabled}
          required={required}
          aria-label={ariaLabel ?? label}
          aria-invalid={erreur ? true : undefined}
          className={inputClassName ?? "champ min-h-11 w-full pr-10"}
          onChange={(e) => {
            const v = e.target.value.replace(/[^\d/]/g, "").slice(0, 10);
            setTexte(v);
            if (!v.trim()) { setErreur(null); lastIso.current = ""; onChange(""); }
          }}
          onBlur={(e) => commitTexte(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); commitTexte((e.target as HTMLInputElement).value); } }}
        />
        <button
          type="button"
          disabled={disabled}
          aria-label={ouvert ? "Fermer le calendrier" : "Ouvrir le calendrier"}
          title="Choisir une date"
          aria-haspopup="dialog"
          aria-expanded={ouvert}
          className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-md border border-[#31ffb0]/20 bg-black/30 text-[#A7B7A8] hover:text-[#8dffce]"
          onClick={() => setOuvert((o) => !o)}
        >
          <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6">
            <rect x="3" y="4" width="14" height="13" rx="2" />
            <path d="M3 8h14M7 2v4M13 2v4" />
          </svg>
        </button>
        {ouvert && !disabled ? (
          <div className="absolute right-0 top-full z-40 mt-1">
            <CalendrierFr
              value={value}
              onSelect={selectionCalendrier}
              onClose={() => setOuvert(false)}
              min={min}
              max={max}
              ariaLabel={ariaLabel ? `Calendrier — ${ariaLabel}` : "Calendrier"}
            />
          </div>
        ) : null}
      </div>
      {erreur ? <p role="alert" className="mt-1 text-[11px] text-[#F0A8A4]">{erreur}</p> : null}
    </div>
  );
}
