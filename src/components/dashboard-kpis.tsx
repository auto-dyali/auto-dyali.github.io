"use client";

/**
 * AUTO DYALI — Session 3 « Next-Generation Premium » — Dashboard Manager.
 *
 * VÉritable système de KPI avec hiérarchie visuelle (mission §2) :
 *   • niveau 1 — deux panneaux HÉROS (Chiffre d'affaires, Résultat
 *     intermédiaire) : valeurs majeures, sous-métriques, accent champagne,
 *     liens professionnels vers les modules ;
 *   • niveau 2 — bandeau de 6 KPI opérationnels compacts (dépenses,
 *     interventions, ventes, stock, créances, trésorerie) : denses, lisibles,
 *     sans illustration lourde (fin de la « succession de rectangles
 *     identiques »).
 *
 * LA LOGIQUE DE CALCUL EST STRICTEMENT IDENTIQUE à la version précédente
 * (aucune règle métier modifiée : ventes hors annulées/remboursées, coût
 * marchandises réel via sale_items × prix d'achat, encaissé − dépenses…).
 * Seul le rendu hiérarchique change.
 */

import { useEffect, useState } from "react";
import Link from "next/link";
import { Icone, type NomIcone } from "@/components/icones";
import { supabase } from "@/lib/supabase-browser";

type Kpi = { titre: string; valeur: string; variation: string; positif: boolean; icone: NomIcone; image?: string; href?: string };
const BASE_KPI = process.env.NEXT_PUBLIC_SITE_BASE_PATH ?? "";
const initialKpis: Kpi[] = [
  { titre: "Chiffre d'affaires", valeur: "—", variation: "Chargement Supabase…", positif: true, icone: "ca", image: `${BASE_KPI}/images/kpi/3d/chiffre-affaires.svg`, href: "/tableau-de-bord/rapports" },
  { titre: "Résultat intermédiaire", valeur: "—", variation: "Coût des marchandises manquant", positif: true, icone: "benefice", image: `${BASE_KPI}/images/kpi/3d/benefice-net.svg`, href: "/tableau-de-bord/rapports" },
  { titre: "Dépenses", valeur: "—", variation: "Chargement Supabase…", positif: false, icone: "depenses", image: `${BASE_KPI}/images/kpi/3d/depenses.svg`, href: "/tableau-de-bord/caisse" },
  { titre: "Interventions en cours", valeur: "—", variation: "Chargement Supabase…", positif: true, icone: "cle", image: `${BASE_KPI}/images/kpi/3d/interventions.svg`, href: "/tableau-de-bord/atelier" },
  { titre: "Ventes", valeur: "—", variation: "Chargement Supabase…", positif: true, icone: "pos", image: `${BASE_KPI}/images/kpi/3d/ventes.svg`, href: "/tableau-de-bord/historique-ventes" },
  { titre: "Valeur du stock", valeur: "—", variation: "Chargement Supabase…", positif: true, icone: "carton", image: `${BASE_KPI}/images/kpi/3d/valeur-stock.svg`, href: "/tableau-de-bord/stock" },
  { titre: "Créances clients", valeur: "—", variation: "Chargement Supabase…", positif: false, icone: "client", image: `${BASE_KPI}/images/kpi/3d/creances-clients.svg`, href: "/tableau-de-bord/creances" },
  { titre: "Trésorerie", valeur: "—", variation: "Chargement Supabase…", positif: true, icone: "card", image: `${BASE_KPI}/images/kpi/3d/tresorerie.svg`, href: "/tableau-de-bord/caisse" },
];

const mad = (value: number) => `${value.toLocaleString("fr-FR", { maximumFractionDigits: 0 })} MAD`;

type KpisState = {
  kpis: Kpi[];
  loading: boolean;
  error: string | null;
};

/** Sous-métriques du héros Chiffre d'affaires (calculs existants, affichage seul). */
type HeroMeta = { encaisse: string; nbVentes: string };

