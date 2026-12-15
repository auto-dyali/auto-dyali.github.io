-- =====================================================================
-- AUTO DYALI — 0049 : Bucket Storage privé par établissement
-- STATUT : PRÉPARÉE le 12/12/2026 — NON APPLIQUÉE.
--          L'application de cette migration exige un GO EXPLICITE du
--          propriétaire : elle écrit dans le schéma `storage`, qui n'a
--          jamais été modifié par ce chantier.
--
-- Objet :
--   1. Créer le bucket privé `etablissements` (unique pour tous les
--      tenants), découpé en dossiers d'établissement.
--   2. Écrire les policies Storage qui font respecter l'isolation :
--      premier segment du chemin = identifiant de l'établissement.
--   3. NE PAS créer de policy DELETE : aucun document ne peut être
--      supprimé physiquement par l'API. Le retrait reste logique
--      (`retire_establishment_storage_file`, migration 0047).
--
-- AUCUN document existant n'est supprimé ni déplacé :
--   • relevé read-only du 12/12/2026 : `storage.buckets` = 0 ligne et
--     `storage.objects` = 0 ligne sur Staging ET sur Production ;
--   • les seules colonnes fichier de l'application
--     (`establishments.logo_url`, `products.image_url`,
--     `profiles.avatar_url`) sont toutes VIDES en Production ;
--   • le bucket est donc créé vide : il n'y a rien à migrer.
--
-- Format de chemin contrôlé par les policies (cf. `src/lib/stockage-upload.ts`) :
--   {establishment_id}/{categorie}/{horodatage}-{nom_assaini}
-- La catégorie prend sa valeur dans la liste de la migration 0047 :
--   photos_vehicules, documents_clients, devis, factures, fournisseurs,
--   cheques, autres.
--
-- Dépendances : 0047 (registre + RPC de quota), 0028 (is_saas_admin),
--               20261125101000 (current_establishment_id),
--               Storage de Supabase (schéma `storage`).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0. Pré-contrôle (lecture seule)
-- ---------------------------------------------------------------------
do $$
declare
  v_missing text[] := array[]::text[];
  v_conflit record;
begin
  if to_regclass('storage.buckets') is null then v_missing := array_append(v_missing, 'storage.buckets'); end if;
  if to_regclass('storage.objects') is null then v_missing := array_append(v_missing, 'storage.objects'); end if;
  if to_regclass('public.establishment_storage_files') is null then v_missing := array_append(v_missing, 'establishment_storage_files (0047)'); end if;
  if not exists (select 1 from pg_proc where pronamespace='public'::regnamespace and proname='is_saas_admin') then
    v_missing := array_append(v_missing, 'is_saas_admin');
  end if;
  if not exists (select 1 from pg_proc where pronamespace='public'::regnamespace and proname='current_establishment_id') then
    v_missing := array_append(v_missing, 'current_establishment_id');
  end if;
  if not exists (select 1 from pg_proc where pronamespace='public'::regnamespace and proname='register_establishment_storage_file') then
    v_missing := array_append(v_missing, 'register_establishment_storage_file (0047)');
  end if;
  if array_length(v_missing, 1) is not null then
    raise exception 'ARRÊT 0049 : dépendances manquantes : %', array_to_string(v_missing, ', ');
  end if;

  -- Un bucket du même nom mais avec une configuration incompatible
  -- (public, limite de taille) doit être signalé, pas écrasé en silence.
  select id, name, public, file_size_limit into v_conflit
    from storage.buckets where id = 'etablissements' or name = 'etablissements';
  if found then
    if v_conflit.public then
      raise exception 'ARRÊT 0049 : le bucket % existe déjà et est PUBLIC : correction manuelle requise.', v_conflit.name;
    end if;
    raise notice '0049 : le bucket % existe déjà (privé) — les policies sont réalignées, le bucket n''est pas recréé.', v_conflit.name;
  end if;

  raise notice '0049 pré-contrôle OK.';
end $$;

-- ---------------------------------------------------------------------
-- 1. Bucket privé
-- ---------------------------------------------------------------------
-- `file_size_limit` laissé à NULL : aucune limite commerciale n'est
-- inventée. Le quota réel est celui de la formule de l'établissement
-- (`plans.storage_mb`), contrôlé par l'application AVANT le dépôt.
-- `allowed_mime_types` laissé à NULL : tous les formats métier (PDF,
-- images, pièces jointes) sont acceptés.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('etablissements', 'etablissements', false, null, null)
on conflict (id) do nothing;

