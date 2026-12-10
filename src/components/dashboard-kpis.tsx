"use client";

import { useEffect, useState } from "react";
import { CarteKpi } from "@/components/carte-kpi";
import { supabase } from "@/lib/supabase-browser";
import type { NomIcone } from "@/components/icones";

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

export function DashboardKpis() {
  const [state, setState] = useState<KpisState>({
    kpis: initialKpis,
    loading: true,
    error: null,
  });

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

  // Pendant le chargement comme après, on rend la MÊME grille : les cartes
  // gardent la même largeur et ne débordent pas au moment où les KPI arrivent.
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {state.kpis.map((kpi) => (
        <CarteKpi
          key={kpi.titre}
          titre={kpi.titre}
          valeur={kpi.valeur}
          variation={kpi.variation}
          positif={kpi.positif}
          icone={kpi.icone}
          image={kpi.image}
          href={kpi.href}
        />
      ))}
      {state.error && (
        <div className="col-span-full">
          <p role="alert" className="mt-2 text-center text-xs text-[#C5716B]">{state.error}</p>
        </div>
      )}
    </div>
  );
}