export function DashboardKpis() {
  const [state, setState] = useState<KpisState>({
    kpis: initialKpis,
    loading: true,
    error: null,
  });
  const [heroMeta, setHeroMeta] = useState<HeroMeta>({ encaisse: "—", nbVentes: "—" });

  async function loadKpis() {
    setState({ kpis: initialKpis, loading: true, error: null });
    if (!supabase) {
      setState({ kpis: initialKpis, loading: false, error: "Supabase non configuré." });
      return;
    }
    try {
      const { data: profileRows } = await supabase.rpc("get_my_profile");
      const establishmentId = profileRows?.[0]?.establishment_id;
      if (!establishmentId) {
        setState({ kpis: initialKpis, loading: false, error: "Profil incomplet — Établissement non configuré." });
        return;
      }

      const [salesResult, expensesResult, workOrdersResult, productsResult, clientsResult, saleItemsResult] = await Promise.all([
        supabase.from("sales").select("id, total, paid_total, status").eq("establishment_id", establishmentId),
        supabase.from("expenses").select("amount").eq("establishment_id", establishmentId),
        supabase.from("work_orders").select("id", { count: "exact", head: true }).eq("establishment_id", establishmentId).in("status", ["pending", "in_progress", "waiting_parts"]),
        supabase.from("products").select("id, stock, purchase_price").eq("establishment_id", establishmentId).eq("is_active", true),
        supabase.from("clients").select("balance_due").eq("establishment_id", establishmentId),
        supabase.from("sale_items").select("sale_id, product_id, quantity"),
      ]);
      if (salesResult.error || expensesResult.error || workOrdersResult.error) {
        throw new Error(salesResult.error?.message || expensesResult.error?.message || workOrdersResult.error?.message);
      }

      // Une vente annulée ou remboursée ne doit jamais gonfler le CA.
      const ventesValides = (salesResult.data ?? []).filter(
        (sale) => !["refunded", "cancelled"].includes(String(sale.status ?? "")),
      );
      const ca = ventesValides.reduce((sum, sale) => sum + Number(sale.total ?? 0), 0);
      const encaisse = ventesValides.reduce((sum, sale) => sum + Number(sale.paid_total ?? 0), 0);
      const depenses = (expensesResult.data ?? []).reduce((sum, expense) => sum + Number(expense.amount ?? 0), 0);
      const ventes = ventesValides.length;
      const interventions = workOrdersResult.count ?? 0;
      const stock = productsResult.error ? 0 : (productsResult.data ?? []).reduce((sum, p) => sum + Number(p.stock ?? 0) * Number(p.purchase_price ?? 0), 0);
      const creances = clientsResult.error ? 0 : (clientsResult.data ?? []).reduce((sum, c) => sum + Number(c.balance_due ?? 0), 0);

      // Coût des marchandises réel : quantités vendues × prix d'achat produit.
      const idsVentes = new Set(ventesValides.map((sale) => String(sale.id)));
      const prixAchat = new Map((productsResult.data ?? []).map((p) => [String(p.id), Number(p.purchase_price ?? 0)]));
      const coutMarchandises = saleItemsResult.error
        ? null
        : (saleItemsResult.data ?? []).reduce((sum, item) => {
            if (!idsVentes.has(String(item.sale_id))) return sum;
            return sum + Number(item.quantity ?? 0) * (prixAchat.get(String(item.product_id)) ?? 0);
          }, 0);
      const resultat = ca - depenses - (coutMarchandises ?? 0);

      setHeroMeta({ encaisse: mad(encaisse), nbVentes: String(ventes) });
      setState({
        kpis: [
          { ...initialKpis[0], valeur: mad(ca), variation: "Ventes hors annulées / remboursées" },
          {
            ...initialKpis[1],
            valeur: mad(resultat),
            variation: coutMarchandises === null
              ? "CA − dépenses (coût marchandises indisponible)"
              : "CA − coût marchandises − dépenses",
          },
          { ...initialKpis[2], valeur: mad(depenses), variation: "Total des dépenses Supabase" },
          { ...initialKpis[3], valeur: String(interventions), variation: "Ordres en cours" },
          { ...initialKpis[4], valeur: String(ventes), variation: "Ventes enregistrées" },
          { ...initialKpis[5], valeur: mad(stock), variation: "Stock × prix d'achat" },
          { ...initialKpis[6], valeur: mad(creances), variation: "Soldes clients (balance_due)" },
          { ...initialKpis[7], valeur: mad(encaisse - depenses), variation: "Encaissé moins dépenses" },
        ],
        loading: false,
        error: null,
      });
    } catch (e) {
      setState({ kpis: initialKpis, loading: false, error: e instanceof Error ? e.message : "Erreur inattendue lors du chargement des KPI." });
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadKpis();
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const kpis = state.kpis;
  const heroCa = kpis[0];
  const heroResultat = kpis[1];
  const compacts = kpis.slice(2);
  const skeleton = state.loading;

  return (
    <div className="flex flex-col gap-4">
      {/* ===== NIVEAU 1 — PANNEAUX HÉROS (hiérarchie visuelle) ===== */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
        <section aria-label="Chiffre d'affaires" className="ad-kpi-hero relative overflow-hidden rounded-2xl border border-[#8FB59B]/15 p-6 lg:col-span-3">
          <span aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#D6A34D]/45 to-transparent" />
          <div className="flex items-start justify-between gap-3">
            <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#A7B7A8]">{heroCa.titre}</p>
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#8FB59B]/12 text-[#9fc9b2]">
              <Icone nom={heroCa.icone} taille={20} />
            </span>
          </div>
          {skeleton ? (
            <p className="mt-3"><span className="block h-10 w-2/3 animate-pulse rounded-lg bg-[#8FB59B]/12 motion-reduce:animate-none" /></p>
          ) : (
            <p className="mt-3 text-[clamp(2rem,4vw,2.9rem)] font-extrabold leading-none tracking-tight text-[#F2F7F3] tabular-nums">{heroCa.valeur}</p>
          )}
          <p className="mt-3 text-xs text-[#A7B7A8]">{heroCa.variation}</p>
          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-[#8FB59B]/10 pt-3 text-xs">
            <span className="text-[#A7B7A8]">Encaissé : <strong className="font-bold text-[#9fc9b2] tabular-nums">{skeleton ? "—" : heroMeta.encaisse}</strong></span>
            <span className="text-[#A7B7A8]">Ventes valides : <strong className="font-bold text-[#F2D58A] tabular-nums">{skeleton ? "—" : heroMeta.nbVentes}</strong></span>
            {heroCa.href && !skeleton && (
              <Link href={heroCa.href} className="ml-auto inline-flex min-h-11 items-center gap-1 rounded-lg border border-[#8FB59B]/30 px-3 py-1.5 text-[11px] font-bold text-[#9fc9b2] transition hover:border-[#D6A34D]/50 hover:text-[#F2D58A]">
                Ouvrir les rapports <span aria-hidden>→</span>
              </Link>
            )}
          </div>
        </section>

        <section aria-label="Résultat intermédiaire" className="ad-kpi-hero relative overflow-hidden rounded-2xl border border-[#8FB59B]/15 p-6 lg:col-span-2">
          <span aria-hidden className={`pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent to-transparent ${heroResultat.positif ? "via-[#8FB59B]/45" : "via-[#C66A68]/45"}`} />
          <div className="flex items-start justify-between gap-3">
            <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#A7B7A8]">{heroResultat.titre}</p>
            <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${heroResultat.positif ? "bg-[#8FB59B]/12 text-[#9fc9b2]" : "bg-[#C66A68]/12 text-[#F0A8A4]"}`}>
              <Icone nom={heroResultat.icone} taille={20} />
            </span>
          </div>
          {skeleton ? (
            <p className="mt-3"><span className="block h-9 w-3/4 animate-pulse rounded-lg bg-[#8FB59B]/12 motion-reduce:animate-none" /></p>
          ) : (
            <p className={`mt-3 text-[clamp(1.7rem,3.4vw,2.4rem)] font-extrabold leading-none tracking-tight tabular-nums ${heroResultat.positif ? "text-[#F2F7F3]" : "text-[#F0A8A4]"}`}>{heroResultat.valeur}</p>
          )}
          <p className="mt-3 text-xs leading-5 text-[#A7B7A8]">{heroResultat.variation}</p>
          <div className="mt-4 border-t border-[#8FB59B]/10 pt-3">
            {heroResultat.href && !skeleton && (
              <Link href={heroResultat.href} className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-[#8FB59B]/30 px-3 py-1.5 text-[11px] font-bold text-[#9fc9b2] transition hover:border-[#D6A34D]/50 hover:text-[#F2D58A]">
                Analyser <span aria-hidden>→</span>
              </Link>
            )}
          </div>
        </section>
      </div>

      {/* ===== NIVEAU 2 — BANDEAU KPI OPÉRATIONNELS COMPACTS ===== */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6" aria-label="Indicateurs opérationnels">
        {compacts.map((kpi) => (
          <Link
            key={kpi.titre}
            href={kpi.href ?? "/tableau-de-bord"}
            className="ad-kpi-compact group rounded-xl border border-[#8FB59B]/12 bg-[#2c3735] p-3.5 transition hover:border-[#8FB59B]/35 hover:bg-[#31403b]"
          >
            <div className="flex items-center gap-2">
              <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${kpi.positif ? "bg-[#8FB59B]/12 text-[#9fc9b2]" : "bg-[#D6A34D]/12 text-[#F2D58A]"}`}>
                <Icone nom={kpi.icone} taille={14} />
              </span>
              <p className="min-w-0 break-words text-[10px] font-bold uppercase leading-tight tracking-wide text-[#A7B7A8]">{kpi.titre}</p>
            </div>
            {skeleton ? (
              <span className="mt-2.5 block h-5 w-3/4 animate-pulse rounded bg-[#8FB59B]/12 motion-reduce:animate-none" />
            ) : (
              <p className="mt-2 truncate text-base font-extrabold text-[#E8ECE8] tabular-nums" title={kpi.valeur}>{kpi.valeur}</p>
            )}
            <p className="mt-1 truncate text-[10px] text-[#8da298]" title={kpi.variation}>{kpi.variation}</p>
          </Link>
        ))}
      </div>

      {state.error && (
        <p role="alert" className="rounded-lg bg-[#C5716B]/10 px-4 py-3 text-center text-xs text-[#F0A8A4]">{state.error}</p>
      )}
    </div>
  );
}