"use client";

/**
 * AUTO DYALI — Calendrier professionnel français (Phase 3 mission formulaires).
 *
 * Composant MUTUALISÉ (utilisé par `ChampDateFr`, donc par tous les champs
 * date du projet) : navigation jours / mois / années, sélection simple,
 * min/max respectés, « Aujourd'hui »,Escape pour fermer, cible tactile 40 px,
 * calcul 100 % UTC pur (aucun décalage de jour selon le fuseau du navigateur).
 *
 * Aucun accès réseau, aucune dépendance externe.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import {
  construireGrilleMois,
  dateLocaleIso,
  estIsoValide,
  JOURS_FR_COURTS,
  libelleMoisAnnee,
} from "@/lib/date-locale";

export type CalendrierFrProps = {
  /** Date sélectionnée (ISO YYYY-MM-DD) ou chaîne vide. */
  value: string;
  onSelect: (iso: string) => void;
  onClose: () => void;
  /** Borne minimale incluse (ISO). */
  min?: string;
  /** Borne maximale incluse (ISO). */
  max?: string;
  /** Libellé accessible du calendrier. */
  ariaLabel?: string;
};

const ANNEE_MIN = 1900;
const ANNEE_MAX = 2200;

export function CalendrierFr({
  value,
  onSelect,
  onClose,
  min,
  max,
  ariaLabel = "Calendrier",
}: CalendrierFrProps) {
  const aujourdhui = useMemo(() => dateLocaleIso(), []);
  const initial = estIsoValide(value) ? value : estIsoValide(aujourdhui) ? aujourdhui : "";
  const [vue, setVue] = useState(() => {
    if (initial) {
      const [y, m] = initial.split("-").map(Number);
      return { annee: y, mois: m - 1 };
    }
    const [y, m] = aujourdhui.split("-").map(Number);
    return { annee: y, mois: m - 1 };
  });
  const conteneurRef = useRef<HTMLDivElement>(null);
  const grilleRef = useRef<HTMLDivElement>(null);

  const cellules = useMemo(() => construireGrilleMois(vue.annee, vue.mois), [vue]);

  const peutReculer =
    vue.annee > ANNEE_MIN || (vue.annee === ANNEE_MIN && vue.mois > 0);
  const peutAvancer =
    vue.annee < ANNEE_MAX || (vue.annee === ANNEE_MAX && vue.mois < 11);

  function deplacerMois(delta: number) {
    setVue((v) => {
      const total = v.annee * 12 + v.mois + delta;
      const annee = Math.min(ANNEE_MAX, Math.max(ANNEE_MIN, Math.floor(total / 12)));
      const mois = ((total % 12) + 12) % 12;
      return { annee, mois };
    });
  }

  function deplacerAnnee(delta: number) {
    setVue((v) => ({
      annee: Math.min(ANNEE_MAX, Math.max(ANNEE_MIN, v.annee + delta)),
      mois: v.mois,
    }));
  }

  /* Escape ferme le calendrier ; les flèches déplacent le focus entre les jours. */
  useEffect(() => {
    function surTouche(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      const deltas: Record<string, number> = {
        ArrowLeft: -1,
        ArrowRight: 1,
        ArrowUp: -7,
        ArrowDown: 7,
      };
      const delta = deltas[e.key];
      if (delta === undefined) return;
      const boutons = Array.from(
        grilleRef.current?.querySelectorAll<HTMLButtonElement>("button[data-iso]") ?? [],
      );
      const index = boutons.indexOf(document.activeElement as HTMLButtonElement);
      if (index === -1) return;
      e.preventDefault();
      const suivant = boutons[index + delta];
      if (suivant && !suivant.disabled) suivant.focus();
    }
    document.addEventListener("keydown", surTouche);
    return () => document.removeEventListener("keydown", surTouche);
  }, [onClose]);

  useEffect(() => {
    conteneurRef.current?.focus();
  }, []);

  function desactive(iso: string): boolean {
    if (min && estIsoValide(min) && iso < min) return true;
    if (max && estIsoValide(max) && iso > max) return true;
    return false;
  }

  return (
    <div
      ref={conteneurRef}
      role="dialog"
      aria-modal="false"
      aria-label={ariaLabel}
      tabIndex={-1}
      className="w-[320px] max-w-[calc(100vw-1.5rem)] rounded-xl border border-[#8FB59B]/30 bg-[#1a2420] p-3 shadow-2xl outline-none"
    >
      {/* Navigation mois / années */}
      <div className="flex items-center justify-between gap-1">
        <button
          type="button"
          onClick={() => deplacerAnnee(-1)}
          disabled={vue.annee <= ANNEE_MIN}
          aria-label="Année précédente"
          title="Année précédente"
          className="flex h-9 w-9 items-center justify-center rounded-lg text-[#A7B7A8] hover:bg-[#8FB59B]/15 hover:text-[#F2F7F3] disabled:opacity-30"
        >
          «
        </button>
        <button
          type="button"
          onClick={() => deplacerMois(-1)}
          disabled={!peutReculer}
          aria-label="Mois précédent"
          title="Mois précédent"
          className="flex h-9 w-9 items-center justify-center rounded-lg text-[#A7B7A8] hover:bg-[#8FB59B]/15 hover:text-[#F2F7F3] disabled:opacity-30"
        >
          ‹
        </button>
        <p className="min-w-0 flex-1 text-center text-sm font-bold capitalize text-[#F2F7F3]">
          {libelleMoisAnnee(vue.annee, vue.mois)}
        </p>
        <button
          type="button"
          onClick={() => deplacerMois(1)}
          disabled={!peutAvancer}
          aria-label="Mois suivant"
          title="Mois suivant"
          className="flex h-9 w-9 items-center justify-center rounded-lg text-[#A7B7A8] hover:bg-[#8FB59B]/15 hover:text-[#F2F7F3] disabled:opacity-30"
        >
          ›
        </button>
        <button
          type="button"
          onClick={() => deplacerAnnee(1)}
          disabled={vue.annee >= ANNEE_MAX}
          aria-label="Année suivante"
          title="Année suivante"
          className="flex h-9 w-9 items-center justify-center rounded-lg text-[#A7B7A8] hover:bg-[#8FB59B]/15 hover:text-[#F2F7F3] disabled:opacity-30"
        >
          »
        </button>
      </div>

      {/* Jours de la semaine */}
      <div className="mt-2 grid grid-cols-7 gap-0.5" aria-hidden>
        {JOURS_FR_COURTS.map((j) => (
          <div key={j} className="flex h-7 items-center justify-center text-[10px] font-bold uppercase tracking-wide text-[#A7B7A8]">
            {j}
          </div>
        ))}
      </div>

      {/* Grille des jours */}
      <div ref={grilleRef} className="mt-0.5 grid grid-cols-7 gap-0.5" role="grid" aria-label={ariaLabel}>
        {cellules.map((c) => {
          const selectionnee = c.iso === value;
          const estAujourdhui = c.iso === aujourdhui;
          const inactive = desactive(c.iso);
          return (
            <button
              key={c.iso}
              type="button"
              data-iso={c.iso}
              disabled={inactive}
              aria-selected={selectionnee}
              aria-current={estAujourdhui ? "date" : undefined}
              aria-label={`${c.iso}`}
              onClick={() => onSelect(c.iso)}
              className={
                selectionnee
                  ? "flex h-10 w-full items-center justify-center rounded-lg bg-[#D7B76F] text-sm font-bold text-[#122018]"
                  : inactive
                    ? "flex h-10 w-full items-center justify-center rounded-lg text-sm text-[#4B5A52] line-through"
                    : c.dansMois
                      ? estAujourdhui
                        ? "flex h-10 w-full items-center justify-center rounded-lg border border-[#8FB59B]/60 text-sm font-semibold text-[#F2F7F3] hover:bg-[#8FB59B]/20"
                        : "flex h-10 w-full items-center justify-center rounded-lg text-sm text-[#F2F7F3] hover:bg-[#8FB59B]/15"
                      : "flex h-10 w-full items-center justify-center rounded-lg text-sm text-[#5C6B63] hover:bg-[#8FB59B]/10"
              }
            >
              {c.jour}
            </button>
          );
        })}
      </div>

      {/* Actions */}
      <div className="mt-2 flex items-center justify-between gap-2 border-t border-[#8FB59B]/15 pt-2">
        <button
          type="button"
          disabled={desactive(aujourdhui)}
          onClick={() => onSelect(aujourdhui)}
          className="rounded-lg border border-[#8FB59B]/30 px-3 py-2 text-xs font-semibold text-[#A7B7A8] hover:bg-[#8FB59B]/15 hover:text-[#F2F7F3] disabled:opacity-30"
        >
          Aujourd&rsquo;hui
        </button>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg px-3 py-2 text-xs font-semibold text-[#A7B7A8] hover:bg-[#8FB59B]/15 hover:text-[#F2F7F3]"
        >
          Fermer
        </button>
      </div>
    </div>
  );
}
