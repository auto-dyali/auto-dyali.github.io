"use client";

/**
 * MODALE DE RÈGLEMENT DES CRÉDITS CLIENTS — moteur partagé.
 *
 * Utilisée à la fois par la Gestion Clients et par le POS (« Crédits clients
 * en attente »). Elle affiche les dettes réelles (ventes non soldées), laisse
 * choisir UN, DEUX, PLUSIEURS ou TOUS les véhicules, autorise le règlement
 * partiel ou total, montre la répartition exacte avant confirmation, puis
 * délègue l'écriture au service partagé `customer-credit-settlement.service`
 * (RPC transactionnelle `pos_regler_credits_client`, idempotente).
 *
 * Aucune règle commerciale n'est recalculée ici : le serveur fait foi.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChampDateFr } from "@/components/ui/champ-date-fr";
import { afMAD } from "@/modules/new-pos/core/money.ts";
import {
  listerCreditsClient,
  agregatsVentesClient,
  reglerCredits,
  totalAlloue,
  type CreditVente,
  type CreditVehicule,
  type CreditsClient,
  type ModeReglement,
  type ResultatReglement,
} from "@/modules/new-pos/services/customer-credit-settlement.service.ts";
import { supabase } from "@/lib/supabase-browser";

type Props = {
  clientId: string;
  clientNom: string;
  onClose: () => void;
  /** Appelé après un règlement réussi (rafraîchissement des listes). */
  onReglé: () => void;
};

type Vue = "selection" | "confirmation" | "recu";

const MODES: { cle: ModeReglement; label: string; differe?: boolean }[] = [
  { cle: "cash", label: "Espèces" },
  { cle: "card", label: "Carte" },
  { cle: "transfer", label: "Virement" },
  { cle: "cheque", label: "Chèque (différé)", differe: true },
];

