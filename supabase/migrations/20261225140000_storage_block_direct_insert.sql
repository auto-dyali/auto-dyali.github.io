-- =====================================================================
-- AUTO DYALI — 20261225140000 : INTERDICTION de l'upload direct dans le
-- bucket `etablissements` (P0 sécurité — contournement Edge Function)
--
-- CONTEXTE / PROBLÈME :
--   Le circuit canonique d'upload est :
--     Frontend → Edge Function `upload-storage` (auth + autorisation +
--     quota atomique) → écriture Storage via service_role (BYPASSRLS) →
--     enregistrement des métadonnées (RPC register_establishment_storage_file).
--   Mais des policies PERMISSIVES existaient sur `storage.objects` qui
--   permettaient à un utilisateur `authenticated` d'écrire DIRECTEMENT dans
--   le bucket `etablissements` (contournant l'Edge Function, donc le
--   contrôle quota et la validation) :
--     • `etablissements_insert_own`  (bucket_id='etablissements' AND dossier propio)
--     • `storage_objects_insert`     (name ~~ establishment_id||'/%', TOUS buckets)
--   Un client malveillant pouvait donc contourner le quota et valider des
--   fichiers hors circuit.
--
-- CORRECTION (policy RESTRICTIVE — PostgreSQL 15+, ici PG 17) :
--   Une policy RESTRICTIVE est CONCATÉNÉE (ET) aux policies PERMISSIVES.
--   `AS RESTRICTIVE FOR INSERT TO anon, authenticated
--    WITH CHECK (bucket_id <> 'etablissements')` ⇒
--     • tout INSERT anon/authenticated dans `etablissements` est REFUSÉ
--       (la condition restrictive est fausse pour ce bucket) ;
--     • les INSERT dans les AUTRES buckets ne sont PAS affectés
--       (condition vraie → la policy restrictive n'ajoute aucune
--       contrainte) ;
--     • le rôle `service_role` (Edge Function `upload-storage`, purge
--       orphelins) n'est PAS visé par `TO anon, authenticated` et de toute
--       façon dispose de BYPASSRLS → l'Edge Function continue d'écrire.
--
--   Seules les permissions INSERT sont bloquées. SELECT / UPDATE / DELETE
--   ne sont PAS modifiées par cette migration (policy dédiée FOR INSERT).
--   (Les contournements UPDATE/DELETE via `storage_objects_update/delete`
--    sont documentés comme constats P1 séparés — voir rapport.)
--
-- Idempotent : DROP POLICY IF EXISTS + CREATE POLICY. Aucune donnée touchée.
-- Dépendances : 0049 (bucket etablissements + policies existantes).
-- =====================================================================

BEGIN;

DROP POLICY IF EXISTS ad_storage_block_direct_insert ON storage.objects;

CREATE POLICY ad_storage_block_direct_insert
ON storage.objects
AS RESTRICTIVE
FOR INSERT
TO anon, authenticated
WITH CHECK (bucket_id <> 'etablissements');

COMMIT;

-- ---------------------------------------------------------------------
-- Vérification interne (post-check)
-- ---------------------------------------------------------------------
do $$
declare
  v_restr boolean;
  v_other_buckets_ok boolean;
begin
  -- 1. La policy restrictive existe et est bien RESTRICTIVE + FOR INSERT
  --    (pg_policies.permissive est de type text : 'PERMISSIVE' / 'RESTRICTIVE')
  select exists (
    select 1 from pg_policies
     where schemaname = 'storage'
       and tablename = 'objects'
       and policyname = 'ad_storage_block_direct_insert'
       and permissive = 'RESTRICTIVE'
       and cmd = 'INSERT'
  ) into v_restr;

  if not v_restr then
    raise exception 'POSTCHECK 20261225140000 ÉCHEC : policy ad_storage_block_direct_insert absente ou non restrictive.';
  end if;

  -- 2. Les policies PERMISSIVES des autres buckets ne sont pas supprimées
  --    (etablissements_insert_own/select_own/update_own + storage_objects_* doivent exister)
  select count(*) >= 4 from pg_policies
   where schemaname = 'storage' and tablename = 'objects'
     and policyname in ('etablissements_insert_own','etablissements_select_own','etablissements_update_own','storage_objects_insert')
  into v_other_buckets_ok;

  if not v_other_buckets_ok then
    raise exception 'POSTCHECK 20261225140000 ÉCHEC : une policy permissive existante a disparu.';
  end if;

  raise notice '20261225140000 OK : upload direct anon/authenticated bloqué pour le bucket etablissements ; autres buckets et service_role non affectés.';
end $$;

-- FIN 20261225140000