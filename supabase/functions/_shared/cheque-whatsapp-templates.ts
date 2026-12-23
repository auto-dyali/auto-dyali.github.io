/**
 * AUTO DYALI — Modèles de rappels WhatsApp chèques (partagé Edge Function / tests Node).
 *
 * Aucune dépendance Deno/Node : fonctions PURES (testables). Utilisées par
 * l'Edge Function `cheque-whatsapp-reminders` pour générer les messages de
 * rappel d'échéance de dépôt (J-5 / J-1 / jour J) en FRANÇAIS et en ARABE.
 *
 * Principe « affichage sécurisé » : le numéro de chèque n'est jamais exposé en
 * clair dans un message WhatsApp — on ne révèle que les 4 derniers caractères
 * (le numéro complet reste dans le registre `cheques`, côté établissement).
 *
 * Honnêteté : ce module ne dit JAMAIS qu'un message est « envoyé ». Il construit
 * le TEXTE ; l'Edge Function seul enregistre le résultat réel de l'envoi
 * (a_envoyer / envoye / echec / non_configure) dans `cheque_messages`.
 */

export type LangueCheque = "fr" | "ar";

/** Urgence du rappel (alignée sur generate_cheque_reminders). */
export type UrgenceCheque = "retard" | "jour_j" | "j_1" | "j_5";

export type DonneesRappelCheque = {
  /** Nom de l'établissement (garage). */
  etablissement: string;
  /** Nom du client. */
  client: string;
  /** Numéro complet du chèque (sera masqué dans le message). */
  numeroCheque: string;
  /** Montant (MAD). */
  montant: number;
  /** Date prévue de dépôt (libellé déjà formaté, ex. 25/12/2026). */
  dateDepot: string;
};

/**
 * Affichage SÉCURISÉ du numéro de chèque : ne conserve que les 4 derniers
 * caractères, masque le reste par des points. Ex. « CHQ-2026-00451 » →
 * « ••••451 » (ou « …0451 »). Jamais le numéro en clair.
 */
export function masquerNumeroCheque(numero: string): string {
  const n = (numero ?? "").trim();
  if (!n) return "••••";
  if (n.length <= 4) return "••••"; // trop court pour révéler quoi que ce soit
  return "••••" + n.slice(-4);
}

/** Formatage monétaire simple et déterministe (2 décimales, point). */
function montantFormate(m: number): string {
  const v = Number.isFinite(m) ? m : 0;
  return v.toFixed(2);
}

const ACTION: Record<UrgenceCheque, { fr: string; ar: string }> = {
  retard: {
    fr: "Ce chèque est en RETARD de dépôt. Merci de le déposer sans délai.",
    ar: "هذا الشيك في تأخر عن الإيداع. يرجاكم إيداعه دون تأخير.",
  },
  jour_j: {
    fr: "Le dépôt est prévu AUJOURD'HUI. Merci de déposer le chèque.",
    ar: "الإيداع مقرر اليوم. يرجاكم إيداع الشيك.",
  },
  j_1: {
    fr: "Le dépôt est prévu DEMAIN. Merci de préparer le chèque.",
    ar: "الإيداع مقرر غداً. يرجاكم تحضير الشيك.",
  },
  j_5: {
    fr: "Le dépôt est prévu dans 5 jours. Merci d'organiser le dépôt du chèque à temps.",
    ar: "الإيداع مقرر بعد 5 أيام. يرجاكم تحضير الشيك وإيداعه في الوقت المناسب.",
  },
};

/**
 * Construit le message de rappel de dépôt (FR ou AR). Contient : établissement,
 * client, numéro MASQUÉ, montant, date de dépôt prévue, et l'action attendue.
 * N'inclut JAMAIS de données d'un autre établissement.
 */
export function construireMessageRappelCheque(
  d: DonneesRappelCheque,
  langue: LangueCheque,
  urgence: UrgenceCheque = "j_5",
): string {
  const numero = masquerNumeroCheque(d.numeroCheque);
  const montant = montantFormate(d.montant);
  const etab = (d.etablissement ?? "").trim() || "votre garage";
  const client = (d.client ?? "").trim() || "cher client";
  const action = ACTION[urgence]?.[langue] ?? ACTION.j_5[langue];

  if (langue === "ar") {
    return [
      `📋 تذكير بإيداع شيك — ${etab}`,
      `مرحباً ${client}،`,
      `شيك رقم ${numero} بمبلغ ${montant} درهم في انتظار الإيداع قبل تاريخ ${d.dateDepot}.`,
      action,
      `لأي استفسار، اتصلوا بمرآبكم ${etab}.`,
    ].join("\n");
  }
  return [
    `📋 Rappel dépôt de chèque — ${etab}`,
    `Bonjour ${client},`,
    `Votre chèque n° ${numero} d'un montant de ${montant} MAD est attendu pour un dépôt prévu le ${d.dateDepot}.`,
    action,
    `Pour toute question, contactez votre garage ${etab}.`,
  ].join("\n");
}

/**
 * Détermine l'urgence d'un rappel à partir du nombre de jours avant l'échéance
 * de dépôt effective (logique identique à generate_cheque_reminders).
 * Retourne null si hors fenêtre (pas de rappel) ou échéance inconnue.
 */
export function urgenceDepuisJoursRestants(joursRestants: number | null): UrgenceCheque | null {
  if (joursRestants === null || !Number.isFinite(joursRestants)) return null;
  if (joursRestants < 0) return "retard";
  if (joursRestants === 0) return "jour_j";
  if (joursRestants === 1) return "j_1";
  if (joursRestants <= 5) return "j_5";
  return null;
}

/** Clé de déduplication idempotente d'un envoi de rappel (une fois par chèque/urgence/jour). */
export function cleDedoublonnageRappel(
  chequeId: string,
  destinataire: string,
  urgence: UrgenceCheque,
  dateRef: string,
): string {
  return `${chequeId}:${destinataire}:${urgence}:${dateRef}`;
}