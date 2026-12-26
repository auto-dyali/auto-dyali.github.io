-- =====================================================================
-- CONTRÔLE DES POLICIES Storage (bucket etablissements) — lecture seule
-- Exécution : supabase db query --remote --read-only -f <ce fichier>
-- But : vérifier l'état AVANT/APRÈS des policies du bucket etablissements
--       et confirmar que la policy restrictive anti-contournement est active.
-- =====================================================================

-- 1. Policies du bucket etablissements (permissives) + la restrictive
SELECT
  policyname,
  cmd,
  CASE WHEN permissive THEN 'PERMISSIVE' ELSE 'RESTRICTIVE' END AS type,
  roles::text AS roles
FROM pg_policies
WHERE schemaname = 'storage' AND tablename = 'objects'
  AND (policyname LIKE 'etablissements%' OR policyname = 'ad_storage_block_direct_insert')
ORDER BY cmd, policyname;

-- 2. ATTENDU :
--  ad_storage_block_direct_insert | INSERT | RESTRICTIVE | {anon,authenticated}
--  etablissements_insert_own      | INSERT | PERMISSIVE | {authenticated}
--  etablissements_select_own      | SELECT | PERMISSIVE | {authenticated}
--  etablissements_update_own      | UPDATE | PERMISSIVE | {authenticated}
--  (aucune policy DELETE etablissements_* — suppression physique réservée
--   à l'API Storage / purge service_role)

-- 3. La policy restrictive bloque-t-elle bien l'INSERT direct ?
--    (résultat attendu : 1 ligne = la policy existe, RESTRICTIVE, INSERT)
SELECT count(*) AS block_policy_ok
FROM pg_policies
WHERE schemaname = 'storage' AND tablename = 'objects'
  AND policyname = 'ad_storage_block_direct_insert'
  AND permissive = false AND cmd = 'INSERT';

-- 4. Les autres buckets ne sont PAS ciblés par la policy restrictive
--    (sa condition WITH CHECK porte uniquement sur bucket_id <> 'etablissements')
SELECT pg_get_expr(with_check, 0) AS block_with_check
FROM pg_policies
WHERE schemaname = 'storage' AND tablename = 'objects'
  AND policyname = 'ad_storage_block_direct_insert';
-- Attendu : (bucket_id <> 'etablissements'::text)