"use client";

/**
 * AUTO DYALI — Table de module générique.
 *
 * Session 3 (UX globale) — responsive réel :
 *   • Tableau sur tablette / PC (défilement horizontal local maîtrisé via
 *     `.table-wrap`, jamais de débordement de la page entière) ;
 *   • Présentation en CARTES sur smartphone (< 640 px) lorsque le tableau
 *     est trop large : chaque ligne devient une carte lisible, avec son
 *     bouton d'action accessible au toucher (≥ 44 px) ;
 *   • Recherche, filtre par statut et compteur de résultats inchangés.
 *
 * Aucune règle métier : le composant est purement présentationnel.
 */

import { useMemo, useState } from "react";

export type ModuleRow = {
  id: string;
  primary: string;
  secondary?: string;
  cells: string[];
  status?: string;
};

export function ModuleTable({
  rows,
  headers,
  placeholder,
  actionLabel = "Ajouter",
  onAdd,
  onDetail,
}: {
  rows: ModuleRow[];
  headers: string[];
  placeholder: string;
  actionLabel?: string;
  onAdd?: () => void;
  onDetail?: (row: ModuleRow) => void;
}) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("Tous");
  const filtered = useMemo(
    () => rows.filter((row) => {
      const text = [row.primary, row.secondary, ...row.cells].join(" ").toLowerCase();
      return text.includes(query.toLowerCase()) && (status === "Tous" || row.status === status);
    }),
    [query, rows, status]
  );
  const statuses = ["Tous", ...Array.from(new Set(rows.map((r) => r.status).filter(Boolean)))];

  return (
    <section className="carte overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-[#8FB59B]/10 p-4 sm:flex-row sm:items-center">
        <input
          className="champ flex-1"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={placeholder}
          aria-label={placeholder}
        />
        {statuses.length > 1 && (
          <select className="champ w-full sm:w-40" value={status} onChange={(event) => setStatus(event.target.value)}>
            {statuses.map((value) => <option key={value}>{value}</option>)}
          </select>
        )}
        {/* Session 3 — le bouton d'action n'est rendu que si un handler est
            fourni (auparavant il s'affichait inerte quand `onAdd` absent). */}
        {onAdd && (
          <button type="button" className="btn-or whitespace-nowrap px-5 py-2.5 text-sm" onClick={onAdd}>+ {actionLabel}</button>
        )}
      </div>
      {/* ===== VUE TABLETTE / PC : tableau à défilement horizontal local ===== */}
      <div className="table-wrap hidden sm:block">
        <table className="w-full min-w-[680px] text-left text-sm">
          <thead className="bg-[#344440]/50 text-xs uppercase tracking-wide text-[#A7B7A8]">
            <tr><th className="px-4 py-3">Identité</th>{headers.map((h) => <th key={h} className="px-4 py-3">{h}</th>)}<th className="px-4 py-3">Action</th></tr>
          </thead>
          <tbody className="divide-y divide-[#8FB59B]/10">
            {filtered.map((row) => (
              <tr key={row.id} className="hover:bg-[#344440]/30">
                <td className="px-4 py-4"><p className="font-semibold text-[#E8ECE8]">{row.primary}</p><p className="text-xs text-[#A7B7A8]">{row.secondary}</p></td>
                {row.cells.map((cell, index) => <td key={`${row.id}-${index}`} className="px-4 py-4 text-[#E8ECE8]/80">{cell}</td>)}
                <td className="px-4 py-4">{onDetail && <button type="button" onClick={() => onDetail(row)} className="min-h-11 text-xs font-semibold text-[#8FB59B] hover:underline">Voir le détail</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!filtered.length && <p className="p-8 text-center text-sm text-[#A7B7A8]">Aucun résultat.</p>}
      </div>

      {/* ===== VUE SMARTPHONE : cartes empilées, actions tactiles ===== */}
      <div className="flex flex-col gap-3 p-3 sm:hidden">
        {filtered.map((row) => (
          <article key={row.id} className="carte-2 rounded-xl p-3.5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="break-words whitespace-normal text-sm font-bold text-[#E8ECE8]">{row.primary}</p>
                {row.secondary && <p className="mt-0.5 break-words whitespace-normal text-xs text-[#A7B7A8]">{row.secondary}</p>}
              </div>
              {row.status && <span className="shrink-0 rounded-full bg-[#8FB59B]/15 px-2.5 py-1 text-[10px] font-bold text-[#8FB59B]">{row.status}</span>}
            </div>
            {row.cells.length > 0 && (
              <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2">
                {row.cells.map((cell, index) => (
                  <div key={`${row.id}-cell-${index}`} className="min-w-0">
                    <dt className="text-[10px] uppercase tracking-wide text-[#A7B7A8]">{headers[index] ?? `Colonne ${index + 1}`}</dt>
                    <dd className="mt-0.5 break-words whitespace-normal text-xs text-[#E8ECE8]/85">{cell || "—"}</dd>
                  </div>
                ))}
              </dl>
            )}
            {onDetail && (
              <button
                type="button"
                onClick={() => onDetail(row)}
                className="btn-or mt-3 min-h-11 w-full px-4 py-2 text-xs"
              >
                Voir le détail
              </button>
            )}
          </article>
        ))}
        {!filtered.length && <p className="p-6 text-center text-sm text-[#A7B7A8]">Aucun résultat.</p>}
      </div>

      <p className="border-t border-[#8FB59B]/10 px-4 py-3 text-xs text-[#A7B7A8]">{filtered.length} résultat{filtered.length > 1 ? "s" : ""}</p>
    </section>
  );
}
