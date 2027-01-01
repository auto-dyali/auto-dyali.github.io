"use client";

/**
 * AUTO DYALI — Session 3 « Next-Generation Premium » — SYSTÈME DE TABLEAUX
 * ENTREPRISE (composant partagé unique pour toute l'application).
 *
 * Expérience commune (mission §3) :
 *   • en-têtes raffinés (satin, capitales espacées, tri disponible) ;
 *   • colonnes proportionnées via `cellClass` (adaptation tablette : une colonne
 *     masquée sous `md`/`sm` disparaît automatiquement du tableau) ;
 *   • typographie et densité maîtrisées (chiffres tabulaires, densité
 *     confortable/compacte) ;
 *   • lignes à séparation discrète + survol élégant sur ordinateur ;
 *   • actions regroupées dans une colonne sticky droite toujours accessible ;
 *   • badges de statut premium sémantiques (`StatutBadge`, `tonPourStatut`) ;
 *   • recherche et filtres intégrés (barre d'outils, ≥ 44px) ;
 *   • pagination moderne (compteur « X–Y sur Z », pages, précédent/suivant) ;
 *   • état vide illustré sobrement (SVG satiné, aucune illustration lourde) ;
 *   • chargement par squelettes animés (respecte prefers-reduced-motion) ;
 *   • SMARTPHONE (< 640px) : cartes de données intelligentes — informations
 *     prioritaires (`cartePrimaire`) + actions directes pleine largeur ;
 *   • AUCUN débordement horizontal de page : le tableau scrolle dans son
 *     conteneur (`.table-wrap`), les cartes mobile n'ont pas de scroll.
 *
 * Aucune règle métier : le composant est purement présentationnel ; les
 * données, tris et filtres restent ceux fournis par l'appelant.
 */

import { useMemo, useState, type ReactNode } from "react";

/* =====================================================================
   BADGES DE STATUT PREMIUM
   ===================================================================== */

export type TonStatut = "succes" | "info" | "attention" | "danger" | "neutre";

const TONS: Record<TonStatut, string> = {
  succes: "bg-[#6FA88B]/15 text-[#9fc9b2] border-[#6FA88B]/30",
  info: "bg-[#6E86B8]/15 text-[#9FB7E0] border-[#6E86B8]/30",
  attention: "bg-[#D6A34D]/15 text-[#E8CD9A] border-[#D6A34D]/30",
  danger: "bg-[#C5716B]/15 text-[#F0A8A4] border-[#C5716B]/30",
  neutre: "bg-[#C6AA78]/10 text-[#A7AEA8] border-[#C6AA78]/20",
};

export function StatutBadge({ label, ton = "neutre", className = "" }: { label: string; ton?: TonStatut; className?: string }) {
  return (
    <span className={`inline-flex max-w-full items-center gap-1 truncate rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${TONS[ton]} ${className}`}>
      {label}
    </span>
  );
}

const STATUTS_SUCCES = new Set(["paid", "paye", "active", "actif", "valide", "validee", "delivered", "livre", "terminee", "termine", "complete", "completee", "acceptee", "recu", "encaisse", "done", "resolved", "closed"]);
const STATUTS_ATTENTION = new Set(["pending", "partial", "partielle", "en_attente", "attente", "waiting_parts", "en_cours", "in_progress", "en_pause", "brouillon", "draft", "en_constitution", "trial", "essai", "past_due", "en cours", "processing", "demarree", "started"]);
const STATUTS_DANGER = new Set(["cancelled", "annule", "annulee", "refunded", "rembourse", "remboursee", "expired", "expire", "suspendu", "suspendue", "echoue", "failed", "conteste", "refuse", "refusee", "en_retard", "overdue"]);
const STATUTS_INFO = new Set(["transmise", "transferred", "preparee", "prepared", "planifie", "planifiee", "scheduled", "en_revue", "review"]);

/** Mapping sémantique des statuts (français et anglais) — affichage uniquement. */
export function tonPourStatut(statut: string | null | undefined): TonStatut {
  const s = String(statut ?? "").trim().toLowerCase().replace(/\s+/g, "_");
  if (!s) return "neutre";
  if (STATUTS_SUCCES.has(s)) return "succes";
  if (STATUTS_ATTENTION.has(s)) return "attention";
  if (STATUTS_DANGER.has(s)) return "danger";
  if (STATUTS_INFO.has(s)) return "info";
  return "neutre";
}

