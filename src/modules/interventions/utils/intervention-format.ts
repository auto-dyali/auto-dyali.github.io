import type { InterventionStatus } from '../types/intervention.types';

export function formatInterventionStatus(status: InterventionStatus): string {
  const map: Record<InterventionStatus, string> = {
    brouillon: 'En attente',
    en_cours: 'En cours',
    en_pause: 'En pause',
    terminee: 'Terminée',
    soumise_manager: 'Soumise manager',
    validee: 'Validée',
    a_encaisser: 'À encaisser',
    payee: 'Encaissée',
    annulee: 'Annulée',
    refusee: 'Refusée',
  };
  return map[status] ?? status;
}

export function formatSeconds(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(h)}:${pad(m)}:${pad(sec)}`;
}

export function interventionStatusColor(status: InterventionStatus): string {
  switch (status) {
    case 'brouillon': return '#6b7280';
    case 'en_cours': return '#0f766e';
    case 'en_pause': return '#d97706';
    case 'terminee': return '#2563eb';
    case 'soumise_manager': return '#0891b2';
    case 'validee': return '#059669';
    case 'a_encaisser': return '#7c3aed';
    case 'payee': return '#16a34a';
    case 'annulee': return '#dc2626';
    case 'refusee': return '#b91c1c';
    default: return '#6b7280';
  }
}

/**
 * Message utilisateur pour un échec de validation finale / transfert AUTO POS.
 * La fiche est toujours conservée : le message invite à réessayer en sécurité.
 */
export function finalizeErrorMessage(msg?: string | null): string {
  const m = (msg ?? '').toLowerCase();
  if (m.includes('intervention_empty')) return "Ajoutez au moins une pièce ou une ligne de main-d'œuvre avant la validation.";
  if (m.includes('intervention_not_started')) return "L'intervention n'est pas encore démarrée : cliquez sur « Démarrer » puis validez à nouveau.";
  if (m.includes('invalid_status_for_submit')) return "Statut inattendu pour la validation : rechargez la page puis réessayez.";
  if (m.includes('timer_refused')) return "Le chronomètre a refusé l'action (conflit avec une intervention active). Réessayez.";
  if (m.includes('forbidden') || m.includes('employee_record_missing')) return "Action refusée : vérifiez que votre fiche employé est rattachée à l'établissement.";
  if (m.includes('daily_limit')) return 'Limite quotidienne d\u2019interventions atteinte pour aujourd\u2019hui.';
  return `Échec du transfert — la fiche est conservée intacte, vous pouvez réessayer en sécurité. (${msg ?? 'erreur inconnue'})`;
}