function nouvelleCleIdempotence(): string {
  try {
    if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  } catch { /* ancien navigateur */ }
  return `regl-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("fr-FR");
}

/** Alerte d'échéance réelle : proche (≤ 7 j) ou en retard. Jamais inventée. */
function alerteEcheance(echeance: string | null): { label: string; classe: string } | null {
  if (!echeance) return null;
  const d = new Date(echeance);
  if (Number.isNaN(d.getTime())) return null;
  const auj = new Date();
  const jours = Math.ceil((d.getTime() - auj.getTime()) / 86400000);
  if (jours < 0) return { label: `En retard (${Math.abs(jours)} j)`, classe: "bg-[#C5716B]/20 text-[#E8A49F]" };
  if (jours <= 7) return { label: `Échéance proche (${jours} j)`, classe: "bg-[#D6B66F]/20 text-[#F2D58A]" };
  return { label: `Échéance ${formatDate(echeance)}`, classe: "bg-[#8FB59B]/15 text-[#DFE7E2]" };
}

export function ReglementCreditsModal({ clientId, clientNom, onClose, onReglé }: Props) {
  const [credits, setCredits] = useState<CreditsClient | null>(null);
  const [agregats, setAgregats] = useState<{ totalVentesCent: number; totalPayeCent: number } | null>(null);
  const [dernierReglement, setDernierReglement] = useState<{ montant: number; methode: string; date: string } | null>(null);
  const [chargement, setChargement] = useState(true);
  const [erreurChargement, setErreurChargement] = useState<string | null>(null);

  const [vue, setVue] = useState<Vue>("selection");
  const [ventesChoisies, setVentesChoisies] = useState<Set<string>>(new Set());
  const [montants, setMontants] = useState<Record<string, number>>({}); // centimes par vente
  const [methode, setMethode] = useState<ModeReglement>("cash");
  const [saving, setSaving] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  // Détails du chèque (règlement différé → registre central `cheques`, statut
  // initial `en_attente`). Obligatoires quand le mode « chèque » est choisi.
  const [chequeNumero, setChequeNumero] = useState("");
  const [chequeBanque, setChequeBanque] = useState("");
  const [chequeTitulaire, setChequeTitulaire] = useState("");
  const [chequeEmission, setChequeEmission] = useState("");
  const [chequeEcheance, setChequeEcheance] = useState("");
  const [resultat, setResultat] = useState<ResultatReglement | null>(null);
  const cleIdempotence = useRef<string>(nouvelleCleIdempotence());

  const charger = useCallback(async () => {
    setChargement(true);
    setErreurChargement(null);
    const { credits: c, erreur: e1 } = await listerCreditsClient(clientId);
    setCredits(c);
    if (e1) setErreurChargement(e1);
    const { totalVentesCent, totalPayeCent } = await agregatsVentesClient(clientId);
    setAgregats({ totalVentesCent, totalPayeCent });
    // Dernier règlement (best effort : table payments via les ventes du client).
    try {
      if (supabase) {
        const { data } = await supabase
          .from("payments")
          .select("amount, paid_at, method, sales!inner(client_id)")
          .eq("sales.client_id", clientId)
          .order("paid_at", { ascending: false })
          .limit(1);
        const ligne = (data ?? [])[0] as { amount: number; paid_at: string; method: string } | undefined;
        if (ligne) setDernierReglement({ montant: Number(ligne.amount), methode: ligne.method, date: ligne.paid_at });
      }
    } catch { /* non bloquant */ }
    setChargement(false);
  }, [clientId]);

  useEffect(() => {
    const timer = window.setTimeout(() => void charger(), 0);
    return () => window.clearTimeout(timer);
  }, [charger]);

  // Toutes les ventes réglables (reste > 0), vehicles + sans véhicule.
  const ventesReglables = useMemo(() => {
    if (!credits) return [] as (CreditVente & { vehiculeLabel: string | null })[];
    const avecVehicule = credits.vehicules.flatMap((v) =>
      v.ventes.filter((x) => x.resteCent > 0).map((x) => ({ ...x, vehiculeLabel: `${v.brand} ${v.model} · ${v.plate}` })),
    );
    const sansVehicule = credits.ventesSansVehicule
      .filter((x) => x.resteCent > 0)
      .map((x) => ({ ...x, vehiculeLabel: null }));
    return [...avecVehicule, ...sansVehicule];
  }, [credits]);

  const vehiculesAvecCredit = useMemo(
    () => (credits?.vehicules ?? []).filter((v) => v.creditRestantCent > 0),
    [credits],
  );

  const totalCreditCent = credits?.totalCreditCent ?? 0;
  const nbVehiculesAvecCredit = vehiculesAvecCredit.length;

  function basculerVente(saleId: string) {
    setVentesChoisies((prec) => {
      const suivant = new Set(prec);
      if (suivant.has(saleId)) suivant.delete(saleId);
      else suivant.add(saleId);
      return suivant;
    });
  }

  function basculerVehicule(vehicule: CreditVehicule) {
    const ids = vehicule.ventes.filter((x) => x.resteCent > 0).map((x) => x.saleId);
    setVentesChoisies((prec) => {
      const suivant = new Set(prec);
      const tousChoisis = ids.every((id) => suivant.has(id));
      for (const id of ids) {
        if (tousChoisis) suivant.delete(id);
        else suivant.add(id);
      }
      return suivant;
    });
  }

  function toutSelectionner() {
    setVentesChoisies(new Set(ventesReglables.map((v) => v.saleId)));
  }

  function reglementTotalSelection() {
    // Pré-remplit chaque vente choisie avec son reste dû (règlement total).
    setMontants((prec) => {
      const suivant = { ...prec };
      for (const v of ventesReglables) {
        if (ventesChoisies.has(v.saleId)) suivant[v.saleId] = v.resteCent;
      }
      return suivant;
    });
    setVue("confirmation");
  }

  function reglerTousLesVehicules() {
    const ids = vehiculesAvecCredit.flatMap((v) => v.ventes.filter((x) => x.resteCent > 0).map((x) => x.saleId));
    setVentesChoisies(new Set(ids));
    setMontants((prec) => {
      const suivant = { ...prec };
      for (const v of ventesReglables) {
        if (ids.includes(v.saleId)) suivant[v.saleId] = v.resteCent;
      }
      return suivant;
    });
    setVue("confirmation");
  }

  const selections = useMemo(
    () => ventesReglables.filter((v) => ventesChoisies.has(v.saleId)),
    [ventesReglables, ventesChoisies],
  );

  const allocations = useMemo(
    () => selections.map((v) => ({ saleId: v.saleId, montantCent: Math.max(0, Math.round(montants[v.saleId] ?? v.resteCent)) })),
    [selections, montants],
  );

  const totalAlloueCent = totalAlloue(allocations);
  const resteApresCent = Math.max(0, totalCreditCent - totalAlloueCent);
  const methodeDifferee = MODES.find((m) => m.cle === methode)?.differe === true;

  async function confirmer() {
    if (saving) return;
    // Un règlement par chèque exige numéro + banque (registre central `cheques`).
    if (methode === "cheque" && (!chequeNumero.trim() || !chequeBanque.trim())) {
      setErreur("Chèque : numéro et banque obligatoires.");
      return;
    }
    setSaving(true);
    setErreur(null);
    try {
      const res = await reglerCredits(
        {
          clientId, allocations, methode, idempotenceKey: cleIdempotence.current,
          cheque: methode === "cheque" ? {
            numero: chequeNumero,
            banque: chequeBanque,
            titulaire: chequeTitulaire || undefined,
            dateEmission: chequeEmission || undefined,
            echeance: chequeEcheance || undefined,
          } : undefined,
        },
        selections,
      );
      if (!res.ok || !res.resultat) {
        setErreur(res.erreur ?? "Règlement refusé.");
        setSaving(false);
        return;
      }
      setResultat(res.resultat);
      setVue("recu");
      onReglé();
      await charger();
      setSaving(false);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Règlement impossible.");
      setSaving(false);
    }
  }

  function reimprimerRecu() {
    if (!resultat) return;
    const lignes = resultat.reglements.map((r) =>
      `<tr><td>${r.reference}</td><td style="text-align:center">${r.vehicle_id ? "Oui" : "Non"}</td>` +
      `<td style="text-align:right">${Number(r.paye_avant).toFixed(2)}</td>` +
      `<td style="text-align:right">${Number(r.montant).toFixed(2)}</td>` +
      `<td style="text-align:right">${Number(r.paye_apres).toFixed(2)}</td>` +
      `<td style="text-align:right">${Number(r.reste_apres).toFixed(2)}</td></tr>`,
    ).join("");
    const fenetre = window.open("", "_blank", "width=720,height=840");
    if (!fenetre) return;
    fenetre.document.write(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Reçu de règlement</title>
<style>body{font-family:ui-sans-serif,system-ui;font-size:13px;width:660px;margin:28px auto;color:#111}
h1{font-size:20px;margin:0}table{width:100%;border-collapse:collapse;margin-top:14px}
td,th{padding:6px;border-bottom:1px solid #ddd;text-align:left}.tot{margin-top:14px;margin-left:auto;width:260px}
.tot div{display:flex;justify-content:space-between;padding:3px 0}.muted{color:#666;font-size:12px}</style></head><body>
<h1>Reçu de règlement de crédit</h1>
<p class="muted">Client : ${clientNom} — ${new Date().toLocaleString("fr-FR")} — Mode : ${methode}</p>
<table><thead><tr><th>Vente</th><th>Véhicule</th><th>Payé avant</th><th>Règlement</th><th>Payé après</th><th>Reste</th></tr></thead>
<tbody>${lignes}</tbody></table>
<div class="tot">
<div><span>Total réglé</span><span>${Number(resultat.total_regle).toFixed(2)} DH</span></div>
<div><span>Encaissé</span><span>${Number(resultat.total_encaisse).toFixed(2)} DH</span></div>
<div><span>Nouveau solde client</span><span>${Number(resultat.solde_client).toFixed(2)} DH</span></div>
</div>
<p class="muted">AUTO DYALI — reçu de règlement (ne constituent pas une nouvelle vente).</p></body></html>`);
    fenetre.document.close();
    fenetre.focus();
    fenetre.print();
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto overscroll-contain bg-black/75 p-3 sm:p-6" role="dialog" aria-modal="true" aria-label="Règlement des crédits clients">
      <div className="carte my-2 w-full max-w-5xl p-4 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs uppercase tracking-[0.2em] text-[#A7B7A8]">Règlement de crédit</p>
            <h2 className="titre-or mt-1 text-xl font-extrabold">{clientNom}</h2>
          </div>
          <button type="button" onClick={onClose} className="text-2xl text-[#A7B7A8]" aria-label="Fermer">×</button>
        </div>

        {/* Historique financier consolidé */}
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
          <div className="rounded-lg bg-[#344440]/50 p-3">
            <p className="text-[10px] uppercase text-[#A7B7A8]">Total ventes</p>
            <p className="mt-1 text-sm font-bold text-[#E8ECE8]">{agregats ? afMAD(agregats.totalVentesCent) : "…"}</p>
          </div>
          <div className="rounded-lg bg-[#344440]/50 p-3">
            <p className="text-[10px] uppercase text-[#A7B7A8]">Total encaissé</p>
            <p className="mt-1 text-sm font-bold text-[#7FBF9E]">{agregats ? afMAD(agregats.totalPayeCent) : "…"}</p>
          </div>
          <div className="rounded-lg bg-[#344440]/50 p-3">
            <p className="text-[10px] uppercase text-[#A7B7A8]">Crédit restant</p>
            <p className="mt-1 text-sm font-bold text-[#D6B66F]">{afMAD(totalCreditCent)}</p>
          </div>
          <div className="rounded-lg bg-[#344440]/50 p-3">
            <p className="text-[10px] uppercase text-[#A7B7A8]">Véhicules avec crédit</p>
            <p className="mt-1 text-sm font-bold text-[#E8ECE8]">{nbVehiculesAvecCredit}</p>
          </div>
          <div className="rounded-lg bg-[#344440]/50 p-3">
            <p className="text-[10px] uppercase text-[#A7B7A8]">Dernier règlement</p>
            <p className="mt-1 text-sm font-bold text-[#E8ECE8]">
              {dernierReglement ? `${afMAD(Math.round(dernierReglement.montant * 100))} · ${formatDate(dernierReglement.date)}` : "—"}
            </p>
          </div>
        </div>

        {erreurChargement && <p role="alert" className="mt-3 rounded-lg bg-[#C5716B]/15 px-3 py-2 text-sm text-[#C5716B]">{erreurChargement}</p>}

        {chargement ? (
          <p className="py-10 text-center text-sm text-[#A7B7A8]">Chargement des crédits…</p>
        ) : vue === "selection" ? (
          <div className="mt-4 space-y-4">
            {totalCreditCent <= 0 && (
              <p className="rounded-lg bg-[#5D9E7F]/10 px-4 py-3 text-sm text-[#7FBF9E]">Aucun crédit en attente pour ce client.</p>
            )}

            {/* Flotte : véhicules avec crédit */}
            {vehiculesAvecCredit.length > 0 && (
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[10px] uppercase tracking-[0.15em] text-[#A7B7A8]">Véhicules avec crédit ({vehiculesAvecCredit.length})</p>
                  <div className="flex gap-2">
                    <button type="button" onClick={toutSelectionner} className="btn-sec px-3 py-1.5 text-xs">Tout sélectionner</button>
                    <button type="button" onClick={reglerTousLesVehicules} className="btn-or px-3 py-1.5 text-xs">Régler tous les véhicules</button>
                  </div>
                </div>
                <ul className="mt-2 space-y-2">
                  {vehiculesAvecCredit.map((v) => {
                    const alerte = alerteEcheance(v.echeance);
                    return (
                      <li key={v.id} className="rounded-lg border border-[#8FB59B]/15 bg-[#344440]/40 p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="flex min-w-0 items-center gap-2">
                            <input
                              type="checkbox"
                              className="h-5 w-5"
                              checked={v.ventes.filter((x) => x.resteCent > 0).every((x) => ventesChoisies.has(x.saleId))}
                              onChange={() => basculerVehicule(v)}
                              aria-label={`Sélectionner les ventes du véhicule ${v.plate}`}
                            />
                            <span className="min-w-0">
                              <span className="block truncate text-sm font-semibold text-[#E8ECE8]">{v.brand} {v.model}</span>
                              <span className="block font-mono text-xs text-[#A7B7A8]">{v.plate}</span>
                            </span>
                          </label>
                          <div className="flex items-center gap-2">
                            {alerte && <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${alerte.classe}`}>{alerte.label}</span>}
                            <span className="text-sm font-bold text-[#D6B66F]">{afMAD(v.creditRestantCent)}</span>
                          </div>
                        </div>
                        {/* Ventes du véhicule */}
                        <ul className="mt-2 space-y-1 border-t border-[#8FB59B]/10 pt-2">
                          {v.ventes.filter((x) => x.resteCent > 0).map((x) => (
                            <li key={x.saleId} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <label className="flex items-center gap-2">
                                <input type="checkbox" className="h-4 w-4" checked={ventesChoisies.has(x.saleId)} onChange={() => basculerVente(x.saleId)} aria-label={`Sélectionner la vente ${x.reference}`} />
                                <span className="text-[#DFE7E2]">{x.reference}{x.interventionReference ? ` · interv. ${x.interventionReference}` : ""}</span>
                              </label>
                              <span className="text-[#A7B7A8]">reste {afMAD(x.resteCent)}</span>
                            </li>
                          ))}
                        </ul>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {/* Ventes sans véhicule associé */}
            {credits && credits.ventesSansVehicule.filter((x) => x.resteCent > 0).length > 0 && (
              <div>
                <p className="text-[10px] uppercase tracking-[0.15em] text-[#A7B7A8]">Ventes sans véhicule associé</p>
                <ul className="mt-2 space-y-1">
                  {credits.ventesSansVehicule.filter((x) => x.resteCent > 0).map((x) => (
                    <li key={x.saleId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#344440]/40 px-3 py-2 text-xs">
                      <label className="flex items-center gap-2">
                        <input type="checkbox" className="h-4 w-4" checked={ventesChoisies.has(x.saleId)} onChange={() => basculerVente(x.saleId)} aria-label={`Sélectionner la vente ${x.reference}`} />
                        <span className="text-[#DFE7E2]">{x.reference}{x.interventionReference ? ` · interv. ${x.interventionReference}` : ""}</span>
                      </label>
                      <span className="text-[#A7B7A8]">reste {afMAD(x.resteCent)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {ventesChoisies.size > 0 && (
              <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#8FB59B]/20 bg-[#2C3735] p-3">
                <p className="text-sm text-[#DFE7E2]">
                  {ventesChoisies.size} vente(s) sélectionnée(s) · <span className="font-bold text-[#D6B66F]">{afMAD(ventesReglables.filter((v) => ventesChoisies.has(v.saleId)).reduce((s, v) => s + v.resteCent, 0))}</span>
                </p>
                <button type="button" onClick={reglementTotalSelection} className="btn-or min-h-11 px-5 py-2 text-sm">Régler la sélection</button>
              </div>
            )}
          </div>
        ) : vue === "confirmation" ? (
          <div className="mt-4 space-y-4">
            <p className="text-[10px] uppercase tracking-[0.15em] text-[#A7B7A8]">Répartition avant confirmation (modifiable)</p>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-xs">
                <thead className="bg-[#344440]/50 text-[10px] uppercase text-[#A7B7A8]">
                  <tr>
                    <th className="px-3 py-2">Vente</th>
                    <th className="px-3 py-2">Véhicule</th>
                    <th className="px-3 py-2 text-right">Initial</th>
                    <th className="px-3 py-2 text-right">Déjà payé</th>
                    <th className="px-3 py-2 text-right">Reste dû</th>
                    <th className="px-3 py-2 text-right">Affecté au règlement</th>
                    <th className="px-3 py-2 text-right">Nouveau solde</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#8FB59B]/10">
                  {selections.map((v) => {
                    const affecte = Math.max(0, Math.round(montants[v.saleId] ?? v.resteCent));
                    const nouveauSolde = Math.max(0, v.resteCent - affecte);
                    return (
                      <tr key={v.saleId}>
                        <td className="px-3 py-2 text-[#DFE7E2]">
                          {v.reference}
                          {v.interventionReference && <span className="block text-[10px] text-[#A7B7A8]">interv. {v.interventionReference}</span>}
                        </td>
                        <td className="px-3 py-2 text-[#A7B7A8]">{v.vehiculeLabel ?? "Sans véhicule"}</td>
                        <td className="px-3 py-2 text-right text-[#DFE7E2]">{afMAD(v.totalCent)}</td>
                        <td className="px-3 py-2 text-right text-[#7FBF9E]">{afMAD(v.payeCent)}</td>
                        <td className="px-3 py-2 text-right text-[#D6B66F]">{afMAD(v.resteCent)}</td>
                        <td className="px-3 py-2 text-right">
                          <input
                            type="number" min="0" step="0.01"
                            className="champ min-h-9 w-28 text-right"
                            value={(affecte / 100).toFixed(2)}
                            onChange={(e) => setMontants((p) => ({ ...p, [v.saleId]: Math.round((Number(e.target.value) || 0) * 100) }))}
                            aria-label={`Montant affecté à la vente ${v.reference}`}
                          />
                        </td>
                        <td className="px-3 py-2 text-right font-bold text-[#E8ECE8]">{afMAD(nouveauSolde)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="text-[10px] uppercase tracking-[0.15em] text-[#A7B7A8]">Mode de règlement</p>
                <div className="mt-1 flex flex-wrap gap-2">
                  {MODES.map((m) => (
                    <button
                      key={m.cle} type="button" aria-pressed={methode === m.cle}
                      onClick={() => setMethode(m.cle)}
                      className={`min-h-11 rounded-lg border px-3 py-2 text-xs font-bold ${methode === m.cle ? "border-[#D6B66F] bg-[#D6B66F]/15 text-[#F2D58A]" : "border-[#8FB59B]/25 text-[#DFE7E2]"}`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
                {methodeDifferee && (
                  <p className="mt-2 max-w-md text-[11px] text-[#F2D58A]">
                    Chèque différé : le paiement est tracé mais <strong>non compté comme encaissé</strong> ; le crédit reste dû jusqu&apos;à l&apos;encaissement du chèque (confirmé dans le module CHÈQUES par un manager).
                  </p>
                )}
                {methode === "cheque" && (
                  <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2" aria-label="Informations du chèque">
                    <label className="text-[11px] text-[#A7B7A8]">
                      Numéro du chèque *
                      <input type="text" className="champ mt-1 min-h-10 w-full" value={chequeNumero}
                        onChange={(e) => setChequeNumero(e.target.value)} aria-label="Numéro du chèque" />
                    </label>
                    <label className="text-[11px] text-[#A7B7A8]">
                      Banque *
                      <input type="text" className="champ mt-1 min-h-10 w-full" value={chequeBanque}
                        onChange={(e) => setChequeBanque(e.target.value)} aria-label="Banque du chèque" />
                    </label>
                    <label className="text-[11px] text-[#A7B7A8]">
                      Titulaire
                      <input type="text" className="champ mt-1 min-h-10 w-full" value={chequeTitulaire}
                        onChange={(e) => setChequeTitulaire(e.target.value)} aria-label="Titulaire du chèque" placeholder="Défaut : nom du client" />
                    </label>
                    <div className="text-[11px] text-[#A7B7A8]">
                      <span className="mb-1 block">Date d&apos;émission</span>
                      <ChampDateFr value={chequeEmission} onChange={setChequeEmission} inputClassName="champ mt-1 min-h-10 w-full pr-10" ariaLabel="Date d'émission du chèque" />
                    </div>
                    <div className="text-[11px] text-[#A7B7A8]">
                      <span className="mb-1 block">Échéance</span>
                      {/* Cohérence : une échéance antérieure à l'émission est impossible. */}
                      <ChampDateFr value={chequeEcheance} onChange={setChequeEcheance} min={chequeEmission || undefined} inputClassName="champ mt-1 min-h-10 w-full pr-10" ariaLabel="Échéance du chèque" />
                    </div>
                    <p className="sm:col-span-2 text-[10px] text-[#A7B7A8]">
                      Le chèque est créé dans le registre central <code>cheques</code> (statut « en attente »), relié au client et à la vente.
                      Il ne sera compté comme encaissé qu&apos;après confirmation de l&apos;encaissement effectif dans le module CHÈQUES.
                    </p>
                  </div>
                )}
              </div>
              <div className="text-right">
                <p className="text-xs text-[#A7B7A8]">Total affecté</p>
                <p className="text-lg font-extrabold text-[#D6B66F]">{afMAD(totalAlloueCent)}</p>
                <p className="text-xs text-[#A7B7A8]">Nouveau solde client : {afMAD(resteApresCent)}</p>
              </div>
            </div>

            {erreur && <p role="alert" className="rounded-lg bg-[#C5716B]/15 px-3 py-2 text-sm text-[#C5716B]">{erreur}</p>}

            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => setVue("selection")} className="btn-sec min-h-11 px-4 py-2 text-sm">Retour</button>
              <button type="button" onClick={() => void confirmer()} disabled={saving || totalAlloueCent <= 0} className="btn-or min-h-11 px-6 py-2 text-sm disabled:opacity-40">
                {saving ? "Enregistrement…" : methodeDifferee ? "Tracer le chèque" : "Valider le règlement"}
              </button>
            </div>
          </div>
        ) : (
          /* ---- Reçu ---- */
          <div className="mt-4 space-y-4">
            <p className="rounded-lg bg-[#5D9E7F]/10 px-4 py-3 text-sm text-[#7FBF9E]">
              Règlement enregistré{methodeDifferee ? " (chèque différé — non encaissé)" : ""}.
            </p>
            {resultat && (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] text-left text-xs">
                  <thead className="bg-[#344440]/50 text-[10px] uppercase text-[#A7B7A8]">
                    <tr>
                      <th className="px-3 py-2">Vente</th>
                      <th className="px-3 py-2 text-right">Payé avant</th>
                      <th className="px-3 py-2 text-right">Règlement</th>
                      <th className="px-3 py-2 text-right">Payé après</th>
                      <th className="px-3 py-2 text-right">Reste</th>
                      <th className="px-3 py-2">Statut</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#8FB59B]/10">
                    {resultat.reglements.map((r) => (
                      <tr key={r.sale_id}>
                        <td className="px-3 py-2 text-[#DFE7E2]">{r.reference}</td>
                        <td className="px-3 py-2 text-right text-[#7FBF9E]">{afMAD(Math.round(r.paye_avant * 100))}</td>
                        <td className="px-3 py-2 text-right text-[#D6B66F]">{afMAD(Math.round(r.montant * 100))}</td>
                        <td className="px-3 py-2 text-right text-[#E8ECE8]">{afMAD(Math.round(r.paye_apres * 100))}</td>
                        <td className="px-3 py-2 text-right text-[#DFE7E2]">{afMAD(Math.round(r.reste_apres * 100))}</td>
                        <td className="px-3 py-2 text-[#A7B7A8]">{r.nouveau_statut}{r.compte_comme_encaisse ? "" : " (différé)"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="mt-2 text-right text-sm text-[#DFE7E2]">
                  Encaissé : <strong className="text-[#7FBF9E]">{afMAD(Math.round(resultat.total_encaisse * 100))}</strong> ·
                  Nouveau solde client : <strong className="text-[#D6B66F]">{afMAD(Math.round(resultat.solde_client * 100))}</strong>
                </p>
              </div>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" onClick={reimprimerRecu} className="btn-sec min-h-11 px-4 py-2 text-sm">Réimprimer le reçu</button>
              <button type="button" onClick={onClose} className="btn-or min-h-11 px-6 py-2 text-sm">Fermer</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}