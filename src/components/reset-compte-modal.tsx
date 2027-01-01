"use client";

/**
 * AUTO DYALI — Super Admin › Réinitialiser le compte (établissement).
 *
 * Fenêtre premium de réinitialisation INDIVIDUELLE des données
 * opérationnelles d'UN SEUL établissement Auto Dyali Pro :
 *   1. choix du mode (ventes / stocks / documents commerciaux / chèques /
 *      compte complet) ;
 *   2. aperçu serveur (compteurs réels, même périmètre que l'opération) ;
 *   3. double confirmation : nom exact de l'établissement + case explicite ;
 *   4. exécution via la RPC sécurisée `admin_reset_establishment`
 *      (isolation absolue : chaque suppression est filtrée côté serveur par
 *      l'identifiant de l'établissement — aucun autre garage touché) ;
 *   5. rapport avant/après.
 *
 * Les compteurs proviennent TOUJOURS du serveur (RPC d'aperçu), jamais du
 * frontend. Toute erreur serveur est affichée telle quelle (le SQL annule
 * alors automatiquement l'opération entière — rollback complet).
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase-browser";

export type ModeReset = "ventes" | "stocks" | "documents" | "cheques" | "complet";

export type EtablissementReset = {
  id: string;
  name: string;
  slug?: string | null;
};

type Compteurs = {
  ventes: number;
  lignes_ventes: number;
  documents: number;
  cheques: number;
  mouvements_stock: number;
  fichiers: number;
  factures_lien_ventes?: number;
  interventions_lien_ventes?: number;
};

type Apercu = {
  ok: boolean;
  etablissement: { id: string; name: string; slug?: string | null };
  mode: ModeReset;
  compteurs: Compteurs;
  lignes: Record<string, number>;
  tables_absentes?: Record<string, string>;
  montants: Record<string, number>;
  bloque: boolean;
  bloqueurs: { code: string; detail: string }[];
  conserves: string[];
  avertissements: string[];
};

type Rapport = {
  ok: boolean;
  mode: ModeReset;
  etablissement: { id: string; name: string };
  avant: Record<string, number>;
  suppressions?: Record<string, number>;
  apres: Record<string, number>;
  documents_archivees: number;
  fichiers_registre_retires: number;
  stock_remis_a_zero: boolean;
  conserves_avant: Record<string, number>;
  conserves_apres: Record<string, number>;
  executed_at: string;
};

const MODES: { cle: ModeReset; titre: string; detal: string }[] = [
  {
    cle: "ventes",
    titre: "Uniquement les ventes",
    detal: "Ventes, lignes de ventes, règlements et factures liées (archivées légalement avant retrait — contrainte d'intégrité). Le stock, les chèques et les autres documents sont conservés.",
  },
  {
    cle: "stocks",
    titre: "Uniquement les stocks",
    detal: "Mouvements de stock, inventaires, lots et quantités (remises à zéro). Les ventes sont conservées.",
  },
  {
    cle: "documents",
    titre: "Uniquement les documents commerciaux",
    detal: "Factures, devis, bons de commande, bons de livraison, bons d'achat, avoirs et brouillons. Les factures légales sont archivées de manière sécurisée avant suppression.",
  },
  {
    cle: "cheques",
    titre: "Uniquement les chèques et historiques",
    detal: "Chèques reçus et émis, événements, notifications, échéances et allocations. Les ventes sont conservées.",
  },
  {
    cle: "complet",
    titre: "Compte opérationnel complet",
    detal: "Tout l'historique opérationnel : ventes, achats, stocks, caisse, paiements, chèques, documents, interventions, ateliers, rendez-vous, notifications et dettes/créances. Compteurs remis à zéro.",
  },
];

const LIBELLES_MODES: Record<ModeReset, string> = {
  ventes: "Réinitialiser uniquement les ventes",
  stocks: "Réinitialiser uniquement les stocks",
  documents: "Réinitialiser uniquement les documents commerciaux",
  cheques: "Réinitialiser uniquement les chèques et leurs historiques",
  complet: "Réinitialiser complètement le compte opérationnel",
};

function Icone({ tracé, className }: { tracé: string; className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className ?? "h-4 w-4"}
    >
      <path d={tracé} />
    </svg>
  );
}

const TRACES = {
  ventes: "M3 3v18h18|M7 13l3-3 4 4 5-6",
  stocks: "M21 8l-9-5-9 5v8l9 5 9-5V8|M3.3 7.3L12 12l8.7-4.7|M12 22V12",
  documents: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z|M14 2v6h6|M9 13h6|M9 17h6",
  cheques: "M2 6h20v12H2z|M2 10h20|M6 15h4",
  complet: "M3 12a9 9 0 1 0 3-6.7|M3 4v5h5",
  alerte: "M12 9v4|M12 17h.01|M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z",
  bouclier: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z|M9 12l2 2 4-4",
};

function fmtMontant(v: number | undefined): string {
  if (v === undefined || v === null || Number.isNaN(Number(v))) return "—";
  return `${Number(v).toLocaleString("fr-FR", { maximumFractionDigits: 2 })} MAD`;
}

export function ResetCompteModal({
  etablissement,
  onFermer,
  onSucces,
}: {
  etablissement: EtablissementReset;
  onFermer: () => void;
  onSucces?: (rapport: Rapport) => void;
}) {
  const [mode, setMode] = useState<ModeReset>("ventes");
  const [apercu, setApercu] = useState<Apercu | null>(null);
  const [apercuChargement, setApercuChargement] = useState(true);
  const [apercuErreur, setApercuErreur] = useState<string | null>(null);
  const [nomSaisi, setNomSaisi] = useState("");
  const [caseConfirmee, setCaseConfirmee] = useState(false);
  const [execution, setExecution] = useState<"idle" | "en_cours">("idle");
  const [executionErreur, setExecutionErreur] = useState<string | null>(null);
  const [rapport, setRapport] = useState<Rapport | null>(null);
  const champNom = useRef<HTMLInputElement>(null);
  const enCours = useRef(false); // anti double-clic strict (référence : survit aux re-rendus)
  const reqSeq = useRef(0); // ignore les réponses d'aperçu obsolètes

  const nomExact = nomSaisi.trim() === etablissement.name;
  const confirmationComplete = nomExact && caseConfirmee;

  const chargerApercu = useCallback(
    async (modeChoisi: ModeReset) => {
      if (!supabase) {
        setApercuChargement(false);
        setApercuErreur("Client Supabase indisponible.");
        return;
      }
      const seq = ++reqSeq.current;
      const { data, error } = await supabase.rpc("admin_reset_establishment_preview", {
        p_establishment_id: etablissement.id,
        p_mode: modeChoisi,
      });
      if (seq !== reqSeq.current) return; // réponse obsolète (mode changé)
      if (error) {
        setApercuErreur(error.message);
        setApercu(null);
      } else {
        setApercu((data ?? null) as Apercu | null);
      }
      setApercuChargement(false);
    },
    [etablissement.id],
  );

  useEffect(() => {
    if (rapport) return; // pas de rechargement après exécution (rapport affiché)
    // Chargement async : les setState ont lieu dans les callbacks de la promesse,
    // pas de manière synchrone dans le corps de l'effet (règle react-hooks).
    void (async () => {
      await chargerApercu(mode);
    })();
  }, [mode, chargerApercu, rapport]);

  function choisirMode(prochain: ModeReset) {
    if (prochain === mode || execution === "en_cours") return;
    setMode(prochain);
    setApercuChargement(true);
    setApercuErreur(null);
    setApercu(null);
    setNomSaisi("");
    setCaseConfirmee(false);
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && execution !== "en_cours") onFermer();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [execution, onFermer]);

  async function confirmer() {
    if (!supabase || !confirmationComplete || enCours.current) return;
    enCours.current = true;
    setExecution("en_cours");
    setExecutionErreur(null);
    const { data, error } = await supabase.rpc("admin_reset_establishment", {
      p_establishment_id: etablissement.id,
      p_mode: mode,
      p_confirm_name: etablissement.name,
      p_final_confirm: true,
    });
    enCours.current = false;
    setExecution("idle");
    if (error) {
      setExecutionErreur(error.message);
      // L'aperçu est périmé (ou l'opération a été annulée) : on le recharge.
      setApercuChargement(true);
      setApercuErreur(null);
      void chargerApercu(mode);
      return;
    }
    const r = (data ?? null) as Rapport | null;
    if (!r || r.ok !== true) {
      setExecutionErreur("Réponse serveur inattendue — opération annulée, aucune donnée modifiée.");
      return;
    }
    setRapport(r);
    onSucces?.(r);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={`Réinitialiser le compte de ${etablissement.name}`}
      onClick={(e) => {
        if (e.target === e.currentTarget && execution !== "en_cours") onFermer();
      }}
    >
      <div className="carte-premium max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-[#8FB59B]/30 bg-[#222B2A] p-5 text-sm text-[#DFE7E2] shadow-2xl sm:p-7">
        {rapport ? (
          /* ------------------------- RAPPORT AVANT/APRÈS ------------------------- */
          <div>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-[#7FBF9E]">Rapport de réinitialisation</p>
                <h2 className="mt-1 text-lg font-extrabold text-[#E8ECE8]">
                  {LIBELLES_MODES[rapport.mode]}
                </h2>
                <p className="mt-1 text-xs text-[#A7B7A8]">
                  {rapport.etablissement.name} · identifiant {rapport.etablissement.id} · exécutée le{" "}
                  {new Date(rapport.executed_at).toLocaleString("fr-FR")}
                </p>
              </div>
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#5D9E7F]/15 text-[#7FBF9E]">
                <Icone tracé={TRACES.bouclier} className="h-5 w-5" />
              </span>
            </div>

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <section className="rounded-xl border border-[#C5716B]/30 bg-[#C5716B]/5 p-4" aria-label="Avant">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#C5716B]">Avant</h3>
                <ul className="mt-2 space-y-1 text-xs">
                  {Object.entries(rapport.avant ?? {})
                    .filter(([, n]) => Number(n) > 0)
                    .map(([t, n]) => (
                      <li key={t} className="flex justify-between gap-2">
                        <span className="text-[#A7B7A8]">{t}</span>
                        <span className="font-semibold">{Number(n).toLocaleString("fr-FR")}</span>
                      </li>
                    ))}
                  {Object.values(rapport.avant ?? {}).every((n) => Number(n) === 0) && (
                    <li className="text-[#A7B7A8]">Aucune donnée opérationnelle.</li>
                  )}
                </ul>
              </section>
              <section className="rounded-xl border border-[#5D9E7F]/30 bg-[#5D9E7F]/5 p-4" aria-label="Après">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#7FBF9E]">Après</h3>
                <ul className="mt-2 space-y-1 text-xs">
                  <li className="flex justify-between gap-2">
                    <span className="text-[#A7B7A8]">Données opérationnelles cibles</span>
                    <span className="font-semibold text-[#7FBF9E]">
                      {Object.values(rapport.apres ?? {}).reduce((a, n) => a + Number(n), 0) === 0 ? "0 — remise à zéro" : "voir détail serveur"}
                    </span>
                  </li>
                  <li className="flex justify-between gap-2">
                    <span className="text-[#A7B7A8]">Factures légales archivées</span>
                    <span className="font-semibold">{Number(rapport.documents_archivees ?? 0).toLocaleString("fr-FR")}</span>
                  </li>
                  <li className="flex justify-between gap-2">
                    <span className="text-[#A7B7A8]">Fichiers (registre) retirés</span>
                    <span className="font-semibold">{Number(rapport.fichiers_registre_retires ?? 0).toLocaleString("fr-FR")}</span>
                  </li>
                  {rapport.stock_remis_a_zero && (
                    <li className="flex justify-between gap-2">
                      <span className="text-[#A7B7A8]">Stock des produits</span>
                      <span className="font-semibold text-[#7FBF9E]">0</span>
                    </li>
                  )}
                </ul>
              </section>
            </div>

            <section className="mt-4 rounded-xl border border-[#8FB59B]/25 bg-[#344440]/40 p-4" aria-label="Données conservées">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#A7B7A8]">Données conservées (vérifiées)</h3>
              <ul className="mt-2 grid gap-1 text-xs sm:grid-cols-2">
                {Object.entries(rapport.conserves_apres ?? {}).map(([c, nApres]) => (
                  <li key={c} className="flex justify-between gap-2">
                    <span className="text-[#A7B7A8]">{c}</span>
                    <span className="font-semibold text-[#7FBF9E]">
                      {Number(nApres).toLocaleString("fr-FR")} (avant : {Number(rapport.conserves_avant?.[c] ?? nApres).toLocaleString("fr-FR")})
                    </span>
                  </li>
                ))}
              </ul>
            </section>

            <p className="mt-4 rounded-lg bg-[#5D9E7F]/10 px-4 py-3 text-xs text-[#7FBF9E]">
              Aucun autre établissement n&apos;a été concerné : chaque suppression était filtrée côté serveur par
              l&apos;identifiant unique de cet établissement. Operation journalisée dans le journal d&apos;audit.
            </p>

            <div className="mt-5 flex justify-end">
              <button type="button" onClick={onFermer} className="btn-or rounded-xl px-5 py-2.5 text-sm">
                Fermer
              </button>
            </div>
          </div>
        ) : (
          /* ------------------- SÉLECTION + APERÇU + CONFIRMATION ------------------- */
          <div>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-[#D6A34D]">Opération sensible — Super Admin</p>
                <h2 className="mt-1 text-lg font-extrabold text-[#E8ECE8]">Réinitialiser le compte</h2>
                <p className="mt-1 text-xs text-[#A7B7A8]">
                  {etablissement.name}
                  {etablissement.slug ? ` · ${etablissement.slug}` : ""} · identifiant{" "}
                  <span className="font-mono">{etablissement.id}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={onFermer}
                disabled={execution === "en_cours"}
                aria-label="Fermer la fenêtre de réinitialisation"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#8FB59B]/40 text-[#A7B7A8] hover:bg-[#344440] disabled:opacity-40"
              >
                ✕
              </button>
            </div>

            {/* Choix du mode */}
            <fieldset className="mt-5" disabled={execution === "en_cours"}>
              <legend className="text-xs font-bold uppercase tracking-wider text-[#A7B7A8]">
                Mode de réinitialisation
              </legend>
              <div className="mt-2 grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Mode de réinitialisation">
                {MODES.map((m) => (
                  <label
                    key={m.cle}
                    className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition ${
                      mode === m.cle
                        ? "border-[#5D9E7F] bg-[#5D9E7F]/10"
                        : "border-[#8FB59B]/25 bg-[#344440]/30 hover:border-[#8FB59B]/50"
                    } ${m.cle === "complet" ? "sm:col-span-2" : ""}`}
                  >
                    <input
                      type="radio"
                      name="mode-reset"
                      value={m.cle}
                      checked={mode === m.cle}
                      onChange={() => choisirMode(m.cle)}
                      className="mt-1 h-4 w-4 accent-[#5D9E7F]"
                      aria-label={m.titre}
                    />
                    <span>
                      <span className="flex items-center gap-2 text-sm font-semibold text-[#E8ECE8]">
                        <Icone tracé={TRACES[m.cle]} className="h-4 w-4 text-[#8FB59B]" />
                        {m.titre}
                      </span>
                      <span className="mt-1 block text-xs leading-relaxed text-[#A7B7A8]">{m.detal}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>

            {/* Aperçu serveur */}
            <section className="mt-5 rounded-xl border border-[#8FB59B]/25 bg-[#344440]/30 p-4" aria-label="Aperçu serveur" aria-busy={apercuChargement}>
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#A7B7A8]">
                Aperçu serveur — {LIBELLES_MODES[mode]}
              </h3>
              {apercuChargement && (
                <p className="mt-2 text-xs text-[#A7B7A8]" role="status">Chargement des compteurs réels…</p>
              )}
              {apercuErreur && (
                <p className="mt-2 rounded-lg bg-[#C5716B]/10 px-3 py-2 text-xs text-[#C5716B]" role="alert">
                  Aperçu impossible : {apercuErreur}
                </p>
              )}
              {apercu && !apercuChargement && (
                <>
                  <dl className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-3 lg:grid-cols-6">
                    {(
                      [
                        ["Ventes", apercu.compteurs?.ventes],
                        ["Lignes de ventes", apercu.compteurs?.lignes_ventes],
                        ["Documents", apercu.compteurs?.documents],
                        ["Chèques", apercu.compteurs?.cheques],
                        ["Mouvements stock", apercu.compteurs?.mouvements_stock],
                        ["Fichiers", apercu.compteurs?.fichiers],
                        ...(mode === "ventes"
                          ? ([
                              ["Factures liées (archivées)", apercu.compteurs?.factures_lien_ventes],
                              ["Interventions liées", apercu.compteurs?.interventions_lien_ventes],
                            ] as [string, number | undefined][])
                          : []),
                      ] as [string, number | undefined][]
                    ).map(([libelle, valeur]) => (
                      <div key={libelle} className="rounded-lg bg-[#252D2D] px-3 py-2">
                        <dt className="text-[10px] uppercase tracking-wide text-[#A7B7A8]">{libelle}</dt>
                        <dd className="mt-0.5 text-base font-extrabold text-[#E8ECE8]">
                          {Number(valeur ?? 0).toLocaleString("fr-FR")}
                        </dd>
                      </div>
                    ))}
                  </dl>
                  {Object.keys(apercu.montants ?? {}).length > 0 && (
                    <p className="mt-2 text-xs text-[#A7B7A8]">
                      Montants concernés :{" "}
                      {Object.entries(apercu.montants)
                        .map(([k, v]) => `${k.replace(/_/g, " ")} ${fmtMontant(v)}`)
                        .join(" · ")}
                    </p>
                  )}
                  {apercu.bloque && (
                    <div className="mt-3 rounded-lg border border-[#C5716B]/40 bg-[#C5716B]/10 px-3 py-2 text-xs text-[#C5716B]" role="alert">
                      <p className="flex items-center gap-2 font-semibold">
                        <Icone tracé={TRACES.alerte} className="h-4 w-4" /> Périmètre non réinitialisable en ce mode :
                      </p>
                      <ul className="mt-1 list-inside list-disc">
                        {(apercu.bloqueurs ?? []).map((b) => (
                          <li key={b.code}>{b.detail}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  <p className="mt-3 text-[10px] font-bold uppercase tracking-wide text-[#7FBF9E]">Données conservées</p>
                  <ul className="mt-1 grid gap-1 text-xs text-[#A7B7A8] sm:grid-cols-2" aria-label="Données conservées">
                    {(apercu.conserves ?? []).map((c: string) => (
                      <li key={c} className="flex items-start gap-1.5">
                        <span aria-hidden className="mt-0.5 text-[#5D9E7F]">✓</span>
                        {c}
                      </li>
                    ))}
                  </ul>
                  <ul className="mt-2 space-y-1" aria-label="Avertissements">
                    {(apercu.avertissements ?? []).map((a) => (
                      <li key={a} className="flex items-start gap-2 rounded-lg bg-[#D6A34D]/10 px-3 py-1.5 text-xs text-[#F0DCAE]">
                        <Icone tracé={TRACES.alerte} className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        {a}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </section>

            {/* Double confirmation */}
            <section className="mt-5 rounded-xl border border-[#C5716B]/35 bg-[#C5716B]/5 p-4" aria-label="Confirmation">
              <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#C5716B]">
                <Icone tracé={TRACES.alerte} className="h-4 w-4" />
                Double confirmation obligatoire
              </h3>
              <p className="mt-2 text-xs leading-relaxed text-[#DFE7E2]">
                Cette opération remet à zéro les données sélectionnées de <strong>{etablissement.name}</strong>{" "}
                uniquement. <strong>Aucun autre établissement ne sera concerné.</strong> Les catalogue produits,
                comptes, rôles, permissions, forfait et clients/fournisseurs sont conservés ; les factures légales
                sont archivées de manière sécurisée.
              </p>
              <label className="mt-3 block text-xs text-[#A7B7A8]">
                Saisissez le nom exact de l&apos;établissement : <strong className="text-[#E8ECE8]">{etablissement.name}</strong>
                <input
                  ref={champNom}
                  type="text"
                  value={nomSaisi}
                  onChange={(e) => setNomSaisi(e.target.value)}
                  disabled={execution === "en_cours" || !apercu || apercu.bloque}
                  autoComplete="off"
                  placeholder={etablissement.name}
                  aria-label={`Nom exact de l'établissement à réinitialiser (saisie : ${etablissement.name})`}
                  aria-invalid={nomSaisi.length > 0 && !nomExact}
                  className="champ mt-1 min-h-11 w-full"
                />
                {nomSaisi.length > 0 && !nomExact && (
                  <span className="mt-1 block text-[11px] text-[#C5716B]" role="alert">
                    Le nom saisi ne correspond pas exactement.
                  </span>
                )}
              </label>
              <label className="mt-3 flex cursor-pointer items-start gap-2 text-xs text-[#DFE7E2]">
                <input
                  type="checkbox"
                  checked={caseConfirmee}
                  onChange={(e) => setCaseConfirmee(e.target.checked)}
                  disabled={execution === "en_cours" || !apercu || apercu.bloque}
                  className="mt-0.5 h-4 w-4 accent-[#C5716B]"
                />
                Je confirme avoir vérifié l&apos;aperçu serveur et je comprends que cette opération est
                irréversible pour les données cibles de cet établissement.
              </label>
            </section>

            {executionErreur && (
              <p className="mt-4 rounded-lg bg-[#C5716B]/10 px-4 py-3 text-xs text-[#C5716B]" role="alert">
                {executionErreur} — aucune donnée n&apos;a été modifiée (annulation complète).
              </p>
            )}

            {/* Actions */}
            <div className="mt-5 flex flex-col-reverse items-stretch justify-end gap-2 sm:flex-row sm:items-center">
              <button
                type="button"
                onClick={onFermer}
                disabled={execution === "en_cours"}
                className="min-h-11 rounded-xl border border-[#8FB59B]/40 px-5 py-2.5 text-sm text-[#DFE7E2] hover:bg-[#344440] disabled:opacity-40"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={() => void confirmer()}
                disabled={
                  execution === "en_cours" ||
                  apercuChargement ||
                  !apercu ||
                  apercu.bloque ||
                  !confirmationComplete
                }
                className="min-h-11 rounded-xl bg-gradient-to-b from-[#C5716B] to-[#a95a55] px-5 py-2.5 text-sm font-semibold text-white shadow-[0_3px_0_#7c3f3b] transition hover:brightness-110 active:translate-y-px disabled:cursor-not-allowed disabled:opacity-40"
                aria-label={`Confirmer la réinitialisation : ${LIBELLES_MODES[mode]} de ${etablissement.name}`}
              >
                {execution === "en_cours" ? "Réinitialisation en cours…" : "Confirmer la réinitialisation"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
