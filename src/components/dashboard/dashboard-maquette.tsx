"use client";

/**
 * Maquette Dashboard AUTO DYALI — blocs visuels (refonte compacte premium).
 * Les données proviennent de Supabase (aucun chiffre de démonstration
 * présenté comme production). La couche visuelle reprend l'image de
 * référence : design system global (graphite profond, émeraude douce, champagne,
 * relief satiné, aucune couleur fluorescente), bandeau véhicule compact,
 * alertes, activité, accès rapide.
 */

import { useEffect, useState } from "react";
import Link from "next/link";
import { Icone, type NomIcone } from "@/components/icones";
import { supabase } from "@/lib/supabase-browser";

const basePath = process.env.NEXT_PUBLIC_SITE_BASE_PATH ?? "";

export function DashboardHero({ titre = "", sousTitre = "", variante = "defaut" }: { titre?: string; sousTitre?: string; variante?: "defaut" | "logo" }) {
  if (variante === "logo") {
    return (
      <section aria-label="AUTO DYALI" className="maquette-hero mb-3 p-4">
        <div
          aria-hidden
          className="maquette-hero__image"
          style={{
            backgroundImage: `url('${basePath}/images/car-premium.jpg')`,
            backgroundSize: "cover",
            backgroundPosition: "center right",
          }}
        />
        <div className="relative z-10 flex min-h-20 items-center justify-center">
          <div className="text-center">
            <p className="maquette-hero__logo text-4xl font-black italic tracking-tight text-[#EAF6EF] sm:text-5xl">AUTO DYALI</p>
            <p className="maquette-hero__tagline mt-2 text-[10px] font-bold uppercase text-[#A7B7A8]">Performance · Innovation · Confiance</p>
          </div>
        </div>
      </section>
    );
  }
  return (
    <section aria-label="Présentation AUTO DYALI" className="dash-hero">
      <div
        aria-hidden
        className="dash-hero__image"
        style={{
          backgroundImage: `url('${basePath}/images/car-premium.jpg')`,
          backgroundSize: "cover",
          backgroundPosition: "center right",
        }}
      />
      <div aria-hidden className="dash-hero__scrim" />
      <div className="relative z-10 flex w-full min-w-0 items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-lg font-extrabold leading-tight tracking-tight text-[#F2F7F3] sm:text-[22px] lg:text-2xl">{titre}</h1>
          <p className="mt-0.5 break-words text-[11px] leading-snug text-[#CDE6DA] sm:text-xs lg:text-[13px]">{sousTitre}</p>
        </div>
        <div className="hidden shrink-0 text-right sm:block">
          <p className="dash-hero__logo text-lg font-black italic leading-none tracking-tight text-[#EAF6EF] lg:text-2xl">AUTO DYALI</p>
          <p className="dash-hero__tagline mt-1 text-[8.5px] font-bold uppercase leading-none text-[#A7B7A8] lg:text-[9.5px]">Performance · Innovation · Confiance</p>
        </div>
      </div>
    </section>
  );
}

type Alerte = {
  id: string;
  titre: string;
  detail: string;
  quand: string;
  icone: NomIcone;
  href: string;
  couleur: string;
};

