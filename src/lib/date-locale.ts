/**
 * AUTO DYALI — Helpers de dates « sans risque UTC » (Phase 3 mission formulaires).
 *
 * Problème corrigé : partout dans le projet, la date du jour était produite
 * par `new Date().toISOString().slice(0, 10)` — la date UTC. Pour un poste en
 * UTC+1 (Casablanca) entre 00h00 et 00h59 locales, le défaut affichait la
 * veille, et les calculs dérivés héritait du décalage (bug concret :
 * « échéance effective » des chèques décalée d'un jour).
 *
 * Règles :
 * - toutes les conversions jour ↔ chaîne ISO se font en UTC pur
 *   (`Date.UTC` + `getUTC*`), jamais via l'heure locale ;
 * - « aujourd'hui » est la date LOCALE du poste (`dateLocaleIso`) ;
 * - aucune dépendance externe, testable en Node.
 */

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Mois français (index 0 = janvier). */
export const MOIS_FR = [
  "janvier",
  "février",
  "mars",
  "avril",
  "mai",
  "juin",
  "juillet",
  "août",
  "septembre",
  "octobre",
  "novembre",
  "décembre",
] as const;

/** Jours français, semaine commençant le lundi (convention française). */
export const JOURS_FR_COURTS = [
  "Lun",
  "Mar",
  "Mer",
  "Jeu",
  "Ven",
  "Sam",
  "Dim",
] as const;

/** Vrai si la chaîne est une date ISO valide (YYYY-MM-DD, jour réel). */
export function estIsoValide(iso: string): boolean {
  const m = ISO.exec((iso ?? "").trim());
  if (!m) return false;
  const yyyy = Number(m[1]);
  const mm = Number(m[2]);
  const dd = Number(m[3]);
  if (yyyy < 1900 || yyyy > 2200 || mm < 1 || mm > 12 || dd < 1 || dd > 31) return false;
  const d = new Date(Date.UTC(yyyy, mm - 1, dd));
  return d.getUTCFullYear() === yyyy && d.getUTCMonth() === mm - 1 && d.getUTCDate() === dd;
}

/**
 * Date du jour LOCALE au format ISO (YYYY-MM-DD).
 * Remplace `new Date().toISOString().slice(0, 10)` partout où la valeur
 * attendue est « aujourd'hui » pour l'utilisateur (et non « aujourd'hui UTC »).
 */
export function dateLocaleIso(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const jour = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${jour}`;
}

/** Ajoute `jours` (négatif possible) à une date ISO, en arithmétique UTC pure. */
export function ajouterJoursIso(iso: string, jours: number): string {
  if (!estIsoValide(iso)) return iso;
  const m = ISO.exec(iso.trim())!;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  d.setUTCDate(d.getUTCDate() + jours);
  const y = d.getUTCFullYear();
  const mo = String(d.getUTCMonth() + 1).padStart(2, "0");
  const j = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${mo}-${j}`;
}

/** Comparaison lexicographique valide pour des ISO YYYY-MM-DD (ordre chronologique). */
export function comparerIso(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export type CelluleCalendrier = {
  iso: string;
  jour: number;
  /** Faux pour les cellules de rappel du mois précédent/suivant. */
  dansMois: boolean;
};

/**
 * Grille de 42 cellules (6 semaines) pour le mois donné, semaine commençant
 * le lundi. Calcul en UTC pur : aucun décalage de jour selon le fuseau du
 * navigateur (le calendrier est identique partout).
 */
export function construireGrilleMois(annee: number, mois: number): CelluleCalendrier[] {
  const premier = new Date(Date.UTC(annee, mois, 1));
  // Décalage depuis le lundi : dimanche (0) → 6, lundi (1) → 0, etc.
  const decalage = ( premier.getUTCDay() + 6 ) % 7;
  const debut = new Date(Date.UTC(annee, mois, 1 - decalage));
  const cellules: CelluleCalendrier[] = [];
  for (let i = 0; i < 42; i += 1) {
    const d = new Date(Date.UTC(debut.getUTCFullYear(), debut.getUTCMonth(), debut.getUTCDate() + i));
    cellules.push({
      iso: `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`,
      jour: d.getUTCDate(),
      dansMois: d.getUTCMonth() === mois && d.getUTCFullYear() === annee,
    });
  }
  return cellules;
}

/** Mois français affiché (« décembre 2026 »). */
export function libelleMoisAnnee(annee: number, mois: number): string {
  return `${MOIS_FR[mois]} ${annee}`;
}

/** Date ISO en français long (« jeudi 31 décembre 2026 »), pour les aides. */
const JOURS_FR_LONGS = [
  "dimanche",
  "lundi",
  "mardi",
  "mercredi",
  "jeudi",
  "vendredi",
  "samedi",
] as const;

export function dateIsoLongueFr(iso: string): string {
  if (!estIsoValide(iso)) return "";
  const m = ISO.exec(iso.trim())!;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return `${JOURS_FR_LONGS[d.getUTCDay()]} ${d.getUTCDate()} ${MOIS_FR[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
