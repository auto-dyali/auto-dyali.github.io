"use client";

import { useState } from "react";

/**
 * Pagination / tri — composants partagés « Fournisseurs & Achats »
 * (mission ACHATS PRO V2, P1-C).
 *
 * `usePagination` : pagination CLIENT sur des listes déjà chargées (listes de
 * fiche plafonnées par des limites SQL raisonnables) — clamp automatique quand
 * les données shrinkent (changement de fiche), reset optionnel par clé.
 * Pour la liste principale (fournisseurs, potentiellement volumineuse), la
 * pagination est CÔTÉ SERVEUR (range + count PostgREST) dans le module.
 *
 * `BarrePagination` : navigation accessible (aria-label, boutons désactivés en
 * bornes, décompte d'éléments). Charte AUTO DYALI (btn-sec).
 */

export function usePagination<T>(rows: T[], pageSize = 25, resetKey?: unknown) {
  const [page, setPage] = useState(1);
  const [lastResetKey, setLastResetKey] = useState(resetKey);
  if (resetKey !== lastResetKey) {
    // Ajustement d'état EN PHASE DE RENDU (pattern React recommandé pour un reset
    // sur changement de clé) — pas d'effet, pas de render en cascade.
    setLastResetKey(resetKey);
    setPage(1);
  }

  const total = rows.length;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const safe = Math.min(Math.max(1, page), pages);
  const start = (safe - 1) * pageSize;

  return {
    page: safe,
    pages,
    total,
    slice: rows.slice(start, start + pageSize),
    canPrev: safe > 1,
    canNext: safe < pages,
    prev: () => setPage((p) => Math.max(1, p - 1)),
    next: () => setPage((p) => Math.min(pages, p + 1)),
    goTo: (n: number) => setPage(Math.min(Math.max(1, n), pages))
  };
}

export type BarrePaginationProps = {
  page: number;
  pages: number;
  total: number;
  unit?: string;
  canPrev: boolean;
  canNext: boolean;
  onPrev: () => void;
  onNext: () => void;
};

export function BarrePagination({ page, pages, total, unit = "élément(s)", canPrev, canNext, onPrev, onNext }: BarrePaginationProps) {
  return (
    <nav aria-label="Pagination" className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#A7B7A8]">
      <span>
        {total} {unit} — page {page}/{pages}
      </span>
      <span className="flex gap-2">
        <button type="button" className="btn-sec px-3 py-1 text-xs disabled:opacity-40" disabled={!canPrev} onClick={onPrev}>
          ← Précédent
        </button>
        <button type="button" className="btn-sec px-3 py-1 text-xs disabled:opacity-40" disabled={!canNext} onClick={onNext}>
          Suivant →
        </button>
      </span>
    </nav>
  );
}
