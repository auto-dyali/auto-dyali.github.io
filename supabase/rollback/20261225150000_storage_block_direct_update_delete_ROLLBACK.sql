-- =====================================================================
-- ROLLBACK — 20261225150000 : rétablit la capacité UPDATE/DELETE directe
-- anon/authenticated sur le bucket `etablissements` (supprime les policies
-- RESTRICTIVE ad_storage_block_direct_update et ad_storage_block_direct_delete).
--
-- À n'exécuter qu'en cas de régression avérée. Effet de bord : rouvre le
-- contournement UPDATE/DELETE (suppression physique par l'utilisateur) —
-- DÉCONSEILLÉ en Production sans analyse de sécurité.
--
-- Idempotent. Aucune donnée touchée.
-- =====================================================================

BEGIN;

DROP POLICY IF EXISTS ad_storage_block_direct_update ON storage.objects;
DROP POLICY IF EXISTS ad_storage_block_direct_delete ON storage.objects;

COMMIT;

-- Vérification : les deux policies restrictives ont disparu
do $$
begin
  if exists (
    select 1 from pg_policies
     where schemaname='storage' and tablename='objects'
       and policyname in ('ad_storage_block_direct_update','ad_storage_block_direct_delete')
  ) then
    raise exception 'ROLLBACK ÉCHEC : une policy restrictive subsiste.';
  end if;
  raise notice 'ROLLBACK 20261225150000 OK : policies restrictives UPDATE/DELETE supprimées.';
end $$;