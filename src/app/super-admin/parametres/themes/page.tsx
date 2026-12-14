"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase-browser";
import { ModulePage } from "@/components/super-admin-module-page";
import { ModuleHeader, Chargement, Erreur } from "@/components/super-admin-page";
import { useNotification } from "@/lib/use-notification";

type ThemeValues = {
  theme_name: string;
  mode: "clair" | "sombre";
  background_color: string;
  background_image_url: string | null;
  sidebar_bg_color: string;
  sidebar_text_color: string;
  sidebar_icon_color: string;
  sidebar_selected_color: string;
  header_bg_color: string;
  header_text_color: string;
  card_bg_color: string;
  card_border_color: string;
  button_primary_color: string;
  button_secondary_color: string;
  text_color: string;
  title_color: string;
  border_color: string;
  separator_color: string;
  shadow_color: string;
  notification_color: string;
  status_color: string;
  accent_color: string;
};

type ThemeType = "super_admin" | "auto_dyali_pro";

const DEFAULT_THEMES: Record<ThemeType, ThemeValues> = {
  super_admin: {
    theme_name: "default",
    mode: "sombre",
    background_color: "#252d2d",
    background_image_url: null,
    sidebar_bg_color: "#2c3735",
    sidebar_text_color: "#a7b7a8",
    sidebar_icon_color: "#8fb59b",
    sidebar_selected_color: "#5d9e7f",
    header_bg_color: "#1a211e",
    header_text_color: "#e8ece8",
    card_bg_color: "#2c3735",
    card_border_color: "#46524d",
    button_primary_color: "#49675b",
    button_secondary_color: "#344440",
    text_color: "#e8ece8",
    title_color: "#d0c6ae",
    border_color: "#46524d",
    separator_color: "#344440",
    shadow_color: "rgba(0, 0, 0, 0.22)",
    notification_color: "#5d9e7f",
    status_color: "#d6a34d",
    accent_color: "#8fb59b",
  },
  auto_dyali_pro: {
    theme_name: "default",
    mode: "sombre",
    background_color: "#252d2d",
    background_image_url: null,
    sidebar_bg_color: "#2c3735",
    sidebar_text_color: "#a7b7a8",
    sidebar_icon_color: "#8fb59b",
    sidebar_selected_color: "#5d9e7f",
    header_bg_color: "#1a211e",
    header_text_color: "#e8ece8",
    card_bg_color: "#2c3735",
    card_border_color: "#46524d",
    button_primary_color: "#49675b",
    button_secondary_color: "#344440",
    text_color: "#e8ece8",
    title_color: "#d0c6ae",
    border_color: "#46524d",
    separator_color: "#344440",
    shadow_color: "rgba(0, 0, 0, 0.22)",
    notification_color: "#5d9e7f",
    status_color: "#d6a34d",
    accent_color: "#8fb59b",
  },
};

const THEME_LABELS: Record<ThemeType, string> = {
  super_admin: "Super Admin",
  auto_dyali_pro: "AUTO DYALI PRO",
};

const THEME_DESCRIPTIONS: Record<ThemeType, string> = {
  super_admin: "Interface de gestion plateforme (Super Admin uniquement).",
  auto_dyali_pro: "Interface professionnelle (Managers et Employés).",
};

