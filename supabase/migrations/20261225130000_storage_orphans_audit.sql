-- =====================================================================
-- AUTO DYALI — 20261225130000 : Audit des fichiers ORPHELINS du Storage
-- (P1 — détection, AUCUNE suppression automatique)
--
-- Objet : fournir une fonction `public.storage_orphans_audit(p_retention_minutes)`
-- LECTURE SEULE qui identifie les deux types d'orphelins du bucket
-- `etablissements` :
--
--   1. « physique »  : objet présent dans `storage.objects` SANS métadonnée
--      correspondante dans `establishment_storage_files` (upload abouti côté
--      Storage mais enregistrement manqué, ou résidu d'échec). Les objets
--      RÉCENTS (< rétention, par défaut 60 min) sont EXCLUS : ce sont des
--      uploads potentiellement encore en cours (l'Edge Function enregistre
--      la métadonnée juste après l'upload).
--
--   2. « metadonnee » : métadonnée ACTIVE dans `establishment_storage_files`
--      (deleted_at IS NULL) SANS objet correspondant dans `storage.objects`
--      (fichier supprimé du Storage sans nettoyage de la métadonnée).
--
-- Le rapport produit : type, chemin, établissement (1er segment du chemin),
-- taille (octets), date de création, recommandation.
--
-- SÉCURITÉ : fonction STABLE LECTURE SEULE. Ne supprime RIEN. La purge
-- effective est réalisée par l'Edge Function dédiée `purge-storage-orphans`
-- (mode dry_run obligatoire, secret dédié, seuil de rétention configurable).
--
-- Idempotent : CREATE OR REPLACE FUNCTION.
-- Dépendances : 0047 (establishment_storage_files), 0049 (bucket etablissements).
-- =====================================================================

create or replace function public.storage_orphans_audit(p_retention_minutes integer default 60)
returns table (
  orphan_type text,
  object_path text,
  establishment_id text,
  size_bytes bigint,
  created_at timestamptz,
  recommendation text
)
language sql
stable
set search_path = public, pg_temp
as $$
  -- 1. ORPHELINS PHYSIQUES : objet Storage sans métadonnée active, hors rétention
  select
    'physique'::text                                    as orphan_type,
    so.name                                             as object_path,
    nullif(split_part(so.name, '/', 1), '')             as establishment_id,
    coalesce((so.metadata ->> 'size')::bigint, 0)       as size_bytes,
    so.created_at                                       as created_at,
    'SUPPRIMER via API Storage (orphelin > rétention ' || p_retention_minutes || ' min)'::text as recommendation
  from storage.objects so
  where so.bucket_id = 'etablissements'
    and so.created_at < now() - make_interval(mins => p_retention_minutes)
    and not exists (
      select 1 from public.establishment_storage_files esf
       where esf.bucket_id = so.bucket_id
         and esf.object_path = so.name
         and esf.deleted_at is null
    )

  union all

  -- 2. ORPHELINS DE MÉTADONNÉES : métadonnée active sans objet Storage
  select
    'metadonnee'::text                                  as orphan_type,
    esf.object_path                                     as object_path,
    esf.establishment_id::text                          as establishment_id,
    esf.size_bytes                                      as size_bytes,
    esf.created_at                                      as created_at,
    'MARQUER supprimé (deleted_at) — fichier absent du Storage'::text as recommendation
  from public.establishment_storage_files esf
  where esf.deleted_at is null
    and not exists (
      select 1 from storage.objects so
       where so.bucket_id = esf.bucket_id
         and so.name = esf.object_path
    );
$$;

revoke all on function public.storage_orphans_audit(integer) from public;
-- EXECUTE accordé à :
--   • authenticated — un Manager/Employé peut diagnostiquer SON établissement
--     (la fonction est SECURITY INVOKER : la RLS limite le vue à son propre
--     établissement via les policies etablissements_* / establishment_storage_files) ;
--   • service_role — l'Edge Function `purge-storage-orphans` exécute l'audit
--     complet (BYPASSRLS) avant purge.
grant execute on function public.storage_orphans_audit(integer) to authenticated, service_role;
-- La fonction est STABLE LECTURE SEULE — aucun risque d'écriture.

comment on function public.storage_orphans_audit(integer) is
  'Audit LECTURE SEULE des orphelins du bucket etablissements (physiques > rétention + métadonnées sans objet). Ne supprime rien. Purge via Edge Function purge-storage-orphans.';

-- ---------------------------------------------------------------------
-- Vérification interne
-- ---------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_proc
     where pronamespace = 'public'::regnamespace
       and proname = 'storage_orphans_audit'
  ) then
    raise exception 'ARRÊT 20261225130000 : fonction storage_orphans_audit absente.';
  end if;
  raise notice '20261225130000 OK : fonction audit orphelins (lecture seule) en place.';
end $$;

-- FIN 20261225130000