/** Libellé lisible d'un statut technique (« en_cours » → « En cours »). */
export function libellerStatut(statut: string | null | undefined): string {
  const s = String(statut ?? "").trim();
  if (!s) return "—";
  return s.replace(/_/g, " ").replace(/\b\p{L}/gu, (c) => c.toUpperCase());
}

/* =====================================================================
   COLONNES
   ===================================================================== */

export type ColonneDataTable<T> = {
  cle: string;
  libelle: string;
  /** Cellule personnalisée (index = position dans la page courante) ;
   *  par défaut la valeur brute de `ligne[cle]`. */
  render?: (ligne: T, index: number) => ReactNode;
  /** Valeur textuelle (champs imbriqués, recherche) ; par défaut `ligne[cle]`. */
  valeur?: (ligne: T) => string;
  /** Classes cellule/en-tête : alignement, densité, adaptation responsive
   *  (« hidden md:table-cell » masque la colonne sous tablette portrait). */
  cellClass?: string;
  /** Inclure dans la carte smartphone (défaut : true). */
  dansCarte?: boolean;
  /** Mettre en avant dans la carte smartphone (défaut : les 2 premières). */
  cartePrimaire?: boolean;
  /** Colonne numérique : alignement droite + chiffres tabulaires automatique. */
  numerique?: boolean;
  /** Contenu long (JSON, références…) : pas de troncature en carte mobile,
   *  retour à la ligne pour rester lisible en entier. Défaut : false. */
  sansTroncature?: boolean;
};

type PropsDataTable<T> = {
  colonnes: ColonneDataTable<T>[];
  lignes: T[];
  /** Clé identifiant unique (défaut "id"). */
  cleId?: string;
  chargement?: boolean;
  erreur?: string | null;
  placeholderRecherche?: string;
  /** Désactive la recherche intégrée quand le module fournit déjà le
   *  sien (évite la redondance). Défaut : true. */
  avecRecherche?: boolean;
  /** Contrôles de filtre supplémentaires (boutons d'export, sélecteurs…). */
  filtres?: ReactNode;
  /** Lignes par page (défaut 10 ; 0 = pas de pagination). */
  parPage?: number;
  /** Actions groupées (colonne sticky droite) — ≥ 44px recommandée. */
  actions?: (ligne: T) => ReactNode;
  libelleActions?: string;
  vide?: { titre: string; détail?: string };
  densite?: "confortable" | "compacte";
  onLigneClick?: (ligne: T) => void;
  /** Tri par colonne (contrôlé par le parent si fourni). */
  tri?: { cle: string; direction: "asc" | "desc" } | null;
  onTri?: (cle: string) => void;
};

function valeurTextuelle<T>(colonne: ColonneDataTable<T>, ligne: T): string {
  if (colonne.valeur) return colonne.valeur(ligne) || "—";
  if (colonne.render) return "";
  const v = (ligne as Record<string, unknown>)[colonne.cle];
  if (v == null || v === "") return "—";
  return String(v);
}

/** Texte d'index pour la recherche intégrée (rendu personnalisé inclus). */
function texteRecherche<T>(colonne: ColonneDataTable<T>, ligne: T): string {
  if (colonne.valeur) return colonne.valeur(ligne);
  const v = (ligne as Record<string, unknown>)[colonne.cle];
  return v == null ? "" : String(v);
}

/* =====================================================================
   ÉTAT VIDE ILLUSTRÉ (sobre, SVG satiné)
   ===================================================================== */

function EtatVide({ titre, détail }: { titre: string; détail?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-6 py-14 text-center">
      <svg viewBox="0 0 64 64" width="56" height="56" aria-hidden="true" fill="none">
        <rect x="10" y="16" width="44" height="34" rx="5" stroke="rgba(198, 170, 120,0.45)" strokeWidth="2" />
        <path d="M10 26h44" stroke="rgba(198, 170, 120,0.3)" strokeWidth="2" />
        <path d="M22 36h20M22 42h13" stroke="rgba(198, 170, 120,0.4)" strokeWidth="2" strokeLinecap="round" />
        <circle cx="47" cy="45" r="9" fill="rgba(111, 168, 139,0.12)" stroke="rgba(198, 170, 120,0.5)" strokeWidth="2" />
        <path d="M53.5 51.5L58 56" stroke="rgba(198, 170, 120,0.65)" strokeWidth="2.4" strokeLinecap="round" />
      </svg>
      <p className="text-sm font-bold text-[#D8DAD5]">{titre}</p>
      {détail && <p className="max-w-sm text-xs leading-5 text-[#A7AEA8]">{détail}</p>}
    </div>
  );
}

