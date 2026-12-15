"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Logo } from "@/components/logo";
import { supabase } from "@/lib/supabase-browser";

/**
 * Espace Employé — Pointage + Mon compte.
 * Pas d'accès POS. Données limitées au compte connecté.
 */

type Pointage = { id: string; clock_in: string; clock_out: string | null; method: string };
type Profil = { full_name: string; role: string; fonction: string | null; is_active: boolean | null; login_id: string | null };

const heure = (v: string) => new Date(v).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });

function libelleFonction(fonction: string | null): string {
  const map: Record<string, string> = { employe: "Employé", caissier: "Caissier", technicien: "Technicien", gestionnaire_stock: "Gestionnaire de stock", comptable: "Comptable", finance: "Finance", support: "Support" };
  if (!fonction) return "Employé";
  return map[fonction] ?? fonction.replace(/_/g, " ");
}

export default function PlusPage() {
  const router = useRouter();
  const [profil, setProfil] = useState<Profil | null>(null);
  const [employeId, setEmployeId] = useState<string | null>(null);
  const [pointages, setPointages] = useState<Pointage[]>([]);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [traitement, setTraitement] = useState(false);

  async function charger() {
    if (!supabase) { setChargement(false); return; }
    const { data: session } = await supabase.auth.getSession();
    const user = session.session?.user;
    if (!user) { router.replace("/connexion/"); return; }

    const { data: profile } = await supabase
      .from("profiles")
      .select("full_name, role, fonction, is_active, login_id")
      .eq("id", user.id)
      .maybeSingle();
    const p = (profile ?? null) as Profil | null;
    if (!p || p.role !== "employee" || p.is_active === false) { router.replace("/connexion/"); return; }
    setProfil(p);

    const { data: emp } = await supabase
      .from("employees")
      .select("id")
      .eq("profile_id", user.id)
      .maybeSingle();
    if (!emp) { setChargement(false); return; }
    const empId = (emp as { id: string }).id;
    setEmployeId(empId);
    const debutJour = new Date();
    debutJour.setHours(0, 0, 0, 0);
    const { data } = await supabase
      .from("attendance")
      .select("id, clock_in, clock_out, method")
      .eq("employee_id", empId)
      .gte("clock_in", debutJour.toISOString())
      .order("clock_in", { ascending: false });
    setPointages((data ?? []) as Pointage[]);
    setChargement(false);
  }

  useEffect(() => {
    const timer = window.setTimeout(() => void charger(), 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sessionOuverte = pointages.find((p) => !p.clock_out) ?? null;

  async function pointer(entree: boolean) {
    if (!supabase || !employeId || traitement) return;
    setTraitement(true);
    setErreur(null);
    setNotice(null);
    try {
      const { data: session } = await supabase.auth.getSession();
      const user = session.session?.user;
      if (!user) throw new Error("Session expirée.");
      const { data: profile } = await supabase.from("profiles").select("establishment_id").eq("id", user.id).maybeSingle();
      const establishmentId = (profile as { establishment_id?: string } | null)?.establishment_id;
      if (!establishmentId) throw new Error("Établissement introuvable.");

      if (entree) {
        const { error: insertError } = await supabase.from("attendance").insert({
          establishment_id: establishmentId,
          employee_id: employeId,
          method: "manual",
        });
        if (insertError) throw new Error(insertError.message);
        setNotice("Entrée enregistrée. Bonne journée !");
      } else {
        if (!sessionOuverte) throw new Error("Aucune session ouverte.");
        const { error: updateError } = await supabase
          .from("attendance")
          .update({ clock_out: new Date().toISOString() })
          .eq("id", sessionOuverte.id);
        if (updateError) throw new Error(updateError.message);
        setNotice(`Sortie enregistrée — session de ${heure(sessionOuverte.clock_in)} à ${heure(new Date().toISOString())}.`);
      }
      await charger();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Pointage impossible.");
    } finally {
      setTraitement(false);
    }
  }

  async function deconnecter() {
    if (!supabase) return;
    await supabase.auth.signOut();
    router.replace("/connexion/");
  }

  const heuresDuJour = pointages.reduce((total, p) => {
    if (!p.clock_out) return total;
    return total + (new Date(p.clock_out).getTime() - new Date(p.clock_in).getTime()) / 3_600_000;
  }, 0);

  return (
    <main className="min-h-screen bg-[#252D2D] p-5 text-[#E8ECE8]">
      <div className="mx-auto max-w-md">
        <div className="flex items-center justify-between">
          <button type="button" onClick={() => router.replace("/employe/")} className="text-sm text-[#8FB59B]">← Retour</button>
          <Logo compact />
        </div>

        <h1 className="titre-or mt-6 text-2xl font-extrabold">Pointage</h1>
        <p className="mt-1 text-sm text-[#A7B7A8]">Entrées et sorties réelles de la journée.</p>

        {erreur && <p role="alert" className="mt-4 rounded-lg bg-[#C5716B]/15 px-4 py-3 text-sm text-[#C5716B]">{erreur}</p>}
        {notice && <p role="status" className="mt-4 rounded-lg bg-[#8DA298]/10 px-4 py-3 text-sm text-[#8DA298]">{notice}</p>}

        <section className="carte mt-5 p-5 text-center">
          {chargement ? (
            <p className="py-6 text-sm text-[#A7B7A8]">Chargement…</p>
          ) : !employeId ? (
            <p className="py-4 text-sm text-[#A7B7A8]">Aucune fiche employé liée à ce compte. Le pointage sera disponible après association par le manager.</p>
          ) : sessionOuverte ? (
            <>
              <p className="text-xs text-[#A7B7A8]">Session en cours depuis</p>
              <p className="titre-or mt-2 text-4xl font-extrabold">{heure(sessionOuverte.clock_in)}</p>
              <button type="button" onClick={() => void pointer(false)} disabled={traitement} className="mt-5 min-h-12 w-full rounded-lg bg-[#C5716B] px-5 text-sm font-bold text-white disabled:opacity-40">
                {traitement ? "Enregistrement…" : "Pointer la sortie"}
              </button>
            </>
          ) : (
            <>
              <p className="text-xs text-[#A7B7A8]">Aucune session ouverte aujourd’hui</p>
              <button type="button" onClick={() => void pointer(true)} disabled={traitement} className="btn-or mt-5 min-h-12 w-full text-sm font-bold disabled:opacity-40">
                {traitement ? "Enregistrement…" : "Pointer l’entrée"}
              </button>
            </>
          )}
        </section>

        <section className="carte mt-5 p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold">Sessions du jour</h2>
            <span className="text-xs text-[#A7B7A8]">{heuresDuJour.toFixed(1)} h cumulées</span>
          </div>
          <ul className="mt-3 divide-y divide-[#8FB59B]/10">
            {pointages.map((p) => (
              <li key={p.id} className="flex items-center justify-between py-2.5 text-sm">
                <span className="text-[#DFE7E2]">{heure(p.clock_in)} → {p.clock_out ? heure(p.clock_out) : "en cours"}</span>
                <span className="text-xs text-[#A7B7A8]">{p.clock_out ? `${(((new Date(p.clock_out).getTime() - new Date(p.clock_in).getTime()) / 3_600_000)).toFixed(1)} h` : "…"}</span>
              </li>
            ))}
            {!pointages.length && <li className="py-4 text-center text-sm text-[#A7B7A8]">Aucun pointage aujourd’hui.</li>}
          </ul>
        </section>

        <section id="compte" className="carte mt-5 p-5">
          <h2 className="text-sm font-bold">Mon compte</h2>
          <dl className="mt-3 space-y-2 text-xs">
            <div className="flex justify-between gap-3"><dt className="text-[#A7B7A8]">Nom</dt><dd className="text-[#E8ECE8] font-medium">{profil?.full_name ?? "—"}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-[#A7B7A8]">Identifiant</dt><dd className="text-[#E8ECE8] font-medium break-all">{profil?.login_id ?? "—"}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-[#A7B7A8]">Fonction</dt><dd className="text-[#E8ECE8] font-medium">{libelleFonction(profil?.fonction ?? null)}</dd></div>
          </dl>
          <p className="mt-3 text-[10px] text-[#A7B7A8]">Accès limité à votre rôle. Les actions sensibles nécessitent une autorisation Manager.</p>
          <button type="button" onClick={() => void deconnecter()} className="mt-4 min-h-11 w-full rounded-lg border border-[#C5716B]/40 px-4 text-sm font-semibold text-[#C5716B]">Se déconnecter</button>
        </section>
      </div>
    </main>
  );
}
