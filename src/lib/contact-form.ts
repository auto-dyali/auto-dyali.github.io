/**
 * AUTO DYALI — Formulaires contacts (clients & fournisseurs).
 *
 * Règles métier partagées, testables sans Supabase :
 * - normalisation des téléphones marocains ;
 * - validation nom / téléphone / email / ICE ;
 * - génération de code client lisible et non collisionnant ;
 * - stockage temporaire des champs « pro » qui n'ont pas encore de colonne
 *   dédiée (type de client, ICE, RC, conditions d'achat…) dans `notes`.
 *
 * Pourquoi dans `notes` ? Le schéma livré ne possède pas ces colonnes pour
 * les fournisseurs, et la production ne doit jamais recevoir une écriture
 * sur une colonne inexistante (l'insertion échouerait en bloc). Le format
 * reste lisible par un humain et décodable par l'application :
 *
 *   [[AD]]{"type":"entreprise","ice":"001234567890123"}[[/AD]]
 *   Notes libres…
 *
 * Une migration dédiée pourra transférer ces valeurs vers de vraies
 * colonnes quand elle sera validée (DDL soumis à autorisation).
 */

export type TypeClient = "particulier" | "entreprise" | "flotte" | "professionnel" | "occasionnel";

export const TYPES_CLIENT: { valeur: TypeClient; label: string; description: string }[] = [
  { valeur: "particulier", label: "Particulier", description: "Client au comptant" },
  { valeur: "entreprise", label: "Entreprise", description: "Société, ICE / RC" },
  { valeur: "flotte", label: "Flotte", description: "Parc de véhicules" },
  { valeur: "professionnel", label: "Professionnel", description: "Garage, revendeur" },
  { valeur: "occasionnel", label: "Occasionnel", description: "Passage ponctuel" },
];

export const LIBELLE_TYPE_CLIENT: Record<string, string> = Object.fromEntries(
  TYPES_CLIENT.map((t) => [t.valeur, t.label]),
);

const MARQUEUR_DEBUT = "[[AD]]";
const MARQUEUR_FIN = "[[/AD]]";

/** Normalise un téléphone marocain : +212 / 00212 / 212 → 0XXXXXXXXX. */
export function normaliserTelephone(valeur: unknown): string {
  let p = String(valeur ?? "").replace(/[\s.\-()/]/g, "");
  if (!p) return "";
  p = p.replace(/[^\d+]/g, "");
  if (p.startsWith("+212")) p = `0${p.slice(4)}`;
  else if (p.startsWith("00212")) p = `0${p.slice(5)}`;
  else if (p.startsWith("212") && p.length >= 12) p = `0${p.slice(3)}`;
  // Numéro local saisi sans le 0 initial (9 chiffres : 6XXXXXXXX).
  else if (/^[5-8]\d{8}$/.test(p)) p = `0${p}`;
  return p;
}

/** Vrai si le numéro est un fixe/mobile marocain plausible (05→08). */
export function telephoneValide(valeur: unknown): boolean {
  return /^0[5-8]\d{8}$/.test(normaliserTelephone(valeur));
}

