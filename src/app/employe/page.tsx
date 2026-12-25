/* eslint-disable react-hooks/set-state-in-effect */
"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase-browser";
import { Icone, type NomIcone } from "@/components/icones";
import { formatSeconds } from "@/modules/interventions/utils/intervention-format";
import { useInterventionsDashboardData } from "@/modules/interventions/hooks/use-interventions-dashboard-data";
import {
  InterventionsDashboard,
  normalizeDashboardFilter,
  type DashboardFilter,
} from "@/modules/interventions/components/interventions-dashboard";

import "./interventions/employe-interventions.css";

/**
 * Accueil Employé — véritable espace principal de l'atelier (Chantier 2).
 *
 * Remplace l'ancien tableau de bord (tuiles work_orders, sections Pointage /
 * Rendez-vous / Tâches obsolètes) par la nouvelle expérience : KPI
 * Interventions cliquables avec filtres réels, dossier en cours avec
 * chronomètre serveur, accès direct à la création et au suivi, et raccourcis
 * conservés (Scanner, Pointage, Historique, Profil).
 *
 * Sécurité : session vérifiée avant toute donnée, rôle restreint à
 * employee / manager (écran d'accès refusé sinon), données chargées uniquement
 * via le RLS existant (`listMyInterventions`). Aucune écriture ici.
 */

type AuthState = "checking" | "ready" | "refuse";

