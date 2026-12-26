/**
 * AUTO DYALI — Edge Function `upload-storage`
 *
 * Upload sécurisé de fichiers vers le bucket `etablissements` :
 *   1. Vérification de l'authentification ;
 *   2. Vérification de l'appartenance à l'établissement ;
 *   3. Vérification du quota AVANT upload ;
 *   4. Upload vers Supabase Storage ;
 *   5. Enregistrement dans `establishment_storage_files`.
 *
 * Sécurité :
 *   - L'identité et l'établissement sont déterminés côté serveur ;
 *   - Le quota est vérifié avant toute écriture ;
 *   - Aucun accès transversal entre établissements ;
 *   - Le chemin du fichier est contrôlé : {establishment_id}/{categorie}/{timestamp}-{nom}.
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function fail(status: number, code: string, error: string): Response {
  return json(status, { ok: false, code, error });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return fail(401, "AUTH_REQUISE", "Authentification obligatoire.");
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !supabaseServiceKey) {
      return fail(500, "CONFIG_ERREUR", "Configuration Supabase manquante.");
    }

    // Client « utilisateur » (JWT) : authentification + RPC (auth.uid() requis
    // pour get_my_profile, establishment_storage_status et register_...).
    const supabase = createClient(supabaseUrl, supabaseServiceKey, {
      global: { headers: { Authorization: authHeader } },
    });

    // Client « admin » (service_role, SANS JWT utilisateur) : écritures Storage
    // uniquement. Le service_role a BYPASSRLS → il contourne la policy
    // restrictive `ad_storage_block_direct_insert` qui interdit aux rôles
    // anon/authenticated d'écrire directement dans le bucket `etablissements`.
    // C'est LE seul circuit autorisé pour écrire dans ce bucket (circuit
    // canonique : Frontend → cette Edge Function → Storage via service_role).
    // La clé service_role n'est JAMAIS exposée au frontend (elle reste côté
    // serveur dans l'environnement de l'Edge Function).
    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey);

    // 1. Vérifier l'authentification et récupérer le profil
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      return fail(401, "AUTH_INVALIDE", "Utilisateur non authentifié.");
    }

    const { data: profileData, error: profileError } = await supabase.rpc("get_my_profile");
    if (profileError || !profileData || profileData.length === 0) {
      return fail(403, "PROFIL_INTROUVABLE", "Profil utilisateur introuvable.");
    }

    const profile = profileData[0];
    const establishmentId = profile.establishment_id;
    if (!establishmentId) {
      return fail(403, "ETABLISSEMENT_INTROUVABLE", "Aucun établissement associé.");
    }

    // 2. Récupérer et valider les données du formulaire
    const formData = await req.formData();
    const file = formData.get("file") as File | null;
    const category = formData.get("category") as string | null;

    if (!file) {
      return fail(400, "FICHIER_REQUIS", "Aucun fichier fourni.");
    }

    if (!category) {
      return fail(400, "CATEGORIE_REQUISE", "Catégorie obligatoire.");
    }

    const validCategories = ["photos_vehicules", "documents_clients", "devis", "factures", "fournisseurs", "cheques", "autres"];
    if (!validCategories.includes(category)) {
      return fail(400, "CATEGORIE_INVALIDE", `Catégorie invalide. Valeurs autorisées : ${validCategories.join(", ")}.`);
    }

    // 3. Quota IMPOSÉ CÔTÉ SERVEUR — contrôle EXACT avant toute écriture Storage :
    //    used_bytes + taille du fichier > quota du plan → refus (aucun fichier orphelin).
    const { data: quotaData, error: quotaError } = await supabase.rpc("establishment_storage_status", {
      p_establishment_id: establishmentId,
    });

    if (quotaError) {
      return fail(500, "QUOTA_ERREUR", "Impossible de vérifier le quota.");
    }

    const quota = quotaData as { quota_mb: number | null; used_bytes: number; percent: number | null };

    if (quota.quota_mb !== null) {
      const quotaBytes = quota.quota_mb * 1048576;
      const usedBytes = quota.used_bytes ?? 0;
      if (usedBytes + file.size > quotaBytes) {
        const libre = Math.max(quotaBytes - usedBytes, 0);
        return fail(403, "QUOTA_DEPASSE", `Quota de stockage insuffisant. Espace libre : ${libre} octets, fichier demandé : ${file.size} octets. Supprimez des fichiers avant d'uploader.`);
      }
    }

    // 4. Construire le chemin : {establishment_id}/{categorie}/{timestamp}-{nom_assaini}
    const timestamp = Date.now();
    const sanitized_name = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const object_path = `${establishmentId}/${category}/${timestamp}-${sanitized_name}`;

    // 5. Upload vers Supabase Storage — via le client ADMIN (service_role,
    //    BYPASSRLS) pour contourner la policy restrictive qui bloque les
    //    écritures directes anon/authenticated dans le bucket `etablissements`.
    const fileBuffer = await file.arrayBuffer();
    const { data: uploadData, error: uploadError } = await supabaseAdmin.storage
      .from("etablissements")
      .upload(object_path, fileBuffer, {
        cacheControl: "3600",
        upsert: false,
        contentType: file.type,
      });

    if (uploadError) {
      return fail(500, "UPLOAD_ERREUR", `Erreur lors de l'upload : ${uploadError.message}`);
    }

    // 6. Enregistrer dans le registre
    const { data: registerData, error: registerError } = await supabase.rpc("register_establishment_storage_file", {
      p_establishment_id: establishmentId,
      p_category: category,
      p_bucket_id: "etablissements",
      p_object_path: object_path,
      p_size_bytes: file.size,
    });

    if (registerError) {
      // En cas d'échec d'enregistrement, nettoyer le fichier orphelin uploadé
      // (via le client admin service_role — BYPASSRLS).
      await supabaseAdmin.storage.from("etablissements").remove([object_path]);
      return fail(500, "ENREGISTREMENT_ERREUR", `Erreur lors de l'enregistrement : ${registerError.message}`);
    }

    return json(200, {
      ok: true,
      message: "Fichier uploadé avec succès.",
      file_id: registerData,
      object_path,
      size_bytes: file.size,
    });

  } catch (err) {
    console.error("Erreur upload-storage:", err);
    return fail(500, "ERREUR_INCONNUE", err instanceof Error ? err.message : "Erreur inconnue.");
  }
});