import { supabase } from "@/lib/supabase-browser";

/**
 * Stockage PRIVÉ des photos de chèques (bucket `cheque-docs`).
 *
 * Règles :
 *  - aucun accès public : le bucket est privé et les lectures passent par
 *    une URL signée temporaire (30 min) ;
 *  - contrôle MIME + taille avant tout envoi (8 Mo max) ;
 *  - chemin isolé par établissement : `{establishment_id}/cheques/{uuid}.{ext}` ;
 *  - la base ne conserve JAMAIS de data URL : seuls `photo_storage_bucket`,
 *    `photo_storage_path` et `photo_captured_at` sont persistés ;
 *  - suppression possible uniquement dans son propre dossier (policy Storage
 *    0054) pour le retrait/remplacement et le nettoyage des orphelins.
 */

export const CHEQUE_DOCS_BUCKET = "cheque-docs";
export const CHEQUE_PHOTO_MAX_BYTES = 8 * 1024 * 1024;
export const CHEQUE_PHOTO_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
]);

const EXT_PAR_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "image/heif": "heif",
};

export type PhotoChequeUpload = {
  bucket: string;
  storagePath: string;
  signedUrl: string;
  capturedAt: string;
};

/** Métadonnées persistables en base (jamais de data URL). */
export type ChequePhotoFields = {
  photoStorageBucket: string | null;
  photoStoragePath: string | null;
  photoCapturedAt: string | null;
};

export function assertChequePhotoFile(file: File): void {
  if (!CHEQUE_PHOTO_TYPES.has(file.type)) {
    throw new Error("Format photo non supporté. Utilisez JPG, PNG, WEBP ou HEIC.");
  }
  if (file.size <= 0 || file.size > CHEQUE_PHOTO_MAX_BYTES) {
    throw new Error("Photo trop volumineuse (max 8 Mo).");
  }
}

export function estDataUrl(value: string | null | undefined): boolean {
  return /^data:/i.test((value ?? "").trim());
}

/** Nettoie une chaîne de chemin pour empêcher toute traversée de dossier. */
function cheminSure(establishmentId: string, ext: string): string {
  const etab = (establishmentId ?? "").trim();
  if (!etab || !/^[a-zA-Z0-9_-]+$/.test(etab)) {
    throw new Error("Établissement invalide pour le stockage de la photo.");
  }
  const uuid = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  return `${etab}/cheques/${uuid}.${ext}`;
}

export async function uploadChequePhoto(file: File, establishmentId: string): Promise<PhotoChequeUpload> {
  if (!supabase) throw new Error("Supabase non configuré.");
  assertChequePhotoFile(file);
  const ext = EXT_PAR_MIME[file.type] ?? "jpg";
  const path = cheminSure(establishmentId, ext);
  const { error } = await supabase.storage.from(CHEQUE_DOCS_BUCKET).upload(path, file, {
    upsert: false,
    contentType: file.type,
    cacheControl: "3600",
  });
  if (error) {
    throw new Error(
      `Upload photo refusé (${error.message}). Vérifiez le bucket privé "${CHEQUE_DOCS_BUCKET}" et la migration 0054.`,
    );
  }
  const { data, error: signErr } = await supabase.storage
    .from(CHEQUE_DOCS_BUCKET)
    .createSignedUrl(path, 60 * 30);
  if (signErr || !data?.signedUrl) {
    // Ne jamais laisser un objet orphelin si l'URL signée échoue.
    await deleteChequePhoto(path, CHEQUE_DOCS_BUCKET);
    throw new Error("Photo uploadée mais URL signée indisponible. Vérifiez les policies de lecture (0054).");
  }
  return {
    bucket: CHEQUE_DOCS_BUCKET,
    storagePath: path,
    signedUrl: data.signedUrl,
    capturedAt: new Date().toISOString(),
  };
}

export async function signedUrlForChequePhoto(
  storagePath: string | null | undefined,
  bucket = CHEQUE_DOCS_BUCKET,
): Promise<string | null> {
  if (!supabase || !storagePath) return null;
  const { data, error } = await supabase.storage.from(bucket || CHEQUE_DOCS_BUCKET).createSignedUrl(storagePath, 60 * 30);
  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}

/** Supprime un objet du bucket privé (retrait/remplacement/nettoyage orphelin). */
export async function deleteChequePhoto(
  storagePath: string | null | undefined,
  bucket = CHEQUE_DOCS_BUCKET,
): Promise<boolean> {
  if (!supabase || !storagePath) return false;
  try {
    const { error } = await supabase.storage.from(bucket || CHEQUE_DOCS_BUCKET).remove([storagePath]);
    return !error;
  } catch {
    return false;
  }
}

/**
 * URL d'affichage d'une photo de chèque.
 *  - chemin privé → URL signée temporaire ;
 *  - legacy `image_url` http(s) tolérée en lecture seule ;
 *  - toute data URL est refusée (plus de persistance data URL).
 */
export async function urlAffichagePhotoCheque(args: {
  storagePath?: string | null;
  bucket?: string | null;
  legacyImageUrl?: string | null;
}): Promise<string | null> {
  if (args.storagePath) {
    const signed = await signedUrlForChequePhoto(args.storagePath, args.bucket || CHEQUE_DOCS_BUCKET);
    if (signed) return signed;
  }
  const legacy = (args.legacyImageUrl ?? "").trim();
  if (legacy && !estDataUrl(legacy) && /^https?:\/\//i.test(legacy)) return legacy;
  return null;
}

export function champsPhotoDepuisUpload(upload: PhotoChequeUpload | null | undefined): {
  photo_storage_bucket: string | null;
  photo_storage_path: string | null;
  photo_captured_at: string | null;
} {
  if (!upload) return { photo_storage_bucket: null, photo_storage_path: null, photo_captured_at: null };
  return {
    photo_storage_bucket: upload.bucket,
    photo_storage_path: upload.storagePath,
    photo_captured_at: upload.capturedAt,
  };
}
