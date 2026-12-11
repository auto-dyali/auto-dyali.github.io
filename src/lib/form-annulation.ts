/**
 * AUTO DYALI — Garde-fous d'annulation de formulaire.
 *
 * Règles du chantier « validation / annulation » :
 *   - Annuler n'écrit JAMAIS en base ;
 *   - Annuler demande confirmation UNIQUEMENT si le formulaire a été modifié ;
 *   - la comparaison d'objet est faite en JSON : suffisant pour des états de
 *     formulaire plats (chaînes / nombres), sans dépendance.
 */

/** Vrai si l'objet de formulaire diffère de son état initial. */
export function objetModifie(objet: Record<string, unknown>, initial: Record<string, unknown>): boolean {
  return JSON.stringify(objet) !== JSON.stringify(initial);
}

/**
 * Autorise l'abandon des saisies. Si des modifications existent, demande
 * confirmation à l'utilisateur. Ne déclenche aucune écriture.
 */
export function peutAbandonner(estModifie: boolean): boolean {
  if (!estModifie) return true;
  if (typeof window === "undefined") return true;
  return window.confirm("Modifications non enregistrées — abandonner ?");
}
