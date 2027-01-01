"use client";

/**
 * GV5 §73 — ComboBox « Actions » compacte pour les lignes d'abonnés.
 * Session 3 (UX globale) : cibles tactiles ≥ 44 px, déclencheur et items
 * accessibles au toucher, menu avec défilement interne si nombreuses actions.
 *
 * Le menu est rendu en `position: fixed` à partir des coordonnées du
 * déclencheur : il n'est jamais découpé par le conteneur horizontal
 * `overflow-x-auto` d'un tableau, et il se retourne vers le haut lorsqu'il
 * ne reste pas de place en bas d'écran (accessible sur tactile et 320 px).
 */

import { useEffect, useRef, useState } from "react";

export type AbonneAction =
  | "consulter"
  | "modifier"
  | "reinitialiser"
  | "identifiants"
  | "renouveler"
  | "suspendre"
  | "reactiver"
  | "archiver"
  | "restaurer"
  | "supprimer";

const LIBELLES: Record<AbonneAction, string> = {
  consulter: "Consulter",
  modifier: "Modifier",
  reinitialiser: "Réinitialiser le compte",
  identifiants: "Identifiants / MDP",
  renouveler: "Renouveler",
  suspendre: "Suspendre",
  reactiver: "Réactiver",
  archiver: "Archiver",
  restaurer: "Restaurer",
  supprimer: "Supprimer définitivement",
};

/**
 * Icônes explicites des actions (SVG en ligne, hérite de currentColor).
 * Seules les actions nécessitant une icône de reconnaissance immédiate
 * sont listées ; les autres conservent le style texte existant.
 */
const ICONES: Partial<Record<AbonneAction, string>> = {
  // Flèche circulaire sens inverse = réinitialisation.
  reinitialiser:
    "M3 12a9 9 0 1 0 3-6.7M3 4v5h5",
};

const LARGEUR_MENU = 240;
const HAUTEUR_LIGNE = 45; // hauteur réelle d'un item (min-h-11 + marges) pour le calcul de retournement
const MARGE = 10;

export function AbonneActionsMenu({
  actions,
  onAction,
  disabled,
  label,
}: {
  actions: AbonneAction[];
  onAction: (a: AbonneAction) => void;
  disabled?: boolean;
  label: string;
}) {
  const [ouvert, setOuvert] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const declencheur = useRef<HTMLButtonElement>(null);
  const racine = useRef<HTMLDivElement>(null);
  const premierItem = useRef<HTMLButtonElement>(null);
  const etaitOuvert = useRef(false);

  function placer() {
    const cible = declencheur.current?.getBoundingClientRect();
    if (!cible) return;
    const hauteur = Math.min(actions.length * HAUTEUR_LIGNE + 10, window.innerHeight - 2 * MARGE);
    const bas = cible.bottom + 4;
    const top =
      bas + hauteur > window.innerHeight - MARGE
        ? Math.max(MARGE, cible.top - 4 - hauteur)
        : bas;
    const gauche = Math.min(
      Math.max(MARGE, cible.right - LARGEUR_MENU),
      Math.max(MARGE, window.innerWidth - LARGEUR_MENU - MARGE),
    );
    setPos({ top, left: gauche });
  }

  useEffect(() => {
    if (!ouvert) return;
    placer();
    function onScrollResize() {
      placer();
    }
    document.addEventListener("scroll", onScrollResize, true);
    window.addEventListener("resize", onScrollResize);
    return () => {
      document.removeEventListener("scroll", onScrollResize, true);
      window.removeEventListener("resize", onScrollResize);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ouvert, actions.length]);

  useEffect(() => {
    if (!ouvert) return;
    const t = window.setTimeout(() => {
      if (premierItem.current) premierItem.current.focus();
      else declencheur.current?.focus();
    }, 0);
    function close(e: Event) {
      if (racine.current && !racine.current.contains(e.target as Node)) {
        setOuvert(false);
        declencheur.current?.focus({ preventScroll: true });
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !e.defaultPrevented) {
        setOuvert(false);
        declencheur.current?.focus({ preventScroll: true });
      }
    }
    document.addEventListener("mousedown", close);
    document.addEventListener("touchstart", close);
    document.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener("mousedown", close);
      document.removeEventListener("touchstart", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [ouvert]);

  useEffect(() => {
    if (etaitOuvert.current && !ouvert) {
      declencheur.current?.focus({ preventScroll: true });
    }
    etaitOuvert.current = ouvert;
  }, [ouvert]);

  return (
    <div ref={racine} className="relative inline-block">
      <button
        ref={declencheur}
        title={`Actions pour ${label}`}
        type="button"
        aria-label={`Actions pour ${label}`}
        aria-haspopup="menu"
        aria-expanded={ouvert}
        disabled={disabled}
        onClick={() => setOuvert((v) => !v)}
        className="flex h-11 min-h-11 w-11 min-w-11 items-center justify-center gap-2 rounded-xl border border-[#C6AA78]/40 bg-gradient-to-b from-[#3d4c49] to-[#25322f] px-0 py-2 text-sm font-semibold text-[#D8DAD5] shadow-[0_3px_0_#18221f,0_6px_12px_rgba(0,0,0,0.3),inset_0_1px_0_rgba(255,255,255,0.14)] transition hover:-translate-y-px hover:brightness-110 active:translate-y-[2px] disabled:opacity-40 sm:w-auto sm:px-3"
      >
        <span aria-hidden className="text-base leading-none">⋯</span>
        <span className="hidden text-xs sm:inline">Actions</span>
      </button>
      {ouvert && pos && (
        <div
          role="menu"
          aria-label={`Actions pour ${label}`}
          className="fixed z-[60] max-h-[70vh] overflow-y-auto overscroll-contain rounded-lg border border-[#C6AA78]/30 bg-[#111514] py-1 shadow-xl"
          style={{ top: pos.top, left: pos.left, width: LARGEUR_MENU }}
        >
          {actions.map((a, index) => (
            <button
              key={a}
              ref={index === 0 ? premierItem : undefined}
              type="button"
              role="menuitem"
              title={LIBELLES[a]}
              aria-label={a === "reinitialiser" ? `Réinitialiser le compte de ${label}` : undefined}
              onClick={() => {
                setOuvert(false);
                onAction(a);
              }}
              className={`flex min-h-11 w-full items-center gap-2.5 px-4 py-2.5 text-left text-sm transition hover:bg-[#323d37] ${
                a === "suspendre" || a === "archiver" || a === "supprimer"
                  ? "text-[#C5716B]"
                  : a === "reinitialiser"
                    ? "text-[#D6A34D]"
                    : "text-[#D8DAD5]"
              }`}
            >
              {ICONES[a] && (
                <svg
                  aria-hidden
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="h-4 w-4 shrink-0"
                >
                  <path d={ICONES[a]} />
                </svg>
              )}
              {LIBELLES[a]}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
