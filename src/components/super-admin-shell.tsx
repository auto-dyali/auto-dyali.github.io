"use client";

/**
 * AUTO DYALI — Shell Super Admin (identité SaaS Control Center distincte).
 *
 * Navigation indépendante et regroupée par domaines d'administration :
 * Dashboard global, Établissements, Abonnements & forfaits, Utilisateurs &
 * permissions, Administration & supervision, Paramètres globaux et accès
 * directs (WhatsApp Business, Chatbot IA). Toutes les rubriques historiques
 * sont conservées ; chaque entrée est un lien fonctionnel.
 *
 * Rôle autorisé : saas_admin (vérifié par SuperAdminGuard sur chaque page).
 * Mode compact desktop persisté + réduction automatique après sélection ;
 * tiroir mobile ; infobulles ; focus clavier visible.
 */

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { Logo } from "@/components/logo";
import { cn } from "@/lib/utils";
import { supabase } from "@/lib/supabase-browser";
import { applyThemeToDOM, resolveThemeAssets, DEFAULT_THEMES, type ThemeValues } from "@/components/theme-customizer";
import {
  SUPER_ADMIN_NAV_GROUPES,
  estEntreeActive,
} from "@/lib/navigation-mega-pro";
import {
  useBarreLaterale,
  useGroupesReplies,
} from "@/components/navigation/use-menu-mega-pro";
import { ChatbotFlottant } from "@/components/chatbot/chatbot-flottant";

export type SuperAdminSearch = {
  value: string;
  onChange: (value: string) => void;
};

type IconName =
  | "dashboard"
  | "building"
  | "users"
  | "layers"
  | "target"
  | "card"
  | "life"
  | "chat"
  | "shield"
  | "scroll"
  | "gear"
  | "whatsapp"
  | "bot"
  | "ia"
  | "sub";

