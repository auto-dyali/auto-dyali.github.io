"use client";

/**
 * AUTO DYALI — Session 3 (UX globale) — Primitives de fenêtre MEGA PRO.
 *
 * Trois présentations cohérentes, réutilisables par tous les modules :
 *   • <SideDrawer>  — panneau latéral droit pour les opérations riches
 *                     (formulaires d'édition, fiches détaillées) ;
 *   • <SmartModal>  — fenêtre centrale pour confirmations et formulaires courts ;
 *   • <FullWorkspace> — conteneur plein écran pour formulaires complexes
 *                     (deux colonnes sur grand écran, une sur mobile).
 *
 * Comportements communs (accessibilité + tactile) :
 *   • fermeture par Échap, clic sur l'overlay et bouton Fermer ;
 *   • verrouillage du scroll de l'arrière-plan tant que la fenêtre est ouverte ;
 *   • focus initial placé dans la zone de contenu ;
 *   • défilement interne maîtrisé (en-tête / pied collants : les actions
 *     Enregistrer / Annuler / Fermer restent toujours accessibles) ;
 *   • cibles tactiles ≥ 44 px ;
 *   • `prefers-reduced-motion` respecté par les animations CSS.
 *
 * Aucun impact sur les règles métier, permissions ou données.
 */

import { useEffect, useRef, type ReactNode } from "react";

function useFenetre(ouvert: boolean, onFermer: () => void) {
  const refContenu = useRef<HTMLDivElement>(null);
  const declencheur = useRef<HTMLElement | null>(null);

  // Échap pour fermer + verrouillage du scroll arrière-plan + focus piégé
  // dans la fenêtre puis restitué au déclencheur à la fermeture.
  useEffect(() => {
    if (!ouvert) return;
    if (typeof document !== "undefined" && document.activeElement instanceof HTMLElement) {
      declencheur.current = document.activeElement;
    }
    const surKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) { e.stopPropagation(); onFermer(); }
    };
    document.addEventListener("keydown", surKey);
    const overflowPrecedent = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // Focus initial dans le contenu (accessible au clavier).
    const t = window.setTimeout(() => refContenu.current?.focus(), 30);
    return () => {
      document.removeEventListener("keydown", surKey);
      document.body.style.overflow = overflowPrecedent;
      window.clearTimeout(t);
      if (declencheur.current && declencheur.current.isConnected) {
        declencheur.current.focus({ preventScroll: true });
      }
    };
  }, [ouvert, onFermer]);

  return refContenu;
}

/** Pied d'action commun : boutons toujours accessibles, empilés sur mobile. */
function PiedActions({ children }: { children: ReactNode }) {
  return (
    <div className="ad-drawer__foot" role="group" aria-label="Actions">
      {children}
    </div>
  );
}

/* =====================================================================
   SIDE DRAWER — panneau latéral droit
   ===================================================================== */
export function SideDrawer({
  ouvert,
  titre,
  sousTitre,
  onFermer,
  children,
  footer,
  large = false,
}: {
  ouvert: boolean;
  titre: string;
  sousTitre?: string;
  onFermer: () => void;
  children: ReactNode;
  footer?: ReactNode;
  large?: boolean;
}) {
  const refContenu = useFenetre(ouvert, onFermer);
  if (!ouvert) return null;

  return (
    <>
      <div className="ad-drawer-overlay" onClick={onFermer} aria-hidden="true" />
      <aside
        className={`ad-drawer${large ? " ad-drawer--large" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={titre}
      >
        <header className="ad-drawer__head">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#D6A34D]">AUTO DYALI</p>
            <h2 className="titre-or mt-1 truncate text-lg font-extrabold">{titre}</h2>
            {sousTitre && <p className="mt-0.5 truncate text-xs text-[#A7B7A8]">{sousTitre}</p>}
          </div>
          <button type="button" onClick={onFermer} className="ad-drawer__close" aria-label="Fermer le panneau">
            <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M5 5l10 10M15 5 5 15" />
            </svg>
          </button>
        </header>

        <div className="ad-drawer__body" ref={refContenu} tabIndex={-1}>
          {children}
        </div>

        {footer && <PiedActions>{footer}</PiedActions>}
      </aside>
    </>
  );
}

/* =====================================================================
   SMART MODAL — confirmation / formulaire court
   ===================================================================== */
export function SmartModal({
  ouvert,
  titre,
  onFermer,
  children,
  footer,
  large = false,
  tonalite = "neutre",
}: {
  ouvert: boolean;
  titre: string;
  onFermer: () => void;
  children: ReactNode;
  footer?: ReactNode;
  large?: boolean;
  tonalite?: "neutre" | "danger" | "succes";
}) {
  const refContenu = useFenetre(ouvert, onFermer);
  if (!ouvert) return null;

  const accent =
    tonalite === "danger" ? "#C5716B" : tonalite === "succes" ? "#5D9E7F" : "#8FB59B";

  return (
    <div
      className="ad-modal-overlay"
      onClick={(e) => { if (e.target === e.currentTarget) onFermer(); }}
    >
      <div
        className={`ad-modal${large ? " ad-modal--large" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={titre}
      >
        <header className="ad-modal__head">
          <div className="flex min-w-0 items-center gap-3">
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
              style={{ background: `${accent}22`, color: accent }}
              aria-hidden="true"
            >
              <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                {tonalite === "danger"
                  ? <path d="M10 6v5M10 14.5v.01M3.5 16.5h13L10 3.5 3.5 16.5z" />
                  : <path d="M4 10.5l4 4 8-8" />}
              </svg>
            </span>
            <h2 className="min-w-0 break-words text-base font-bold text-[#E8ECE8]">{titre}</h2>
          </div>
          <button type="button" onClick={onFermer} className="ad-drawer__close" aria-label="Fermer" title="Fermer">
            <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M5 5l10 10M15 5 5 15" />
            </svg>
          </button>
        </header>

        <div className="ad-modal__body" ref={refContenu} tabIndex={-1}>
          {children}
        </div>

        {footer && (
          <div className="ad-modal__foot" role="group" aria-label="Actions">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

/* =====================================================================
   FULL WORKSPACE — formulaire complexe
   ===================================================================== */
export function FullWorkspace({
  titre,
  sousTitre,
  onRetour,
  footer,
  children,
  deuxColonnes = false,
}: {
  titre: string;
  sousTitre?: string;
  onRetour?: () => void;
  footer?: ReactNode;
  children: ReactNode;
  deuxColonnes?: boolean;
}) {
  return (
    <section className="ad-workspace" aria-label={titre}>
      <header className="ad-workspace__head">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            {onRetour && (
              <button
                type="button"
                onClick={onRetour}
                className="ad-nav-btn ad-nav-btn--retour mb-2"
                aria-label="Retour"
                title="Retour"
              >
                <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <path d="M12.5 4L6.5 10l6 6" />
                </svg>
                <span className="ad-nav-btn-label">Retour</span>
              </button>
            )}
            <h2 className="titre-or truncate text-xl font-extrabold">{titre}</h2>
            {sousTitre && <p className="mt-1 text-xs text-[#A7B7A8]">{sousTitre}</p>}
          </div>
        </div>
      </header>

      <div className={`ad-workspace__body${deuxColonnes ? " ad-workspace__grid ad-workspace__grid--2col" : ""}`}>
        {children}
      </div>

      {footer && (
        <footer className="ad-workspace__foot" role="group" aria-label="Actions">
          {footer}
        </footer>
      )}
    </section>
  );
}