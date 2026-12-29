/**
 * AUTO DYALI — Edge Function `purge-storage-orphans`
 *
 * Purge SÉCURISÉE des fichiers orphelins du bucket `etablissements` (P1).
 *
 * Circuit :
 *   1. Authentification du job par un SECRET DÉDIÉ (`STORAGE_PURGE_SECRET`,
 *      en-tête `x-purge-secret`) — jamais la clé service_role, jamais exposée
 *      au frontend.
 *   2. Mode `dry_run` OBLIGATOIRE par défaut : sans `dry_run: false` explicite,
 *      aucun fichier n'est supprimé (seul le rapport des candidats est produit).
 *   3. Audit via la fonction LECTURE SEULE `storage_orphans_audit(rétention)`
 *      (client service_role → BYPASSRLS → audit complet).
 *   4. Orphelins PHYSIQUES (objet Storage sans métadonnée, hors rétention) :
 *      suppression via l'API Storage (`storage.remove`) — le trigger
 *      `protect_delete` interdit le DELETE SQL direct sur storage.objects.
 *   5. Orphelins de MÉTADONNÉES (métadonnée active sans objet) : marquage
 *      `deleted_at` (soft delete, RÉVERSIBLE) sur establishment_storage_files.
 *   6. Journalisation (console) de chaque fichier traité.
 *   7. Idempotence : une seconde exécution ne trouve plus d'orphelins → no-op.
 *
 * Sécurité :
 *   - Aucun fichier RÉFÉRENCÉ (métadonnée active + objet présent) n'est supprimé
 *     (l'audit ne retourne que des orphelins).
 *   - Seuil de rétention configurable (exclusion des uploads récents en cours).
 *   - Vérification bucket + établissement dans le rapport.
 *   - La suppression réelle n'est activée qu'après validation du dry_run.
 *
 * Secrets requis (environnement Edge Function, jamais exposés au frontend) :
 *   - SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (standard)
 *   - STORAGE_PURGE_SECRET (secret dédié du job de purge)
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, x-purge-secret, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function fail(status: number, code: string, error: string): Response {
  return json(status, { ok: false, code, error });
}

type Orphan = {
  orphan_type: "physique" | "metadonnee";
  object_path: string;
  establishment_id: string | null;
  size_bytes: number;
  created_at: string;
  recommendation: string;
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    // 1. Authentification du job par secret dédié (jamais service_role/frontend)
    const purgeSecret = Deno.env.get("STORAGE_PURGE_SECRET");
    if (!purgeSecret) {
      return fail(500, "CONFIG_MANQUANTE", "STORAGE_PURGE_SECRET non configuré côté serveur.");
    }
    const provided = req.headers.get("x-purge-secret");
    if (!provided || provided !== purgeSecret) {
      return fail(401, "SECRET_INVALIDE", "Secret de purge manquant ou invalide (en-tête x-purge-secret).");
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !supabaseServiceKey) {
      return fail(500, "CONFIG_MANQUANTE", "SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY manquants.");
    }

    // 2. Paramètres — dry_run OBLIGATOIRE par défaut (sécurité)
    const body = await req.json().catch(() => ({})) as {
      dry_run?: boolean;
      retention_minutes?: number;
    };
    const dryRun = body.dry_run !== false; // true sauf `dry_run: false` explicite
    const retentionMinutes = Number.isFinite(body.retention_minutes) && (body.retention_minutes as number) >= 0
      ? (body.retention_minutes as number)
      : 60;

    // Client admin (service_role, BYPASSRLS) pour audit complet + suppressions.
    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey);

    // 3. Audit lecture seule (fonction storage_orphans_audit)
    const { data: orphansRaw, error: auditError } = await supabaseAdmin.rpc("storage_orphans_audit", {
      p_retention_minutes: retentionMinutes,
    });
    if (auditError) {
      return fail(500, "AUDIT_ERREUR", `Échec de l'audit : ${auditError.message}`);
    }

    const orphans = (orphansRaw ?? []) as Orphan[];
    const physical = orphans.filter((o) => o.orphan_type === "physique");
    const metadata = orphans.filter((o) => o.orphan_type === "metadonnee");

    const report: {
      ok: boolean;
      dry_run: boolean;
      retention_minutes: number;
      bucket: string;
      counts: { physique: number; metadonnee: number };
      candidats: Array<{ type: string; path: string; establishment_id: string | null; size_bytes: number; created_at: string }>;
      supprimés_physique: string[];
      marqués_métadonnée: string[];
      erreurs: Array<{ étape: string; message: string }>;
      horodatage: string;
    } = {
      ok: true,
      dry_run: dryRun,
      retention_minutes: retentionMinutes,
      bucket: "etablissements",
      counts: { physique: physical.length, metadonnee: metadata.length },
      candidats: orphans.map((o) => ({
        type: o.orphan_type,
        path: o.object_path,
        establishment_id: o.establishment_id,
        size_bytes: o.size_bytes,
        created_at: o.created_at,
      })),
      supprimés_physique: [],
      marqués_métadonnée: [],
      erreurs: [],
      horodatage: new Date().toISOString(),
    };

    // 4-5. Suppression réelle uniquement si dry_run === false
    if (!dryRun) {
      // 4. Orphelins physiques → API Storage (le DELETE SQL direct est bloqué
      //    par le trigger protect_delete ; l'API Storage est le circuit autorisé).
      if (physical.length > 0) {
        const paths = physical.map((o) => o.object_path);
        const { error: removeError } = await supabaseAdmin.storage
          .from("etablissements")
          .remove(paths);
        if (removeError) {
          report.erreurs.push({ étape: "storage.remove", message: removeError.message });
        } else {
          report.supprimés_physique = paths;
        }
      }
      // 5. Orphelins de métadonnées → soft delete (deleted_at) RÉVERSIBLE.
      //    establishment_storage_files est une table applicative (pas de trigger
      //    protect_delete) : le UPDATE service_role est autorisé.
      if (metadata.length > 0) {
        const paths = metadata.map((o) => o.object_path);
        const { error: updateError } = await supabaseAdmin
          .from("establishment_storage_files")
          .update({ deleted_at: new Date().toISOString() })
          .in("object_path", paths)
          .is("deleted_at", null);
        if (updateError) {
          report.erreurs.push({ étape: "mark_metadata", message: updateError.message });
        } else {
          report.marqués_métadonnée = paths;
        }
      }
    }

    // 6. Journalisation serveur (fichiers concernés)
    console.log(JSON.stringify({
      event: "purge-storage-orphans",
      dry_run: dryRun,
      retention_minutes: retentionMinutes,
      counts: report.counts,
      supprimés_physique: report.supprimés_physique.length,
      marqués_métadonnée: report.marqués_métadonnée.length,
      erreurs: report.erreurs.length,
      horodatage: report.horodatage,
    }));

    return json(200, report);
  } catch (err) {
    console.error("Erreur purge-storage-orphans:", err);
    return fail(500, "ERREUR_INCONNUE", err instanceof Error ? err.message : "Erreur inconnue.");
  }
});