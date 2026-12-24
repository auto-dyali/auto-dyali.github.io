/**
 * AUTO DYALI — Edge Function `delete-storage`
 *
 * Suppression sécurisée de fichiers du bucket `etablissements` :
 *   1. Vérification de l'authentification ;
 *   2. Vérification de l'appartenance à l'établissement ;
 *   3. Vérification que le fichier appartient à l'établissement ;
 *   4. Soft delete via RPC `retire_establishment_storage_file`.
 *
 * Sécurité :
 *   - L'identité et l'établissement sont déterminés côté serveur ;
 *   - Un fichier d'un autre établissement ne peut pas être supprimé ;
 *   - Le soft delete est utilisé (pas de suppression physique).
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

    const supabase = createClient(supabaseUrl, supabaseServiceKey, {
      global: { headers: { Authorization: authHeader } },
    });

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

    // 2. Récupérer les données du formulaire
    const formData = await req.formData();
    const fileId = formData.get("file_id") as string | null;

    if (!fileId) {
      return fail(400, "FICHIER_REQUIS", "ID du fichier obligatoire.");
    }

    // 3. Vérifier que le fichier appartient à l'établissement
    const { data: fileData, error: fileError } = await supabase
      .from("establishment_storage_files")
      .select("establishment_id, bucket_id, object_path, deleted_at")
      .eq("id", fileId)
      .single();

    if (fileError || !fileData) {
      return fail(404, "FICHIER_INTROUVABLE", "Fichier introuvable.");
    }

    if (fileData.establishment_id !== establishmentId) {
      return fail(403, "ACCES_REFUSE", "Ce fichier n'appartient pas à votre établissement.");
    }

    if (fileData.deleted_at) {
      return fail(400, "DEJA_SUPPRIME", "Ce fichier a déjà été retiré.");
    }

    // 4. Soft delete via RPC
    const { data: retireData, error: retireError } = await supabase.rpc("retire_establishment_storage_file", {
      p_bucket_id: fileData.bucket_id,
      p_object_path: fileData.object_path,
    });

    if (retireError) {
      return fail(500, "SUPPRESSION_ERREUR", `Erreur lors du retrait : ${retireError.message}`);
    }

    if (!retireData) {
      return fail(404, "FICHIER_DEJA_RETIRE", "Le fichier a déjà été retiré.");
    }

    return json(200, {
      ok: true,
      message: "Fichier retiré avec succès.",
      file_id: fileId,
    });

  } catch (err) {
    console.error("Erreur delete-storage:", err);
    return fail(500, "ERREUR_INCONNUE", err instanceof Error ? err.message : "Erreur inconnue.");
  }
});