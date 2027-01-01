"use client";

/**
 * AUTO DYALI — Dashboard Manager — KPI (refonte compacte premium).
 *
 * Les 8 KPI sont TOUS conservés (aucun supprimé, masqué ni remplacé) :
 *   1. Chiffre d'affaires — 2. Résultat intermédiaire — 3. Dépenses —
 *   4. Interventions en cours — 5. Ventes — 6. Valeur du stock —
 *   7. Créances clients — 8. Trésorerie.
 *
 * LA LOGIQUE DE CALCUL, LES SOURCES DE DONNÉES ET LES LIBELLÉS SONT
 * STRICTEMENT IDENTIQUES à la version précédente (ventes hors annulées /
 * remboursées, coût des marchandises réel via sale_items × prix d'achat,
 * encaissé − dépenses…). Seule la présentation change : cartes uniformes
 * compactes en grille responsive, montants jamais tronqués.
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

/** Sous-métriques du KPI Chiffre d'affaires (calculs existants, affichage seul). */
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
  const skeleton = state.loading;

  return (
    <div className="flex flex-col gap-2.5">
      {/* 8 KPI réels en grille responsive homogène : 2 colonnes mobile,
          4 colonnes à partir de 768 px (2 rangées compactes sur desktop). */}
      <div
        className="dash-kpi-grid grid grid-cols-2 gap-2 md:auto-rows-fr md:grid-cols-4"
        aria-label="Indicateurs clés"
      >
        {kpis.map((kpi, index) => {
          const estCA = index === 0;
          const estResultat = index === 1;
          return (
            <Link
              key={kpi.titre}
              href={kpi.href ?? "/tableau-de-bord"}
              className={`dash-kpi group flex min-w-0 flex-col rounded-xl border border-[#C6AA78]/12 p-2 ${
                estCA || estResultat ? "dash-kpi--hero" : ""
              }`}
            >
              <div className="flex min-w-0 items-start justify-between gap-1.5">
                <div className="min-w-0">
                  <p className="break-words text-[10px] font-bold uppercase leading-tight tracking-[0.1em] text-[#A7AEA8]">
                    {kpi.titre}
                  </p>
                </div>
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-lg ${
                    estResultat && !kpi.positif
                      ? "bg-[#C5716B]/12 text-[#F0A8A4]"
                      : kpi.positif
                        ? "bg-[#C6AA78]/12 text-[#9fc9b2]"
                        : "bg-[#D6A34D]/12 text-[#E8CD9A]"
                  }`}
                  aria-hidden
                >
                  <Icone nom={kpi.icone} taille={12} />
                </span>
              </div>

              {skeleton ? (
                <span className="mt-2 block h-5 w-3/4 animate-pulse rounded bg-[#C6AA78]/12 motion-reduce:animate-none" />
              ) : (
                <p
                  className={`dash-kpi__value mt-0.5 break-words text-[16px] font-extrabold leading-tight tracking-tight tabular-nums sm:text-[17px] xl:text-[19px] ${
                    estResultat && !kpi.positif ? "text-[#F0A8A4]" : "text-[#EEF1EE]"
                  }`}
                  title={kpi.valeur}
                >
                  {kpi.valeur}
                </p>
              )}

              <p className="mt-0.5 break-words text-[10px] leading-tight text-[#8e968f]">
                {kpi.variation}
              </p>

              {estCA && !skeleton && (
                <p className="mt-0.5 break-words text-[10px] leading-tight text-[#A7AEA8] tabular-nums">
                  Encaissé : <strong className="font-bold text-[#9fc9b2]">{heroMeta.encaisse}</strong>
                  <span aria-hidden> · </span>
                  Ventes valides : <strong className="font-bold text-[#E8CD9A]">{heroMeta.nbVentes}</strong>
                </p>
              )}
            </Link>
          );
        })}
      </div>

      {state.error && (
        <p role="alert" className="rounded-lg bg-[#C5716B]/10 px-4 py-3 text-center text-xs text-[#F0A8A4]">{state.error}</p>
      )}
    </div>
  );
}
