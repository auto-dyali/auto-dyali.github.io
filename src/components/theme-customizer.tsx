"use client";

import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase-browser";
import { useNotification } from "@/lib/use-notification";

export type ThemeType = "super_admin" | "auto_dyali_pro";

export type ThemeValues = {
  theme_name: string;
  mode: "clair" | "sombre";
  background_color: string;
  background_image_url: string | null;
  background_texture: string;
  background_texture_color: string;
  background_texture_opacity: number;
  background_image_position: string;
  background_image_size: string;
  background_image_opacity: number;
  logo_url: string | null;
  logo_size: number;
  logo_position: string;
  sidebar_image_url: string | null;
  sidebar_image_opacity: number;
  sidebar_image_position: string;
  card_background_image_url: string | null;
  card_background_opacity: number;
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

export const THEME_LABELS: Record<ThemeType, string> = {
  super_admin: "Super Admin",
  auto_dyali_pro: "AUTO DYALI PRO",
};

export const THEME_DESCRIPTIONS: Record<ThemeType, string> = {
  super_admin: "Interface de gestion plateforme (Super Admin uniquement).",
  auto_dyali_pro: "Interface professionnelle (Managers et Employés).",
};

export const DEFAULT_THEME: ThemeValues = {
  theme_name: "default",
  mode: "sombre",
  background_color: "#111514",
  background_image_url: null,
  background_texture: "none",
  background_texture_color: "#c6aa78",
  background_texture_opacity: 0.08,
  background_image_position: "center",
  background_image_size: "cover",
  background_image_opacity: 1,
  logo_url: null,
  logo_size: 100,
  logo_position: "left",
  sidebar_image_url: null,
  sidebar_image_opacity: 0.25,
  sidebar_image_position: "center",
  card_background_image_url: null,
  card_background_opacity: 0.15,
  sidebar_bg_color: "#1c2421",
  sidebar_text_color: "#a7aea8",
  sidebar_icon_color: "#84998b",
  sidebar_selected_color: "#c6aa78",
  header_bg_color: "#1c2421",
  header_text_color: "#d8dad5",
  card_bg_color: "#29322e",
  card_border_color: "#39433e",
  button_primary_color: "#c6aa78",
  button_secondary_color: "#323d37",
  text_color: "#d8dad5",
  title_color: "#c6aa78",
  border_color: "#39433e",
  separator_color: "#323d37",
  shadow_color: "rgba(0, 0, 0, 0.28)",
  notification_color: "#84998b",
  status_color: "#d6a34d",
  accent_color: "#c6aa78",
};

/**
 * SIGNATURE — identité Super Admin « institutionnelle / technique » :
 * graphite acier plus froid que le Pro (obsidienne chaude + champagne),
 * mêmes finitions premium. Le mécanisme de thème dynamique par type
 * (sauvegarde Supabase `super_admin`) reste inchangé : ces valeurs ne
 * sont que les défauts de repli.
 */
export const DEFAULT_THEME_SUPER_ADMIN: ThemeValues = {
  ...DEFAULT_THEME,
  theme_name: "super-admin-signature",
  background_color: "#10161a",
  background_texture_color: "#7e93a8",
  sidebar_bg_color: "#151d23",
  sidebar_text_color: "#98a3a6",
  sidebar_icon_color: "#7e93a8",
  sidebar_selected_color: "#c6aa78",
  header_bg_color: "#151d23",
  header_text_color: "#d5dada",
  card_bg_color: "#222c34",
  card_border_color: "#33404a",
  button_primary_color: "#c6aa78",
  button_secondary_color: "#2a3640",
  text_color: "#d5dada",
  title_color: "#c6aa78",
  border_color: "#33404a",
  separator_color: "#2a3640",
  shadow_color: "rgba(0, 0, 0, 0.30)",
  notification_color: "#7e93a8",
  accent_color: "#c6aa78",
};

export const DEFAULT_THEMES: Record<ThemeType, ThemeValues> = {
  super_admin: { ...DEFAULT_THEME_SUPER_ADMIN },
  auto_dyali_pro: { ...DEFAULT_THEME },
};

export const PALETTES: { id: string; label: string; values: Partial<ThemeValues> }[] = [
  { id: "graphite-vert", label: "Obsidienne & Champagne", values: { ...DEFAULT_THEME } },
  { id: "nuit-profonde", label: "Nuit profonde", values: { mode: "sombre", background_color: "#0f1720", sidebar_bg_color: "#1c252a", sidebar_text_color: "#9fb3c8", sidebar_icon_color: "#6fa88b", sidebar_selected_color: "#3d9e7f", header_bg_color: "#0b111e", header_text_color: "#d8dad5", card_bg_color: "#1c252a", card_border_color: "#2d3a43", button_primary_color: "#2d5a5c", button_secondary_color: "#243036", text_color: "#dbe7ec", title_color: "#a9c6d4", border_color: "#2d3a43", separator_color: "#243036", notification_color: "#4fb3a8", status_color: "#e8a84d", accent_color: "#4fb3a8" } },
  { id: "champagne-mineral", label: "Champagne minéral", values: { mode: "clair", background_color: "#f4f1ea", sidebar_bg_color: "#ffffff", sidebar_text_color: "#5a6b63", sidebar_icon_color: "#84998b", sidebar_selected_color: "#8fc3a5", header_bg_color: "#ffffff", header_text_color: "#3a4b43", card_bg_color: "#ffffff", card_border_color: "#d8dccc", button_primary_color: "#84998b", button_secondary_color: "#d8dad5", text_color: "#3a4b43", title_color: "#2c3d37", border_color: "#d8dccc", separator_color: "#d8dad5", notification_color: "#6fa88b", status_color: "#e8a84d", accent_color: "#c6aa78" } },
  { id: "ardoise-cuivre", label: "Ardoise cuivre", values: { mode: "sombre", background_color: "#1f2326", sidebar_bg_color: "#2a2f33", sidebar_text_color: "#c7c2ba", sidebar_icon_color: "#d2a06a", sidebar_selected_color: "#b97a56", header_bg_color: "#181b1e", header_text_color: "#f0e8de", card_bg_color: "#2a2f33", card_border_color: "#4a4f54", button_primary_color: "#b97a56", button_secondary_color: "#3a3f44", text_color: "#efe8df", title_color: "#f2c38f", border_color: "#4a4f54", separator_color: "#3f454a", notification_color: "#d2a06a", status_color: "#e0b35a", accent_color: "#d2a06a" } },
];

export const TEXTURES: { id: string; label: string; css: (color: string, opacity: number) => string }[] = [
  { id: "none", label: "Uni", css: () => "none" },
  { id: "gradient", label: "Dégradé", css: (c, o) => `linear-gradient(135deg, ${hexToRgba(c, o)} 0%, transparent 60%)` },
  { id: "geometric", label: "Géométrique", css: (c, o) => `linear-gradient(30deg, ${hexToRgba(c,o)} 12%, transparent 12.5%, transparent 87%, ${hexToRgba(c,o)} 87.5%, ${hexToRgba(c,o)}), linear-gradient(150deg, ${hexToRgba(c,o)} 12%, transparent 12.5%, transparent 87%, ${hexToRgba(c,o)} 87.5%, ${hexToRgba(c,o)}), linear-gradient(30deg, ${hexToRgba(c,o)} 12%, transparent 12.5%, transparent 87%, ${hexToRgba(c,o)} 87.5%, ${hexToRgba(c,o)}), linear-gradient(150deg, ${hexToRgba(c,o)} 12%, transparent 12.5%, transparent 87%, ${hexToRgba(c,o)} 87.5%, ${hexToRgba(c,o)})` },
  { id: "grid", label: "Quadrillage discret", css: (c, o) => `linear-gradient(${hexToRgba(c,o)} 1px, transparent 1px), linear-gradient(90deg, ${hexToRgba(c,o)} 1px, transparent 1px)` },
  { id: "dots", label: "Points", css: (c, o) => `radial-gradient(${hexToRgba(c,o)} 1px, transparent 1px)` },
  { id: "marble", label: "Marbre", css: (c, o) => `radial-gradient(ellipse at 20% 30%, ${hexToRgba(c,o)} 0%, transparent 50%), radial-gradient(ellipse at 80% 70%, ${hexToRgba(c,o*0.7)} 0%, transparent 45%), linear-gradient(120deg, transparent 40%, ${hexToRgba(c,o*0.5)} 50%, transparent 60%)` },
  { id: "wood", label: "Bois", css: (c, o) => `repeating-linear-gradient(90deg, ${hexToRgba(c,o*0.35)} 0px, ${hexToRgba(c,o*0.35)} 2px, transparent 2px, transparent 12px), repeating-linear-gradient(92deg, transparent 0px, transparent 18px, ${hexToRgba(c,o*0.2)} 18px, ${hexToRgba(c,o*0.2)} 20px)` },
  { id: "metal", label: "Métal", css: (c, o) => `repeating-linear-gradient(180deg, ${hexToRgba(c,o*0.25)} 0px, transparent 2px, transparent 4px), linear-gradient(90deg, ${hexToRgba(c,o*0.12)}, transparent, ${hexToRgba(c,o*0.12)})` },
  { id: "carbon", label: "Carbone", css: (c, o) => `repeating-linear-gradient(45deg, ${hexToRgba(c,o)} 0, ${hexToRgba(c,o)} 2px, transparent 2px, transparent 8px), repeating-linear-gradient(-45deg, ${hexToRgba(c,o*0.6)} 0, ${hexToRgba(c,o*0.6)} 2px, transparent 2px, transparent 8px)` },
  { id: "dark-pro", label: "Sombre professionnel", css: (c, o) => `radial-gradient(circle at 15% 20%, ${hexToRgba(c,o*1.2)} 0%, transparent 35%), radial-gradient(circle at 85% 75%, ${hexToRgba(c,o)} 0%, transparent 30%)` },
];

function hexToRgba(input: string, alpha: number): string {
  const hex = (input || "#c6aa78").replace("#", "").trim();
  const full = hex.length === 3 ? hex.split("").map((x) => x + x).join("") : hex.padEnd(6, "0").slice(0, 6);
  const n = parseInt(full, 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha))})`;
}

export function textureStyle(theme: ThemeValues): { backgroundImage?: string; backgroundSize?: string } {
  const t = TEXTURES.find((x) => x.id === theme.background_texture) ?? TEXTURES[0];
  const img = t.css(theme.background_texture_color || theme.accent_color, Number(theme.background_texture_opacity ?? 0.08));
  if (img === "none") return {};
  const size = theme.background_texture === "grid" ? "24px 24px" : theme.background_texture === "dots" ? "18px 18px" : theme.background_texture === "geometric" ? "40px 70px" : theme.background_texture === "carbon" ? "16px 16px" : "auto";
  return { backgroundImage: img, backgroundSize: size };
}

export function applyThemeToDOM(theme: ThemeValues) {
  const root = document.documentElement;
  root.style.setProperty("--theme-bg", theme.background_color);
  root.style.setProperty("--theme-bg-image", theme.background_image_url ? `url(${theme.background_image_url})` : "none");
  root.style.setProperty("--theme-bg-image-opacity", String(theme.background_image_opacity ?? 1));
  root.style.setProperty("--theme-bg-image-position", theme.background_image_position || "center");
  root.style.setProperty("--theme-bg-image-size", theme.background_image_size || "cover");
  root.style.setProperty("--theme-sidebar-bg", theme.sidebar_bg_color);
  root.style.setProperty("--theme-sidebar-text", theme.sidebar_text_color);
  root.style.setProperty("--theme-sidebar-icon", theme.sidebar_icon_color);
  root.style.setProperty("--theme-sidebar-selected", theme.sidebar_selected_color);
  root.style.setProperty("--theme-sidebar-image", theme.sidebar_image_url ? `url(${theme.sidebar_image_url})` : "none");
  root.style.setProperty("--theme-sidebar-image-opacity", String(theme.sidebar_image_opacity ?? 0.25));
  root.style.setProperty("--theme-sidebar-image-position", theme.sidebar_image_position || "center");
  root.style.setProperty("--theme-header-bg", theme.header_bg_color);
  root.style.setProperty("--theme-header-text", theme.header_text_color);
  root.style.setProperty("--theme-card-bg", theme.card_bg_color);
  root.style.setProperty("--theme-card-border", theme.card_border_color);
  root.style.setProperty("--theme-card-image", theme.card_background_image_url ? `url(${theme.card_background_image_url})` : "none");
  root.style.setProperty("--theme-card-image-opacity", String(theme.card_background_opacity ?? 0.15));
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
  root.style.setProperty("--theme-logo-size", `${theme.logo_size || 100}px`);
  root.style.setProperty("--theme-logo-url", theme.logo_url || "");
  const tex = textureStyle(theme);
  root.style.setProperty("--theme-texture-image", tex.backgroundImage || "none");
  root.style.setProperty("--theme-texture-size", tex.backgroundSize || "auto");
}
const STORAGE_BUCKET = "etablissements";
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/svg+xml"];

function sanitizeSvgText(svg: string): string {
  // Basic hardening: remove scripts/foreignObject/event handlers/javascript: URLs.
  return svg
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "")
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(href|xlink:href)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, '$1=$2#$2')
    .replace(/url\(\s*["']?\s*javascript:[^)]*\)/gi, "none");
}

async function sanitizeUploadFile(file: File): Promise<File> {
  if (file.type !== "image/svg+xml") return file;
  const text = await file.text();
  const cleaned = sanitizeSvgText(text);
  return new File([cleaned], file.name.replace(/\.svg$/i, ".svg"), { type: "image/svg+xml" });
}

export function isStorageRef(value: string | null | undefined): boolean {
  return !!value && value.startsWith("storage:" + STORAGE_BUCKET + ":");
}

export async function resolveThemeAssetUrl(value: string | null | undefined): Promise<string | null> {
  if (!value) return null;
  if (!isStorageRef(value)) return value;
  if (!supabase) return null;
  const path = value.slice(("storage:" + STORAGE_BUCKET + ":").length);
  const { data, error } = await supabase.storage.from(STORAGE_BUCKET).createSignedUrl(path, 60 * 60 * 24 * 365);
  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}

export async function resolveThemeAssets(theme: ThemeValues): Promise<ThemeValues> {
  const [bg, logo, sidebar, card] = await Promise.all([
    resolveThemeAssetUrl(theme.background_image_url),
    resolveThemeAssetUrl(theme.logo_url),
    resolveThemeAssetUrl(theme.sidebar_image_url),
    resolveThemeAssetUrl(theme.card_background_image_url),
  ]);
  return {
    ...theme,
    background_image_url: bg ?? theme.background_image_url,
    logo_url: logo ?? theme.logo_url,
    sidebar_image_url: sidebar ?? theme.sidebar_image_url,
    card_background_image_url: card ?? theme.card_background_image_url,
  };
}

function sanitizeFileName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 80) || "image";
}

async function bestEffortDeleteStorageRef(ref: string | null | undefined) {
  if (!supabase || !ref || !isStorageRef(ref)) return;
  const path = ref.slice(("storage:" + STORAGE_BUCKET + ":").length);
  try {
    await supabase.storage.from(STORAGE_BUCKET).remove([path]);
  } catch {
    // Best effort only (0049 may forbid DELETE). Reference is still removed from settings.
  }
}

type UploadKind = "background" | "logo" | "sidebar" | "card";

export type ThemeCustomizerProps = {
  scope: "super_admin_global" | "establishment";
  establishmentId?: string | null; // required for establishment scope
  allowedThemeTypes: ThemeType[];
};

export function ThemeCustomizer({ scope, establishmentId = null, allowedThemeTypes }: ThemeCustomizerProps) {
  const [loading, setLoading] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [activeTheme, setActiveTheme] = useState<ThemeType>(allowedThemeTypes[0] ?? "auto_dyali_pro");
  const [themes, setThemes] = useState<Record<ThemeType, ThemeValues>>({ super_admin: { ...DEFAULT_THEMES.super_admin }, auto_dyali_pro: { ...DEFAULT_THEMES.auto_dyali_pro } });
  const [drafts, setDrafts] = useState<Record<ThemeType, ThemeValues>>({ super_admin: { ...DEFAULT_THEMES.super_admin }, auto_dyali_pro: { ...DEFAULT_THEMES.auto_dyali_pro } });
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<string | null>(null);
  const [livePreview, setLivePreview] = useState(true);
  const { success: notifySuccess } = useNotification();
  const bgRef = useRef<HTMLInputElement>(null);
  const logoRef = useRef<HTMLInputElement>(null);
  const sidebarRef = useRef<HTMLInputElement>(null);
  const cardRef = useRef<HTMLInputElement>(null);

  const scopeEstablishmentId = scope === "establishment" ? establishmentId : null;

  const current = drafts[activeTheme];

  useEffect(() => {
    if (livePreview) {
      void resolveThemeAssets(current).then(applyThemeToDOM);
    }
  }, [current, livePreview]);

  useEffect(() => {
    const charger = async () => {
      if (!supabase) { setErreur("Configuration Supabase absente."); setLoading(false); return; }
      if (scope === "establishment" && !establishmentId) { setErreur("Établissement introuvable pour ce compte."); setLoading(false); return; }
      try {
        setLoading(true);
        for (const t of allowedThemeTypes) {
          const { data, error } = await supabase.rpc("get_theme_settings", { p_establishment_id: scopeEstablishmentId, p_theme_type: t });
          if (error) { console.warn("get_theme_settings", t, error.message); continue; }
          if (data) {
            const merged = { ...DEFAULT_THEMES[t], ...(data as Partial<ThemeValues>) } as ThemeValues;
            setThemes((p) => ({ ...p, [t]: merged }));
            setDrafts((p) => ({ ...p, [t]: merged }));
            if (t === activeTheme) {
              const resolved = await resolveThemeAssets(merged);
              applyThemeToDOM(resolved);
            }
          }
        }
      } catch (e: unknown) {
        setErreur(e instanceof Error ? e.message : "Erreur de chargement des thèmes.");
      } finally { setLoading(false); }
    };
    void charger();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, establishmentId]);

  function setField<K extends keyof ThemeValues>(field: K, value: ThemeValues[K]) {
    setDrafts((p) => ({ ...p, [activeTheme]: { ...p[activeTheme], [field]: value } }));
  }

  async function handleSave() {
    if (saving) return;
    if (!supabase) { setErreur("Configuration Supabase absente."); return; }
    setSaving(true); setErreur(null);
    try {
      const { data, error } = await supabase.rpc("save_theme_settings", { p_establishment_id: scopeEstablishmentId, p_theme_type: activeTheme, p_theme_settings: drafts[activeTheme] as unknown as Record<string, unknown> });
      if (error) throw error;
      const payload = data as { ok?: boolean; error?: string } | null;
      if (payload && payload.ok === false) throw new Error(payload.error || "Enregistrement refusé.");
      setThemes((p) => ({ ...p, [activeTheme]: { ...drafts[activeTheme] } }));
      setNotice("Thème " + THEME_LABELS[activeTheme] + " enregistré.");
      notifySuccess({ title: "Thème enregistré", message: "Le thème " + THEME_LABELS[activeTheme] + " a été sauvegardé." });
    } catch (e: unknown) {
      setErreur(e instanceof Error ? e.message : "Erreur lors de l'enregistrement.");
    } finally { setSaving(false); }
  }

  async function handleReset() {
    if (!window.confirm("Restaurer le thème par défaut pour " + THEME_LABELS[activeTheme] + " ?")) return;
    if (!supabase) { setErreur("Configuration Supabase absente."); return; }
    setErreur(null);
    try {
      const { data, error } = await supabase.rpc("reset_theme_settings", { p_establishment_id: scopeEstablishmentId, p_theme_type: activeTheme });
      if (error) throw error;
      const payload = data as { ok?: boolean; error?: string } | null;
      if (payload && payload.ok === false) throw new Error(payload.error || "Réinitialisation refusée.");
      const def = { ...DEFAULT_THEMES[activeTheme] };
      setThemes((p) => ({ ...p, [activeTheme]: def }));
      setDrafts((p) => ({ ...p, [activeTheme]: def }));
      applyThemeToDOM(def);
      setNotice("Thème " + THEME_LABELS[activeTheme] + " réinitialisé.");
      notifySuccess({ title: "Thème réinitialisé", message: "Le thème " + THEME_LABELS[activeTheme] + " a été restauré par défaut." });
    } catch (e: unknown) {
      setErreur(e instanceof Error ? e.message : "Erreur lors de la réinitialisation.");
    }
  }

  function handleApplyPreview() { void resolveThemeAssets(drafts[activeTheme]).then(applyThemeToDOM); }
  function handleCancel() {
    setDrafts((p) => ({ ...p, [activeTheme]: { ...themes[activeTheme] } }));
    setNotice("Modifications annulées (brouillon rétabli)." );
  }

  async function handleUpload(kind: UploadKind, file: File) {
    if (!supabase) { setErreur("Configuration Supabase absente."); return; }
    if (!ALLOWED_IMAGE_TYPES.includes(file.type)) { setErreur("Format non autorisé. Utilisez PNG, JPG, WebP ou SVG."); return; }
    if (file.size > MAX_IMAGE_BYTES) { setErreur("Image trop volumineuse (max 2 Mo)."); return; }
    const safeFile = await sanitizeUploadFile(file);
    const folder = scope === "establishment" ? (establishmentId || "") : "global";
    if (!folder) { setErreur("Établissement introuvable pour l'upload."); return; }
    setUploading(kind); setErreur(null);
    try {
      const safe = sanitizeFileName(file.name);
      // eslint-disable-next-line react-hooks/purity -- event handler, not render
      const stamp = globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2);
      const path = `${folder}/theme/${kind}/${stamp}-${safe}`;
      const { error: upErr } = await supabase.storage.from(STORAGE_BUCKET).upload(path, safeFile, { upsert: true, contentType: safeFile.type });
      if (upErr) throw upErr;
      const ref = `storage:${STORAGE_BUCKET}:${path}`;
      const previous = kind === "background" ? current.background_image_url : kind === "logo" ? current.logo_url : kind === "sidebar" ? current.sidebar_image_url : current.card_background_image_url;
      if (kind === "background") setField("background_image_url", ref);
      if (kind === "logo") setField("logo_url", ref);
      if (kind === "sidebar") setField("sidebar_image_url", ref);
      if (kind === "card") setField("card_background_image_url", ref);
      void bestEffortDeleteStorageRef(previous);
      setNotice("Image importée. Cliquez sur Enregistrer pour conserver ce changement.");
    } catch (e: unknown) {
      setErreur(e instanceof Error ? e.message : "Erreur lors de l'import de l'image.");
    } finally { setUploading(null); }
  }

  function clearImage(kind: UploadKind) {
    const previous = kind === "background" ? current.background_image_url : kind === "logo" ? current.logo_url : kind === "sidebar" ? current.sidebar_image_url : current.card_background_image_url;
    if (kind === "background") setField("background_image_url", null);
    if (kind === "logo") setField("logo_url", null);
    if (kind === "sidebar") setField("sidebar_image_url", null);
    if (kind === "card") setField("card_background_image_url", null);
    void bestEffortDeleteStorageRef(previous);
    setNotice("Image retirée du brouillon. Enregistrez pour appliquer.");
  }

  const onFile = (kind: UploadKind) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (f) void handleUpload(kind, f);
  };
  if (loading) return <div className="text-sm text-[#A7AEA8]">Chargement des thèmes…</div>;

  return (
    <div className="space-y-6">
      {notice && <p role="status" className="rounded-lg bg-[#6FA88B]/10 px-4 py-3 text-sm text-[#8FC3A5]">{notice}</p>}
      {erreur && <div className="rounded-lg bg-[#C5716B]/15 px-4 py-3 text-sm text-[#C5716B]">{erreur}</div>}

      {allowedThemeTypes.length > 1 && (
        <section className="flex gap-4">
          {allowedThemeTypes.map((t) => (
            <button key={t} onClick={() => setActiveTheme(t)} className={"flex-1 rounded-xl p-5 border-2 transition-all " + (activeTheme === t ? "border-[#c6aa78] bg-[#29322e]" : "border-[#39433e] bg-[#1f2827]") }>
              <div className="flex items-center gap-2 justify-center">
                <span className={t === "super_admin" ? "bg-[#c6aa78] text-[#171914] w-10 h-10 rounded flex items-center justify-center" : "bg-[#323d37] text-[#c6aa78] w-10 h-10 rounded flex items-center justify-center"}>{t === "super_admin" ? "⚙" : "🏢"}</span>
                <span className="text-xs font-semibold">{THEME_LABELS[t]}</span>
              </div>
              <p className="text-[10px] text-[#C6AA78]/70 mt-2 text-center">{THEME_DESCRIPTIONS[t]}</p>
            </button>
          ))}
        </section>
      )}

      <section className="carte-premium p-6 rounded-xl border border-[#C6AA78]/20">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <div>
            <h2 className="text-lg font-bold text-[#D8DAD5]">{THEME_LABELS[activeTheme]} — Personnalisation</h2>
            <p className="text-xs text-[#A7AEA8] mt-1">Aperçu immédiat activé ; enregistrez pour rendre les changements persistants.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <label className="flex items-center gap-2 text-xs text-[#A7AEA8] mr-2"><input type="checkbox" checked={livePreview} onChange={(e)=>setLivePreview(e.target.checked)} />Aperçu immédiat</label>
            <button onClick={handleCancel} className="px-4 py-2 rounded text-sm text-[#A7AEA8] hover:bg-[#323d37]">Annuler</button>
            <button onClick={() => void handleReset()} className="px-4 py-2 rounded text-sm text-[#C5716B] hover:bg-[#C5716B]/10">Restaurer par défaut</button>
            <button onClick={handleApplyPreview} className="px-4 py-2 rounded bg-[#323d37] text-[#D8DAD5] text-sm font-semibold hover:bg-[#3f5250]">Aperçu</button>
            <button onClick={() => void handleSave()} disabled={saving} className="px-4 py-2 rounded bg-[#6fa88b] text-[#171914] font-semibold hover:bg-[#8fc3a5] disabled:opacity-40">{saving ? "Enregistrement…" : "Enregistrer"}</button>
          </div>
        </div>

        <div className="space-y-8">
          <Section title="1. Couleurs" subtitle="Palette prédéfinie, sélecteur couleur et code HEX.">
            <div className="mb-4">
              <p className="text-xs text-[#A7AEA8] mb-2">Palettes prédéfinies</p>
              <div className="flex flex-wrap gap-2">
                {PALETTES.map((p) => (
                  <button key={p.id} onClick={() => setDrafts((prev) => ({ ...prev, [activeTheme]: { ...prev[activeTheme], ...p.values } }))} className="px-3 py-2 rounded-lg border border-[#39433e] text-xs hover:border-[#c6aa78] bg-[#111514]">
                    <span className="inline-block w-3 h-3 rounded-full mr-2 align-middle" style={{backgroundColor:(p.values.background_color as string)||'#111514'}} />
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              <ColorGroup label="Couleur principale (fond)" value={current.background_color} onChange={(v)=>setField("background_color",v)} onDefault={()=>setField("background_color",DEFAULT_THEME.background_color)} />
              <ColorGroup label="Couleur secondaire (cartes)" value={current.card_bg_color} onChange={(v)=>setField("card_bg_color",v)} onDefault={()=>setField("card_bg_color",DEFAULT_THEME.card_bg_color)} />
              <ColorGroup label="Couleur d'accentuation" value={current.accent_color} onChange={(v)=>setField("accent_color",v)} onDefault={()=>setField("accent_color",DEFAULT_THEME.accent_color)} />
              <ColorGroup label="Boutons (primaire)" value={current.button_primary_color} onChange={(v)=>setField("button_primary_color",v)} onDefault={()=>setField("button_primary_color",DEFAULT_THEME.button_primary_color)} />
              <ColorGroup label="Boutons (secondaire)" value={current.button_secondary_color} onChange={(v)=>setField("button_secondary_color",v)} onDefault={()=>setField("button_secondary_color",DEFAULT_THEME.button_secondary_color)} />
              <ColorGroup label="Texte" value={current.text_color} onChange={(v)=>setField("text_color",v)} onDefault={()=>setField("text_color",DEFAULT_THEME.text_color)} />
              <ColorGroup label="Titres" value={current.title_color} onChange={(v)=>setField("title_color",v)} onDefault={()=>setField("title_color",DEFAULT_THEME.title_color)} />
              <ColorGroup label="Menus / barre latérale (fond)" value={current.sidebar_bg_color} onChange={(v)=>setField("sidebar_bg_color",v)} onDefault={()=>setField("sidebar_bg_color",DEFAULT_THEME.sidebar_bg_color)} />
              <ColorGroup label="Menus (texte)" value={current.sidebar_text_color} onChange={(v)=>setField("sidebar_text_color",v)} onDefault={()=>setField("sidebar_text_color",DEFAULT_THEME.sidebar_text_color)} />
              <ColorGroup label="Barre supérieure (fond)" value={current.header_bg_color} onChange={(v)=>setField("header_bg_color",v)} onDefault={()=>setField("header_bg_color",DEFAULT_THEME.header_bg_color)} />
              <ColorGroup label="Bordures / panneaux" value={current.card_border_color} onChange={(v)=>setField("card_border_color",v)} onDefault={()=>setField("card_border_color",DEFAULT_THEME.card_border_color)} />
              <ColorGroup label="Sélection menu" value={current.sidebar_selected_color} onChange={(v)=>setField("sidebar_selected_color",v)} onDefault={()=>setField("sidebar_selected_color",DEFAULT_THEME.sidebar_selected_color)} />
            </div>
          </Section>

          <Section title="2. Arrière-plan et textures" subtitle="Texture professionnelle, intensité et lisibilité préservée.">
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <label className="text-xs text-[#A7AEA8]">Texture</label>
                <select value={current.background_texture} onChange={(e)=>setField("background_texture", e.target.value)} className="champ mt-2 min-h-10 text-xs">
                  {TEXTURES.map((t)=><option key={t.id} value={t.id}>{t.label}</option>)}
                </select>
              </div>
              <ColorGroup label="Couleur de texture" value={current.background_texture_color} onChange={(v)=>setField("background_texture_color",v)} onDefault={()=>setField("background_texture_color",DEFAULT_THEME.background_texture_color)} />
              <RangeField label="Intensité texture" value={current.background_texture_opacity} min={0} max={0.4} step={0.01} onChange={(v)=>setField("background_texture_opacity",v)} />
              <div>
                <label className="text-xs text-[#A7AEA8]">Position image de fond</label>
                <select value={current.background_image_position} onChange={(e)=>setField("background_image_position", e.target.value)} className="champ mt-2 min-h-10 text-xs">
                  {['center','top','bottom','left','right'].map(v=><option key={v} value={v}>{v}</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs text-[#A7AEA8]">Taille image de fond</label>
                <select value={current.background_image_size} onChange={(e)=>setField("background_image_size", e.target.value)} className="champ mt-2 min-h-10 text-xs">
                  {['cover','contain','auto'].map(v=><option key={v} value={v}>{v}</option>)}
                </select>
              </div>
              <RangeField label="Opacité image de fond" value={current.background_image_opacity} min={0} max={1} step={0.05} onChange={(v)=>setField("background_image_opacity",v)} />
            </div>
            <p className="text-[11px] text-[#A7AEA8] mt-3">Conseil : gardez une intensité faible pour préserver la lisibilité des textes et boutons.</p>
          </Section>

          <Section title="3. Images personnalisées" subtitle="Images importées (JPG/PNG/WebP/SVG), aperçu, remplacement/suppression. Stockage sécurisé (pas de Base64 en base).">
            <div className="grid gap-6 lg:grid-cols-2">
              <ImageField label="Image d'arrière-plan général" value={current.background_image_url} uploading={uploading==='background'} onPick={()=>bgRef.current?.click()} onRemove={()=>clearImage('background')} onUrl={(v)=>setField('background_image_url', v||null)} />
              <ImageField label="Image d'arrière-plan des cartes" value={current.card_background_image_url} uploading={uploading==='card'} onPick={()=>cardRef.current?.click()} onRemove={()=>clearImage('card')} onUrl={(v)=>setField('card_background_image_url', v||null)} />
            </div>
            <input ref={bgRef} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="hidden" onChange={onFile('background')} />
            <input ref={cardRef} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="hidden" onChange={onFile('card')} />
            <input ref={logoRef} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="hidden" onChange={onFile('logo')} />
            <input ref={sidebarRef} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="hidden" onChange={onFile('sidebar')} />
          </Section>

          <Section title="4. Logo" subtitle="Logo du périmètre courant (Super Admin ou établissement). Indépendant par périmètre.">
            <div className="grid gap-6 lg:grid-cols-2">
              <ImageField label="Logo" value={current.logo_url} uploading={uploading==='logo'} onPick={()=>logoRef.current?.click()} onRemove={()=>clearImage('logo')} onUrl={(v)=>setField('logo_url', v||null)} />
              <div className="space-y-4">
                <RangeField label="Taille du logo (%)" value={current.logo_size} min={40} max={220} step={5} onChange={(v)=>setField('logo_size',Math.round(v))} />
                <div>
                  <label className="text-xs text-[#A7AEA8]">Position du logo</label>
                  <select value={current.logo_position} onChange={(e)=>setField('logo_position', e.target.value)} className="champ mt-2 min-h-10 text-xs">
                    {['left','center','right'].map(v=><option key={v} value={v}>{v}</option>)}
                  </select>
                </div>
                <p className="text-[11px] text-[#A7AEA8]">Le logo Super Admin reste indépendant des logos établissement.</p>
              </div>
            </div>
          </Section>

          <Section title="5. Barre latérale" subtitle="Image de fond de la barre latérale, avec lisibilité conservée.">
            <div className="grid gap-6 lg:grid-cols-2">
              <ImageField label="Image barre latérale" value={current.sidebar_image_url} uploading={uploading==='sidebar'} onPick={()=>sidebarRef.current?.click()} onRemove={()=>clearImage('sidebar')} onUrl={(v)=>setField('sidebar_image_url', v||null)} />
              <div className="space-y-4">
                <RangeField label="Opacité image latérale" value={current.sidebar_image_opacity} min={0} max={1} step={0.05} onChange={(v)=>setField('sidebar_image_opacity',v)} />
                <div>
                  <label className="text-xs text-[#A7AEA8]">Position image latérale</label>
                  <select value={current.sidebar_image_position} onChange={(e)=>setField('sidebar_image_position', e.target.value)} className="champ mt-2 min-h-10 text-xs">
                    {['center','top','bottom','left','right'].map(v=><option key={v} value={v}>{v}</option>)}
                  </select>
                </div>
              </div>
            </div>
          </Section>

          <Section title="6. Aperçu global" subtitle="Vérifiez le rendu avant enregistrement.">
            <Preview theme={current} themeType={activeTheme} />
          </Section>
        </div>
      </section>
    </div>
  );
}

function Section({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <div className="border-t border-[#39433e] pt-6">
      <h3 className="text-sm font-bold text-[#D8DAD5]">{title}</h3>
      {subtitle && <p className="text-xs text-[#A7AEA8] mt-1 mb-4">{subtitle}</p>}
      <div className={!subtitle ? "mt-4" : ""}>{children}</div>
    </div>
  );
}

function ColorGroup({ label, value, onChange, onDefault }: { label: string; value: string; onChange: (v: string) => void; onDefault?: () => void }) {
  const safe = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(value) ? value : "#111514";
  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <label className="text-xs text-[#A7AEA8]">{label}</label>
        {onDefault && <button type="button" onClick={onDefault} className="text-[10px] text-[#C6AA78] hover:underline">Défaut</button>}
      </div>
      <div className="flex items-center gap-3 mt-2">
        <input type="color" value={safe} onChange={(e) => onChange(e.target.value)} className="w-10 h-10 rounded cursor-pointer border-0 bg-transparent" aria-label={label} />
        <input type="text" value={value} onChange={(e) => onChange(e.target.value)} className="champ min-h-10 text-xs text-center" spellCheck="false" placeholder="#111514" />
      </div>
    </div>
  );
}

function RangeField({ label, value, min, max, step, onChange }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void }) {
  return (
    <div>
      <div className="flex items-center justify-between"><label className="text-xs text-[#A7AEA8]">{label}</label><span className="text-[11px] text-[#C6AA78]">{value}</span></div>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-full mt-2" />
    </div>
  );
}

function ResolvedImg({ value, alt, className }: { value: string | null; alt: string; className?: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => { let ok = true; void resolveThemeAssetUrl(value).then((u) => { if (ok) setSrc(u); }); return () => { ok = false; }; }, [value]);
  if (!src) return <div className={"bg-[#1c2421] border border-dashed border-[#39433e] rounded-lg flex items-center justify-center text-xs text-[#A7AEA8] " + (className || "h-28")}>Aucune image</div>;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={alt} className={className || "h-28 w-full object-cover rounded-lg border border-[#39433e]"} />;
}

function ImageField({ label, value, uploading, onPick, onRemove, onUrl }: { label: string; value: string | null; uploading: boolean; onPick: () => void; onRemove: () => void; onUrl: (v: string) => void }) {
  return (
    <div className="space-y-3">
      <p className="text-xs text-[#A7AEA8]">{label}</p>
      <ResolvedImg value={value} alt={label} className="h-32 w-full object-cover rounded-lg border border-[#39433e]" />
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={onPick} disabled={uploading} className="px-3 py-2 rounded bg-[#84998b] text-[#171914] text-xs font-semibold disabled:opacity-40">{uploading ? "Import…" : "Importer"}</button>
        <button type="button" onClick={onRemove} className="px-3 py-2 rounded border border-[#C5716B]/40 text-[#C5716B] text-xs">Supprimer</button>
      </div>
      <input type="text" value={value ?? ""} onChange={(e)=>onUrl(e.target.value)} placeholder="URL ou référence storage" className="champ min-h-10 text-xs" />
      <p className="text-[10px] text-[#C6AA78]/60">Formats JPG/PNG/WebP/SVG, max 2 Mo. Prévisualisation avant enregistrement.</p>
    </div>
  );
}

function Preview({ theme, themeType }: { theme: ThemeValues; themeType: ThemeType }) {
  const [bg, setBg] = useState<string | null>(null);
  const [logo, setLogo] = useState<string | null>(null);
  const [side, setSide] = useState<string | null>(null);
  useEffect(() => { let ok=true; void resolveThemeAssetUrl(theme.background_image_url).then(u=>{ if(ok) setBg(u); }); return ()=>{ok=false;}; }, [theme.background_image_url]);
  useEffect(() => { let ok=true; void resolveThemeAssetUrl(theme.logo_url).then(u=>{ if(ok) setLogo(u); }); return ()=>{ok=false;}; }, [theme.logo_url]);
  useEffect(() => { let ok=true; void resolveThemeAssetUrl(theme.sidebar_image_url).then(u=>{ if(ok) setSide(u); }); return ()=>{ok=false;}; }, [theme.sidebar_image_url]);
  const tex = textureStyle(theme);
  return (
    <div className="rounded-xl border border-[#C6AA78]/20 overflow-hidden">
      <div className="p-4 border-b border-[#39433e]">
        <h2 className="text-lg font-bold text-[#D8DAD5]">{THEME_LABELS[themeType]} — Aperçu global</h2>
        <p className="text-xs text-[#A7AEA8] mt-1">Aperçu en direct (avant/après enregistrement).</p>
      </div>
      <div className="relative p-4" style={{ backgroundColor: theme.background_color, color: theme.text_color, minHeight: 320 }}>
        {bg && <div aria-hidden className="absolute inset-0" style={{ backgroundImage:`url(${bg})`, backgroundSize: theme.background_image_size, backgroundPosition: theme.background_image_position, opacity: theme.background_image_opacity }} />}
        {tex.backgroundImage && <div aria-hidden className="absolute inset-0" style={{ backgroundImage: tex.backgroundImage, backgroundSize: tex.backgroundSize }} />}
        <div className="relative">
          <div className="flex items-center justify-between px-4 py-3 rounded-t-lg" style={{ backgroundColor: theme.header_bg_color, color: theme.header_text_color }}>
            <div className="flex items-center gap-2" style={{ justifyContent: theme.logo_position === 'center' ? 'center' : theme.logo_position === 'right' ? 'flex-end' : 'flex-start' }}>
              {logo ? <img src={logo} alt="Logo" style={{ height: Math.max(24, Math.round((theme.logo_size||100)*0.32)), width: 'auto' }} /> : <div className="w-8 h-8 rounded bg-[#c6aa78]" />}
              <span className="font-bold">AUTO DYALI</span>
            </div>
            <span className="text-xs px-2 py-1 rounded" style={{ backgroundColor: hexToRgba(theme.accent_color,0.2), color: theme.accent_color }}>Actif</span>
          </div>
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-[180px_1fr]">
            <div className="relative rounded-lg p-3 overflow-hidden" style={{ backgroundColor: theme.sidebar_bg_color, color: theme.sidebar_text_color }}>
              {side && <div aria-hidden className="absolute inset-0" style={{ backgroundImage:`url(${side})`, backgroundSize:'cover', backgroundPosition: theme.sidebar_image_position, opacity: theme.sidebar_image_opacity }} />}
              <div className="relative space-y-1">
                <div className="text-[10px] font-bold mb-2" style={{color: theme.title_color}}>NAVIGATION</div>
                {['Tableau de bord','Clients','Factures'].map((item,i)=>(
                  <div key={item} className="px-2 py-2 rounded text-xs" style={i===0?{backgroundColor: hexToRgba(theme.sidebar_selected_color,0.25), color: theme.sidebar_selected_color}:{}}>{item}</div>
                ))}
              </div>
            </div>
            <div className="space-y-3">
              <div className="rounded-lg p-4" style={{ backgroundColor: theme.card_bg_color, border: `1px solid ${theme.card_border_color}`, color: theme.text_color }}>
                <h3 className="text-sm font-bold mb-2" style={{ color: theme.title_color }}>Fiche établissement</h3>
                <p className="text-xs" style={{opacity:0.85}}>Texte lisible sur carte avec contraste conservé.</p>
                <div className="mt-3 flex gap-2">
                  <button className="px-3 py-2 rounded text-xs font-semibold" style={{ backgroundColor: theme.button_primary_color, color:'#171914' }}>Primaire</button>
                  <button className="px-3 py-2 rounded text-xs font-semibold" style={{ backgroundColor: theme.button_secondary_color, color: theme.text_color }}>Secondaire</button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
