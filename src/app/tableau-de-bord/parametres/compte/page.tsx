"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase-browser";
import { ShellApp } from "@/components/shell-app";
import { ThemeCustomizer } from "@/components/theme-customizer";

export default function CompteThemesPage() {
  const [establishmentId, setEstablishmentId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    const run = async () => {
      if (!supabase) { setErreur("Configuration Supabase absente."); setLoading(false); return; }
      try {
        const { data: auth } = await supabase.auth.getUser();
        const user = auth?.user;
        if (!user) { setErreur("Session introuvable."); setLoading(false); return; }
        const { data: profile, error } = await supabase
          .from("profiles")
          .select("establishment_id")
          .eq("id", user.id)
          .maybeSingle();
        if (error) throw error;
        setEstablishmentId((profile?.establishment_id as string | null) ?? null);
      } catch (e: unknown) {
        setErreur(e instanceof Error ? e.message : "Impossible de charger le profil.");
      } finally {
        setLoading(false);
      }
    };
    void run();
  }, []);

  return (
    <ShellApp actif="Paramètres" feature="dashboard" salutation="Thèmes" sousTitre="Personnalisation graphique de votre établissement.">
      <div className="mb-6">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#8FB59B]/70">AUTO DYALI PRO · Thèmes</p>
        <h1 className="mt-2 text-2xl font-bold text-[#E8ECE8]">Centre de personnalisation</h1>
        <p className="mt-2 text-sm text-[#A7B7A8]">Personnalisez les couleurs, textures, images et logo de votre établissement. Les paramètres Super Admin restent indépendants.</p>
      </div>
      {loading && <p className="text-sm text-[#A7B7A8]">Chargement…</p>}
      {erreur && <div className="mb-4 rounded-lg bg-[#C5716B]/15 px-4 py-3 text-sm text-[#C5716B]">{erreur}</div>}
      {!loading && !erreur && (
        <ThemeCustomizer
          scope="establishment"
          establishmentId={establishmentId}
          allowedThemeTypes={["auto_dyali_pro"]}
        />
      )}
    </ShellApp>
  );
}
