/**
 * AUTO DYALI — Raccordement Storage ↔ registre des quotas (0047 ↔ 0049).
 *
 * POURQUOI CE MODULE EXISTE
 * ------------------------
 * La migration 0047 a créé le registre `establishment_storage_files` et la
 * fonction `register_establishment_storage_file`, mais AUCUN code de
 * l'application ne l'appelait : le quota était donc affiché mais jamais
 * alimenté. Ce module est le raccordement manquant.
 *
 * RÈGLES PRODUCT (aucune invention)
 * ---------------------------------
 *  • le quota est INDIVIDUEL : il vient de la formule de l'établissement
 *    (`plans.storage_mb`), jamais d'un quota global ;
 *  • un fichier n'est enregistré que si l'upload a RÉUSSI : le registre ne
 *    décrit que des fichiers réellement présents ;
 *  • le format du chemin est figé par la migration 0049 : premier segment =
 *    identifiant de l'établissement, second = catégorie. C'est ce format
 *    que les policies Storage contrôlent ;
 *  • AUCUNE suppression automatique : ni du registre (soft delete via
 *    `retire_establishment_storage_file`), ni du fichier physique (aucune
 *    policy DELETE sur `storage.objects`) ;
 *  • rien n'est supprimé ni déplacé : un nouvel upload écrit toujours un
 *    nouveau chemin, il n'écrase jamais un objet existant.
 *
 * Le « transport » (upload, statut, enregistrement, retrait) est INJECTÉ :
 * le module reste testable sans réseau et sans compte distant.
 */
import { CATEGORIES_STOCKAGE, type CategorieStockage, type NiveauAlerteStockage, type StatutStockage } from "./stockage.ts";

/** Bucket unique, privé, découpé par dossier d'établissement. */
export const BUCKET_ETABLISSEMENTS = "etablissements";

const OCTETS_PAR_MO = 1024 * 1024;
const OCTETS_PAR_GO = OCTETS_PAR_MO * 1024;

/** Catégories acceptées par la migration 0047. */
export const CATEGORIES_UPLOAD: readonly CategorieStockage[] = CATEGORIES_STOCKAGE.map((c) => c.cle);

/* ------------------------------------------------------------------ *
 * 1. Chemin d'objet
 * ------------------------------------------------------------------ */

/**
 * Neutralise un nom de fichier : on ne garde que les caractères sûrs et on
 * interdit toute_remontée de chemin (`..`, `/`, `\`, `:`).
 */
export function assainirNomFichier(nom: string): string {
  const sansAccents = nom
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\x20-\x7E]/g, "-");
  const nettoye = sansAccents
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[.-]+/, "")
    .replace(/^[.]+$/, "fichier")
    .slice(0, 120);
  return nettoye || "fichier";
}

/**
 * Chemin canonique d'un objet :
 *   `{establishment_id}/{categorie}/{horodatage}-{nom}`
 *
 * Le préfixe établissement est ce que les policies Storage vérifient : un
 * tenant ne peut donc pas écrire dans le dossier d'un autre.
 */
export function cheminObjet(
  establishmentId: string,
  categorie: CategorieStockage,
  nomFichier: string,
  horodatage: number = Date.now(),
): string {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(establishmentId)) {
    throw new Error("Identifiant d'établissement invalide.");
  }
  if (!CATEGORIES_UPLOAD.includes(categorie)) {
    throw new Error(`Catégorie de stockage inconnue : ${categorie}`);
  }
  return `${establishmentId}/${categorie}/${horodatage}-${assainirNomFichier(nomFichier)}`;
}

/* ------------------------------------------------------------------ *
 * 2. Transport
 * ------------------------------------------------------------------ */

export type FichierAEnvoyer = {
  /** Nom d'origine (affiché à l'utilisateur). */
  nom: string;
  /** Taille réelle en octets — jamais devinée. */
  taille: number;
  /** Contenu binaire. */
  corps: Blob | ArrayBuffer | Uint8Array;
};

export type ResultatStatut = {
  ok: boolean;
  data?: StatutStockage | null;
  error?: string;
};

export type ResultatEcriture = {
  ok: boolean;
  id?: string;
  error?: string;
};

/**
 * Abstraction des opérations réellement faites par le serveur.
 * L'implémentation Supabase vit dans `creerTransportSupabase`.
 */
export type TransportStockage = {
  /** Dépose l'objet dans le bucket. Ne doit jamais supprimer d'objet. */
  upload(bucket: string, chemin: string, fichier: FichierAEnvoyer): Promise<ResultatEcriture>;
  /** Quota et occupation de l'établissement. */
  statut(establishmentId: string): Promise<ResultatStatut>;
  /** Enregistre le fichier dans `establishment_storage_files`. */
  register(args: {
    establishmentId: string;
    categorie: CategorieStockage;
    bucket: string;
    chemin: string;
    taille: number;
  }): Promise<ResultatEcriture>;
  /** Retrait LOGIQUE : marque `deleted_at`, ne supprime aucun fichier. */
  retire(bucket: string, chemin: string): Promise<ResultatEcriture>;
};

