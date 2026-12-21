"use client";

/**
 * FICHE DÉTAILLÉE PAR VÉHICULE.
 *
 * N'affiche que les données du véhicule sélectionné : identité du client,
 * immatriculation/marque/modèle, historique complet des ventes (produits,
 * quantités, prix, TTC), historique des règlements, interventions (nouveau
 * module `interventions` / `intervention_items`, dépliables pièce par pièce),
 * factures/reçus et crédit restant du véhicule.
 *
 * Les montants dus proviennent des ventes réellement non soldées ; l'intervention
 * explique l'origine de la facture mais ne crée jamais une deuxième créance.
 */

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase-browser";
import { afMAD } from "@/modules/new-pos/core/money.ts";

type Props = {
  clientId: string;
  clientNom: string;
  vehiculeId: string;
  onClose: () => void;
  onRegler: () => void;
};

type Vehicule = { id: string; plate: string; brand: string; model: string; year: number | null };
type Vente = {
  id: string; reference: string; status: string; total: number; paid_total: number; created_at: string;
  items: { label: string; quantity: number; unit_price: number; tax_rate: number; discount: number }[];
  payments: { method: string; amount: number; paid_at: string }[];
};
type Intervention = {
  id: string; reference_code: string; daily_number: number; type_intervention: string; status: string;
  parts_total: number; labor_total: number; tax_total: number; grand_total: number; sale_id: string | null;
  created_at: string;
  items: { kind: string; label: string; quantity: number; unit_price: number; line_total: number }[];
};
type Facture = { id: string; number: string; total: number; issued_at: string; sale_id: string };

const STATUTS_INTERVENTION: Record<string, string> = {
  brouillon: "Brouillon", en_cours: "En cours", en_pause: "En pause", terminee: "Terminée",
  soumise_manager: "Soumise", validee: "Validée", a_encaisser: "À encaisser", payee: "Payée",
  annulee: "Annulée", refusee: "Refusée",
};