update storage.buckets
   set public = false,
       updated_at = now()
 where id = 'etablissements' and public is distinct from false;

-- Le bucket `etablissements` est PRIVÉ : un dossier par établissement
-- (premier segment du chemin = establishment_id). Aucun objet ne peut être
-- supprimé par l'API.

-- ---------------------------------------------------------------------
-- 2. Isolation par établissement
-- ---------------------------------------------------------------------
-- RLS déjà activé sur storage.objects en Staging/Prod ; éviter ALTER TABLE
-- (nécessite owner) quand ce n'est pas nécessaire.
do $$
begin
  if exists (
    select 1 from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'storage' and c.relname = 'objects' and c.relrowsecurity = false
  ) then
    execute 'alter table storage.objects enable row level security';
  end if;
end $$;

-- Lecture : son propre dossier, ou tout le dossier pour le Super Admin.
drop policy if exists etablissements_select_own on storage.objects;
create policy etablissements_select_own on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'etablissements'
    and (
      public.is_saas_admin()
      or (storage.foldername(name))[1] = public.current_establishment_id()::text
    )
  );

-- Dépôt : uniquement dans son propre dossier (le Super Admin reste libre).
drop policy if exists etablissements_insert_own on storage.objects;
create policy etablissements_insert_own on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'etablissements'
    and (
      public.is_saas_admin()
      or (storage.foldername(name))[1] = public.current_establishment_id()::text
    )
  );

-- Mise à jour (renommage interne) : même périmètre.
drop policy if exists etablissements_update_own on storage.objects;
create policy etablissements_update_own on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'etablissements'
    and (
      public.is_saas_admin()
      or (storage.foldername(name))[1] = public.current_establishment_id()::text
    )
  )
  with check (
    bucket_id = 'etablissements'
    and (
      public.is_saas_admin()
      or (storage.foldername(name))[1] = public.current_establishment_id()::text
    )
  );

-- ⚠️ AUCUNE policy DELETE n'est créée : un document déposé ne peut pas
-- être supprimé par l'API. Le retrait est LOGIQUE
-- (`retire_establishment_storage_file`) et la suppression physique reste
-- une décision d'administration, jamais automatique.
drop policy if exists etablissements_delete_own on storage.objects;

-- ---------------------------------------------------------------------
-- 3. Vérification
-- ---------------------------------------------------------------------
do $$
declare
  v_manquant text[] := array[]::text[];
  v_bucket record;
begin
  select id, name, public into v_bucket from storage.buckets where id = 'etablissements';
  if not found then
    raise exception 'POSTCHECK 0049 ÉCHEC : le bucket establissements est absent.';
  end if;
  if v_bucket.public then
    raise exception 'POSTCHECK 0049 ÉCHEC : le bucket establissements est public.';
  end if;

  if not exists (select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='etablissements_select_own' and cmd='SELECT') then
    v_manquant := array_append(v_manquant, 'policy SELECT');
  end if;
  if not exists (select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='etablissements_insert_own' and cmd='INSERT') then
    v_manquant := array_append(v_manquant, 'policy INSERT');
  end if;
  if not exists (select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='etablissements_update_own' and cmd='UPDATE') then
    v_manquant := array_append(v_manquant, 'policy UPDATE');
  end if;
  if array_length(v_manquant, 1) is not null then
    raise exception 'POSTCHECK 0049 ÉCHEC : %', array_to_string(v_manquant, ', ');
  end if;

  -- Vérifie uniquement l'absence de DELETE ciblant le bucket etablissements
  -- (les autres buckets existants peuvent avoir leurs propres policies).
  if exists (
    select 1 from pg_policies
    where schemaname='storage' and tablename='objects' and cmd='DELETE'
      and (coalesce(qual,'') ilike '%etablissements%' or coalesce(with_check,'') ilike '%etablissements%' or policyname like 'etablissements_%')
  ) then
    raise exception 'POSTCHECK 0049 ÉCHEC : une policy DELETE ciblant le bucket etablissements existe (suppression physique interdite).';
  end if;

  raise notice '0049 OK : bucket privé, isolation par établissement, aucune suppression physique.';
end $$;

-- FIN 0049
