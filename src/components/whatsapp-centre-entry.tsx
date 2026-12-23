"use client";

/**
 * AUTO DYALI — Entrée globale « Centre WhatsApp » (composant PARTAGÉ).
 *
 * Point d'entrée unique de la navigation WhatsApp, placé par le shell global
 * (shell-app.tsx) en partie haute de la barre latérale (desktop + tiroir
 * mobile) et dans l'en-tête de page (accessible sur smartphone sans ouvrir
 * le tiroir). Aucune duplication d'icône dans les modules.
 *
 * Permissions / rôles :
 *   - le shell global est déjà réservé aux rôles manager / saas_admin /
 *     caissier (un Employé est redirigé vers /employe/ par le garde existant) ;
 *   - l'affichage de l'entrée est en plus conditionné à la fonctionnalité
 *     « whatsapp » du moteur de droits (forfait, migration 0009) — decidé par
 *     le shell appelant, cette composant reste présentationnel.
 *
 * Indicateur discret : pastille verte quand des éléments WhatsApp nécessitent
 * une attention (messages de chèques en file / en échec, notifications clients
 * WhatsApp non lues). Comptage réel sous RLS — jamais inventé.
 *
 * Honnêteté : l'entrée mène au Centre WhatsApp qui affiche l'ÉTAT RÉEL de
 * l'intégration (WhatsAuto / Meta Cloud API). Aucun envoi n'est prétendu
 * opérationnel tant que l'envoi réel n'a pas été testé.
 */

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Icone } from "@/components/icones";
import { cn } from "@/lib/utils";
import { supabase } from "@/lib/supabase-browser";
import { compterAttentesWhatsApp, ATTENTE_VIDE, type AttenteWhatsApp } from "@/lib/whatsapp-attention";

/** Route du Centre WhatsApp (espace centralisé, voir /tableau-de-bord/whatsapp). */
export const HREF_CENTRE_WHATSAPP = "/tableau-de-bord/whatsapp";

/** Tooltip / libellé accessible commun à toutes les variantes. */
export const LIBELLE_ENTREE_WHATSAPP =
  "Centre WhatsApp — rappels de dépôt de chèques, messages clients et suivi réel des envois";

/** La table demandée n'existe pas encore (migration non appliquée) ? */
function tableIndisponible(message: string): boolean {
  return /does not exist|relation|schema cache|404|not found/i.test(message);
}

/**
 * Comptage réel des éléments WhatsApp nécessitant une attention, sous RLS
 * (établissement courant uniquement). Recalculé au montage et à chaque
 * changement de page (navigation), de façon à ne jamais laisser une pastille
 * périmée. Échec / table absente ⇒ aucune attente (jamais d'erreur bloquante).
 */
export function useAttentionWhatsApp(actif: boolean): AttenteWhatsApp {
  const [attente, setAttente] = useState<AttenteWhatsApp>(ATTENTE_VIDE);
  const pathname = usePathname();

  useEffect(() => {
    let vivant = true;
    // Chargement différé (motif du shell : jamais de setState synchrone dans
    // le corps de l'effect — règle react-hooks de ce dépôt).
    const timer = window.setTimeout(() => {
      if (!vivant) return;
      if (!actif || !supabase) {
        setAttente(ATTENTE_VIDE);
        return;
      }
      void (async () => {
        try {
          const [messages, notifs] = await Promise.all([
            supabase
              .from("cheque_messages")
              .select("channel, status")
              .in("status", ["a_envoyer", "echec"])
              .limit(500),
            supabase
              .from("client_notifications")
              .select("channel, is_read")
              .eq("channel", "whatsapp")
              .eq("is_read", false)
              .limit(500),
          ]);
          if (!vivant) return;
          const errMessages = messages.error;
          const errNotifs = notifs.error;
          const lignesMessages =
            errMessages && !tableIndisponible(errMessages.message) ? [] : (messages.data ?? []);
          const lignesNotifs =
            errNotifs && !tableIndisponible(errNotifs.message) ? [] : (notifs.data ?? []);
          setAttente(compterAttentesWhatsApp(lignesMessages, lignesNotifs));
        } catch {
          if (vivant) setAttente(ATTENTE_VIDE);
        }
      })();
    }, 0);
    return () => {
      vivant = false;
      window.clearTimeout(timer);
    };
  }, [actif, pathname]);

  return attente;
}

/** Pastille de comptage (indicateur discret, masqué aux lecteurs d'écran). */
function Pastille({ total }: { total: number }) {
  if (total <= 0) return null;
  return (
    <span
      className="absolute -right-1.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#25D366] px-1 text-[9px] font-extrabold leading-none text-[#12211A] ring-2 ring-[#252D2D]"
      aria-hidden="true"
    >
      {total > 9 ? "9+" : total}
    </span>
  );
}

/**
 * Entrée COMPLÈTE pour la partie haute de la barre latérale (desktop + tiroir) :
 * icône + libellé (masqué quand la barre est réduite, tooltip conservé).
 */
export function EntreeWhatsAppSidebar({
  reduite,
  attention,
  onNavigue,
}: {
  reduite: boolean;
  attention: AttenteWhatsApp;
  onNavigue?: () => void;
}) {
  return (
    <Link
      href={HREF_CENTRE_WHATSAPP}
      onClick={onNavigue}
      title={LIBELLE_ENTREE_WHATSAPP}
      aria-label={LIBELLE_ENTREE_WHATSAPP}
      className={cn(
        "relative mb-1 flex items-center gap-3 rounded-xl border border-[#25D366]/30 bg-[#25D366]/10 py-2.5 text-sm font-semibold text-[#C9EEDA] transition hover:border-[#25D366]/50 hover:bg-[#25D366]/20 hover:text-[#EAFBF1]",
        reduite ? "justify-center px-2" : "px-3.5",
      )}
    >
      <span className="relative shrink-0">
        <Icone nom="whatsapp" taille={18} couleur="#7ED9A0" />
        <Pastille total={attention.total} />
      </span>
      {!reduite && <span className="menu-label min-w-0 truncate">WhatsApp</span>}
    </Link>
  );
}

/**
 * Variante ICÔNE SEULE (en-tête de page, tiroir mobile) : toujours accessible,
 * y compris sur smartphone sans ouvrir le menu latéral. Touch target ≥ 40 px.
 */
export function BoutonWhatsAppIcone({
  attention,
  className,
  onClick,
}: {
  attention: AttenteWhatsApp;
  className?: string;
  onClick?: () => void;
}) {
  return (
    <Link
      href={HREF_CENTRE_WHATSAPP}
      onClick={onClick}
      title={LIBELLE_ENTREE_WHATSAPP}
      aria-label={LIBELLE_ENTREE_WHATSAPP}
      className={cn(
        "maquette-icon-btn relative flex h-10 w-10 min-h-10 min-w-10 shrink-0 touch-manipulation items-center justify-center rounded-xl",
        className,
      )}
    >
      <span className="relative">
        <Icone nom="whatsapp" taille={20} couleur="#7ED9A0" />
        <Pastille total={attention.total} />
      </span>
    </Link>
  );
}