export function FicheVehiculeModal({ clientNom, vehiculeId, onClose, onRegler }: Props) {
  const [vehicule, setVehicule] = useState<Vehicule | null>(null);
  const [ventes, setVentes] = useState<Vente[]>([]);
  const [interventions, setInterventions] = useState<Intervention[]>([]);
  const [factures, setFactures] = useState<Facture[]>([]);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [interventionOuverte, setInterventionOuverte] = useState<string | null>(null);

  useEffect(() => {
    let vivant = true;
    (async () => {
      if (!supabase) { setErreur("Supabase non configuré."); setChargement(false); return; }
      setChargement(true);
      setErreur(null);
      try {
        const [vehReq, ventesReq, interReq] = await Promise.all([
          supabase.from("vehicles").select("id, plate, brand, model, year").eq("id", vehiculeId).maybeSingle(),
          supabase.from("sales").select("id, reference, status, total, paid_total, created_at").eq("vehicle_id", vehiculeId).order("created_at", { ascending: false }),
          supabase.from("interventions").select("id, reference_code, daily_number, type_intervention, status, parts_total, labor_total, tax_total, grand_total, sale_id, created_at").eq("vehicle_id", vehiculeId).order("created_at", { ascending: false }),
        ]);
        if (!vivant) return;
        if (vehReq.error) throw new Error(vehReq.error.message);
        if (ventesReq.error) throw new Error(ventesReq.error.message);
        setVehicule((vehReq.data ?? null) as Vehicule | null);

        const ventesRows = (ventesReq.data ?? []) as Omit<Vente, "items" | "payments">[];
        const venteIds = ventesRows.map((v) => v.id);
        const itemsParVente = new Map<string, Vente["items"]>();
        const payParVente = new Map<string, Vente["payments"]>();
        if (venteIds.length > 0) {
          const [itemsRes, payRes, facRes] = await Promise.all([
            supabase.from("sale_items").select("sale_id, label, quantity, unit_price, tax_rate, discount").in("sale_id", venteIds),
            supabase.from("payments").select("sale_id, method, amount, paid_at").in("sale_id", venteIds).order("paid_at"),
            supabase.from("invoices").select("id, number, total, issued_at, sale_id").in("sale_id", venteIds),
          ]);
          if (!vivant) return;
          for (const it of (itemsRes.data ?? []) as { sale_id: string; label: string; quantity: number; unit_price: number; tax_rate: number; discount: number }[]) {
            const arr = itemsParVente.get(it.sale_id) ?? [];
            arr.push({ label: it.label, quantity: Number(it.quantity), unit_price: Number(it.unit_price), tax_rate: Number(it.tax_rate), discount: Number(it.discount) });
            itemsParVente.set(it.sale_id, arr);
          }
          for (const p of (payRes.data ?? []) as { sale_id: string; method: string; amount: number; paid_at: string }[]) {
            const arr = payParVente.get(p.sale_id) ?? [];
            arr.push({ method: p.method, amount: Number(p.amount), paid_at: p.paid_at });
            payParVente.set(p.sale_id, arr);
          }
          setFactures((facRes.data ?? []) as Facture[]);
        }
        setVentes(ventesRows.map((v) => ({ ...v, items: itemsParVente.get(v.id) ?? [], payments: payParVente.get(v.id) ?? [] })));

        const interRows = (interReq.data ?? []) as Omit<Intervention, "items">[];
        const interIds = interRows.map((i) => i.id);
        const itemsParIntervention = new Map<string, Intervention["items"]>();
        if (interIds.length > 0) {
          const { data: interItems } = await supabase
            .from("intervention_items")
            .select("intervention_id, kind, label, quantity, unit_price, line_total")
            .in("intervention_id", interIds)
            .order("created_at");
          if (!vivant) return;
          for (const it of (interItems ?? []) as { intervention_id: string; kind: string; label: string; quantity: number; unit_price: number; line_total: number }[]) {
            const arr = itemsParIntervention.get(it.intervention_id) ?? [];
            arr.push({ kind: it.kind, label: it.label, quantity: Number(it.quantity), unit_price: Number(it.unit_price), line_total: Number(it.line_total) });
            itemsParIntervention.set(it.intervention_id, arr);
          }
        }
        if (!vivant) return;
        setInterventions(interRows.map((i) => ({ ...i, items: itemsParIntervention.get(i.id) ?? [] })));
      } catch (e) {
        if (vivant) setErreur(e instanceof Error ? e.message : "Chargement impossible.");
      } finally {
        if (vivant) setChargement(false);
      }
    })();
    return () => { vivant = false; };
  }, [vehiculeId]);

  const creditVehiculeCent = ventes.reduce(
    (s, v) => s + (["open", "partial"].includes(v.status) ? Math.max(0, Math.round((v.total - v.paid_total) * 100)) : 0),
    0,
  );

  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto overscroll-contain bg-black/75 p-3 sm:p-6" role="dialog" aria-modal="true" aria-label={`Fiche véhicule ${vehicule?.plate ?? ""}`}>
      <div className="carte my-2 w-full max-w-4xl p-4 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs uppercase tracking-[0.2em] text-[#A7B7A8]">Fiche véhicule</p>
            <h2 className="titre-or mt-1 text-xl font-extrabold">
              {vehicule ? `${vehicule.brand} ${vehicule.model}` : "…"} {vehicule && <span className="font-mono text-base text-[#A7B7A8]">· {vehicule.plate}</span>}
            </h2>
            <p className="mt-1 text-sm text-[#A7B7A8]">Client : {clientNom}{vehicule?.year ? ` · ${vehicule.year}` : ""}</p>
          </div>
          <div className="flex items-center gap-2">
            {creditVehiculeCent > 0 && (
              <button type="button" onClick={onRegler} className="btn-or px-4 py-2 text-sm">Régler ce véhicule</button>
            )}
            <button type="button" onClick={onClose} className="text-2xl text-[#A7B7A8]" aria-label="Fermer">×</button>
          </div>
        </div>

        <div className="mt-3 rounded-lg border border-[#8FB59B]/20 bg-[#344440]/40 p-3">
          <p className="text-[10px] uppercase tracking-[0.15em] text-[#A7B7A8]">Crédit restant du véhicule</p>
          <p className={`mt-1 text-2xl font-extrabold ${creditVehiculeCent > 0 ? "text-[#D6B66F]" : "text-[#7FBF9E]"}`}>{afMAD(creditVehiculeCent)}</p>
        </div>

        {erreur && <p role="alert" className="mt-3 rounded-lg bg-[#C5716B]/15 px-3 py-2 text-sm text-[#C5716B]">{erreur}</p>}

        {chargement ? (
          <p className="py-10 text-center text-sm text-[#A7B7A8]">Chargement de la fiche…</p>
        ) : (
          <div className="mt-4 space-y-5">
            {/* Ventes du véhicule */}
            <section>
              <p className="text-[10px] uppercase tracking-[0.15em] text-[#A7B7A8]">Historique des ventes ({ventes.length})</p>
              <ul className="mt-2 max-h-96 space-y-2 overflow-y-auto pr-1">
                {ventes.map((v) => {
                  const reste = Math.max(0, v.total - v.paid_total);
                  const enCredit = ["open", "partial"].includes(v.status) && reste > 0.001;
                  const fac = factures.find((f) => f.sale_id === v.id);
                  return (
                    <li key={v.id} className={`rounded-lg border px-3 py-2 text-sm ${enCredit ? "border-[#D6B66F]/30 bg-[#344440]/70" : "border-transparent bg-[#344440]/50"}`}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#DFE7E2]">{v.reference}{fac ? ` · facture ${fac.number}` : ""}</span>
                        <span className="flex items-center gap-1.5">
                          {enCredit && <span className="rounded-full border border-[#D6B66F]/40 bg-[#D6B66F]/10 px-2 py-0.5 text-[9px] font-bold uppercase text-[#D6B66F]">Crédit</span>}
                          <span className="text-xs font-bold text-[#E8ECE8]">{afMAD(Math.round(v.total * 100))}</span>
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-[#A7B7A8]">
                        {new Date(v.created_at).toLocaleDateString("fr-FR")} · {enCredit ? `crédit restant ${afMAD(Math.round(reste * 100))}` : v.status === "refunded" ? "remboursée" : v.status === "cancelled" ? "annulée" : "soldée"}
                      </p>
                      {v.items.length > 0 && (
                        <ul className="mt-1.5 space-y-0.5 border-t border-[#8FB59B]/10 pt-1.5" aria-label={`Produits de la vente ${v.reference}`}>
                          {v.items.map((l, idx) => {
                            const base = l.quantity * l.unit_price - l.discount;
                            const ttc = Math.max(0, base) * (1 + l.tax_rate / 100);
                            return (
                              <li key={idx} className="flex items-start justify-between gap-2 text-[11px] text-[#DFE7E2]">
                                <span className="min-w-0 truncate">{l.label} <span className="text-[#A7B7A8]">× {l.quantity}</span></span>
                                <span className="shrink-0 font-semibold">{afMAD(Math.round(ttc * 100))}</span>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                      {v.payments.length > 0 && (
                        <details className="mt-1.5">
                          <summary className="cursor-pointer text-[10px] text-[#8FB59B]">Règlements ({v.payments.length})</summary>
                          <ul className="mt-1 space-y-0.5">
                            {v.payments.map((p, idx) => (
                              <li key={idx} className="flex justify-between text-[10px] text-[#A7B7A8]">
                                <span>{p.method} · {new Date(p.paid_at).toLocaleDateString("fr-FR")}</span>
                                <span>{afMAD(Math.round(p.amount * 100))}</span>
                              </li>
                            ))}
                          </ul>
                        </details>
                      )}
                    </li>
                  );
                })}
                {!ventes.length && <li className="text-xs text-[#A7B7A8]">Aucune vente pour ce véhicule.</li>}
              </ul>
            </section>

            {/* Interventions (nouveau module) */}
            <section>
              <p className="text-[10px] uppercase tracking-[0.15em] text-[#A7B7A8]">Interventions ({interventions.length})</p>
              <ul className="mt-2 max-h-80 space-y-2 overflow-y-auto pr-1">
                {interventions.map((i) => (
                  <li key={i.id} className="rounded-lg bg-[#344440]/50 px-3 py-2 text-sm">
                    <button
                      type="button"
                      className="flex w-full items-center justify-between gap-2 text-left"
                      onClick={() => setInterventionOuverte((p) => (p === i.id ? null : i.id))}
                      aria-expanded={interventionOuverte === i.id}
                    >
                      <span className="text-xs font-semibold text-[#DFE7E2]">
                        {i.reference_code} <span className="text-[#A7B7A8]">· N° {i.daily_number}</span>
                      </span>
                      <span className="flex items-center gap-1.5">
                        <span className="rounded-full bg-[#344440] px-2 py-0.5 text-[10px] text-[#E8ECE8]">{STATUTS_INTERVENTION[i.status] ?? i.status}</span>
                        <span className="text-xs font-bold text-[#E8ECE8]">{afMAD(Math.round(i.grand_total * 100))}</span>
                      </span>
                    </button>
                    <p className="mt-1 text-[11px] text-[#A7B7A8]">{i.type_intervention} · {new Date(i.created_at).toLocaleDateString("fr-FR")}</p>
                    {interventionOuverte === i.id && (
                      <div className="mt-2 border-t border-[#8FB59B]/10 pt-2">
                        {i.items.length === 0 && <p className="text-[10px] text-[#A7B7A8]">Aucune ligne.</p>}
                        <ul className="space-y-1">
                          {i.items.map((l, idx) => (
                            <li key={idx} className="flex items-start justify-between gap-2 text-[11px]">
                              <span className="min-w-0 text-[#DFE7E2]">
                                {l.kind === "main_oeuvre" ? "🛠 " : "📦 "}{l.label} <span className="text-[#A7B7A8]">× {l.quantity}</span>
                              </span>
                              <span className="shrink-0 font-semibold text-[#DFE7E2]">{afMAD(Math.round(l.line_total * 100))}</span>
                            </li>
                          ))}
                        </ul>
                        <p className="mt-2 text-right text-[10px] text-[#A7B7A8]">
                          Pièces {afMAD(Math.round(i.parts_total * 100))} · Main-d&apos;œuvre {afMAD(Math.round(i.labor_total * 100))} · Total {afMAD(Math.round(i.grand_total * 100))}
                        </p>
                      </div>
                    )}
                  </li>
                ))}
                {!interventions.length && <li className="text-xs text-[#A7B7A8]">Aucune intervention pour ce véhicule.</li>}
              </ul>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}