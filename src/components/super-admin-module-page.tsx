"use client";

/**
 * Conteneur partagé des modules Super Admin :
 * garde d'accès + shell (sidebar/topbar) + déconnexion + compteur d'audit.
 *
 * GV5 §57 : chaque page reçoit un bandeau d'identité distinct (numéro,
 * icône, accent, fil d'Ariane, motif) dérivé de sa route canonique.
 */

import { useEffect, useState, type ReactNode } from "react";
import { useRouter, usePathname } from "next/navigation";
import { supabase } from "@/lib/supabase-browser";
import { SuperAdminGuard } from "@/components/super-admin-guard";
import { SuperAdminShell } from "@/components/super-admin-shell";
import { getPageIdentity, PageIdentityBanner } from "@/components/super-admin-page-identity";
import { PageNavPremium } from "@/components/page-nav-premium";
import { applyThemeToDOM, resolveThemeAssets, DEFAULT_THEMES, type ThemeValues } from "@/components/theme-customizer";
import { ChatbotFlottant } from "@/components/chatbot/chatbot-flottant";

export function ModulePage({ children, titre }: { children: ReactNode; titre: string }) {
  const router = useRouter();
  const pathname = usePathname() || "/super-admin/";
  const [notifications, setNotifications] = useState<number | undefined>(undefined);

  useEffect(() => {
    let vivant = true;
    void (async () => {
      if (!supabase) return;
      const { count } = await supabase.from("audit_log").select("id", { count: "exact", head: true });
      if (vivant && typeof count === "number") setNotifications(count);
    })();
    return () => {
      vivant = false;
    };
  }, []);

  /* Chargement et application du thème Super Admin sur chaque page module. */
  useEffect(() => {
    let vivant = true;
    void (async () => {
      if (!supabase) return;
      const { data, error } = await supabase.rpc("get_theme_settings", {
        p_establishment_id: null,
        p_theme_type: "super_admin",
      });
      if (error || !vivant || !data) return;
      const merged = { ...DEFAULT_THEMES.super_admin, ...(data as Partial<ThemeValues>) } as ThemeValues;
      const resolved = await resolveThemeAssets(merged);
      if (vivant) applyThemeToDOM(resolved);
    })();
    return () => { vivant = false; };
  }, []);

  async function logout() {
    await supabase?.auth.signOut();
    router.replace("/connexion/");
  }

  const identite = getPageIdentity(pathname);

  return (
    <SuperAdminGuard titre={titre}>
      <SuperAdminShell onLogout={() => void logout()} notifications={notifications}>
        {/*
          GV5 §80 — le shell fournit déjà le conteneur `max-w-7xl` et le
          padding. Un second conteneur ici réduisait la largeur utile et
          doublait les marges sur toutes les pages modules.

          Session 3 (UX globale) — navigation premium : retour intelligent +
          dashboard Super Admin. Le fil d'Ariane est porté par le bandeau
          d'identité ci-dessous (pas de doublon), d'où `masquerFil`.
        */}
        <PageNavPremium masquerFil />
        <PageIdentityBanner identite={identite} titre={titre} />
        {children}
        {/* Chatbot IA flottant partagé — même moteur que l’espace AUTO DYALI PRO. */}
        <ChatbotFlottant mode="super-admin" />
      </SuperAdminShell>
    </SuperAdminGuard>
  );
}
