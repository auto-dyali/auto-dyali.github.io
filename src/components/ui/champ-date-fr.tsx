"use client";

import { useEffect, useMemo, useRef, useState } from "react";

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
  const pickerRef = useRef<HTMLInputElement>(null);
  const lastIso = useRef(value);

  useEffect(() => {
    if (value !== lastIso.current) {
      lastIso.current = value;
      setTexte(isoToFr(value));
      setErreur(null);
    }
  }, [value]);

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

  return (
    <div className={className}>
      {label ? <span className="mb-1 block text-xs font-semibold text-[#A7AEA8]">{label}{required ? " *" : ""}</span> : null}
      <div className="relative flex items-center gap-1">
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
          aria-label="Ouvrir le calendrier"
          title="Choisir une date"
          className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-md border border-[#31ffb0]/20 bg-black/30 text-[#A7AEA8] hover:text-[#8dffce]"
          onClick={() => {
            const el = pickerRef.current;
            if (!el) return;
            try {
              const picker = el as HTMLInputElement & { showPicker?: () => void };
              if (typeof picker.showPicker === "function") picker.showPicker();
              else { el.focus(); el.click(); }
            } catch {
              el.focus(); el.click();
            }
          }}
        >
          <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6">
            <rect x="3" y="4" width="14" height="13" rx="2" />
            <path d="M3 8h14M7 2v4M13 2v4" />
          </svg>
        </button>
        <input
          ref={pickerRef}
          type="date"
          tabIndex={-1}
          aria-hidden="true"
          className="sr-only"
          value={value || ""}
          min={min}
          max={max}
          disabled={disabled}
          onChange={(e) => {
            const iso = e.target.value;
            lastIso.current = iso;
            setTexte(isoToFr(iso));
            setErreur(null);
            onChange(iso);
          }}
        />
      </div>
      {erreur ? <p role="alert" className="mt-1 text-[11px] text-[#F0A8A4]">{erreur}</p> : null}
    </div>
  );
}
