import { supabase } from "@/lib/supabase-browser";

export const CHEQUE_DOCS_BUCKET = "cheque-docs";
export const CHEQUE_PHOTO_MAX_BYTES = 8 * 1024 * 1024;
export const CHEQUE_PHOTO_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"]);

export type PhotoChequeUpload = {
  storagePath: string;
  signedUrl: string;
  bucket: string;
};

export function assertChequePhotoFile(file: File): void {
  if (!CHEQUE_PHOTO_TYPES.has(file.type)) {
    throw new Error("Format photo non supporté. Utilisez JPG, PNG ou WEBP.");
  }
  if (file.size <= 0 || file.size > CHEQUE_PHOTO_MAX_BYTES) {
    throw new Error("Photo trop volumineuse (max 8 Mo).");
  }
}

export async function uploadChequePhoto(file: File, establishmentId: string): Promise<PhotoChequeUpload> {
  if (!supabase) throw new Error("Supabase non configuré.");
  assertChequePhotoFile(file);
  const ext = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
  const path = `${establishmentId}/cheques/${new Date().getFullYear()}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from(CHEQUE_DOCS_BUCKET).upload(path, file, {
    upsert: false,
    contentType: file.type || "image/jpeg",
    cacheControl: "3600",
  });
  if (error) {
    throw new Error(
      `Upload photo refusé (${error.message}). Vérifiez le bucket privé "${CHEQUE_DOCS_BUCKET}" et les policies.`,
    );
  }
  const { data, error: signErr } = await supabase.storage
    .from(CHEQUE_DOCS_BUCKET)
    .createSignedUrl(path, 60 * 30);
  if (signErr || !data?.signedUrl) {
    throw new Error("Photo uploadée mais URL signée indisponible. Vérifiez les policies de lecture.");
  }
  return { storagePath: path, signedUrl: data.signedUrl, bucket: CHEQUE_DOCS_BUCKET };
}

export async function signedUrlForChequePhoto(storagePath: string, bucket = CHEQUE_DOCS_BUCKET): Promise<string | null> {
  if (!supabase || !storagePath) return null;
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(storagePath, 60 * 30);
  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}