const THEME_PALETTES: Record<string, Partial<ThemeValues>> = {
  "graphite-vert": {
    mode: "sombre",
    background_color: "#252d2d",
    sidebar_bg_color: "#2c3735",
    sidebar_text_color: "#a7b7a8",
    sidebar_icon_color: "#8fb59b",
    sidebar_selected_color: "#5d9e7f",
    header_bg_color: "#1a211e",
    header_text_color: "#e8ece8",
    card_bg_color: "#2c3735",
    card_border_color: "#46524d",
    button_primary_color: "#49675b",
    button_secondary_color: "#344440",
    text_color: "#e8ece8",
    title_color: "#d0c6ae",
    border_color: "#46524d",
    separator_color: "#344440",
    shadow_color: "rgba(0, 0, 0, 0.22)",
    notification_color: "#5d9e7f",
    status_color: "#d6a34d",
    accent_color: "#8fb59b",
  },
  "nuit-profonde": {
    mode: "sombre",
    background_color: "#0f1720",
    sidebar_bg_color: "#1c252a",
    sidebar_text_color: "#9fb3c8",
    sidebar_icon_color: "#5d9e7f",
    sidebar_selected_color: "#3d9270",
    header_bg_color: "#0b1116",
    header_text_color: "#e8ece8",
    card_bg_color: "#1c252a",
    card_border_color: "#2d3a43",
    button_primary_color: "#2d5a5c",
    button_secondary_color: "#243036",
    text_color: "#dbe7ec",
    title_color: "#a9c6d4",
    border_color: "#2d3a43",
    separator_color: "#243036",
    shadow_color: "rgba(0, 0, 0, 0.35)",
    notification_color: "#4fb3a8",
    status_color: "#e8a84d",
    accent_color: "#4fb3a8",
  },
  "champagne-mineral": {
    mode: "clair",
    background_color: "#f4f1ea",
    sidebar_bg_color: "#ffffff",
    sidebar_text_color: "#5a6b63",
    sidebar_icon_color: "#49675b",
    sidebar_selected_color: "#7fbf9e",
    header_bg_color: "#ffffff",
    header_text_color: "#3a4b43",
    card_bg_color: "#ffffff",
    card_border_color: "#d8dccc",
    button_primary_color: "#49675b",
    button_secondary_color: "#e8ece8",
    text_color: "#3a4b43",
    title_color: "#2c3d37",
    border_color: "#d8dccc",
    separator_color: "#e8ece8",
    shadow_color: "rgba(0, 0, 0, 0.10)",
    notification_color: "#5d9e7f",
    status_color: "#d6a34d",
    accent_color: "#8fb59b",
  },
  "mines-de-fer": {
    mode: "sombre",
    background_color: "#1a211e",
    sidebar_bg_color: "#242f2c",
    sidebar_text_color: "#8da298",
    sidebar_icon_color: "#5d9e7f",
    sidebar_selected_color: "#4d9b73",
    header_bg_color: "#141c1b",
    header_text_color: "#dbe7ec",
    card_bg_color: "#242f2c",
    card_border_color: "#3a4b43",
    button_primary_color: "#3d9270",
    button_secondary_color: "#2c3d37",
    text_color: "#dbe7ec",
    title_color: "#a9c6d4",
    border_color: "#3a4b43",
    separator_color: "#2c3d37",
    shadow_color: "rgba(0, 0, 0, 0.30)",
    notification_color: "#4fb3a8",
    status_color: "#e8a84d",
    accent_color: "#4fb3a8",
  },
};