/* ------------------------------------------------------------------ *
 * 3. Contrôle de quota
 * ------------------------------------------------------------------ */

export type RefusQuota =
  | { code: "QUOTA_NON_CONFIGURE"; message: string }
  | { code: "QUOTA_DEPASSE"; message: string }
  | { code: "TAILLE_INVALIDE"; message: string }
  | { code: "CATEGORIE_INVALIDE"; message: string };

/**
 * Décide si l'upload tient dans le quota de l'établissement.
 *
 * Le seuil d'alerte (80 % / 95 %) n'interdit RIEN : il informe. Seul le
 * dépassement du quota est refusé — et il est refusé AVANT l'upload, pour
 * ne pas déposer un objet que le registre ne pourrait pas comptabiliser.
 */
export function verifierQuota(
  statut: StatutStockage | null | undefined,
  tailleOctets: number,
): { ok: true; alerte: NiveauAlerteStockage; projetPercent: number | null } | { ok: false; refus: RefusQuota } {
  if (!Number.isFinite(tailleOctets) || tailleOctets < 0) {
    return { ok: false, refus: { code: "TAILLE_INVALIDE", message: "La taille du fichier est invalide." } };
  }
  if (!statut) {
    return {
      ok: false,
      refus: {
        code: "QUOTA_NON_CONFIGURE",
        message: "Le quota de stockage de cet établissement est inconnu : opération impossible.",
      },
    };
  }
  const quotaMo = statut.quota_mb;
  if (quotaMo == null || !Number.isFinite(quotaMo) || quotaMo <= 0) {
    return {
      ok: false,
      refus: {
        code: "QUOTA_NON_CONFIGURE",
        message: "Aucun quota de stockage n'est configuré pour la formule de cet établissement.",
      },
    };
  }
  const quotaOctets = quotaMo * OCTETS_PAR_MO;
  const utilises = Number(statut.used_bytes ?? 0);
  const projet = utilises + tailleOctets;
  if (projet > quotaOctets) {
    const reste = Math.max(0, quotaOctets - utilises);
    return {
      ok: false,
      refus: {
        code: "QUOTA_DEPASSE",
        message: `Quota dépassé : ${reste} octet(s) encore disponibles pour cet établissement. Aucun document n'est supprimé automatiquement.`,
      },
    };
  }
  const projetPercent = Math.min(100, Math.max(0, Number(((projet / quotaOctets) * 100).toFixed(1))));
  const alerte: NiveauAlerteStockage =
    projetPercent >= 95 ? "alerte_95" : projetPercent >= 80 ? "alerte_80" : "ok";
  return { ok: true, alerte, projetPercent };
}

/* ------------------------------------------------------------------ *
 * 4. Upload
 * ------------------------------------------------------------------ */

export type ResultatUpload =
  | {
      ok: true;
      id: string;
      bucket: string;
      chemin: string;
      categorie: CategorieStockage;
      taille: number;
      alerte: NiveauAlerteStockage;
      projetPercent: number | null;
    }
  | {
      ok: false;
      code: RefusQuota["code"] | "UPLOAD_REFUSE" | "REGISTRE_REFUSE" | "STATUT_INDISPONIBLE";
      message: string;
      /** Renseigné si l'objet a été déposé mais non enregistré : rien n'est supprimé. */
      chemin?: string;
      bucket?: string;
    };

/**
 * Dépose un fichier puis l'enregistre.
 *
 * Ordre imposé : upload PUIS enregistrement. Un registre qui décrirait un
 * fichier absent fausserait le quota ; l'inverse — un objet non comptabilisé
 * — est visible et réparable, et n'est JAMAIS résolu par une suppression
 * automatique.
 */
