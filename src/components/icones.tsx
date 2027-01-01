/**
 * Jeu d'icônes linéaires dorées (SVG) — style AUTO DYALI.
 * Chaque icône = trait fin doré, fond transparent.
 */
import type { JSX } from "react";

const strokes = {
  fill: "none",
  stroke: "#E6D3A0",
  strokeWidth: 1.8,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

export type NomIcone = | "ca" | "benefice" | "depenses" | "cle" | "commun"
  | "voiture" | "carton" | "client" | "rapport"
  | "resistance" | "pos" | "barcode" | "planning" | "pointage"
  | "historique" | "cloche" | "profil" | "scanner" | "plus" | "oeil" | "deconnexion" | "imprimante"
  | "dashboard" | "building" | "users" | "card" | "layers" | "shield"
  | "play" | "pause" | "reprendre" | "valider" | "outil" | "corbeille" | "crayon"
  | "whatsapp" | "ia";

const chemins: Record<NomIcone, JSX.Element> = {
  // KPIs
  ca: (
    <>
      <path d="M8 13c0-2 1.5-3.5 4-3.5s4 1.5 4 3.5v4c0 2-1.8 3-4 3s-4-1-4-3v-4Z" />
      <path d="M10 9.5C10 7 11 5.5 13 5.5s3 1.5 3 4" />
      <path d="M6.5 10C6.5 8 7.5 6.8 9 6.8" />
    </>
  ),
  benefice: (
    <>
      <circle cx="10" cy="10" r="6.5" />
      <path d="M7.5 12.5l2-2 1.5 1.5 3-3" />
      <path d="M12 6.5h2.5V9" />
    </>
  ),
  depenses: (
    <>
      <ellipse cx="10" cy="7" rx="5" ry="2" />
      <path d="M5 7v6c0 1.2 2.2 2 5 2s5-.8 5-2V7" />
      <path d="M5 10c0 1.2 2.2 2 5 2s5-.8 5-2" />
    </>
  ),
  cle: (
    <>
      <path d="M4 15l7-7 1.5 1-1 1 1 1-1 1 1 1-1.5 1.5-1-1-1 1-1-1-3 3-2-.2Z" />
      <path d="M13 5.5c1.8-1.6 4.3-1.2 5 .5.6 1.6-.3 3-1.5 3.6" />
    </>
  ),
  commun: <path d="M4 15v-5a6 6 0 0 1 12 0v5" />,
  voiture: (
    <>
      <path d="M3.5 12.5c1-2.6 2.2-3.6 4.5-3.6h5c2 0 3.4 1 4.5 3.5.5 1.2.2 2.6-1 2.6H4.5c-.9 0-1.4-1.3-1-2.5Z" />
      <circle cx="6.5" cy="13.2" r="1.4" />
      <circle cx="14.5" cy="13.2" r="1.4" />
    </>
  ),
  carton: (
    <>
      <rect x="4" y="6" width="12" height="9" rx="1" />
      <path d="M4 9h12M10 6v9M7 6l1-2h1M11 4h1l1 2" />
    </>
  ),
  client: (
    <>
      <circle cx="10" cy="7" r="2.6" />
      <path d="M4.5 15.5c.6-3 2.8-4.5 5.5-4.5s4.9 1.5 5.5 4.5" />
    </>
  ),
  rapport: (
    <>
      <rect x="5" y="3.5" width="10" height="13" rx="1.5" />
      <path d="M8 7h4M8 10h6M8 13h6" />
    </>
  ),
  // Raccourcis écran 1
  resistance: (
    <>
      <rect x="3.5" y="6" width="13" height="9" rx="2" />
      <path d="M6 14.5v2M14 14.5v2" />
      <circle cx="10" cy="10.5" r="2.5" />
    </>
  ),
  pos: (
    <>
      <rect x="6" y="3.5" width="8" height="6" rx="1" />
      <rect x="5" y="9.5" width="10" height="7" rx="1.5" />
      <path d="M7 12.5h2M7 14.5h4" />
    </>
  ),
  barcode: (
    <>
      <path d="M4 4v12M16 4v12" />
      <path d="M7 5v10M10 5v10M13 5v10" />
      <path d="M2 6h2M2 14h2M16 6h2M16 14h2" />
    </>
  ),
  planning: (
    <>
      <rect x="4" y="5" width="12" height="10" rx="1.5" />
      <path d="M4 8.5h12M7 3.5v3M13 3.5v3" />
      <path d="M7 11h2M7 13h4" />
    </>
  ),
  pointage: (
    <>
      <circle cx="10" cy="10" r="6.5" />
      <path d="M10 6.5V10l2.5 1.5" />
    </>
  ),
  historique: (
    <>
      <circle cx="10" cy="10" r="6" />
      <path d="M10 6.8V10l2 1" />
      <path d="M4 4v2.5h2.5" />
    </>
  ),
  cloche: (
    <>
      <path d="M10 4a4.5 4.5 0 0 1 4.5 4.5V12l1.5 2H4l1.5-2V8.5A4.5 4.5 0 0 1 10 4Z" />
      <path d="M8.5 14a1.5 1.5 0 0 0 3 0" />
    </>
  ),
  profil: (
    <>
      <circle cx="10" cy="8" r="3" />
      <path d="M4.5 16c.8-3 3-4.5 5.5-4.5s4.7 1.5 5.5 4.5" />
    </>
  ),
  scanner: (
    <>
      <rect x="4" y="4" width="12" height="12" rx="2" />
      <path d="M7 8l2 2-2 2M11 12h2.5" />
    </>
  ),
  imprimante: (
    <>
      <path d="M6 7V3.5h8V7" />
      <rect x="3.5" y="7" width="13" height="6" rx="1.5" />
      <rect x="6" y="11" width="8" height="5.5" rx="1" />
      <path d="M12.5 13.5h1" />
    </>
  ),
  plus: <path d="M10 4.5v11M4.5 10h11" />,
  oeil: (
    <>
      <path d="M2.8 10s2.5-4 7.2-4 7.2 4 7.2 4-2.5 4-7.2 4-7.2-4-7.2-4Z" />
      <circle cx="10" cy="10" r="1.8" />
    </>
  ),
  deconnexion: (
    <>
      <path d="M8 4H5.5A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8" />
      <path d="M11 6.5 14.5 10 11 13.5M14 10H7" />
    </>
  ),
  dashboard: (
    <>
      <rect width="7" height="7" x="3" y="3" rx="1" />
      <rect width="7" height="7" x="10" y="3" rx="1" />
      <rect width="7" height="7" x="10" y="10" rx="1" />
      <rect width="7" height="7" x="3" y="10" rx="1" />
    </>
  ),
  building: (
    <>
      <path d="M3 3v13h2V7h2v8h2V7h2v8h2V7h2v8h2V3z" />
      <path d="M9 15V7h2v8H9zM13 15V7h2v8h-2z" />
    </>
  ),
  users: (
    <>
      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </>
  ),
  card: (
    <>
      <rect x="2" y="2" width="16" height="16" rx="2" ry="2" />
      <line x1="2" y1="7" x2="18" y2="7" />
      <line x1="2" y1="13" x2="18" y2="13" />
    </>
  ),
  layers: (
    <>
      <polyline points="12 2 2 7 12 12 22 7 12 2" />
      <polyline points="2 17 12 22 22 17" />
    </>
  ),
  shield: (
    <>
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
    </>
  ),
  // Chantier 2 — icônes linéaires supplémentaires (chrono, validation, lignes)
  play: <path d="M7 4.5 15 10 7 15.5V4.5Z" />,
  pause: <path d="M7 4.5v11M13 4.5v11" />,
  reprendre: (
    <>
      <path d="M4 5v4h4" />
      <path d="M4.6 9a6 6 0 1 1 1.6 4.6" />
    </>
  ),
  valider: (
    <>
      <circle cx="10" cy="10" r="6.5" />
      <path d="M7 10.2l2 2 4-4.4" />
    </>
  ),
  outil: (
    <>
      <path d="M13.6 6.4a3.5 3.5 0 0 0-4.7 4.4L4 15.7V16h2.3l4.9-4.9a3.5 3.5 0 0 0 4.4-4.7l-2 2-1.9-1.9 2-2Z" />
    </>
  ),
  corbeille: (
    <>
      <path d="M4.5 6h11M8 6V4.5h4V6M6.5 6l.7 9.5h5.6L13.5 6M8.5 8.5v4M11.5 8.5v4" />
    </>
  ),
  crayon: (
    <>
      <path d="M4 16l1-3.5L13.5 4l2.5 2.5L7.5 15 4 16Z" />
      <path d="M12 5.5l2.5 2.5" />
    </>
  ),
  // WhatsApp (logo officiel Meta / Simple Icons) — icône globale du Centre WhatsApp.
  whatsapp: (
    <>
      <path fill="#25D366" d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z" />
    </>
  ),

  // Chatbot IA (étincelles) — icône dédiée, distincte de WhatsApp.
  ia: (
    <>
      <path d="M9 3.2l1.35 3.65L14 8.2l-3.65 1.35L9 13.2 7.65 9.55 4 8.2l3.65-1.35L9 3.2Z" />
      <path d="M15 11.5l.75 1.95 1.95.75-1.95.75L15 16.9l-.75-1.95-1.95-.75 1.95-.75.75-1.95Z" />
      <path d="M4.8 14.2l.4 1 .95.4-.95.4-.4 1-.4-1-.95-.4.95-.4.4-1Z" />
    </>
  ),
};

export function Icone({
  nom,
  taille = 20,
  className,
  couleur,
}: {
  nom: NomIcone;
  taille?: number;
  className?: string;
  couleur?: string;
}) {
  return (
    <svg
      viewBox="0 0 20 20"
      width={taille}
      height={taille}
      aria-hidden
      className={className}
    >
      <g {...strokes} stroke={couleur ?? strokes.stroke}>{chemins[nom] ?? chemins.commun}</g>
    </svg>
  );
}

/**
 * Logo officiel WhatsApp (identité Meta / Simple Icons), vert #25D366 par défaut.
 * Composant dédié : l'icône générique linéaire ne représente pas le logo officiel.
 */
export function IconeWhatsApp({
  taille = 20,
  className,
  couleur = "#25D366",
}: {
  taille?: number;
  className?: string;
  couleur?: string;
}) {
  return (
    <svg viewBox="0 0 24 24" width={taille} height={taille} aria-hidden className={className}>
      <path fill={couleur} d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z" />
    </svg>
  );
}
