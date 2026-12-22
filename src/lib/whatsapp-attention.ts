/**
 * AUTO DYALI — Logique d'attention WhatsApp (PURE, testable sans React/Supabase).
 *
 * Alimente l'indicateur discret de l'icône WhatsApp globale (barre latérale /
 * en-tête) et le Centre WhatsApp. Ne dit JAMAIS qu'un message est « envoyé » :
 * un comptage n'est qu'un reflet des statuts réellement enregistrés en base
 * (`cheque_messages`, `client_notifications`) sous RLS établissement.
 *
 * Sources (architecture existante — aucune nouvelle intégration) :
 *   - `cheque_messages`    : messages de rappel liés aux chèques (WhatsAuto).
 *                            Statuts : a_envoyer (en file), envoye (accepté
 *                            par le fournisseur), echec (échec / non configuré).
 *   - `client_notifications`: notifications clients multi-canal (module
 *                            Notifications), canal 'whatsapp' non lues.
 */

export type LigneMessageCheque = {
  channel?: string | null;
  status?: string | null;
};

export type LigneNotificationClient = {
  channel?: string | null;
  is_read?: boolean | null;
};

export type AttenteWhatsApp = {
  /** Messages de chèques en file d'attente (statut a_envoyer). */
  aEnvoyer: number;
  /** Messages de chèques en échec / non configurés (statut echec). */
  echecs: number;
  /** Notifications clients WhatsApp non lues. */
  nonLues: number;
  /** Total nécessitant une attention (somme des trois). */
  total: number;
};

/** Attente vide (aucune donnée, tables absentes, droits en chargement). */
export const ATTENTE_VIDE: AttenteWhatsApp = { aEnvoyer: 0, echecs: 0, nonLues: 0, total: 0 };

/**
 * Compte les éléments WhatsApp nécessitant une attention.
 * Règles explicites et testables :
 *   - seuls les messages du canal 'whatsapp' comptent (channel absent ⇒ whatsapp) ;
 *   - 'envoye' n'est JAMAIS une attente (accepté par le fournisseur) ;
 *   - 'a_envoyer' = en file ; 'echec' = échec / non configuré ;
 *   - côté client : seules les notifications 'whatsapp' NON lues comptent.
 */
export function compterAttentesWhatsApp(
  messages: readonly LigneMessageCheque[] | null | undefined,
  notifications: readonly LigneNotificationClient[] | null | undefined,
): AttenteWhatsApp {
  const msgs = (messages ?? []).filter((m) => (m.channel ?? "whatsapp") === "whatsapp");
  const notifs = notifications ?? [];
  const aEnvoyer = msgs.filter((m) => m.status === "a_envoyer").length;
  const echecs = msgs.filter((m) => m.status === "echec").length;
  const nonLues = notifs.filter((n) => n.channel === "whatsapp" && n.is_read === false).length;
  return { aEnvoyer, echecs, nonLues, total: aEnvoyer + echecs + nonLues };
}

/** Libellés HONNÊTES des statuts de message (jamais « délivré » / « lu »). */
export const LIBELLE_STATUT_MESSAGE_WHATSAPP: Record<string, string> = {
  a_envoyer: "En file — pas encore envoyé",
  envoye: "Envoyé — accepté par le fournisseur",
  echec: "Échec — WhatsApp non configuré ou refus fournisseur",
};

/** Libellé d'un canal de notification client. */
export const LIBELLE_CANAL_NOTIFICATION: Record<string, string> = {
  inapp: "Espace client",
  whatsapp: "WhatsApp",
  email: "Email",
};
