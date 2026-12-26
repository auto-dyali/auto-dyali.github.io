-- =====================================================================
-- AUDIT DES ORPHELINS (lecture seule) — bucket etablissements
-- Exécution :
--   • En tant que service_role / Super Admin (audit COMPLET) :
--       supabase db query --remote --read-only -f <ce fichier>
--   • En tant qu'un Manager (audit LIMITÉ à SON établissement par la RLS) :
--       voir scripts/storage-security/README.md § Audit.
-- Paramètre : rétention en minutes (exclut les uploads récents en cours).
-- Attendu : rapport des orphelins (physiques + métadonnées). NE SUPPRIME RIEN.
-- =====================================================================

-- Audit complet (rétention 60 min par défaut — exclut les uploads < 60 min)
SELECT orphan_type, object_path, establishment_id, size_bytes, created_at, recommendation
FROM public.storage_orphans_audit(60)
ORDER BY orphan_type, created_at DESC;

-- Variante : audit exhaustif (rétention 0 — montre aussi les très récents)
-- SELECT * FROM public.storage_orphans_audit(0) ORDER BY orphan_type;

-- =====================================================================
-- Interprétation :
--  • orphan_type = 'physique'   → objet dans storage.objects SANS métadonnée
--      active, et créé depuis > rétention. Recommandation : SUPPRIMER via
--      l'API Storage (Edge Function purge-storage-orphans, dry_run d'abord).
--  • orphan_type = 'metadonnee' → métadonnée active SANS objet Storage.
--      Recommandation : MARQUER deleted_at (soft delete réversible) via la
--      purge, ou vérifier si l'objet a été supprimé manuellement.
--
-- La purge EFFECTIVE est réalisée par l'Edge Function `purge-storage-orphans`
-- (secret dédié, dry_run obligatoire). Cet audit ne supprime rien.
-- =====================================================================