function IconeNav({ nom, taille = 20 }: { nom: IconName; taille?: number }) {
  // Icônes inline SVG propres à l'espace Super Admin, sans dépendance externe.
  const svg: Record<string, React.ReactNode> = {
    dashboard: (
      <svg aria-hidden viewBox="0 0 24 24" width={taille} height={taille} fill="none" stroke="currentColor" strokeWidth={2}>
        <rect width="7" height="7" x="3" y="3" rx="1" />
        <rect width="7" height="7" x="14" y="3" rx="1" />
        <rect width="7" height="7" x="14" y="14" rx="1" />
        <rect width="7" height="7" x="3" y="14" rx="1" />
      </svg>
    ),
    building: (
      <svg aria-hidden viewBox="0 0 24 24" width={taille} height={taille} fill="none" stroke="currentColor" strokeWidth={2}>
        <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5l2 2h5a2 2 0 0 1 2 2z" />
        <polyline points="9 22 9 12 15 12 15 22" />
      </svg>
    ),
    users: (
      <svg aria-hidden viewBox="0 0 24 24" width={taille} height={taille} fill="none" stroke="currentColor" strokeWidth={2}>
        <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
        <path d="M16 3.13a4 4 0 0 1 0 7.75" />
      </svg>
    ),
    layers: (
      <svg aria-hidden viewBox="0 0 24 24" width={taille} height={taille} fill="none" stroke="currentColor" strokeWidth={2}>
        <polyline points="12 2 2 7 12 12 22 7 12 2" />
        <polyline points="2 17 12 22 22 17" />
        <polyline points="2 12 12 17 22 12" />
      </svg>
    ),
    target: (
      <svg aria-hidden viewBox="0 0 24 24" width={taille} height={taille} fill="none" stroke="currentColor" strokeWidth={2}>
        <circle cx="12" cy="12" r="10" />
        <circle cx="12" cy="12" r="6" />
        <circle cx="12" cy="12" r="2" />
      </svg>
    ),
    card: (
      <svg aria-hidden viewBox="0 0 24 24" width={taille} height={taille} fill="none" stroke="currentColor" strokeWidth={2}>
        <rect x="2" y="2" width="20" height="20" rx="2" ry="2" />
        <line x1="2" y1="9" x2="22" y2="9" />
        <line x1="2" y1="15" x2="22" y2="15" />
      </svg>
    ),
    life: (
      <svg aria-hidden viewBox="0 0 24 24" width={taille} height={taille} fill="none" stroke="currentColor" strokeWidth={2}>
        <path d="M20 13V5a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2z" />
        <polyline points="18 12 18 7 23 7" />
        <polyline points="6 12 6 7 1 7" />
      </svg>
    ),
    chat: (
      <svg aria-hidden viewBox="0 0 24 24" width={taille} height={taille} fill="none" stroke="currentColor" strokeWidth={2}>
        <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8.4z" />
        <line x1="22" y1="12" x2="22" y2="12" />
      </svg>
    ),
    shield: (
      <svg aria-hidden viewBox="0 0 24 24" width={taille} height={taille} fill="none" stroke="currentColor" strokeWidth={2}>
        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      </svg>
    ),
    scroll: (
      <svg aria-hidden viewBox="0 0 24 24" width={taille} height={taille} fill="none" stroke="currentColor" strokeWidth={2}>
        <path d="M14 3H6a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3h8a3 3 0 0 0 3-3V6a3 3 0 0 0-3-3z" />
        <path d="M10 14L6 18" />
        <path d="M18 10l4 4" />
      </svg>
    ),
    gear: (
      <svg aria-hidden viewBox="0 0 24 24" width={taille} height={taille} fill="none" stroke="currentColor" strokeWidth={2}>
        <circle cx="12" cy="12" r="3" />
        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
      </svg>
    ),
    whatsapp: (
      <svg aria-hidden viewBox="0 0 24 24" width={taille} height={taille} fill="none" stroke="currentColor" strokeWidth={2}>
        <path fill="#25D366" d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z" />
      </svg>
    ),
    ia: (
      <svg aria-hidden viewBox="0 0 24 24" width={taille} height={taille} fill="none" stroke="currentColor" strokeWidth={2}>
        <path d="M9 3.2l1.35 3.65L14 8.2l-3.65 1.35L9 13.2 7.65 9.55 4 8.2l3.65-1.35L9 3.2Z" />
        <path d="M15 11.5l.75 1.95 1.95.75-1.95.75L15 16.9l-.75-1.95-1.95-.75 1.95-.75.75-1.95Z" />
        <path d="M4.8 14.2l.4 1 .95.4-.95.4-.4 1-.4-1-.95-.4.95-.4.4-1Z" />
      </svg>
    ),
    bot: (
      <svg aria-hidden viewBox="0 0 24 24" width={taille} height={taille} fill="none" stroke="currentColor" strokeWidth={2}>
        <rect x="4" y="8" width="16" height="12" rx="2" />
        <path d="M12 8V4" />
        <circle cx="12" cy="3" r="1" />
        <circle cx="9" cy="14" r="1" />
        <circle cx="15" cy="14" r="1" />
        <path d="M9 17h6" />
      </svg>
    ),
    sub: (
      <svg aria-hidden viewBox="0 0 24 24" width={taille} height={taille} fill="none" stroke="currentColor" strokeWidth={2}>
        <path d="M3 3h18v18H3V3z" />
        <path d="M3 9h18" />
        <path d="M9 21V3" />
        <path d="M15 21V3" />
      </svg>
    ),
  };

  return <span className="flex items-center">{svg[nom]}</span>;
}

export type SuperAdminShellProps = {
  children: ReactNode;
  onLogout: () => void;
  notifications?: number;
  search?: SuperAdminSearch;
};