/** Vrai si l'email est plausible (contrôle volontairement simple). */
export function emailValide(valeur: unknown): boolean {
  const email = String(valeur ?? "").trim();
  if (!email) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

/** ICE marocain : 15 chiffres. */
export function iceValide(valeur: unknown): boolean {
  return /^\d{15}$/.test(String(valeur ?? "").replace(/\s/g, ""));
}

/** Génère le prochain code client séquentiel (CL-0001, CL-0002…). */
export function genererCodeClient(existants: Iterable<string>): string {
  const pris = new Set(Array.from(existants).map((c) => String(c ?? "").trim().toUpperCase()));
  let max = 0;
  for (const code of pris) {
    const m = /^CL-(\d+)$/.exec(code);
    if (m) max = Math.max(max, Number(m[1]));
  }
  let suivant = max + 1;
  let code = `CL-${String(suivant).padStart(4, "0")}`;
  while (pris.has(code)) {
    suivant += 1;
    code = `CL-${String(suivant).padStart(4, "0")}`;
  }
  return code;
}

/** Suffixe court pour éviter une collision de code à l'insertion. */
export function suffixeCode(): string {
  return Math.random().toString(36).slice(2, 6).toUpperCase();
}

/** Encode des métadonnées + un texte libre dans la colonne `notes`. */
export function encoderNotes(meta: Record<string, unknown>, texte?: string | null): string | null {
  const propre: Record<string, string> = {};
  for (const [cle, valeur] of Object.entries(meta)) {
    const v = String(valeur ?? "").trim();
    if (v) propre[cle] = v;
  }
  const corps = String(texte ?? "").trim();
  if (Object.keys(propre).length === 0) return corps || null;
  return `${MARQUEUR_DEBUT}${JSON.stringify(propre)}${MARQUEUR_FIN}${corps ? `\n${corps}` : ""}`;
}

/** Décode `notes` : métadonnées structurées + texte libre. */
export function decoderNotes(notes: unknown): { meta: Record<string, string>; texte: string } {
  const brut = String(notes ?? "");
  if (!brut.startsWith(MARQUEUR_DEBUT)) return { meta: {}, texte: brut };
  const fin = brut.indexOf(MARQUEUR_FIN);
  if (fin < 0) return { meta: {}, texte: brut };
  const json = brut.slice(MARQUEUR_DEBUT.length, fin);
  const texte = brut.slice(fin + MARQUEUR_FIN.length).replace(/^\n/, "");
  try {
    const parse = JSON.parse(json) as Record<string, unknown>;
    const meta: Record<string, string> = {};
    for (const [cle, valeur] of Object.entries(parse ?? {})) {
      if (valeur !== null && valeur !== undefined && String(valeur).trim()) meta[cle] = String(valeur);
    }
    return { meta, texte };
  } catch {
    return { meta: {}, texte: brut };
  }
}

export type ClientSaisie = {
  code: string;
  fullName: string;
  phone: string;
  email: string;
  clientType: TypeClient;
  ice: string;
  rc: string;
  address: string;
  city: string;
  notes: string;
};

/** Valide un client avant insertion. Retourne la liste des erreurs lisibles. */
export function validerClient(saisie: Pick<ClientSaisie, "code" | "fullName" | "phone" | "email" | "clientType" | "ice">): string[] {
  const erreurs: string[] = [];
  if (!String(saisie.code ?? "").trim()) erreurs.push("Le code client est obligatoire.");
  if (String(saisie.fullName ?? "").trim().length < 2) erreurs.push("Indiquez le nom complet du client (2 caractères minimum).");
  if (!telephoneValide(saisie.phone)) erreurs.push("Téléphone marocain invalide (ex. 0612345678).");
  if (String(saisie.email ?? "").trim() && !emailValide(saisie.email)) erreurs.push("Adresse email invalide.");
  if (saisie.ice && !iceValide(saisie.ice)) erreurs.push("L’ICE doit contenir exactement 15 chiffres.");
  return erreurs;
}

export type FournisseurSaisie = {
  name: string;
  contact: string;
  phone: string;
  email: string;
  ice: string;
};

/** Valide un fournisseur avant insertion. */
export function validerFournisseur(saisie: FournisseurSaisie): string[] {
  const erreurs: string[] = [];
  if (String(saisie.name ?? "").trim().length < 2) erreurs.push("La raison sociale est obligatoire (2 caractères minimum).");
  if (String(saisie.phone ?? "").trim() && !telephoneValide(saisie.phone)) erreurs.push("Téléphone marocain invalide (ex. 0522123456).");
  if (String(saisie.email ?? "").trim() && !emailValide(saisie.email)) erreurs.push("Adresse email invalide.");
  if (saisie.ice && !iceValide(saisie.ice)) erreurs.push("L’ICE doit contenir exactement 15 chiffres.");
  return erreurs;
}

/** Champs « pro » d'un client stockés dans les notes (aucune colonne requise). */
export function metaClient(saisie: ClientSaisie): Record<string, string> {
  return { type: saisie.clientType, ice: saisie.ice, rc: saisie.rc };
}

/** Champs « pro » d'un fournisseur stockés dans les notes. */
export function metaFournisseur(saisie: {
  category: string; ice: string; rc: string; address: string; city: string; conditions: string; delai: string;
}): Record<string, string> {
  return {
    categorie: saisie.category,
    ice: saisie.ice,
    rc: saisie.rc,
    adresse: saisie.address,
    ville: saisie.city,
    conditions: saisie.conditions,
    delai: saisie.delai,
  };
}
