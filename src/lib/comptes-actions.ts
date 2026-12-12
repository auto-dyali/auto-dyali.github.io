/**
 * AUTO DYALI — Actions de gestion des comptes professionnels (Super Admin).
 *
 * Ce module ne contient aucune règle « inventée » : il centralise les
 * décisions déjà prises par le produit et les rend testables sans navigateur.
 *
 *   1. Quelles actions sont proposées pour un compte (manager / employé) ;
 *   2. Comment une suppression est confirmée (nom exact, insensible à la casse) ;
 *   3. Comment une erreur PostgreSQL/PostgREST est traduite pour l'opérateur ;
 *   4. Comment un prix de forfait est formaté — `null` reste « Non configuré ».
 *
 * Aucune de ces fonctions n'écrit en base : les RPC restent seules autorités.
 */

export type CompteRole = "manager" | "employee";

/** Champs strictement nécessaires pour décider des actions d'un compte. */
export type CompteActionnable = {
  id: string;
  full_name: string;
  role: CompteRole;
  is_active: boolean;
};

/** Actions du menu « Actions » d'une ligne de compte. */
export type CompteAction = "modifier" | "suspendre" | "reactiver" | "supprimer";

export const LIBELLE_COMPTE_ACTION: Record<CompteAction, string> = {
  modifier: "Modifier",
  suspendre: "Suspendre",
  reactiver: "Réactiver",
  supprimer: "Supprimer définitivement",
};

/**
 * Actions réellement disponibles pour un compte.
 *
 * - un compte inactif peut être réactivé (jamais « suspendu » deux fois) ;
 * - la suppression est toujours proposée, mais elle exige une confirmation
 *   par recopie du nom et reste refusée côté serveur pour son propre compte.
 */
export function actionsPourCompte(compte: CompteActionnable): CompteAction[] {
  const actions: CompteAction[] = ["modifier"];
  actions.push(compte.is_active ? "suspendre" : "reactiver");
  actions.push("supprimer");
  return actions;
}

/** Un compte ne peut pas se supprimer lui-même (garde aussi côté RPC). */
export function peutSupprimerCompte(compte: CompteActionnable, acteurId: string | null | undefined): boolean {
  if (!acteurId) return false;
  return compte.id !== acteurId;
}

function normaliserNom(valeur: string | null | undefined): string {
  return (valeur ?? "")
    .normalize("NFC")
    .trim()
    .replace(/\s+/g, " ")
    .toLocaleLowerCase("fr-FR");
}

/**
 * Confirmation de suppression : l'opérateur doit recopier le nom affiché.
 * La comparaison ignore casse et espaces multiples, mais pas les caractères.
 */
export function confirmationSuppressionValide(saisie: string | null | undefined, nomAttendu: string): boolean {
  const attendu = normaliserNom(nomAttendu);
  if (!attendu) return false;
  return normaliserNom(saisie) === attendu;
}

const ERREURS_RPC: Array<{ motif: RegExp; message: string }> = [
  {
    motif: /could not find the function|PGRST202|schema cache/i,
    message:
      "Fonction serveur indisponible : la migration de restauration des RPC Super Admin n'est pas appliquée sur cet environnement.",
  },
  {
    motif: /ACCES_REFUSE|Accès refusé|42501|permission denied/i,
    message: "Action refusée : votre compte n'a pas l'autorisation Super Admin requise.",
  },
  {
    motif: /ARCHIVAGE_REQUIS/i,
    message: "Archivage requis : archivez d'abord l'établissement avant toute suppression définitive.",
  },
  {
    motif: /DOCUMENTS_COMPTABLES_PRESENTS/i,
    message:
      "Suppression refusée : des documents comptables existent et doivent être conservés. L'archivage reste disponible.",
  },
  {
    motif: /NOM_DE_CONFIRMATION/i,
    message: "Suppression refusée : le nom saisi ne correspond pas exactement à l'établissement.",
  },
  {
    motif: /ETABLISSEMENT_PROTEGE/i,
    message: "Suppression refusée : cet établissement est protégé.",
  },
  {
    motif: /NON_MARQUE_TEST/i,
    message: "Suppression refusée : la purge définitive est réservée aux établissements marqués comme test.",
  },
  {
    motif: /SEPARATION_DES_TACHES/i,
    message: "Séparation des tâches : le demandeur ou le premier approbateur ne peut pas réaliser la seconde validation.",
  },
  {
    motif: /APPROBATION_DEJA_PRESENTE/i,
    message: "Vous avez déjà approuvé cette demande de suppression.",
  },
  {
    motif: /PREMIERE_APPROBATION_ABSENTE|ETAT_INVALIDE|INTROUVABLE/i,
    message: "Demande de suppression introuvable ou dans un état incompatible avec cette action.",
  },
  {
    motif: /duplicate key value|employees_establishment_id_code_key|23505/i,
    message:
      "Ce code employé est déjà utilisé dans cet établissement (une fiche archivée d'un compte supprimé peut le conserver). Choisissez un autre code.",
  },
  {
    motif: /dernière action|last active admin|DERni/i,
    message: "Action refusée : le dernier Super Admin actif ne peut pas être supprimé.",
  },
];

/**
 * Traduit un message brut (PostgREST / PostgreSQL) en message opérateur.
 * Le message d'origine est conservé en suffixe pour le diagnostic.
 */
export function traduireErreurRpc(message: string | null | undefined): string {
  const brut = (message ?? "").trim();
  if (!brut) return "Action impossible : erreur serveur inconnue.";
  for (const regle of ERREURS_RPC) {
    if (regle.motif.test(brut)) return `${regle.message} (${brut})`;
  }
  return brut;
}

/** Prix d'un forfait : `null` n'est jamais remplacé par 0 ni par un tarif inventé. */
export function formatPrix(valeur: number | null | undefined, devise = "MAD"): string {
  if (valeur === null || valeur === undefined || Number.isNaN(Number(valeur))) return "Non configuré";
  return `${Number(valeur).toFixed(2)} ${devise}`;
}

export type PlanTarifaire = {
  price_monthly: number | null;
  price_yearly: number | null;
};

/**
 * Prix mensuel exploitable :
 *  - le prix mensuel configuré est prioritaire ;
 *  - à défaut, le prix annuel est ramené au mois (division par 12) ;
 *  - si les deux sont NULL, aucun prix ne peut être affiché ni facturé.
 */
export function prixMensuelEffectif(plan: PlanTarifaire): number | null {
  if (plan.price_monthly !== null && plan.price_monthly !== undefined) return Number(plan.price_monthly);
  if (plan.price_yearly !== null && plan.price_yearly !== undefined) return Number(plan.price_yearly) / 12;
  return null;
}

/** Total d'une souscription sur `mois` mois, ou `null` si le prix manque. */
export function totalSouscription(plan: PlanTarifaire, mois: number): number | null {
  const mensuel = prixMensuelEffectif(plan);
  if (mensuel === null) return null;
  if (!Number.isFinite(mois) || mois < 1) return null;
  return mensuel * mois;
}

/** Une souscription payante n'est possible que si un prix réel existe. */
export function peutSouscrire(plan: PlanTarifaire | null | undefined, mois: number, essaiJours: number): boolean {
  if (!plan) return false;
  if (prixMensuelEffectif(plan) === null) return false;
  if (!Number.isFinite(mois) || mois < 1 || mois > 120) return false;
  if (!Number.isFinite(essaiJours) || essaiJours < 0 || essaiJours > 365) return false;
  return true;
}
