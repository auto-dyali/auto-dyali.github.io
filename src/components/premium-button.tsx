"use client";

/**
 * AUTO DYALI — Session 3 « Finalisation Premium » — SYSTÈME DE BOUTONS PREMIUM 3D.
 *
 * Direction artistique (§6) :
 *   • graphite profond, émeraude satinée non fluorescente, champagne pour les accents ;
 *   • relief discret et professionnel (ombres et dégradés maîtrisés) ;
 *   • états hover, pressed, focus et disabled distincts ;
 *   • variantes principale, secondaire, danger et tertiaire ;
 *   • icônes correctement alignées ;
 *   • zones tactiles de 44 px minimum.
 *
 * Aucune règle métier : le composant est purement présentationnel.
 */

import { type ButtonHTMLAttributes, forwardRef } from "react";

export type PremiumButtonVariant = "principale" | "secondaire" | "danger" | "tertiaire";

type PropsPremiumButton = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: PremiumButtonVariant;
  /** Icône à gauche (SVG ou emoji) — alignée avec le texte. */
  icone?: React.ReactNode;
  /** Icône à droite. */
  iconeDroite?: React.ReactNode;
  /** Taille compacte (moins de padding horizontal). */
  compact?: boolean;
};

/**
 * Bouton Premium 3D — variantes et états gérés via des classes utilitaires.
 * Les zones tactiles respectent le minimum de 44px (min-h-11 = 2.75rem = 44px).
 */
export const PremiumButton = forwardRef<HTMLButtonElement, PropsPremiumButton>(
  ({ variant = "principale", icone, iconeDroite, compact = false, children, className = "", disabled, ...props }, ref) => {
    const baseClasses = [
      // Base commune : inline-flex, centrage, transitions, zones tactiles
      "inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition-all duration-200",
      "min-h-11 min-w-11 px-4 py-2 text-sm", // 44px minimum tactile
      compact && "px-3 py-1.5 text-sm",
      // États disabled
      disabled && "cursor-not-allowed opacity-50 pointer-events-none",
      // Focus visible (accessibilité)
      "focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C6AA78] focus-visible:ring-offset-2 focus-visible:ring-offset-[#111514]",
      className,
    ]
      .filter(Boolean)
      .join(" ");

    const variantClasses: Record<PremiumButtonVariant, string> = {
      principale: [
        // SIGNATURE — champagne brossé satiné avec relief 3D (accent précieux)
        "bg-gradient-to-b from-[#d8c096] via-[#c6aa78] to-[#ab8f60] text-[#171914]",
        "border border-[#C6AA78]/45",
        "shadow-[0_4px_0_#8a744e,0_10px_22px_rgba(0,0,0,0.32),0_4px_14px_rgba(198,170,120,0.12),inset_0_1px_0_rgba(255,255,255,0.30),inset_0_-4px_8px_rgba(0,0,0,0.12)]",
        "hover:-translate-y-px hover:brightness-108 active:translate-y-[2px] active:shadow-[0_1px_0_#8a744e,0_4px_10px_rgba(0,0,0,0.28),inset_0_2px_6px_rgba(0,0,0,0.18)]",
        "focus:ring-[#C6AA78]",
      ].join(" "),
      secondaire: [
        // SIGNATURE — graphite titane avec bordure satinée champagne
        "bg-gradient-to-b from-[#36413d] to-[#2d3733] text-[#D8DAD5]",
        "border border-[#C6AA78]/25",
        "shadow-[0_2px_6px_rgba(0,0,0,0.25),inset_0_1px_0_rgba(255,255,255,0.05)]",
        "hover:from-[#3e4a45] hover:to-[#36413d] hover:border-[#C6AA78]/45 hover:shadow-[0_3px_10px_rgba(0,0,0,0.3)]",
        "active:from-[#2d3733] active:to-[#232b28] active:shadow-[0_1px_3px_rgba(0,0,0,0.2)]",
        "focus:ring-[#C6AA78]",
      ].join(" "),
      danger: [
        // Rouge satiné (non fluorescent)
        "bg-gradient-to-b from-[#d47a76] to-[#b05a56] text-[#1a0d0d]",
        "border border-[#C5716B]/60",
        "shadow-[0_2px_8px_rgba(197,113,107,0.35),inset_0_1px_0_rgba(255,255,255,0.12)]",
        "hover:from-[#e08a86] hover:to-[#c06a66] hover:shadow-[0_4px_12px_rgba(197,113,107,0.45)]",
        "active:from-[#c46a66] active:to-[#a04a46] active:shadow-[0_1px_4px_rgba(197,113,107,0.3)]",
        "focus:ring-[#d47a76]",
      ].join(" "),
      tertiaire: [
        // SIGNATURE — champagne discret : graphite chaud, texte champagne
        "bg-gradient-to-b from-[#3a4038] to-[#2f352e] text-[#D5BC91]",
        "border border-[#C6AA78]/35",
        "shadow-[0_2px_6px_rgba(0,0,0,0.25),inset_0_1px_0_rgba(255,255,255,0.06)]",
        "hover:from-[#444b41] hover:to-[#3a4038] hover:border-[#C6AA78]/55 hover:shadow-[0_3px_10px_rgba(0,0,0,0.3)]",
        "active:from-[#2f352e] active:to-[#262b25] active:shadow-[0_1px_3px_rgba(0,0,0,0.2)]",
        "focus:ring-[#C6AA78]",
      ].join(" "),
    };

    return (
      <button
        ref={ref}
        disabled={disabled}
        className={`${baseClasses} ${variantClasses[variant]}`}
        {...props}
      >
        {icone && <span className="flex-shrink-0" aria-hidden>{icone}</span>}
        {children}
        {iconeDroite && <span className="flex-shrink-0" aria-hidden>{iconeDroite}</span>}
      </button>
    );
  }
);

PremiumButton.displayName = "PremiumButton";

/**
 * Variante utilitaire pour les boutons d'action dans les tableaux et formulaires.
 * Exemple : <PremiumButton variant="principale" icone={✚}>Nouveau</PremiumButton>
 */