export function SuperAdminShell({
  children,
  onLogout,
  notifications: _notifications,
  search,
}: SuperAdminShellProps) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname() ?? "";

  /* SIGNATURE — sélecteur d'affichage Clair/Sombre du Super Admin (header).
     Mémorisation locale du choix (`auto-dyali-sa-affichage`). Strictement
     scopé au shell Super Admin : n'affecte ni le thème dynamique par
     établissement (Pro), ni le Point de Vente, ni les permissions. */
  // Toujours démarrer sur l'état par défaut (sombre) pour hydrater sans écart
  // avec le HTML statique, puis appliquer le choix persisté côté navigateur
  // (motif établi dans use-menu-mega-pro.ts).
  const [modeAffichage, setModeAffichage] = useState<"clair" | "sombre">("sombre");
  useEffect(() => {
    try {
      const saved = localStorage.getItem("auto-dyali-sa-affichage");
      if (saved === "clair" || saved === "sombre") {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setModeAffichage(saved);
      }
    } catch { /* stockage indisponible : défaut sombre */ }
  }, []);
  const basculerModeAffichage = () => {
    setModeAffichage((prev) => {
      const next = prev === "sombre" ? "clair" : "sombre";
      try { localStorage.setItem("auto-dyali-sa-affichage", next); } catch { /* ignore */ }
      return next;
    });
  };

  /* SIGNATURE — thème Super Admin (institutionnel acier) appliqué sur TOUTES
     les pages du portail (y compris la vue générale, qui n'utilise pas
     super-admin-module-page). Mécanisme inchangé : un thème `super_admin`
     sauvegardé/personnalisé depuis Supabase reste prioritaire sur les défauts
     (les couleurs personnalisées se répercutent automatiquement). Le défaut
     acier est appliqué immédiatement pour éviter tout flash au chargement. */
  useEffect(() => {
    let vivant = true;
    applyThemeToDOM(DEFAULT_THEMES.super_admin); // défaut immédiat (anti-flash)
    void (async () => {
      if (!supabase) return;
      const { data, error } = await supabase.rpc("get_theme_settings", {
        p_establishment_id: null,
        p_theme_type: "super_admin",
      });
      if (error || !vivant) return;
      const merged = { ...DEFAULT_THEMES.super_admin, ...(data as Partial<ThemeValues> | null) } as ThemeValues;
      const resolved = await resolveThemeAssets(merged);
      if (vivant) applyThemeToDOM(resolved);
    })();
    return () => { vivant = false; };
  }, []);
  const {
    reduite: compact,
    basculer: basculerCompact,
    reduireApresSelection,
    autoReduction,
    choisirAutoReduction,
  } = useBarreLaterale({
    cleStockage: "auto-dyali-super-admin-sidebar",
    mediaDesktop: "(min-width: 768px)",
  });
  const { estOuvert, basculer: basculerGroupe } = useGroupesReplies(
    "auto-dyali-super-admin-groupes",
  );

  function apresSelection() {
    setOpen(false);
    reduireApresSelection();
  }

  return (
    <div data-sa-mode={modeAffichage} className="ad-sa-shell flex h-screen flex-col bg-[var(--theme-bg,#111514)] text-[var(--theme-text,#d8dad5)]">
      {/* Topbar — identité SaaS Control Center */}
      <header className="ad-sa-topbar flex shrink-0 items-center justify-between gap-3 border-b px-4 py-3 md:px-5 md:py-4">
        <div className="flex min-w-0 items-center gap-2 md:gap-4">
          <button
            type="button"
            onClick={() => setOpen(!open)}
            aria-expanded={open}
            aria-controls="menu-super-admin"
            aria-label={open ? "Fermer le menu" : "Ouvrir le menu"}
            className="ad-sa-toggle flex h-11 w-11 shrink-0 items-center justify-center rounded-xl md:hidden"
          >
            <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              {open ? <path d="M5 5l10 10M15 5 5 15" /> : <path d="M3 5h14M3 10h11M3 15h14" />}
            </svg>
          </button>

          <div className="flex min-w-0 items-center gap-3">
            <span className="ad-sa-monogramme flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-xs font-black">
              AD
            </span>
            <div className="hidden min-w-0 text-left sm:block">
              <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--theme-title,#c6aa78)]">
                AUTO DYALI
                <span className="ad-sa-badge rounded px-1.5 py-0.5 text-[9px] font-black tracking-[0.14em]">
                  SUPER ADMIN
                </span>
              </p>
              <p className="truncate text-[10px] text-[var(--theme-sidebar-text,#a7aea8)]">
                SaaS Control Center — Pilotage plateforme
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 md:gap-3">
          {search && (
            <div className="relative hidden w-64 md:block">
              <input
                type="search"
                value={search.value}
                onChange={(e) => search.onChange(e.target.value)}
                placeholder="Rechercher entreprises, managers, abonnés…"
                className="champ champ--long mt-1 min-h-11 w-full rounded-full pl-10 pr-4 text-sm"
              />
              <svg
                aria-hidden
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2"
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
              >
                <circle cx="10" cy="10" r="6" />
                <path d="M20 20l-5-5" />
              </svg>
            </div>
          )}

          <Link
            href="/super-admin/whatsapp/"
            title="WhatsApp Business"
            aria-label="WhatsApp Business"
            className="ad-sa-toggle inline-flex h-11 w-11 items-center justify-center rounded-xl text-[#A3C4B0] transition hover:bg-[#323d37]"
          >
            <svg aria-hidden viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth={2}>
              <path fill="#25D366" d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z" />
            </svg>
          </Link>

          <button
            type="button"
            onClick={basculerCompact}
            aria-label={compact ? "Développer le menu" : "Réduire le menu"}
            title={compact ? "Développer le menu" : "Réduire le menu"}
            className="ad-sa-toggle hidden h-11 items-center justify-center gap-2 rounded-xl px-3 text-xs font-bold md:inline-flex"
          >
            <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              {compact ? <path d="M7 4l6 6-6 6M4 4v12" /> : <path d="M13 4l-6 6 6 6M16 4v12" />}
            </svg>
            <span className="hidden xl:inline">{compact ? "Développer" : "Réduire"}</span>
          </button>

          {/* SIGNATURE — sélecteur d'affichage Clair/Sombre (header Super Admin,
              même zone fonctionnelle d'actions que le Pro). Mémorisé en
              localStorage. Icône soleil (mode clair) / lune (mode sombre). */}
          <button
            type="button"
            onClick={basculerModeAffichage}
            className="ad-sa-toggle inline-flex h-11 w-11 items-center justify-center rounded-xl transition"
            aria-label={modeAffichage === "sombre" ? "Passer en mode clair" : "Passer en mode sombre"}
            aria-pressed={modeAffichage === "clair"}
            title={modeAffichage === "sombre" ? "Affichage : sombre — passer en clair" : "Affichage : clair — passer en sombre"}
          >
            {modeAffichage === "sombre" ? (
              /* Lune */
              <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <path d="M16.5 10.5A6.5 6.5 0 0 1 9.5 3.5a6.5 6.5 0 1 0 7 7Z" />
              </svg>
            ) : (
              /* Soleil */
              <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="10" cy="10" r="3.6" />
                <path d="M10 1.6v2.2M10 16.2v2.2M1.6 10h2.2M16.2 10h2.2M4.1 4.1l1.6 1.6M14.3 14.3l1.6 1.6M15.9 4.1l-1.6 1.6M5.7 14.3l-1.6 1.6" />
              </svg>
            )}
          </button>

          <span className="hidden h-5 border-l border-[var(--theme-border,#39433e)]/30 sm:block" />
          <button
            type="button"
            onClick={() => void onLogout()}
            className="ad-sa-logout flex h-11 items-center gap-2 rounded-xl px-2.5 text-sm text-[#D8948E] transition hover:bg-[#323d37] sm:px-3"
            aria-label="Déconnexion"
            title="Déconnexion"
          >
            <span aria-hidden className="text-[14px]">⏻</span>
            <span className="hidden sm:inline">Déconnexion</span>
          </button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Sidebar unique (bureau + tiroir mobile) */}
        <aside
          id="menu-super-admin"
          className={cn(
            "ad-sa-sidebar fixed inset-y-0 left-0 z-30 flex shrink-0 flex-col border-r transition-[transform,width] duration-300 md:relative md:inset-auto md:z-auto md:translate-x-0",
            compact && "is-compact",
            open ? "translate-x-0" : "-translate-x-full",
          )}
          aria-label="Navigation Super Admin"
        >
          <div className="ad-sa-sidebar-tete border-b p-4">
            <Logo compact className="mx-auto h-8 w-auto" />
            <p className="ad-sa-label mt-2 text-center text-[10px] uppercase tracking-[0.18em] text-[var(--theme-sidebar-text,#a7aea8)]">
              Administration plateforme
            </p>
            <p className="ad-sa-label mt-1 text-center text-[9px] text-[var(--theme-sidebar-text,#a7aea8)]/80">
              Rôle : saas_admin
            </p>
          </div>

          {!compact && (
            <div
              className="mx-3 mb-2 flex items-center gap-0.5 rounded-lg border border-[var(--theme-border,#39433e)] p-0.5"
              role="group"
              aria-label="Comportement du menu en réduction"
            >
              <button
                type="button"
                onClick={() => choisirAutoReduction(false)}
                aria-pressed={!autoReduction}
                title="Mode du menu : Toujours développé"
                aria-label="Mode du menu : Toujours développé"
                className={cn(
                  "flex-1 rounded-md px-2 py-1.5 text-[10px] font-bold transition",
                  !autoReduction
                    ? "bg-[var(--theme-accent,#c6aa78)] text-[#111514]"
                    : "text-[var(--theme-sidebar-text,#a7aea8)] hover:bg-[var(--theme-card-bg,#29322e)]"
                )}
              >
                Toujours développé
              </button>
              <button
                type="button"
                onClick={() => choisirAutoReduction(true)}
                aria-pressed={autoReduction}
                title="Mode du menu : Réduire après sélection"
                aria-label="Mode du menu : Réduire après sélection"
                className={cn(
                  "flex-1 rounded-md px-2 py-1.5 text-[10px] font-bold transition",
                  autoReduction
                    ? "bg-[var(--theme-accent,#c6aa78)] text-[#111514]"
                    : "text-[var(--theme-sidebar-text,#a7aea8)] hover:bg-[var(--theme-card-bg,#29322e)]"
                )}
              >
                Réduire après sélection
              </button>
            </div>
          )}

          <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto p-3">
            {SUPER_ADMIN_NAV_GROUPES.map((groupe) => {
              const actifGroupe = groupe.entrees.some((entree) =>
                estEntreeActive(entree, pathname),
              );
              const ouvert = estOuvert(groupe.id, actifGroupe);
              const idPanneau = `sa-groupe-${groupe.id}`;

              return (
                <div key={groupe.id} className="ad-sa-groupe" data-groupe={groupe.id}>
                  {actifGroupe ? (
                    <div className="ad-sa-groupe__titre ad-sa-groupe__titre--actif ad-sa-label">
                      <span className="truncate">{groupe.label}</span>
                      <svg viewBox="0 0 20 20" width="12" height="12" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M5 8l5 5 5-5" />
                      </svg>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="ad-sa-groupe__btn ad-sa-label"
                      aria-expanded={ouvert}
                      aria-controls={idPanneau}
                      onClick={() => basculerGroupe(groupe.id)}
                      title={ouvert ? `Replier ${groupe.label}` : `Déplier ${groupe.label}`}
                    >
                      <span className="truncate">{groupe.label}</span>
                      <svg
                        viewBox="0 0 20 20"
                        width="12"
                        height="12"
                        aria-hidden
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className={cn("shrink-0 transition-transform", !ouvert && "-rotate-90")}
                      >
                        <path d="M5 8l5 5 5-5" />
                      </svg>
                    </button>
                  )}

                  <div
                    id={idPanneau}
                    className={cn(
                      "space-y-1",
                      !ouvert && "ad-sa-groupe__contenu--ferme",
                    )}
                  >
                    {groupe.entrees.map((item) => {
                      const active = estEntreeActive(item, pathname);
                      return (
                        <Link
                          key={item.id}
                          href={item.href}
                          onClick={apresSelection}
                          aria-current={active ? "page" : undefined}
                          aria-label={item.ariaLabel}
                          title={item.label}
                          className={cn(
                            "ad-sa-entree flex min-h-11 items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--theme-accent,#c6aa78)]",
                            active
                              ? "ad-sa-entree--active"
                              : "text-[var(--theme-sidebar-text,#a7aea8)] hover:bg-[var(--theme-card-bg,#29322e)]/50",
                          )}
                        >
                          <span
                            className={cn(
                              "ad-sa-icone flex h-8 w-8 shrink-0 items-center justify-center rounded-lg",
                              active && "ad-sa-icone--active",
                            )}
                          >
                            <IconeNav nom={item.icone as IconName} />
                          </span>
                          <span className="ad-sa-label min-w-0 flex-1">
                            <span className="block truncate text-sm font-semibold">{item.label}</span>
                            {item.description && (
                              <span className="block truncate text-[10px] text-[var(--theme-sidebar-text,#a7aea8)]">
                                {item.description}
                              </span>
                            )}
                          </span>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </nav>

          <div className="ad-sa-sidebar-pied border-t p-4">
            <button
              type="button"
              onClick={() => void onLogout()}
              title="Déconnexion"
              aria-label="Déconnexion"
              className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-[#C5716B]/40 px-3 py-2 text-sm text-[#D8948E] transition hover:bg-[#C5716B]/20"
            >
              <span aria-hidden className="text-[14px]">⏻</span>
              <span className="ad-sa-label">Déconnexion</span>
            </button>
          </div>
        </aside>

        {/* Overlay mobile */}
        {open && (
          <div
            className="fixed inset-0 z-20 bg-black/55 md:hidden"
            onClick={() => setOpen(false)}
            aria-hidden="true"
          />
        )}

        {/* Contenu principal */}
        <main className="flex-1 overflow-y-auto bg-[var(--theme-bg,#111514)]">
          <div className="sa-main-avec-chat mx-auto max-w-7xl p-4 sm:p-5 lg:p-10">{children}</div>
        </main>
      </div>

      {/* Chatbot IA flottant partagé — icônes 3D simultanées (WhatsApp + Robot IA),
          bas droite, jamais superposées. Rendu une seule fois au niveau du shell
          pour TOUTES les pages Super Admin (dashboard + modules, y compris la Souscription). */}
      <ChatbotFlottant mode="super-admin" />
    </div>
  );
}
