/**
 * AUTO DYALI — Règle de mot de passe de référence (mission formulaires, Phase 4).
 *
 * Règle obligatoire pour la création et l'activation des comptes Garage /
 * Entreprise (notamment créés depuis le Super Admin) :
 *   - minimum 8 caractères ;
 *   - au moins une majuscule ;
 *   - au moins une minuscule ;
 *   - au moins un chiffre ;
 *   - au moins un caractère spécial.
 *
 * Expression de référence :
 *   ^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$
 *
 * Les parcours existants dont le minimum est PLUS strict (10 caractères à
 * l'activation et à l'onboarding, 12 pour les comptes collaborateur)
 * conservent leur minimum : la règle de référence est un PLANCHER, jamais
 * un relâchement. La complexité (casse mixte + caractère spécial) est
 * ajoutée partout, y compris côté serveur (contrat partagé et Edge
 * Functions) — la validation JavaScript ne fait pas foi.
 *
 * Module pur, sans dépendance React/Supabase : testable en Node.
 */

/** Minimum de la règle de référence (plancher commun à tous les parcours). */
export const MOT_DE_PASSE_MIN = 8;

/** Expression de référence de la règle (mission Phase 4). */
export const REGLE_MOT_DE_PASSE =
  /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/;

export type CritereMotDePasse = {
  cle: "longueur" | "majuscule" | "minuscule" | "chiffre" | "special";
  libelle: string;
  valide: boolean;
};

/** Liste des critères avec leur état pour le mot de passe saisi. */
export function criteresMotDePasse(
  motDePasse: string,
  minLongueur: number = MOT_DE_PASSE_MIN,
): CritereMotDePasse[] {
  const mdp = motDePasse ?? "";
  return [
    {
      cle: "longueur",
      libelle: `${minLongueur} caractères minimum`,
      valide: mdp.length >= minLongueur,
    },
    { cle: "majuscule", libelle: "une majuscule (A-Z)", valide: /[A-Z]/.test(mdp) },
    { cle: "minuscule", libelle: "une minuscule (a-z)", valide: /[a-z]/.test(mdp) },
    { cle: "chiffre", libelle: "au moins un chiffre (0-9)", valide: /\d/.test(mdp) },
    {
      cle: "special",
      libelle: "au moins un caractère spécial",
      valide: /[^A-Za-z0-9]/.test(mdp),
    },
  ];
}

/**
 * Message précis du premier critère manquant, ou `null` si le mot de passe
 * satisfait la règle (minimum `minLongueur` + complexité complète).
 */
export function premierCritereManquant(
  motDePasse: string,
  minLongueur: number = MOT_DE_PASSE_MIN,
): string | null {
  const manquant = criteresMotDePasse(motDePasse, minLongueur).find((c) => !c.valide);
  if (!manquant) return null;
  if (manquant.cle === "longueur") {
    return `Le mot de passe doit contenir au moins ${minLongueur} caractères.`;
  }
  return `Le mot de passe doit contenir ${manquant.libelle}.`;
}

/** Vrai si le mot de passe satisfait la règle de référence. */
export function motDePasseValide(
  motDePasse: string,
  minLongueur: number = MOT_DE_PASSE_MIN,
): boolean {
  return premierCritereManquant(motDePasse, minLongueur) === null;
}

/**
 * Valide un mot de passe seul : retourne `null` s'il satisfait la règle
 * (minimum + complexité), sinon le message précis du premier critère manquant.
 */
export function validerMotDePasse(
  motDePasse: string,
  minLongueur: number = MOT_DE_PASSE_MIN,
): string | null {
  return premierCritereManquant(motDePasse, minLongueur);
}

/**
 * Valide la paire mot de passe / confirmation avant tout appel serveur.
 * Retourne `null` si tout est correct, sinon un message explicite et précis.
 */
export function validerPaireMotsDePasse(
  motDePasse: string,
  confirmation: string,
  minLongueur: number = MOT_DE_PASSE_MIN,
): string | null {
  const erreur = premierCritereManquant(motDePasse, minLongueur);
  if (erreur) return erreur;
  if (motDePasse !== confirmation) {
    return "Les mots de passe ne correspondent pas.";
  }
  return null;
}
