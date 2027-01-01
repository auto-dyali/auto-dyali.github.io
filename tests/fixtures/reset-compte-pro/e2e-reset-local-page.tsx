"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase-browser";
import { AbonneActionsMenu, type AbonneAction } from "@/components/super-admin-actions-menu";
import { ResetCompteModal } from "@/components/reset-compte-modal";

const ROW = { id: "11111111-1111-4111-8111-111111111111", name: "ZZ_LOCAL_TEST_A", slug: "zz-local-test-a" };
const VOISIN = { id: "22222222-2222-4222-8222-222222222222", name: "ZZ_LOCAL_TEST_B" };
const ACTIONS: AbonneAction[] = ["consulter","modifier","reinitialiser","identifiants","renouveler","suspendre","archiver","supprimer"];

function readSessionUserId(): string | null {
  try {
    for (const k of Object.keys(localStorage)) {
      if (!k.startsWith("sb-") || !k.endsWith("-auth-token")) continue;
      const raw = localStorage.getItem(k);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      const id = parsed?.user?.id ?? parsed?.currentSession?.user?.id;
      if (typeof id === "string" && id) return id;
    }
  } catch { /* noop */ }
  return null;
}

/**
 * Harnais local TEMPORAIRE (tests Playwright uniquement).
 * - Rend les vrais composants React (menu + modal reset).
 * - Vérifie le contrat auth/profile via le client Supabase (mocké en test).
 * - Aucun appel distant: le runner + les tests bloquent le réseau externe.
 */
export default function E2EResetLocal() {
  const [open, setOpen] = useState(false);
  const [lastAction, setLastAction] = useState("");
  const [role, setRole] = useState<string | null>(null);
  const [authReady, setAuthReady] = useState(false);

  useEffect(() => {
    let mounted = true;
    (async () => {
      if (!supabase) { if (mounted) { setRole(null); setAuthReady(true); } return; }
      // Lecture session locale (stockage Supabase v2) puis validation profil via API mockée.
      let userId = readSessionUserId();
      if (!userId) {
        const { data } = await supabase.auth.getSession();
        userId = data.session?.user?.id ?? null;
      }
      if (!userId) { if (mounted) { setRole(null); setAuthReady(true); } return; }
      const { data } = await supabase.from("profiles").select("id,role,is_active").eq("id", userId).maybeSingle();
      const r = (data as { role?: string; is_active?: boolean } | null);
      if (mounted) { setRole(r?.is_active ? (r.role ?? null) : "inactive"); setAuthReady(true); }
    })().catch(() => { if (mounted) { setRole(null); setAuthReady(true); } });
    return () => { mounted = false; };
  }, []);

  if (!authReady) return <main style={{ padding: 24, background: "#222B2A", minHeight: "100vh", color: "#DFE7E2" }}>Chargement…</main>;

  if (role !== "saas_admin") {
    return (
      <main style={{ padding: 24, background: "#222B2A", minHeight: "100vh", color: "#DFE7E2" }}>
        <h1>Entreprises (test local)</h1>
        <p role="alert">Accès refusé : cette page est réservée à l’administrateur de la plateforme.</p>
      </main>
    );
  }

  return (
    <main style={{ padding: 24, background: "#222B2A", minHeight: "100vh", color: "#DFE7E2" }}>
      <h1>Entreprises (test local)</h1>
      <div data-testid="row-a">
        <span>{ROW.name}</span>
        <AbonneActionsMenu label={ROW.name} actions={ACTIONS} onAction={(a) => { setLastAction(a); if (a === "reinitialiser") setOpen(true); }} />
      </div>
      <div data-testid="row-b">
        <span>{VOISIN.name}</span>
        <AbonneActionsMenu label={VOISIN.name} actions={ACTIONS} onAction={() => {}} />
      </div>
      <div data-testid="last-action">{lastAction}</div>
      {open && <ResetCompteModal etablissement={ROW} onFermer={() => setOpen(false)} onSucces={() => setLastAction("success")} />}
    </main>
  );
}
