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

  /* Chargement et application du thème Super Admin sur chaque page module.
   * Garantit que les variables CSS --theme-* sont appliquées dès le premier
   * rendu, même si l'utilisateur n'a pas visité la page de personnalisation. */
  useEffect(() => {
    let vivant = true;
    void (async () => {
      if (!supabase) return;
      const { data, error } = await supabase.rpc("get_theme_settings", {
        p_establishment_id: null,
        p_theme_type: "super_admin",
      });
      if (error || !vivant || !data) return;
      const theme = data as Record<string, string>;
      const root = document.documentElement;
      root.style.setProperty("--theme-bg", theme.background_color ?? "#252d2d");
      root.style.setProperty("--theme-bg-image", theme.background_image_url ? `url(${theme.background_image_url})` : "none");
      root.style.setProperty("--theme-sidebar-bg", theme.sidebar_bg_color ?? "#2c3735");
      root.style.setProperty("--theme-sidebar-text", theme.sidebar_text_color ?? "#a7b7a8");
      root.style.setProperty("--theme-sidebar-icon", theme.sidebar_icon_color ?? "#8fb59b");
      root.style.setProperty("--theme-sidebar-selected", theme.sidebar_selected_color ?? "#5d9e7f");
      root.style.setProperty("--theme-header-bg", theme.header_bg_color ?? "#1a211e");
      root.style.setProperty("--theme-header-text", theme.header_text_color ?? "#e8ece8");
      root.style.setProperty("--theme-card-bg", theme.card_bg_color ?? "#2c3735");
      root.style.setProperty("--theme-card-border", theme.card_border_color ?? "#46524d");
      root.style.setProperty("--theme-button-primary", theme.button_primary_color ?? "#49675b");
      root.style.setProperty("--theme-button-secondary", theme.button_secondary_color ?? "#344440");
      root.style.setProperty("--theme-text", theme.text_color ?? "#e8ece8");
      root.style.setProperty("--theme-title", theme.title_color ?? "#d0c6ae");
      root.style.setProperty("--theme-border", theme.border_color ?? "#46524d");
      root.style.setProperty("--theme-separator", theme.separator_color ?? "#344440");
      root.style.setProperty("--theme-shadow", theme.shadow_color ?? "rgba(0, 0, 0, 0.22)");
      root.style.setProperty("--theme-notification", theme.notification_color ?? "#5d9e7f");
      root.style.setProperty("--theme-status", theme.status_color ?? "#d6a34d");
      root.style.setProperty("--theme-accent", theme.accent_color ?? "#8fb59b");
    })();
    return () => {
      vivant = false;
    };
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
        */}
        <PageIdentityBanner identite={identite} titre={titre} />
        {children}
      </SuperAdminShell>
    </SuperAdminGuard>
  );
}