export default function ThemeCustomizationPage() {
  const [loading, setLoading] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [activeTheme, setActiveTheme] = useState<ThemeType>("super_admin");
  const [themes, setThemes] = useState<Record<ThemeType, ThemeValues>>({
    super_admin: { ...DEFAULT_THEMES.super_admin },
    auto_dyali_pro: { ...DEFAULT_THEMES.auto_dyali_pro },
  });
  const [drafts, setDrafts] = useState<Record<ThemeType, ThemeValues>>({
    super_admin: { ...DEFAULT_THEMES.super_admin },
    auto_dyali_pro: { ...DEFAULT_THEMES.auto_dyali_pro },
  });
  const [saving, setSaving] = useState<Record<ThemeType, boolean>>({
    super_admin: false,
    auto_dyali_pro: false,
  });
  const { success: notifySuccess, error: notifyError } = useNotification();

  const asyncAppliquerThemeAuDOM = useCallback(
    async (theme: ThemeValues) => {
      const root = document.documentElement;
      root.style.setProperty("--theme-bg", theme.background_color);
      root.style.setProperty(
        "--theme-bg-image",
        theme.background_image_url ? `url(${theme.background_image_url})` : "none",
      );
      root.style.setProperty("--theme-sidebar-bg", theme.sidebar_bg_color);
      root.style.setProperty("--theme-sidebar-text", theme.sidebar_text_color);
      root.style.setProperty("--theme-sidebar-icon", theme.sidebar_icon_color);
      root.style.setProperty("--theme-sidebar-selected", theme.sidebar_selected_color);
      root.style.setProperty("--theme-header-bg", theme.header_bg_color);
      root.style.setProperty("--theme-header-text", theme.header_text_color);
      root.style.setProperty("--theme-card-bg", theme.card_bg_color);
      root.style.setProperty("--theme-card-border", theme.card_border_color);
      root.style.setProperty("--theme-button-primary", theme.button_primary_color);
      root.style.setProperty("--theme-button-secondary", theme.button_secondary_color);
      root.style.setProperty("--theme-text", theme.text_color);
      root.style.setProperty("--theme-title", theme.title_color);
      root.style.setProperty("--theme-border", theme.border_color);
      root.style.setProperty("--theme-separator", theme.separator_color);
      root.style.setProperty("--theme-shadow", theme.shadow_color);
      root.style.setProperty("--theme-notification", theme.notification_color);
      root.style.setProperty("--theme-status", theme.status_color);
      root.style.setProperty("--theme-accent", theme.accent_color);
    },
    [],
  );

  async function chargerThemes() {
    if (!supabase) {
      setErreur("Configuration Supabase absente.");
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      for (const t of ["super_admin", "auto_dyali_pro"] as ThemeType[]) {
        const { data, error } = await supabase.rpc("get_theme_settings", {
          p_establishment_id: null,
          p_theme_type: t,
        });
        if (error) {
          console.warn("Impossible de charger le theme " + t + ":", error.message);
        } else if (data) {
          const theme = { ...DEFAULT_THEMES[t], ...data } as ThemeValues;
          setThemes((prev) => ({ ...prev, [t]: theme }));
          setDrafts((prev) => ({ ...prev, [t]: theme }));
        }
      }
    } catch (err) {
      setErreur(err instanceof Error ? err.message : "Erreur de chargement des themes.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void chargerThemes();
  }, []);

  const currentTheme = themes[activeTheme];
  const currentDraft = drafts[activeTheme];

  const isDraftDifferent = Object.keys(currentDraft).some(
    (k) => currentDraft[k as keyof ThemeValues] !== currentTheme[k as keyof ThemeValues],
  );

  const handleChange = (field: keyof ThemeValues, value: string) => {
    setDrafts((prev) => ({
      ...prev,
      [activeTheme]: { ...prev[activeTheme], [field]: value },
    }));
  };

  const handleModeChange = (mode: "clair" | "sombre") => {
    setDrafts((prev) => ({
      ...prev,
      [activeTheme]: { ...prev[activeTheme], mode },
    }));
  };

  const handleAppliquerPalette = (palette: Partial<ThemeValues>) => {
    setDrafts((prev) => ({
      ...prev,
      [activeTheme]: { ...prev[activeTheme], ...palette },
    }));
  };

  const handleReset = async () => {
    if (
      !window.confirm(
        "Restaurer le theme par defaut pour " + THEME_LABELS[activeTheme] + " ?",
      )
    )
      return;
    setDrafts((prev) => ({ ...prev, [activeTheme]: { ...DEFAULT_THEMES[activeTheme] } }));
    await asyncAppliquerThemeAuDOM(DEFAULT_THEMES[activeTheme]);
  };

  const handleEnregistrer = async () => {
    if (!supabase) {
      setErreur("Configuration Supabase absente.");
      return;
    }
    setSaving((prev) => ({ ...prev, [activeTheme]: true }));
    setErreur(null);
    try {
      const { error } = await supabase.rpc("save_theme_settings", {
        p_establishment_id: null,
        p_theme_type: activeTheme,
        p_theme_settings: currentDraft,
      });
      if (error) throw error;
      setThemes((prev) => ({ ...prev, [activeTheme]: { ...currentDraft } }));
      setNotice("Theme " + THEME_LABELS[activeTheme] + " enregistre.");
      notifySuccess({
        title: "Theme enregistre",
        message: "Le theme " + THEME_LABELS[activeTheme] + " a ete sauvegarde.",
      });
    } catch (err) {
      setErreur(err instanceof Error ? err.message : "Erreur lors de l'enregistrement.");
      notifyError({
        title: "Erreur d'enregistrement",
        message: err instanceof Error ? err.message : "Inconnue",
      });
    } finally {
      setSaving((prev) => ({ ...prev, [activeTheme]: false }));
    }
  };

  const handleAppliquer = async () => {
    if (!supabase) {
      setErreur("Configuration Supabase absente.");
      return;
    }
    const { error } = await supabase.rpc("save_theme_settings", {
      p_establishment_id: null,
      p_theme_type: activeTheme,
      p_theme_settings: currentDraft,
    });
    if (error) {
      setErreur(error.message);
      notifyError({ title: "Erreur d'application", message: error.message });
      return;
    }
    await asyncAppliquerThemeAuDOM(currentDraft);
    setThemes((prev) => ({ ...prev, [activeTheme]: { ...currentDraft } }));
    setNotice("Theme " + THEME_LABELS[activeTheme] + " applique.");
    notifySuccess({
      title: "Theme applique",
      message: "Le theme " + THEME_LABELS[activeTheme] + " est maintenant actif.",
    });
  };

  useEffect(() => {
    if (currentDraft) {
      void asyncAppliquerThemeAuDOM(currentDraft);
    }
  }, [activeTheme, currentDraft, asyncAppliquerThemeAuDOM]);

  function ColorInput({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
    return (
      <div className="space-y-2">
        <label className="text-xs text-[#A7B7A8]">{label}</label>
        <div className="flex items-center gap-3">
          <input
            type="color"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className="w-10 h-10 rounded cursor-pointer border-0 bg-transparent"
            aria-label={`Selectionner ${label}`}
          />
          <input
            type="text"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className="champ mt-1 min-h-10 text-xs text-center"
            spellCheck="false"
          />
        </div>
      </div>
    );
  }

  function ModeToggle({ mode, onChange }: { mode: "clair" | "sombre"; onChange: (m: "clair" | "sombre") => void }) {
    return (
      <div className="flex items-center gap-3 p-3 rounded-lg border border-[#46524d]/50 bg-[#2c3735]/40">
        <span className="text-xs text-[#A7B7A8]">Mode d'affichage</span>
        <div className="flex gap-2">
          <button
            onClick={() => onChange("sombre")}
            className={`px-3 py-1.5 rounded text-xs font-semibold transition ${mode === "sombre" ? "bg-[#5d9e7f] text-[#04120c]" : "bg-transparent text-[#A7B7A8] hover:bg-[#344440]/50"}`}
          >
            Sombre
          </button>
          <button
            onClick={() => onChange("clair")}
            className={`px-3 py-1.5 rounded text-xs font-semibold transition ${mode === "clair" ? "bg-[#f4f1ea] text-[#3a4b43]" : "bg-transparent text-[#A7B7A8] hover:bg-[#344440]/50"}`}
          >
            Clair
          </button>
        </div>
      </div>
    );
  }

  function Preview({ theme }: { theme: ThemeValues }) {
    const isClair = theme.mode === "clair";
    return (
      <div className="carte-premium p-4 rounded-xl border border-[#8FB59B]/20">
        <div className="p-4">
          <h2 className="text-lg font-bold">{THEME_LABELS[activeTheme]} — Aperçu</h2>
          <p className="text-xs text-[#A7B7A8] mt-1">
            Prévisualisation : ce qui sera appliqué après clic sur « Appliquer le thème».
          </p>
        </div>
        <div
          className="p-4"
          style={{
            backgroundColor: theme.background_color,
            color: theme.text_color,
            minHeight: "340px",
          }}
        >
          <div className="flex items-center justify-between px-4 py-3" style={{ backgroundColor: theme.header_bg_color, color: theme.header_text_color }}>
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded bg-[#8fb59b]"></div>
              <span className="font-bold">AUTO DYALI</span>
            </div>
            <div className="flex items-center gap-3 text-xs">
              <span className={`px-2 py-1 rounded bg-[#5d9e7f]/20 text-[#5d9e7f]`}>Actif</span>
              <span>Utilisateur</span>
              <button className="text-xs text-[#d0c6ae] hover:text-white">Déconnexion</button>
            </div>
          </div>
          <div className="mt-4 p-4" style={{ backgroundColor: theme.sidebar_bg_color, color: theme.sidebar_text_color }}>
            <div className="text-xs font-bold text-[#d0c6ae] mb-3 uppercase tracking-wider">Navigation</div>
            <div className="space-y-1">
              {[ "Tableau de bord", "Clients", "Devis", "Factures", "Stock" ].map((item, i) => {
                const menuItemClass =
                  "flex items-center gap-3 px-3 py-2 rounded-lg text-sm cursor-pointer " +
                  (i === 0 ? "bg-[#5d9e7f]/20 text-[#5d9e7f] font-semibold" : "hover:bg-[#344440]/50 hover:text-[#e8ece8]");
                return (
                  <div key={item} className={menuItemClass}>
                    <span className="w-4 h-4 flex items-center justify-center text-[10px] text-[#8fb59b]">⬡</span>
                    {item}
                  </div>
                );
              })}
            </div>
          </div>
          <div className="mt-4 p-4" style={{ backgroundColor: theme.card_bg_color, color: theme.text_color, border: "1px solid " + theme.card_border_color, borderRadius: "8px" }}>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-bold" style={{ color: theme.title_color }}>Fiche établissement</h3>
              <button className="text-xs px-3 py-1 rounded bg-[#49675b] text-[#04120c] text-xs font-semibold hover:bg-[#55776a]">Modifier</button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 text-xs">
              <div className="p-3 rounded bg-[#344440]/50 border border-[#46524d]/50">
                <p className="text-[#a7b7a8] text-[10px] uppercase">Stockage utilisé</p>
                <p className="font-semibold">2,4 Go / 5 Go</p>
              </div>
              <div className="p-3 rounded bg-[#344440]/50 border border-[#46524d]/50">
                <p className="text-[#a7b7a8] text-[10px] uppercase">Plan actuel</p>
                <p className="font-semibold">STANDARD</p>
              </div>
            </div>
          </div>
          <div className="mt-4 flex gap-3">
            <button className="px-4 py-2 rounded text-sm font-semibold bg-[#49675b] text-[#04120c] hover:bg-[#55776a]">Sauvegarder</button>
            <button className="px-4 py-2 rounded text-sm font-semibold bg-[#344440] text-[#e8ece8] hover:bg-[#445450]">Annuler</button>
          </div>
        </div>
      </div>
    );
  }

  function ThemeSelectorItem({ themeType, isActive, onClick }: { themeType: ThemeType; isActive: boolean; onClick: () => void }) {
    const btnClass =
      "flex-1 flex flex-col items-center gap-2 rounded-xl p-6 border-2 transition-all " +
      (isActive ? "border-[#8fb59b] bg-[#8fb59b]/20 text-[#e8ece8]" : "border-[#8FB59B]/30 text-[#A7B7A8] hover:border-[#8fb59b]/50 hover:bg-[#344440]/50");
    const iconClass =
      "w-10 h-10 rounded flex items-center justify-center " +
      (isActive ? "bg-[#8fb59b] text-[#04120c]" : "bg-[#344440] text-[#8fb59b]");
    return (
      <button key={themeType} onClick={onClick} className={btnClass}>
        <div className="flex items-center gap-2">
          <span className={iconClass}>
            {themeType === "super_admin" ? "⚙" : "🏢"}
          </span>
          <span className="text-xs font-semibold">{THEME_LABELS[themeType]}</span>
        </div>
        <p className="text-[10px] text-[#8FB59B]/70 mt-1">{THEME_DESCRIPTIONS[themeType]}</p>
      </button>
    );
  }

  if (loading) {
    return (
      <ModulePage titre="Personnalisation des thèmes">
        <ModuleHeader surtitre="AUTO DYALI · Thèmes" titre="Chargement…" description="Chargement des thèmes…" />
      </ModulePage>
    );
  }

  if (erreur) {
    return (
      <ModulePage titre="Personnalisation des thèmes">
        <ModuleHeader surtitre="AUTO DYALI · Thèmes" titre="Erreur" description="Impossible de charger les thèmes." />
        <Erreur message={erreur} />
      </ModulePage>
    );
  }

  const themeTypes: ThemeType[] = ["super_admin", "auto_dyali_pro"];

  return (
    <ModulePage titre="Personnalisation des thèmes">
      <ModuleHeader
        surtitre="AUTO DYALI · Thèmes"
        titre="Centre de personnalisation des thèmes"
        description="Personnalisez l'apparence de SUPER ADMIN et d'AUTO DYALI PRO indépendamment. Les changements sont sauvegardés en base et persistent après reconnexion."
      />

      {notice && <p role="status" className="mb-4 rounded-lg bg-[#5D9E7F]/10 px-4 py-3 text-sm text-[#7FBF9E]">{notice}</p>}
      {erreur && <div className="mb-4"><Erreur message={erreur} /></div>}

      <section className="mb-8">
        <div className="flex gap-4">
          {themeTypes.map((t) => (
            <ThemeSelectorItem key={t} themeType={t} isActive={activeTheme === t} onClick={() => setActiveTheme(t)} />
          ))}
        </div>
      </section>

      <section className="carte-premium p-6 rounded-xl border border-[#8FB59B]/20">
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-lg font-bold">{THEME_LABELS[activeTheme]} — Personnalisation</h2>
          <div className="flex gap-2">
            <button
              onClick={handleReset}
              disabled={!isDraftDifferent}
              className="px-4 py-2 rounded text-sm text-[#C5716B] hover:bg-[#C5716B]/10 disabled:opacity-40"
            >
              Restaurer par défaut
            </button>
            <button
              onClick={handleEnregistrer}
              disabled={!isDraftDifferent || saving[activeTheme]}
              className="px-4 py-2 rounded bg-[#5d9e7f] text-[#04120c] font-semibold hover:bg-[#7fbf9e] disabled:opacity-40"
            >
              {saving[activeTheme] ? "Enregistrement…" : "Enregistrer en brouillon"}
            </button>
            <button
              onClick={handleAppliquer}
              disabled={!isDraftDifferent || saving[activeTheme]}
              className="px-4 py-2 rounded bg-[#8fb59b] text-[#04120c] font-semibold hover:bg-[#d0c6ae] disabled:opacity-40"
            >
              Appliquer le thème
            </button>
          </div>
        </div>

        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          <div className="space-y-4">
            <h3 className="text-xs font-bold text-[#A7B7A8] uppercase tracking-wider">Mode d'affichage</h3>
            <ModeToggle mode={currentDraft.mode} onChange={handleModeChange} />
          </div>

          <div className="space-y-4">
            <h3 className="text-xs font-bold text-[#A7B7A8] uppercase tracking-wider">Palettes prédéfinies</h3>
            <div className="flex flex-wrap gap-2">
              {Object.entries(THEME_PALETTES).map(([nom, palette]) => (
                <button
                  key={nom}
                  onClick={() => handleAppliquerPalette(palette)}
                  className="px-3 py-2 rounded text-xs border border-[#46524d]/40 bg-[#2c3735]/40 text-[#A7B7A8] hover:border-[#8fb59b]/50 hover:text-[#e8ece8] transition"
                >
                  {nom}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-4">
            <h3 className="text-xs font-bold text-[#A7B7A8] uppercase tracking-wider">Couleurs principales</h3>
            <ColorInput label="Arrière-plan général" value={currentDraft.background_color} onChange={(v) => handleChange("background_color", v)} />
            <div className="flex items-center gap-3 pt-2">
              <span className="text-xs text-[#A7B7A8]">Image d'arrière-plan</span>
              <input
                type="text"
                value={currentDraft.background_image_url ?? ""}
                onChange={(e) => handleChange("background_image_url", e.target.value)}
                placeholder="https://exemple.com/image.jpg"
                className="champ mt-1 min-h-10 text-xs"
              />
            </div>
            <ColorInput label="Texte principal" value={currentDraft.text_color} onChange={(v) => handleChange("text_color", v)} />
            <ColorInput label="Titres" value={currentDraft.title_color} onChange={(v) => handleChange("title_color", v)} />
            <ColorInput label="Couleur d'accentuation" value={currentDraft.accent_color} onChange={(v) => handleChange("accent_color", v)} />
          </div>

          <div className="space-y-4">
            <h3 className="text-xs font-bold text-[#A7B7A8] uppercase tracking-wider">Menu latéral</h3>
            <ColorInput label="Arrière-plan" value={currentDraft.sidebar_bg_color} onChange={(v) => handleChange("sidebar_bg_color", v)} />
            <ColorInput label="Texte" value={currentDraft.sidebar_text_color} onChange={(v) => handleChange("sidebar_text_color", v)} />
            <ColorInput label="Icônes" value={currentDraft.sidebar_icon_color} onChange={(v) => handleChange("sidebar_icon_color", v)} />
            <ColorInput label="Élément sélectionné" value={currentDraft.sidebar_selected_color} onChange={(v) => handleChange("sidebar_selected_color", v)} />
          </div>

          <div className="space-y-4">
            <h3 className="text-xs font-bold text-[#A7B7A8] uppercase tracking-wider">Barre supérieure</h3>
            <ColorInput label="Arrière-plan" value={currentDraft.header_bg_color} onChange={(v) => handleChange("header_bg_color", v)} />
            <ColorInput label="Texte" value={currentDraft.header_text_color} onChange={(v) => handleChange("header_text_color", v)} />
          </div>

          <div className="space-y-4">
            <h3 className="text-xs font-bold text-[#A7B7A8] uppercase tracking-wider">Cartes et bordures</h3>
            <ColorInput label="Arrière-plan carte" value={currentDraft.card_bg_color} onChange={(v) => handleChange("card_bg_color", v)} />
            <ColorInput label="Bordure carte" value={currentDraft.card_border_color} onChange={(v) => handleChange("card_border_color", v)} />
            <ColorInput label="Bordure générale" value={currentDraft.border_color} onChange={(v) => handleChange("border_color", v)} />
            <ColorInput label="Séparateur" value={currentDraft.separator_color} onChange={(v) => handleChange("separator_color", v)} />
          </div>

          <div className="space-y-4">
            <h3 className="text-xs font-bold text-[#A7B7A8] uppercase tracking-wider">Boutons</h3>
            <ColorInput label="Primaire" value={currentDraft.button_primary_color} onChange={(v) => handleChange("button_primary_color", v)} />
            <ColorInput label="Secondaire" value={currentDraft.button_secondary_color} onChange={(v) => handleChange("button_secondary_color", v)} />
          </div>

          <div className="space-y-4">
            <h3 className="text-xs font-bold text-[#A7B7A8] uppercase tracking-wider">Alertes et statuts</h3>
            <ColorInput label="Notification" value={currentDraft.notification_color} onChange={(v) => handleChange("notification_color", v)} />
            <ColorInput label="Statut" value={currentDraft.status_color} onChange={(v) => handleChange("status_color", v)} />
          </div>
        </div>
      </section>

      <section className="mt-8">
        <Preview theme={currentDraft} />
      </section>
    </ModulePage>
  );
}