/* =====================================================================
   SQUELETTES DE CHARGEMENT
   ===================================================================== */

function Squelettes({ lignes = 4, colonnes }: { lignes?: number; colonnes: number }) {
  return (
    <>
      {Array.from({ length: lignes }).map((_, i) => (
        <tr key={i} className="border-t border-[#C6AA78]/8">
          {Array.from({ length: colonnes }).map((__, j) => (
            <td key={j} className="px-4 py-4">
              <span className="block h-3 animate-pulse rounded bg-[#C6AA78]/12 motion-reduce:animate-none" style={{ width: `${55 + ((i * 13 + j * 29) % 40)}%` }} />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}

/* =====================================================================
   PAGINATION MODERNE
   ===================================================================== */

function Pagination({ page, pages, total, debut, fin, onPagination }: {
  page: number; pages: number; total: number; debut: number; fin: number;
  onPagination: (p: number) => void;
}) {
  if (pages <= 1) {
    return <p className="px-4 py-3 text-xs text-[#A7AEA8]">{total} résultat{total > 1 ? "s" : ""}</p>;
  }
  const nums: (number | "…")[] = [];
  for (let i = 1; i <= pages; i++) {
    if (i === 1 || i === pages || Math.abs(i - page) <= 1) nums.push(i);
    else if (nums[nums.length - 1] !== "…") nums.push("…");
  }
  return (
    <nav className="flex flex-wrap items-center justify-between gap-3 border-t border-[#C6AA78]/10 px-4 py-3" aria-label="Pagination">
      <p className="text-xs text-[#A7AEA8]">
        <span className="font-semibold text-[#D8DAD5]">{debut}–{fin}</span> sur {total}
      </p>
      <div className="flex items-center gap-1">
        <button type="button" disabled={page <= 1} onClick={() => onPagination(page - 1)} aria-label="Page précédente"
          className="flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-[#C6AA78]/25 text-sm text-[#D8DAD5] transition hover:bg-[#323d37] disabled:cursor-not-allowed disabled:opacity-35">
          <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12.5 4L6.5 10l6 6" /></svg>
        </button>
        {nums.map((n, idx) =>
          n === "…" ? (
            <span key={`gap-${idx}`} className="px-1 text-xs text-[#A7AEA8]">…</span>
          ) : (
            <button key={n} type="button" onClick={() => onPagination(n)} aria-current={n === page ? "page" : undefined}
              className={`flex min-h-11 min-w-11 items-center justify-center rounded-lg border text-xs font-bold transition ${
                n === page
                  ? "border-[#C6AA78]/60 bg-[#C6AA78]/15 text-[#D8DAD5]"
                  : "border-[#C6AA78]/20 text-[#A7AEA8] hover:bg-[#323d37] hover:text-[#D8DAD5]"
              }`}>
              {n}
            </button>
          ),
        )}
        <button type="button" disabled={page >= pages} onClick={() => onPagination(page + 1)} aria-label="Page suivante"
          className="flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-[#C6AA78]/25 text-sm text-[#D8DAD5] transition hover:bg-[#323d37] disabled:cursor-not-allowed disabled:opacity-35">
          <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M7.5 4l6 6-6 6" /></svg>
        </button>
      </div>
    </nav>
  );
}

/* =====================================================================
   DATATABLE
   ===================================================================== */

export function DataTable<T extends Record<string, unknown>>({
  colonnes,
  lignes,
  cleId = "id",
  chargement = false,
  erreur = null,
  placeholderRecherche = "Rechercher…",
  avecRecherche = true,
  filtres,
  parPage = 10,
  actions,
  libelleActions = "Actions",
  vide = { titre: "Aucun résultat." },
  densite = "confortable",
  onLigneClick,
  tri = null,
  onTri,
}: PropsDataTable<T>) {
  const [recherche, setRecherche] = useState("");
  const [page, setPage] = useState(1);

  // Recherche insensible à la casse et aux accents (toutes colonnes visibles).
  const filtrees = useMemo(() => {
    const q = recherche.trim().toLowerCase();
    if (!q) return lignes;
    const normaliser = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    return lignes.filter((ligne) =>
      normaliser(colonnes.map((c) => texteRecherche(c, ligne)).join(" "),
    ).includes(normaliser(q)),
    );
  }, [lignes, recherche, colonnes]);

  const total = filtrees.length;
  const pages = parPage > 0 ? Math.max(1, Math.ceil(total / parPage)) : 1;
  const pageCourante = Math.min(page, pages);
  const debutIndex = parPage > 0 ? (pageCourante - 1) * parPage : 0;
  const visibles = parPage > 0 ? filtrees.slice(debutIndex, debutIndex + parPage) : filtrees;

  const py = densite === "compacte" ? "py-2.5" : "py-3.5";
  const nbColonnes = colonnes.length + (actions ? 1 : 0);
  const cartesMobile = colonnes.filter((c) => c.dansCarte !== false);
  const prioritaires = cartesMobile.filter((c) => c.cartePrimaire !== undefined ? c.cartePrimaire : cartesMobile.slice(0, 2).includes(c));

  function changerRecherche(v: string) {
    setRecherche(v);
    setPage(1);
  }

  return (
    <section className="ad-table rounded-xl border border-[#C6AA78]/12 bg-[#27312e]" aria-label="Tableau de données">
      {erreur && (
        <p role="alert" className="border-b border-[#C5716B]/20 bg-[#C5716B]/10 px-4 py-3 text-sm text-[#F0A8A4]">{erreur}</p>
      )}

      {/* ===== Barre d'outils : recherche intégrée + filtres ===== */}
      {(avecRecherche || filtres) && (
        <div className="flex min-w-0 flex-wrap items-center gap-2 border-b border-[#C6AA78]/10 p-3 sm:p-4">
          {avecRecherche && (
            <label className="relative flex min-w-0 max-w-[151px] flex-[0_1_151px] items-center">
              <span aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm leading-none text-[#8e968f]">⌕</span>
              <input
                type="search"
                value={recherche}
                onChange={(e) => changerRecherche(e.target.value)}
                placeholder={placeholderRecherche}
                aria-label={placeholderRecherche}
                title={placeholderRecherche}
                className="champ search-premium-compact min-h-11 w-full pl-9 text-sm"
              />
            </label>
          )}
          {filtres && <div className="flex min-w-0 flex-wrap items-center gap-2">{filtres}</div>}
        </div>
      )}

      {/* ===== VUE TABLETTE / PC : tableau enterprise ===== */}
      <div className="table-wrap hidden sm:block">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="bg-[#22302d] text-[10px] uppercase tracking-[0.14em] text-[#A7AEA8]">
            <tr>
              {colonnes.map((c) => (
                <th key={c.cle} scope="col" className={`px-4 py-3 font-bold ${c.cellClass ?? ""}`}>
                  {onTri ? (
                    <button type="button" onClick={() => onTri(c.cle)} className="inline-flex min-h-11 min-w-11 items-center gap-1 text-left uppercase tracking-[0.14em] transition hover:text-[#D8DAD5]" aria-label={`Trier par ${c.libelle}`}>
                      {c.libelle}
                      <span aria-hidden className={`text-[9px] ${tri?.cle === c.cle ? "text-[#E8CD9A]" : "opacity-40"}`}>
                        {tri?.cle === c.cle ? (tri.direction === "asc" ? "▲" : "▼") : "▲"}
                      </span>
                    </button>
                  ) : c.libelle}
                </th>
              ))}
              {actions && <th scope="col" className={`sticky right-0 bg-[#22302d] px-4 py-3 text-right font-bold ${libelleActions === "Actions" ? "" : ""}`}>{libelleActions}</th>}
            </tr>
          </thead>
          <tbody>
            {chargement && <Squelettes colonnes={nbColonnes} />}
            {!chargement && visibles.map((ligne, indexLigne) => {
              const id = String((ligne as Record<string, unknown>)[cleId] ?? JSON.stringify(ligne).slice(0, 48));
              return (
                <tr
                  key={id}
                  onClick={onLigneClick ? () => onLigneClick(ligne) : undefined}
                  className={`group border-t border-[#C6AA78]/8 transition-colors hover:bg-[#323d37]/40 ${onLigneClick ? "cursor-pointer" : ""}`}
                >
                  {colonnes.map((c) => {
                    const numeriqueClass = c.numerique ? "text-right tabular-nums" : "";
                    return (
                      <td key={c.cle} className={`px-4 ${py} text-[#D8DAD5]/85 ${numeriqueClass} ${c.cellClass ?? ""}`}>
                        {c.render ? c.render(ligne, indexLigne) : valeurTextuelle(c, ligne)}
                      </td>
                    );
                  })}
                  {actions && (
                    <td className={`sticky right-0 bg-[#27312e] px-4 ${py} text-right transition-colors group-hover:bg-[#31403b]`}>
                      <div className="flex items-center justify-end gap-2">{actions(ligne)}</div>
                    </td>
                  )}
                </tr>
              );
            })}
            {!chargement && !visibles.length && (
              <tr><td colSpan={nbColonnes}><EtatVide titre={vide.titre} détail={vide.détail} /></td></tr>
            )}
          </tbody>
        </table>
      </div>

      {/* ===== VUE SMARTPHONE : cartes intelligentes ===== */}
      <div className="flex flex-col gap-3 p-3 sm:hidden">
        {chargement && Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="rounded-xl border border-[#C6AA78]/10 p-4">
            <span className="block h-4 w-1/2 animate-pulse rounded bg-[#C6AA78]/12 motion-reduce:animate-none" />
            <span className="mt-3 block h-3 w-3/4 animate-pulse rounded bg-[#C6AA78]/8 motion-reduce:animate-none" />
          </div>
        ))}
        {!chargement && visibles.map((ligne, indexLigne) => {
          const id = String((ligne as Record<string, unknown>)[cleId] ?? JSON.stringify(ligne).slice(0, 48));
          const secondaires = cartesMobile.filter((c) => !prioritaires.includes(c));
          return (
            <article key={id} className="rounded-xl border border-[#C6AA78]/12 bg-[#29322e] p-4" onClick={onLigneClick ? () => onLigneClick(ligne) : undefined}>
              <div className="min-w-0">
                {prioritaires.map((c) => (
                  <p key={c.cle} className={prioritaires.indexOf(c) === 0 ? `break-words whitespace-normal text-sm font-bold text-[#D8DAD5]` : `mt-1 break-words whitespace-normal text-xs text-[#9fc9b2]`}>
                    {c.render ? c.render(ligne, indexLigne) : valeurTextuelle(c, ligne) || "—"}
                  </p>
                ))}
              </div>
              {secondaires.length > 0 && (
                <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 border-t border-[#C6AA78]/10 pt-3">
                  {secondaires.map((c) => (
                    <div key={c.cle} className="min-w-0">
                      <dt className="text-[10px] uppercase tracking-wide text-[#8e968f]">{c.libelle}</dt>
                      <dd className={`mt-0.5 text-xs text-[#D8DAD5]/85 break-words whitespace-normal ${c.numerique ? "text-right tabular-nums" : ""}`}>
                        {c.render ? c.render(ligne, indexLigne) : valeurTextuelle(c, ligne) || "—"}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
              {actions && (
                <div className="mt-3 flex items-center gap-2 border-t border-[#C6AA78]/10 pt-3">
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 [&>a]:inline-flex [&>a]:min-h-11 [&>a]:items-center [&>button]:min-h-11">{actions(ligne)}</div>
                </div>
              )}
            </article>
          );
        })}
        {!chargement && !visibles.length && <EtatVide titre={vide.titre} détail={vide.détail} />}
      </div>

      {/* ===== Pagination ===== */}
      {!chargement && total > 0 && parPage > 0 && (
        <Pagination page={pageCourante} pages={pages} total={total} debut={debutIndex + 1} fin={Math.min(debutIndex + parPage, total)} onPagination={setPage} />
      )}
      {!chargement && total > 0 && parPage === 0 && (
        <p className="border-t border-[#C6AA78]/10 px-4 py-3 text-xs text-[#A7AEA8]">{total} résultat{total > 1 ? "s" : ""}</p>
      )}
    </section>
  );
}

/* =====================================================================
   CARTES MOBILE RÉUTILISABLES — pour tableaux BRUTS hors DataTable
   ---------------------------------------------------------------------
   Même langage visuel que la vue smartphone de `DataTable` (cartes
   `sm:hidden`, champs prioritaires + grille secondaire, skeletons, état
   vide, actions tactiles ≥ 44px), exporté pour que les modules à tableau
   personnalisé (stock, clients, …) offrent une lecture mobile lisible
   SANS dupliquer ni contredire le composant central.

   Usage : le module conserve son `<table>` desktop dans un conteneur
   `hidden sm:block`, et rend `<CartesMobileDataTable …/>` (déjà `sm:hidden`)
   pour le smartphone. Aucune logique métier : présentation pure.
   ===================================================================== */

export function CartesMobileDataTable<T>({
  colonnes,
  lignes,
  chargement = false,
  vide,
  actions,
  renduExtra,
  onLigneClick,
  cleId = "id",
}: {
  colonnes: ColonneDataTable<T>[];
  lignes: T[];
  chargement?: boolean;
  vide?: { titre: string; détail?: string };
  actions?: (ligne: T) => ReactNode;
  /** Contenu additionnel par carte (détail dépliable, badges…), entre la
   *  grille secondaire et les actions. Défaut : absent. */
  renduExtra?: (ligne: T, index: number) => ReactNode;
  onLigneClick?: (ligne: T) => void;
  cleId?: string;
}) {
  const visibles = colonnes.filter((c) => c.dansCarte !== false);
  const marquees = visibles.filter((c) => c.cartePrimaire);
  const primaires = marquees.length > 0 ? marquees : visibles.slice(0, 2);
  const secondaires = visibles.filter((c) => !primaires.includes(c));
  return (
    <div className="flex flex-col gap-3 p-3 sm:hidden">
      {chargement && Array.from({ length: 3 }).map((_, i) => (
        <div key={i} className="rounded-xl border border-[#C6AA78]/10 p-4">
          <span className="block h-4 w-1/2 animate-pulse rounded bg-[#C6AA78]/12 motion-reduce:animate-none" />
          <span className="mt-3 block h-3 w-3/4 animate-pulse rounded bg-[#C6AA78]/8 motion-reduce:animate-none" />
        </div>
      ))}
      {!chargement && lignes.map((ligne, indexLigne) => {
        const id = String((ligne as Record<string, unknown>)[cleId] ?? JSON.stringify(ligne).slice(0, 48));
        return (
          <article
            key={id}
            className="rounded-xl border border-[#C6AA78]/12 bg-[#29322e] p-4"
            onClick={onLigneClick ? () => onLigneClick(ligne) : undefined}
          >
            <div className="min-w-0">
              {primaires.map((c, i) => (
                <p key={c.cle} className={i === 0 ? `break-words whitespace-normal text-sm font-bold text-[#D8DAD5]` : `mt-1 break-words whitespace-normal text-xs text-[#9fc9b2]`}>
                  {c.render ? c.render(ligne, indexLigne) : valeurTextuelle(c, ligne)}
                </p>
              ))}
            </div>
            {secondaires.length > 0 && (
              <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 border-t border-[#C6AA78]/10 pt-3">
                {secondaires.map((c) => (
                  <div key={c.cle} className="min-w-0">
                    <dt className="text-[10px] uppercase tracking-wide text-[#8e968f]">{c.libelle}</dt>
                    <dd className={`mt-0.5 text-xs text-[#D8DAD5]/85 break-words whitespace-normal ${c.numerique ? "text-right tabular-nums" : ""}`}>
                      {c.render ? c.render(ligne, indexLigne) : valeurTextuelle(c, ligne)}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
            {renduExtra && (
              <div className="mt-3 border-t border-[#C6AA78]/10 pt-3">{renduExtra(ligne, indexLigne)}</div>
            )}
            {actions && (
              <div className="mt-3 flex items-center gap-2 border-t border-[#C6AA78]/10 pt-3">
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 [&>a]:inline-flex [&>a]:min-h-11 [&>a]:items-center [&>button]:min-h-11">{actions(ligne)}</div>
              </div>
            )}
          </article>
        );
      })}
      {!chargement && !lignes.length && (
        vide ? <EtatVide titre={vide.titre} détail={vide.détail} /> : <p className="p-8 text-center text-sm text-[#A7AEA8]">Aucun résultat.</p>
      )}
    </div>
  );
}