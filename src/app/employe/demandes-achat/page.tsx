"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabase-browser";
import { DemandeAchatModule } from "@/components/demande-achat-module";
import { EmployeShell } from "@/components/employe-shell";

/**
 * Accès EMPLOYÉ aux demandes d'achat (mission ACHATS PRO V2, P0-D).
 *
 * Réutilisation STRICTE du module existant (DemandeAchatModule) — aucun
 * deuxième workflow : le même composant, les mêmes RPC (creer_demande_achat,
 * soumettre_demande_achat, annuler_demande_achat…), les mêmes garde-fous.
 *
 * Rôles (garde identique à l'espace employé /employe/) :
 *  - employee : crée, soumet, annule SES demandes ; suit l'historique ;
 *  - manager  : accès complet (validation/refus/conversion/affectation),
 *    déjà possible via /tableau-de-bord/demandes-achat ;
 *  - validation, refus et conversion restent RÉSERVÉS au responsable côté
 *    interface (isManager) ET côté serveur (RPC 0093 : seul un Manager ou
 *    saas_admin peut valider/refuser/convertir — l'auto-validation par
 *    l'employé est refusée par la base).
 */

type AuthState = "checking" | "ready" | "refuse";

export default function EmployeDemandesAchatPage() {
  const router = useRouter();
  const [authState, setAuthState] = useState<AuthState>("checking");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (!supabase) {
          // Pas de client configuré : le module affiche son message dédié.
          if (!cancelled) setAuthState("ready");
          return;
        }
        const { data } = await supabase.auth.getSession();
        if (cancelled) return;
        if (!data.session) {
          router.replace("/connexion/");
          return;
        }
        const { data: profile } = await supabase.rpc("get_my_profile");
        if (cancelled) return;
        const role = (profile as Array<{ role?: string }> | null)?.[0]?.role;
        if (role && role !== "employee" && role !== "manager") {
          setAuthState("refuse");
          return;
        }
        setAuthState("ready");
      } catch {
        if (!cancelled) router.replace("/connexion/");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [router]);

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

  if (authState !== "ready") {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#252D2D] p-6 text-center text-[#E8ECE8]">
        <p className="text-sm text-[#A7B7A8]">Chargement…</p>
      </main>
    );
  }

  return (
    <EmployeShell actif="Demandes d'achat">
      <div className="mx-auto w-full max-w-6xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs uppercase tracking-wide text-[#A7B7A8]">Espace Employé — Atelier Auto Dyali</p>
            <h1 className="titre-or text-xl font-extrabold">Demandes d&apos;achat</h1>
            <p className="mt-1 text-sm text-[#A7B7A8]">
              Créez et soumettez vos demandes ; un Manager les valide ou les refuse.
            </p>
          </div>
          <Link href="/employe/" className="ad-nav-btn ad-nav-btn--home">
            <span aria-hidden>←</span><span className="ad-nav-btn-label">Accueil</span>
          </Link>
        </div>
        <DemandeAchatModule />
      </div>
    </EmployeShell>
  );
}
