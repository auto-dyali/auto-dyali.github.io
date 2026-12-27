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

import "./employe-interventions.css";

type AuthState = "checking" | "ready";

export default function EmployeInterventionsPage() {
  const router = useRouter();
  const [authState, setAuthState] = useState<AuthState>("checking");
  const [name, setName] = useState<string>("");
  const [initialFilter, setInitialFilter] = useState<DashboardFilter>("actives");
  const [tick, setTick] = useState(() => Date.now());

  // G1 : « Historique » pointe vers /employe/interventions/?filter=transmise —
  // le filtre réel est lu dans la query string (route statique exportée).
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
        const { data: profile } = await supabase
          .from("profiles")
          .select("full_name")
          .eq("id", uid)
          .maybeSingle();
        if (!cancelled) {
          setName(
            (profile as { full_name?: string | null } | null)?.full_name ||
              data.session.user.email?.split("@")[0] ||
              "Employé",
          );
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

  return (
    <main className="iv-page">
      <div className="iv-shell">
        <nav className="iv-nav" aria-label="Navigation Employé">
          <NavLink href="/employe/" icon="dashboard" label="Accueil" />
          <NavLink href="/employe/interventions/" icon="rapport" label="Interventions" active />
          <NavLink href="/employe/interventions/nouvelle/" icon="plus" label="Nouvelle intervention" />
          <NavLink
            href="/employe/interventions/?filter=transmise"
            icon="historique"
            label="Historique"
          />
          <NavLink href="/employe/scanner/" icon="barcode" label="Scanner" />
          <NavLink href="/employe/plus/" icon="pointage" label="Pointage" />
          <NavLink href="/employe/#profil" icon="profil" label="Profil" />
          <button type="button" className="iv-navlink" onClick={() => void onLogout()}>
            <Icone nom="deconnexion" taille={18} /> Déconnexion
          </button>
        </nav>

        <header className="iv-hero">
          <div className="iv-hero-main">
            <Link href="/employe/" className="ad-nav-btn ad-nav-btn--home">
              <span aria-hidden>←</span><span className="ad-nav-btn-label">Accueil</span>
            </Link>
            <p className="iv-eyebrow">Atelier Auto Dyali</p>
            <h1 className="iv-title">Bonjour {name || "…"}</h1>
            <p className="iv-subtitle">
              Pilotez vos interventions : réception, chronomètre serveur, pièces STOCK et
              validation finale vers l&apos;AUTO POS.
            </p>
          </div>
          <Link
            href="/employe/interventions/nouvelle/"
            className="iv-btn iv-btn-primary iv-btn-lg"
          >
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
            // Pas de `newHref` : le CTA de l'en-tête est déjà le bouton de
            // création de cette page (le doublon dans la barre du tableau de
            // bord est retiré ; navigation + CTA conservés).
          />
        )}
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
