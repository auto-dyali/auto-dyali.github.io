"use client";

import Link from "next/link";
import { Logo } from "@/components/logo";
import { Icone, type NomIcone } from "@/components/icones";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase-browser";

/**
 * Espace Employé — tableau de bord mobile.
 * Affichage adapté à la fonction réelle (profil). Aucune donnée sensible exposée.
 * AUTO POS reste hors périmètre.
 */

type Profil = { full_name: string; role: string; fonction: string | null; establishment_id: string | null; is_active: boolean | null };

function libelleFonction(fonction: string | null): string {
  const map: Record<string, string> = {
    employe: "Employé",
    caissier: "Caissier",
    technicien: "Technicien",
    gestionnaire_stock: "Gestionnaire de stock",
    comptable: "Comptable",
    finance: "Finance",
    support: "Support",
  };
  if (!fonction) return "Employé";
  return map[fonction] ?? fonction.replace(/_/g, " ");
}

export default function EmployePage() {
  const router = useRouter();
  const statutStyle: Record<string, string> = {
    pending: "bg-[#64867B]/25 text-[#A7B7A8]",
    in_progress: "bg-[#8FB59B]/20 text-[#DFE7E2]",
    waiting_parts: "bg-[#8FB59B]/15 text-[#DFE7E2]",
    done: "bg-[#8DA298]/20 text-[#8DA298]",
    delivered: "bg-[#8DA298]/25 text-[#8DA298]",
    cancelled: "bg-[#C5716B]/15 text-[#C5716B]",
  };
  const statutLabel: Record<string, string> = {
    pending: "À faire",
    in_progress: "En cours",
    waiting_parts: "Pièces en attente",
    done: "Terminé",
    delivered: "Livré",
    cancelled: "Annulé",
  };

  const [profil, setProfil] = useState<Profil | null>(null);
  const [employee, setEmployee] = useState<{ id: string; full_name: string; job_title: string } | null>(null);
  const [orders, setOrders] = useState<{ id: string; reference: string; status: string; diagnosis: string | null }[]>([]);
  const [appointments, setAppointments] = useState<{ id: string; slot_start: string; status: string }[]>([]);
  const [attendanceCount, setAttendanceCount] = useState(0);
  const [accesRefuse, setAccesRefuse] = useState<string | null>(null);
  const [chargement, setChargement] = useState(true);

  useEffect(() => {
    const timer = window.setTimeout(async () => {
      if (!supabase) { setChargement(false); return; }
      const { data: session } = await supabase.auth.getSession();
      const user = session.session?.user;
      if (!user) { router.replace("/connexion/"); return; }

      const { data: profile } = await supabase
        .from("profiles")
        .select("full_name, role, fonction, establishment_id, is_active")
        .eq("id", user.id)
        .maybeSingle();
      const p = (profile ?? null) as Profil | null;
      if (!p) { setAccesRefuse("Profil introuvable. Contactez votre manager."); setChargement(false); return; }
      if (p.role !== "employee") { setAccesRefuse("Cet espace est réservé aux employés."); setChargement(false); return; }
      if (p.is_active === false) { setAccesRefuse("Votre compte est désactivé. Contactez votre manager."); setChargement(false); return; }
      setProfil(p);

      const { data: employeeData } = await supabase
        .from("employees")
        .select("id, full_name, job_title")
        .eq("profile_id", user.id)
        .maybeSingle();
      const emp = (employeeData ?? null) as { id: string; full_name: string; job_title: string } | null;
      setEmployee(emp);
      if (emp) {
        const [{ data: orderData }, { count }, { data: appointmentData }] = await Promise.all([
          supabase.from("work_orders").select("id, reference, status, diagnosis").eq("assigned_to", emp.id).order("created_at", { ascending: false }).limit(6),
          supabase.from("attendance").select("id", { count: "exact", head: true }).eq("employee_id", emp.id),
          supabase.from("appointments").select("id, slot_start, status").eq("mechanic_id", emp.id).order("slot_start"),
        ]);
        setOrders((orderData ?? []) as typeof orders);
        setAttendanceCount(count ?? 0);
        setAppointments((appointmentData ?? []) as typeof appointments);
      }
      setChargement(false);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [router]);

  const nom = profil?.full_name || employee?.full_name || "Employé";
  const fonction = libelleFonction(profil?.fonction ?? null);

  const tuiles = [
    { label: "Mes interventions", valeur: orders.length, icone: "cle" as NomIcone },
    { label: "Pointages", valeur: attendanceCount, icone: "pointage" as NomIcone },
    { label: "Rendez-vous", valeur: appointments.length, icone: "planning" as NomIcone },
    { label: "En cours", valeur: orders.filter((o) => o.status !== "done" && o.status !== "delivered" && o.status !== "cancelled").length, icone: "rapport" as NomIcone },
  ];

  const raccourcis: { label: string; icone: NomIcone; href: string; show: boolean }[] = [
    { label: "Pointage", icone: "pointage", href: "/employe/plus", show: true },
    { label: "Mes interventions", icone: "cle", href: "/employe#interventions", show: true },
    { label: "Mon compte", icone: "client", href: "/employe/plus#compte", show: true },
  ];

  if (accesRefuse) return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[#252D2D] p-6 text-center text-[#E8ECE8]">
      <p className="text-sm text-[#C5716B]">Accès refusé : {accesRefuse}</p>
      <button type="button" onClick={() => router.replace("/connexion/")} className="btn-or px-5 py-2 text-sm">Revenir à la connexion</button>
    </main>
  );

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md md:max-w-5xl flex-col bg-[#252D2D] pb-24 md:pb-8">
      <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-[#8FB59B]/15 bg-[#252D2D]/95 px-4 py-3 backdrop-blur md:px-8">
        <Logo compact className="flex-1 items-center" />
        <div className="hidden md:flex items-center gap-3 mr-3 text-right">
          <div>
            <p className="text-xs font-semibold text-[#E8ECE8]">{nom}</p>
            <p className="text-[10px] text-[#A7B7A8]">{fonction}</p>
          </div>
        </div>
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#344440] text-[10px] font-bold text-[#DFE7E2]">
          {nom.split(" ").filter(Boolean).map((mot) => mot[0]).slice(0, 2).join("").toUpperCase() || "EM"}
        </span>
      </header>

      <div className="flex flex-col gap-4 p-4 md:p-8">
        <div>
          <p className="text-sm md:text-lg font-bold text-[#E8ECE8]">Bonjour {nom}</p>
          <p className="text-xs md:text-sm text-[#A7B7A8]">{fonction} · {chargement ? "Chargement…" : "Votre espace de travail"}</p>
        </div>

        <section aria-label="Aperçu du jour" className="grid grid-cols-2 sm:grid-cols-4 gap-2 md:gap-4">
          {tuiles.map((t) => (
            <div key={t.label} className="carte-2 flex flex-col items-center gap-1.5 rounded-xl p-3 md:p-4 text-center">
              <Icone nom={t.icone} taille={20} />
              <span className="titre-or text-base md:text-xl font-extrabold">{t.valeur}</span>
              <span className="text-[9px] md:text-[11px] leading-tight text-[#A7B7A8]">{t.label}</span>
            </div>
          ))}
        </section>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <section id="interventions" aria-label="Mes interventions" className="md:col-span-2">
            <h2 className="mb-2 text-sm font-bold text-[#E8ECE8]">Mes interventions</h2>
            <ul className="flex flex-col gap-2">
              {chargement && <li className="carte p-4 text-center text-xs text-[#A7B7A8]">Chargement…</li>}
              {!chargement && !employee && <li className="carte p-4 text-center text-xs text-[#A7B7A8]">Aucune fiche employé liée à ce compte. Contactez votre manager pour l’association.</li>}
              {!chargement && employee && !orders.length && <li className="carte p-4 text-center text-xs text-[#A7B7A8]">Aucune intervention assignée.</li>}
              {orders.map((i) => (
                <li key={i.id} className="carte flex items-center gap-3 p-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#344440]">
                    <Icone nom="voiture" taille={20} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-[#E8ECE8]">{i.reference} — <span className="font-medium">{i.diagnosis ?? "Intervention atelier"}</span></p>
                    <p className="mt-0.5 text-[11px] text-[#A7B7A8]">Ordre de réparation</p>
                  </div>
                  <span className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold ${statutStyle[i.status] ?? "bg-[#8DA298]/20 text-[#8DA298]"}`}>
                    {statutLabel[i.status] ?? i.status}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          <div className="space-y-4">
            <section aria-label="Raccourcis" className="grid grid-cols-3 md:grid-cols-1 gap-2">
              {raccourcis.filter((r) => r.show).map((r) => (
                <Link key={r.label} href={r.href} className="carte-2 flex flex-col md:flex-row items-center gap-2 md:gap-3 rounded-xl p-4 transition hover:border-[#8FB59B]/40">
                  <Icone nom={r.icone} taille={22} />
                  <span className="text-center md:text-left text-[10px] md:text-xs font-semibold text-[#E8ECE8]">{r.label}</span>
                </Link>
              ))}
            </section>

            <section aria-label="Mon profil" className="carte p-4">
              <h2 className="text-sm font-bold text-[#E8ECE8]">Mon compte</h2>
              <dl className="mt-3 space-y-2 text-xs">
                <div className="flex justify-between gap-3"><dt className="text-[#A7B7A8]">Nom</dt><dd className="text-[#E8ECE8] font-medium">{nom}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-[#A7B7A8]">Fonction</dt><dd className="text-[#E8ECE8] font-medium">{fonction}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-[#A7B7A8]">Accès</dt><dd className="text-[#8FB59B] font-medium">Espace employé</dd></div>
              </dl>
              <p className="mt-3 text-[10px] text-[#A7B7A8]">Les accès POS et les actions sensibles restent soumis aux permissions Manager.</p>
            </section>
          </div>
        </div>
      </div>

      <nav aria-label="Navigation principale" className="fixed inset-x-0 bottom-0 z-20 mx-auto flex max-w-md md:hidden items-stretch justify-between border-t border-[#8FB59B]/20 bg-[#2C3735] px-4 py-2">
        {[
          { label: "Accueil", icone: "pos" as NomIcone, href: "/employe", actif: true },
          { label: "Interventions", icone: "cle" as NomIcone, href: "/employe#interventions" },
          { label: "Pointage", icone: "pointage" as NomIcone, href: "/employe/plus" },
          { label: "Compte", icone: "client" as NomIcone, href: "/employe/plus#compte" },
        ].map((n) => (
          <Link key={n.label} href={n.href}
            className={`flex flex-1 flex-col items-center gap-1 py-1 text-[10px] ${
              n.actif ? "font-bold text-[#DFE7E2]" : "text-[#A7B7A8]"
            }`}>
            <Icone nom={n.icone} taille={18} />
            {n.label}
          </Link>
        ))}
      </nav>
    </main>
  );
}