export default function EmployePage() {
  const router = useRouter();
  const [authState, setAuthState] = useState<AuthState>("checking");
  const [name, setName] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const [initialFilter, setInitialFilter] = useState<DashboardFilter>("actives");
  const [tick, setTick] = useState(() => Date.now());

  // Filtre initial lu dans la query string (route statique exportée).
  useEffect(() => {
    const raw = new URLSearchParams(window.location.search).get("filter");
    if (raw) setInitialFilter(normalizeDashboardFilter(raw));
  }, []);

  useEffect(() => {
    if (authState !== "ready") return;
    const timer = window.setInterval(() => setTick(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [authState]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!supabase) {
        if (!cancelled) setAuthState("ready");
        return;
      }
      const { data } = await supabase.auth.getSession();
      if (cancelled) return;
      if (!data.session) {
        router.replace("/connexion/");
        return;
      }
      try {
        const uid = data.session.user.id;
        const [{ data: profile }, { data: profileFull }] = await Promise.all([
          supabase.rpc("get_my_profile"),
          supabase.from("profiles").select("full_name").eq("id", uid).maybeSingle(),
        ]);
        if (cancelled) return;
        const role = (profile as Array<{ role?: string }> | null)?.[0]?.role;
        if (role && role !== "employee" && role !== "manager") {
          setAuthState("refuse");
          return;
        }
        setName(
          (profileFull as { full_name?: string | null } | null)?.full_name ||
            data.session.user.email?.split("@")[0] ||
            "Employé",
        );
        if (role === "employee") {
          const { data: emp } = await supabase
            .from("employees")
            .select("job_title")
            .eq("profile_id", uid)
            .maybeSingle();
          if (!cancelled) setJobTitle((emp as { job_title?: string | null } | null)?.job_title ?? "");
        }
      } catch {
        if (!cancelled) setName("Employé");
      }
      if (!cancelled) setAuthState("ready");
    })();
    return () => {
      cancelled = true;
    };
  }, [router]);

  const { rows, refs, loading, error, reload } = useInterventionsDashboardData(
    "mine",
    authState === "ready",
  );

  const onOpen = useCallback(
    (it: { id: string }) => {
      router.push(`/employe/interventions/detail/?id=${encodeURIComponent(it.id)}`);
    },
    [router],
  );

  const active = useMemo(() => rows.find((r) => r.status === "en_cours") ?? null, [rows]);

  const activeElapsed = useMemo(() => {
    if (!active) return 0;
    let s = Number(active.active_seconds || 0);
    if (active.last_started_at) {
      s += Math.max(0, Math.floor((tick - new Date(active.last_started_at).getTime()) / 1000));
    }
    return s;
  }, [active, tick]);

  async function onLogout() {
    await supabase?.auth.signOut();
    router.replace("/connexion/");
  }

  if (authState === "refuse") {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[#252D2D] p-6 text-center text-[#E8ECE8]">
        <p className="text-sm text-[#C5716B]">Accès refusé : cet espace est réservé aux employés.</p>
        <button type="button" onClick={() => router.replace("/connexion/")} className="btn-or px-5 py-2 text-sm">
          Revenir à la connexion
        </button>
      </main>
    );
  }

  return (
    <main className="iv-page">
      <div className="iv-shell">
        <nav className="iv-nav" aria-label="Navigation Employé">
          <NavLink href="/employe/" icon="dashboard" label="Accueil" active />
          <NavLink href="/employe/interventions/" icon="rapport" label="Interventions" />
          <NavLink href="/employe/interventions/nouvelle/" icon="plus" label="Nouvelle intervention" />
          <NavLink href="/employe/interventions/?filter=transmise" icon="historique" label="Historique" />
          <NavLink href="/employe/scanner/" icon="barcode" label="Scanner" />
          <NavLink href="/employe/demandes-achat/" icon="carton" label="Demandes d'achat" />
          <NavLink href="/employe/plus/" icon="pointage" label="Pointage" />
          <NavLink href="/employe/#profil" icon="profil" label="Profil" />
          <button type="button" className="iv-navlink" onClick={() => void onLogout()}>
            <Icone nom="deconnexion" taille={18} /> Déconnexion
          </button>
        </nav>

        <header className="iv-hero">
          <div className="iv-hero-main">
            <p className="iv-eyebrow">Atelier Auto Dyali</p>
            <h1 className="iv-title">Bonjour {name || "…"}</h1>
            <p className="iv-subtitle">
              Votre espace atelier : interventions avec chronomètre serveur, pièces STOCK,
              validation finale vers l&apos;AUTO POS, pointage et scanner.
            </p>
          </div>
          <Link href="/employe/interventions/nouvelle/" className="iv-btn iv-btn-primary iv-btn-lg">
            <Icone nom="plus" taille={20} couleur="#122018" /> Nouvelle intervention
          </Link>
        </header>

        {active && (
          <button
            type="button"
            className="iv-active-banner"
            onClick={() => router.push(`/employe/interventions/detail/?id=${active.id}`)}
          >
            <span className="iv-live-dot" aria-hidden />
            <strong>En cours : {active.reference_code}</strong>
            <span>{formatSeconds(activeElapsed)}</span>
          </button>
        )}

        {authState === "checking" ? (
          <p className="iv-meta" style={{ marginTop: 16 }}>
            Vérification de la session…
          </p>
        ) : (
          <InterventionsDashboard
            mode="employe"
            rows={rows}
            refs={refs}
            loading={loading}
            error={error}
            reload={reload}
            onOpen={onOpen}
            initialFilter={initialFilter}
            // Pas de `newHref` ici : le bouton « Nouvelle intervention » du
            // tableau de bord dupliquerait le CTA de l'en-tête (même page,
            // même destination). L'accès à la création reste disponible via le
            // CTA de l'en-tête et le lien de navigation — aucun accès utile
            // supprimé, seul le doublon confirmé est retiré.
          />
        )}

        <section aria-label="Espace et raccourcis" className="iv-section" style={{ marginTop: 20 }}>
          <div className="iv-section-head">
            <div>
              <h2 className="iv-section-title">Espace employé</h2>
              <p className="iv-section-subtitle">
                Raccourcis conservés du poste atelier : scanner produit, pointage, historique
                des interventions transmises et profil.
              </p>
            </div>
          </div>
          <div
            style={{
              display: "grid",
              gap: 12,
              gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
            }}
          >
            <Shortcut href="/employe/scanner/" icon="barcode" label="Scanner produit" hint="Lecture code-barres au comptoir" />
            <Shortcut href="/employe/plus/" icon="pointage" label="Pointage" hint="Entrées / sorties de la journée" />
            <Shortcut
              href="/employe/interventions/?filter=transmise"
              icon="historique"
              label="Historique"
              hint="Interventions transmises à la caisse"
            />
            <Shortcut
              href="/employe/interventions/"
              icon="rapport"
              label="Toutes mes interventions"
              hint="KPI, filtres et dossiers actifs"
            />
          </div>
        </section>

        <section id="profil" aria-label="Profil employé" className="iv-section">
          <div className="iv-section-head">
            <div>
              <h2 className="iv-section-title">Profil</h2>
              <p className="iv-section-subtitle">Identité du compte connecté et sécurité du mot de passe.</p>
            </div>
          </div>
          <dl
            style={{
              display: "grid",
              gap: 10,
              gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
              margin: 0,
            }}
          >
            <div>
              <dt className="iv-meta">Nom</dt>
              <dd style={{ margin: "4px 0 0", fontWeight: 800 }}>{name || "…"}</dd>
            </div>
            <div>
              <dt className="iv-meta">Poste</dt>
              <dd style={{ margin: "4px 0 0", fontWeight: 800 }}>{jobTitle || "Technicien atelier"}</dd>
            </div>
          </dl>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 14 }}>
            <Link href="/changer-mot-de-passe/" className="iv-btn">
              <Icone nom="shield" taille={18} /> Changer le mot de passe
            </Link>
            <button type="button" className="iv-btn" onClick={() => void onLogout()}>
              <Icone nom="deconnexion" taille={18} /> Déconnexion
            </button>
          </div>
        </section>
      </div>
    </main>
  );
}

function NavLink({
  href,
  icon,
  label,
  active,
}: {
  href: string;
  icon: NomIcone;
  label: string;
  active?: boolean;
}) {
  return (
    <Link href={href} className={`iv-navlink${active ? " is-active" : ""}`}>
      <Icone nom={icon} taille={18} couleur={active ? "#edcf88" : undefined} /> {label}
    </Link>
  );
}

function Shortcut({
  href,
  icon,
  label,
  hint,
}: {
  href: string;
  icon: NomIcone;
  label: string;
  hint: string;
}) {
  return (
    <Link href={href} className="iv-btn" style={{ flexDirection: "column", alignItems: "flex-start", gap: 4 }}>
      <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
        <Icone nom={icon} taille={18} /> {label}
      </span>
      <span className="iv-meta" style={{ marginTop: 0, fontWeight: 600 }}>
        {hint}
      </span>
    </Link>
  );
}
