-- =====================================================================
-- ROLLBACK — 20261225140000 : rétablit l'accès direct anon/authenticated
-- au bucket `etablissements` (supprime la policy RESTRICTIVE).
--
-- À n'exécuter qu'en cas de régression avérée sur les autres buckets ou
-- sur l'Edge Function. Effet de bord : le contournement de l'Edge Function
-- (upload direct) redevient possible — ne pas rollback en Production sans
-- analyse de sécurité.
--
-- Idempotent. Aucune donnée touchée.
-- =====================================================================

BEGIN;

DROP POLICY IF EXISTS ad_storage_block_direct_insert ON storage.objects;

COMMIT;

-- Vérification : la policy restrictive a bien disparu
do $$
begin
  if exists (
    select 1 from pg_policies
     where schemaname = 'storage' and tablename = 'objects'
       and policyname = 'ad_storage_block_direct_insert'
  ) then
    raise exception 'ROLLBACK ÉCHEC : ad_storage_block_direct_insert existe encore.';
  end if;
  raise notice 'ROLLBACK 20261225140000 OK : policy restrictive supprimée.';
end $$;