export async function uploadFichierStockage(
  transport: TransportStockage,
  params: {
    establishmentId: string;
    categorie: CategorieStockage;
    fichier: FichierAEnvoyer;
    /** Quota déjà connu : évite un aller-retour. */
    statut?: StatutStockage | null;
  },
): Promise<ResultatUpload> {
  const { establishmentId, categorie, fichier } = params;

  if (!CATEGORIES_UPLOAD.includes(categorie)) {
    return { ok: false, code: "CATEGORIE_INVALIDE", message: `Catégorie de stockage inconnue : ${categorie}` };
  }
  if (!Number.isFinite(fichier.taille) || fichier.taille < 0) {
    return { ok: false, code: "TAILLE_INVALIDE", message: "La taille du fichier est invalide." };
  }

  // 1. Quota : refus AVANT tout dépôt.
  let statut = params.statut ?? null;
  if (statut === undefined || statut === null) {
    const lu = await transport.statut(establishmentId);
    if (lu.error) {
      return {
        ok: false,
        code: "STATUT_INDISPONIBLE",
        message: `Le quota de stockage n'a pas pu être lu : ${lu.error}`,
      };
    }
    statut = lu.data ?? null;
  }

  const controle = verifierQuota(statut, fichier.taille);
  if (!controle.ok) {
    return { ok: false, code: controle.refus.code, message: controle.refus.message };
  }

  // 2. Dépôt de l'objet (chemin nouveau : rien n'est écrasé ni déplacé).
  let chemin: string;
  try {
    chemin = cheminObjet(establishmentId, categorie, fichier.nom);
  } catch (e) {
    return { ok: false, code: "CATEGORIE_INVALIDE", message: String((e as Error)?.message ?? e) };
  }

  const depot = await transport.upload(BUCKET_ETABLISSEMENTS, chemin, fichier);
  if (!depot.ok) {
    return {
      ok: false,
      code: "UPLOAD_REFUSE",
      message: `Le dépôt du fichier a échoué : ${depot.error ?? "raison inconnue"}`,
    };
  }

  // 3. Enregistrement dans le registre des quotas.
  const enregistrement = await transport.register({
    establishmentId,
    categorie,
    bucket: BUCKET_ETABLISSEMENTS,
    chemin,
    taille: fichier.taille,
  });
  if (!enregistrement.ok || !enregistrement.id) {
    // Le fichier EST déposé. On ne le supprime PAS : on le signale.
    return {
      ok: false,
      code: "REGISTRE_REFUSE",
      message: `Le fichier a été déposé (${chemin}) mais n'a pas pu être enregistré dans le registre : ${enregistrement.error ?? "raison inconnue"}. Le fichier n'a PAS été supprimé ; il reste à enregistrer.`,
      chemin,
      bucket: BUCKET_ETABLISSEMENTS,
    };
  }

  return {
    ok: true,
    id: enregistrement.id,
    bucket: BUCKET_ETABLISSEMENTS,
    chemin,
    categorie,
    taille: fichier.taille,
    alerte: controle.alerte,
    projetPercent: controle.projetPercent,
  };
}

/**
 * Retrait LOGIQUE d'un fichier : la ligne du registre passe en
 * `deleted_at`. Le fichier physique n'est JAMAIS supprimé (aucune policy
 * DELETE côté Storage).
 */
export async function retirerFichierStockage(
  transport: TransportStockage,
  bucket: string,
  chemin: string,
): Promise<{ ok: boolean; message: string }> {
  const r = await transport.retire(bucket, chemin);
  if (!r.ok) {
    return { ok: false, message: `Le retrait a échoué : ${r.error ?? "raison inconnue"}` };
  }
  return { ok: true, message: "Fichier retiré du registre. Le document physique est conservé." };
}

/* ------------------------------------------------------------------ *
 * 5. Transport Supabase
 * ------------------------------------------------------------------ */

type ClientSupabaseMinimal = {
  storage: {
    from(bucket: string): {
      upload(chemin: string, corps: Blob | ArrayBuffer | Uint8Array, options?: { upsert?: boolean }): Promise<{ error: { message: string } | null }>;
    };
  };
  rpc(nom: string, args: Record<string, unknown>): Promise<{ data: unknown; error: { message: string } | null }>;
};

/** Adapte un client Supabase au `TransportStockage`. */
export function creerTransportSupabase(client: ClientSupabaseMinimal): TransportStockage {
  return {
    async upload(bucket, chemin, fichier) {
      const { error } = await client.storage.from(bucket).upload(chemin, fichier.corps, { upsert: false });
      return { ok: !error, error: error?.message };
    },
    async statut(establishmentId) {
      const { data, error } = await client.rpc("establishment_storage_status", {
        p_establishment_id: establishmentId,
      });
      if (error) return { ok: false, error: error.message };
      return { ok: true, data: (data ?? null) as StatutStockage | null };
    },
    async register(args) {
      const { data, error } = await client.rpc("register_establishment_storage_file", {
        p_establishment_id: args.establishmentId,
        p_category: args.categorie,
        p_bucket_id: args.bucket,
        p_object_path: args.chemin,
        p_size_bytes: args.taille,
      });
      if (error) return { ok: false, error: error.message };
      return { ok: true, id: typeof data === "string" ? data : String(data ?? "") };
    },
    async retire(bucket, chemin) {
      const { data, error } = await client.rpc("retire_establishment_storage_file", {
        p_bucket_id: bucket,
        p_object_path: chemin,
      });
      if (error) return { ok: false, error: error.message };
      return { ok: true, id: data === false ? "false" : "true" };
    },
  };
}

/** Octets → Go (arrondi d'affichage, jamais de valeur inventée). */
export function octetsVersGo(octets: number | null | undefined): number | null {
  if (octets == null || !Number.isFinite(octets) || octets < 0) return null;
  return Number((octets / OCTETS_PAR_GO).toFixed(2));
}
