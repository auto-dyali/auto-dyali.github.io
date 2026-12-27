-- =====================================================================
-- AUTO DYALI — 20261225150000 : INTERDICTION UPDATE/DELETE directs dans le
-- bucket `etablissements` (P0 sécurité — prolongement de 20261225140000)
--
-- CONTEXTE / Contournement confirmé par audit :
--   Des policies PERMISSIVES permettaient à un utilisateur `authenticated`
--   de MODIFIER (UPDATE) ou SUPPRIMER PHYSIQUEMENT (DELETE) un objet du
--   bucket `etablissements` dans son propre dossier :
--     • UPDATE : `etablissements_update_own` (bucket_id='etablissements' AND
--       folder=own) ET `storage_objects_update` (name ~~ establishment_id/%,
--       tous buckets) ;
--     • DELETE : `storage_objects_delete` (name ~~ establishment_id/%, tous
--       buckets) — ce qui viole le design « soft delete » (aucune suppression
--       physique par l'utilisateur).
--   La migration 20261225140000 ne bloquait que l'INSERT. Celle-ci ferme
--   UPDATE et DELETE (le SELECT/lecture reste inchangé — préservé).
--
-- CORRECTION (policies RESTRICTIVE — PostgreSQL 15+, ici PG 17) :
--   Une policy RESTRICTIVE est CONCATÉNÉE (ET) aux PERMISSIVES. Sa condition
--   (`bucket_id <> 'etablissements'`) est FAUSSE pour ce bucket ⇒ toute
--   opération UPDATE/DELETE anon/authenticated sur `etablissements` est
--   REFUSÉE (0 ligne ciblée / violation RLS). Les AUTRES buckets ne sont pas
--   affectés (condition vraie). Le `service_role` (Edge Functions upload-
--   storage, delete-storage métadonnées, purge-storage-orphans) n'est pas
--   visé par `TO anon, authenticated` et dispose de BYPASSRLS ⇒ les circuits
--   serveur autorisés continuent de fonctionner.
--
--   UPDATE : USING (ligne ciblée ≠ etablissements) + WITH CHECK (nouvelle
--   ligne ≠ etablissements) ⇒ empêche aussi de DÉPLACER un objet VERS le
--   bucket protégé. DELETE : USING (≠ etablissements) ⇒ empêche de déplacer
--   DEPUIS / supprimer un objet du bucket protégé.
--
--   Le SELECT (lecture) n'est PAS modifié : les lectures autorisées
--   (dossier propio, Super Admin) sont préservées.
--
-- Idempotent : DROP POLICY IF EXISTS + CREATE POLICY. Aucune donnée modifiée.
-- Dépendances : 0049 (bucket), 20261225140000 (blocage INSERT).
-- =====================================================================

BEGIN;

-- --- UPDATE : interdit à anon/authenticated de modifier un objet etablissements ---
DROP POLICY IF EXISTS ad_storage_block_direct_update ON storage.objects;
CREATE POLICY ad_storage_block_direct_update
ON storage.objects
AS RESTRICTIVE
FOR UPDATE
TO anon, authenticated
USING (bucket_id <> 'etablissements')
WITH CHECK (bucket_id <> 'etablissements');

-- --- DELETE : interdit à anon/authenticated de supprimer physiquement un objet etablissements ---
DROP POLICY IF EXISTS ad_storage_block_direct_delete ON storage.objects;
CREATE POLICY ad_storage_block_direct_delete
ON storage.objects
AS RESTRICTIVE
FOR DELETE
TO anon, authenticated
USING (bucket_id <> 'etablissements');

COMMIT;

-- ---------------------------------------------------------------------
-- Vérification interne (post-check)
-- ---------------------------------------------------------------------
do $$
declare
  v_upd boolean;
  v_del boolean;
  v_perm_exists boolean;
begin
  -- 1. Les deux policies restrictives UPDATE + DELETE existent
  -- pg_policies.permissive est de type text ('PERMISSIVE' / 'RESTRICTIVE')
  select exists (
    select 1 from pg_policies
     where schemaname='storage' and tablename='objects'
       and policyname='ad_storage_block_direct_update'
       and permissive='RESTRICTIVE' and cmd='UPDATE'
  ) into v_upd;
  select exists (
    select 1 from pg_policies
     where schemaname='storage' and tablename='objects'
       and policyname='ad_storage_block_direct_delete'
       and permissive='RESTRICTIVE' and cmd='DELETE'
  ) into v_del;

  if not (v_upd and v_del) then
    raise exception 'POSTCHECK 20261225150000 ÉCHEC : policies restrictives UPDATE/DELETE manquantes (upd=%, del=%).', v_upd, v_del;
  end if;

  -- 2. Les policies PERMISSIVES existantes ne sont pas supprimées
  --    (etablissements_update_own + storage_objects_delete doivent subsister ;
  --     ce sont les restrictives qui neutralisent leur effet sur etablissements)
  select count(*) >= 2 from pg_policies
   where schemaname='storage' and tablename='objects'
     and policyname in ('etablissements_update_own','storage_objects_delete','etablissements_select_own')
  into v_perm_exists;
  if not v_perm_exists then
    raise exception 'POSTCHECK 20261225150000 ÉCHEC : une policy permissive existante a disparu.';
  end if;

  raise notice '20261225150000 OK : UPDATE/DELETE directs anon/authenticated bloqués pour etablissements ; autres buckets + service_role + SELECT préservés.';
end $$;

-- FIN 20261225150000