function heure(date?: string | null): string {
  if (!date) return "—";
  const d = new Date(date);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** Date + heure lisibles (français, sans décalage de fuseau ni ISO brut). */
function dateHeure(date?: string | null): string {
  if (!date) return "—";
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return date;
  const jour = d.toLocaleDateString("fr-FR", { day: "2-digit", month: "short" });
  return `${jour} · ${heure(date)}`;
}

export function DashboardAlertes() {
  const [alertes, setAlertes] = useState<Alerte[]>([]);
  const [chargee, setChargee] = useState(false);

  useEffect(() => {
    let vivant = true;
    const charger = async () => {
      if (!supabase) return;
      const { data: profil } = await supabase.rpc("get_my_profile");
      const establishmentId = profil?.[0]?.establishment_id;
      if (!establishmentId) return;

      const demain = new Date();
      demain.setDate(demain.getDate() + 1);
      const debutDemain = new Date(demain.getFullYear(), demain.getMonth(), demain.getDate());
      const finDemain = new Date(debutDemain);
      finDemain.setDate(finDemain.getDate() + 1);

      const [stockReq, rdvReq, atelierReq] = await Promise.all([
        supabase.from("products").select("id, name, stock, min_stock").eq("establishment_id", establishmentId).eq("is_active", true).order("stock", { ascending: true }).limit(12),
        supabase.from("appointments").select("id, slot_start").eq("establishment_id", establishmentId).gte("slot_start", debutDemain.toISOString()).lt("slot_start", finDemain.toISOString()).order("slot_start"),
        supabase.from("work_orders").select("id, reference, opened_at, vehicles(plate)").eq("establishment_id", establishmentId).in("status", ["pending", "in_progress", "waiting_parts"]).order("opened_at", { ascending: false }).limit(1),
      ]);
      if (!vivant) return;

      const items: Alerte[] = [];
      for (const p of ((stockReq.data ?? []) as { id: string; name: string; stock: number; min_stock: number }[])) {
        if (Number(p.stock ?? 0) <= Number(p.min_stock ?? 0)) {
          items.push({
            id: `stock-${p.id}`,
            titre: "Stock faible",
            detail: `${p.name} (${Number(p.stock ?? 0)} unités restantes)`,
            quand: "Maintenant",
            icone: "carton",
            href: "/tableau-de-bord/stock",
            couleur: "bg-[#C66A68]/20 text-[#F0A8A4]",
          });
          if (items.length >= 2) break;
        }
      }
      const rdvs = (rdvReq.data ?? []) as { id: string; slot_start: string }[];
      if (rdvs.length > 0) {
        items.push({
          id: "rdv-demain",
          titre: "Rendez-vous demain",
          detail: `${rdvs.length} client(s) attendu(s) — premier à ${heure(rdvs[0].slot_start)}`,
          quand: "Demain",
          icone: "planning",
          href: "/tableau-de-bord/planning",
          couleur: "bg-[#D6A34D]/20 text-[#F2D58A]",
        });
      }
      const atelier = (atelierReq.data ?? []) as { id: string; reference: string; opened_at: string; vehicles: { plate: string }[] | null }[];
      if (atelier[0]) {
        items.push({
          id: `atelier-${atelier[0].id}`,
          titre: "Intervention en cours",
          detail: `Véhicule ${atelier[0].vehicles?.[0]?.plate ?? atelier[0].reference} · ${atelier[0].reference}`,
          quand: heure(atelier[0].opened_at),
          icone: "cle",
          href: "/tableau-de-bord/atelier",
          couleur: "bg-[#5B8A8F]/20 text-[#B9DDE8]",
        });
      }
      setAlertes(items);
      setChargee(true);
    };
    const timer = window.setTimeout(() => void charger(), 0);
    return () => {
      vivant = false;
      window.clearTimeout(timer);
    };
  }, []);

  return (
    <section aria-label="Alertes importantes" className="dash-panel neon-panel ad-panel-satin flex h-full min-h-0 flex-col p-3">
      <div className="mb-1 flex items-center justify-between gap-2">
        <h2 className="flex min-w-0 items-center gap-2 text-[13px] font-extrabold tracking-tight text-[#F2F7F3]">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#D6A34D]/15 text-[#F2D58A]"><Icone nom="cloche" taille={14} /></span>
          Alertes Importantes
        </h2>
        <Link href="/tableau-de-bord/stock" className="dash-panel__link inline-flex shrink-0 items-center gap-1 text-[10.5px] font-bold text-[#86c9a6] hover:underline">Voir tout <span aria-hidden>→</span></Link>
      </div>
      {!chargee ? (
        <p className="py-6 text-center text-xs text-[#A7B7A8]">Chargement des alertes…</p>
      ) : alertes.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-1.5 py-5 text-center">
          <span className="h-2.5 w-2.5 rounded-full bg-[#86c9a6] dashboard-alert-dot" aria-hidden />
          <p className="text-[13px] font-bold text-[#E8ECE8]">Aucune alerte</p>
          <p className="max-w-[240px] text-[11px] leading-snug text-[#A7B7A8]">Les alertes stock, rendez-vous et interventions apparaîtront ici dès qu’elles existent.</p>
        </div>
      ) : (
        <ul className="flex flex-1 flex-col gap-1.5">
          {alertes.map((a) => (
            <li key={a.id}>
              <Link href={a.href} className="flex min-h-11 items-center gap-2 rounded-lg border border-white/5 bg-black/20 px-2 py-1 transition hover:border-[#8FB59B]/40">
                <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${a.couleur}`}><Icone nom={a.icone} taille={13} /></span>
                <span className="min-w-0 flex-1">
                  <span className="block break-words whitespace-normal text-[12px] font-bold leading-tight text-[#F2F7F3]">{a.titre}</span>
                  <span className="mt-0.5 block break-words whitespace-normal text-[10.5px] leading-tight text-[#A7B7A8]">{a.detail}</span>
                </span>
                <span className="shrink-0 self-start pt-0.5 text-[10px] text-[#A7B7A8]">{a.quand}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

type Activite = {
  id: string;
  titre: string;
  montant: string;
  quand: string;
  statut: string;
  couleur: string;
};

function libelleStatutVente(s: string): string {
  if (s === "paid") return "Terminée";
  if (s === "partial") return "Partielle";
  if (s === "refunded") return "Remboursée";
  if (s === "cancelled") return "Annulée";
  return "En cours";
}

export function DashboardActivite() {
  const [items, setItems] = useState<Activite[]>([]);
  const [chargee, setChargee] = useState(false);

  useEffect(() => {
    let vivant = true;
    const charger = async () => {
      if (!supabase) return;
      const { data: profil } = await supabase.rpc("get_my_profile");
      const establishmentId = profil?.[0]?.establishment_id;
      if (!establishmentId) return;

      const [ventesReq, atelierReq, achatsReq] = await Promise.all([
        supabase.from("sales").select("id, reference, total, status, created_at").eq("establishment_id", establishmentId).order("created_at", { ascending: false }).limit(5),
        supabase.from("work_orders").select("id, reference, total_amount, status, opened_at").eq("establishment_id", establishmentId).order("opened_at", { ascending: false }).limit(5),
        supabase.from("purchase_orders").select("id, reference, total_amount, status, ordered_at").eq("establishment_id", establishmentId).order("ordered_at", { ascending: false }).limit(5),
      ]);
      if (!vivant) return;

      const liste: (Activite & { date: number })[] = [];
      for (const v of ((ventesReq.data ?? []) as { id: string; reference: string; total: number; status: string; created_at: string }[])) {
        liste.push({
          id: `vente-${v.id}`,
          titre: `Vente #${v.reference}`,
          montant: `${Number(v.total ?? 0).toLocaleString("fr-FR")} MAD`,
          quand: dateHeure(v.created_at),
          statut: libelleStatutVente(v.status),
          couleur: v.status === "paid" ? "bg-[#5D9E7F]/20 text-[#9fc9b2]" : "bg-[#D6A34D]/20 text-[#F2D58A]",
          date: new Date(v.created_at).getTime(),
        });
      }
      for (const o of ((atelierReq.data ?? []) as { id: string; reference: string; total_amount: number; status: string; opened_at: string }[])) {
        liste.push({
          id: `intervention-${o.id}`,
          titre: `Intervention #${o.reference}`,
          montant: `${Number(o.total_amount ?? 0).toLocaleString("fr-FR")} MAD`,
          quand: dateHeure(o.opened_at),
          statut: o.status === "delivered" ? "Terminée" : "En cours",
          couleur: "bg-[#5B8A8F]/20 text-[#B9DDE8]",
          date: new Date(o.opened_at).getTime(),
        });
      }
      for (const a of ((achatsReq.data ?? []) as { id: string; reference: string; total_amount: number; status: string; ordered_at: string }[])) {
        liste.push({
          id: `achat-${a.id}`,
          titre: `Achat #${a.reference}`,
          montant: `${Number(a.total_amount ?? 0).toLocaleString("fr-FR")} MAD`,
          quand: dateHeure(a.ordered_at),
          statut: "Enregistré",
          couleur: "bg-[#5B7FC7]/20 text-[#9FB7E0]",
          date: new Date(a.ordered_at).getTime(),
        });
      }
      setItems(liste.sort((a, b) => b.date - a.date).slice(0, 6));
      setChargee(true);
    };
    const timer = window.setTimeout(() => void charger(), 0);
    return () => {
      vivant = false;
      window.clearTimeout(timer);
    };
  }, []);

  return (
    <section aria-label="Activité récente" className="dash-panel neon-panel ad-panel-satin flex h-full min-h-0 flex-col p-3">
      <div className="mb-1 flex items-center justify-between gap-2">
        <h2 className="flex min-w-0 items-center gap-2 text-[13px] font-extrabold tracking-tight text-[#F2F7F3]">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#8FB59B]/12 text-[#9fc9b2]"><Icone nom="historique" taille={14} /></span>
          Activité Récente
        </h2>
        <Link href="/tableau-de-bord/historique-ventes" className="dash-panel__link inline-flex shrink-0 items-center gap-1 text-[10.5px] font-bold text-[#86c9a6] hover:underline">Voir tout <span aria-hidden>→</span></Link>
      </div>
      {!chargee ? (
        <p className="py-6 text-center text-xs text-[#A7B7A8]">Chargement de l’activité…</p>
      ) : items.length === 0 ? (
        <p className="py-6 text-center text-xs text-[#A7B7A8]">Aucune activité récente — les ventes, interventions et achats s’afficheront ici.</p>
      ) : (
        <ul className="relative flex flex-1 flex-col gap-0.5 before:absolute before:bottom-2 before:left-[4px] before:top-2 before:w-px before:bg-[#8FB59B]/25">
          {items.map((a) => (
            <li key={a.id} className="relative flex items-start gap-2 rounded-lg py-px pl-5 pr-1">
              <span className="dashboard-timeline-dot absolute left-0 top-2 h-[9px] w-[9px] rounded-full border-2 border-[#07180f] bg-[#86c9a6]" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="break-words whitespace-normal text-[12px] font-bold leading-tight text-[#F2F7F3]">{a.titre}</p>
                <p className="break-words whitespace-normal text-[11px] leading-tight text-[#A7B7A8] tabular-nums">
                  {a.quand} · <strong className="font-semibold text-[#DFE7E2]">{a.montant}</strong>
                </p>
              </div>
              <span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-extrabold leading-tight ${a.couleur}`}>{a.statut}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function DashboardAccesRapide() {
  const acces: { label: string; href: string; icone: NomIcone }[] = [
    { label: "Nouvelle Vente", href: "/tableau-de-bord/point-de-vente", icone: "pos" },
    { label: "Nouvelle Intervention", href: "/tableau-de-bord/atelier", icone: "cle" },
    { label: "Gestion Stock", href: "/tableau-de-bord/stock", icone: "carton" },
    { label: "Rapport Financier", href: "/tableau-de-bord/rapports", icone: "rapport" },
    { label: "Planning", href: "/tableau-de-bord/planning", icone: "planning" },
    { label: "Paramètres", href: "/tableau-de-bord/parametres", icone: "profil" },
  ];
  return (
    <section aria-label="Accès Rapide" className="dash-panel neon-panel neon-panel--gold ad-panel-satin ad-panel-satin--gold flex h-full min-h-0 flex-col p-3">
      <h2 className="mb-1.5 flex items-center gap-2 text-[13px] font-extrabold tracking-tight text-[#F2F7F3]">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#D6A34D]/15 text-[#F2D58A]"><Icone nom="plus" taille={14} /></span>
        Accès Rapide
      </h2>
      <div className="grid flex-1 grid-cols-2 content-start gap-2 sm:grid-cols-3">
        {acces.map((a) => (
          <Link
            key={a.label}
            href={a.href}
            className="dash-quick flex min-h-[58px] flex-col items-center justify-center gap-1 rounded-xl border border-[#D6A34D]/25 bg-black/25 px-2 py-2 text-center text-[11px] font-bold leading-tight text-[#E8ECE8] transition hover:border-[#D6A34D]/50 hover:bg-[#D6A34D]/8"
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#D6A34D]/12 text-[#F2D58A]"><Icone nom={a.icone} taille={15} /></span>
            <span className="break-words">{a.label}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}
