import type { InterventionStatus } from '../types/intervention.types';

export function formatInterventionStatus(status: InterventionStatus): string {
  const map: Record<InterventionStatus, string> = {
    brouillon: 'Brouillon',
    en_cours: 'En cours',
    en_pause: 'En pause',
    terminee: 'Terminée',
    soumise_manager: 'Soumise manager',
    validee: 'Validée',
    a_encaisser: 'À encaisser',
    payee: 'Payée',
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
