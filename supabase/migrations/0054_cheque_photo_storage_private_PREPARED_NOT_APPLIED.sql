-- 0054 — Photo chèque : bucket privé `cheque-docs` + policies + contraintes anti-doublon.
-- PREPARED_NOT_APPLIED — NE PAS APPLIQUER SANS SAUVEGARDE + AUTORISATION (STAGING).
--
-- Objet :
--   1. Bucket Storage privé `cheque-docs` (aucun accès public, 8 Mo max, images uniquement).
--   2. Policies Storage isolant par établissement (premier segment du chemin = establishment_id) :
--      lecture/écriture/mise à jour/suppression uniquement dans son dossier (+ saas_admin).
--      La suppression est autorisée pour permettre le retrait/remplacement et le nettoyage
--      des orphelins par l'application (chemin contrôlé `{etab}/cheques/{uuid}.{ext}`).
--   3. Contraintes/index anti-doublon PostgreSQL sur les chèques fournisseurs :
--      - un paiement fournisseur => au plus un chèque ;
--      - une facture fournisseur + un numéro de chèque émis => un seul chèque ;
--      - unicité GLOBALE par établissement d'un numéro de chèque ÉMIS
--        (index unique partiel : tranche la course entre deux transactions
--        simultanées que le seul contrôle transactionnel de 0053 ne peut
--        pas garantir) ;
--      - un chemin photo privé unique ;
--      - interdiction de data URL dans image_url pour les NOUVELLES lignes (NOT VALID :
--        l'historique éventuel n'est jamais réécrit ni bloqué).
--
-- DÉPENDANCES : 0019, 0052, fonctions storage.foldername / public.current_establishment_id /
--               public.is_saas_admin / public.cheques.

begin;

-- ---------------------------------------------------------------------------
-- 0. Pré-contrôle (lecture seule)
-- ---------------------------------------------------------------------------
do $$
declare
  v_missing text[] := array[]::text[];
begin
  if to_regclass('storage.buckets') is null then v_missing := array_append(v_missing, 'storage.buckets'); end if;
  if to_regclass('storage.objects') is null then v_missing := array_append(v_missing, 'storage.objects'); end if;
  if to_regclass('public.cheques') is null then v_missing := array_append(v_missing, 'public.cheques (0019)'); end if;
  if not exists (select 1 from information_schema.columns where table_schema='public' and table_name='cheques' and column_name='photo_storage_path') then
    v_missing := array_append(v_missing, 'cheques.photo_storage_path (0052)');
  end if;
  if not exists (select 1 from information_schema.columns where table_schema='public' and table_name='cheques' and column_name='direction') then
    v_missing := array_append(v_missing, 'cheques.direction (0052)');
  end if;
  if not exists (select 1 from pg_proc where pronamespace='public'::regnamespace and proname='current_establishment_id') then
    v_missing := array_append(v_missing, 'current_establishment_id');
  end if;
  if not exists (select 1 from pg_proc where pronamespace='public'::regnamespace and proname='is_saas_admin') then
    v_missing := array_append(v_missing, 'is_saas_admin');
  end if;
  if array_length(v_missing, 1) is not null then
    raise exception 'ARRÊT 0054 : dépendances manquantes : %', array_to_string(v_missing, ', ');
  end if;

  if exists (select 1 from storage.buckets where id = 'cheque-docs' and public is true) then
    raise exception 'ARRÊT 0054 : le bucket cheque-docs existe déjà et est PUBLIC : correction manuelle requise.';
  end if;

  -- Pré-contrôle ABSOLU de l'index unique global : aucun doublon de numéro
  -- de chèque émis par établissement (l'index échouerait sinon ; on arrête
  -- proprement avec un message explicite plutôt qu'une erreur PostgreSQL
  -- brute, et l'historique n'est jamais modifié).
  if exists (
    select 1 from public.cheques c
     where c.direction = 'emis_fournisseur'
       and btrim(coalesce(c.number, '')) <> ''
     group by c.establishment_id, lower(btrim(c.number))
    having count(*) > 1
  ) then
    raise exception 'ARRÊT 0054 : doublons de numéro de chèque émis par établissement — déduplication manuelle requise avant la création de l''index unique.';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 1. Bucket privé
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'cheque-docs', 'cheque-docs', false, 8388608,
  array['image/jpeg','image/png','image/webp','image/heic','image/heif']
)
on conflict (id) do nothing;

update storage.buckets
   set public = false,
       file_size_limit = 8388608,
       allowed_mime_types = array['image/jpeg','image/png','image/webp','image/heic','image/heif'],
       updated_at = now()
 where id = 'cheque-docs';

-- ---------------------------------------------------------------------------
-- 2. Policies Storage (chemin: {establishment_id}/cheques/{fichier})
-- ---------------------------------------------------------------------------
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

drop policy if exists cheque_docs_select_own on storage.objects;
create policy cheque_docs_select_own on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'cheque-docs'
    and (
      public.is_saas_admin()
      or (storage.foldername(name))[1] = public.current_establishment_id()::text
    )
  );

drop policy if exists cheque_docs_insert_own on storage.objects;
create policy cheque_docs_insert_own on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'cheque-docs'
    and position('..' in name) = 0
    and (
      public.is_saas_admin()
      or (storage.foldername(name))[1] = public.current_establishment_id()::text
    )
  );

drop policy if exists cheque_docs_update_own on storage.objects;
create policy cheque_docs_update_own on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'cheque-docs'
    and (
      public.is_saas_admin()
      or (storage.foldername(name))[1] = public.current_establishment_id()::text
    )
  )
  with check (
    bucket_id = 'cheque-docs'
    and position('..' in name) = 0
    and (
      public.is_saas_admin()
      or (storage.foldername(name))[1] = public.current_establishment_id()::text
    )
  );

drop policy if exists cheque_docs_delete_own on storage.objects;
create policy cheque_docs_delete_own on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'cheque-docs'
    and (
      public.is_saas_admin()
      or (storage.foldername(name))[1] = public.current_establishment_id()::text
    )
  );

-- ---------------------------------------------------------------------------
-- 3. Contraintes / index anti-doublon et métadonnées photo
-- ---------------------------------------------------------------------------
create unique index if not exists cheques_supplier_payment_unique
  on public.cheques(supplier_payment_id)
  where supplier_payment_id is not null;

create unique index if not exists cheques_supplier_invoice_number_unique
  on public.cheques(establishment_id, supplier_invoice_id, lower(btrim(number)))
  where direction = 'emis_fournisseur' and supplier_invoice_id is not null and number is not null;

-- Unicité GLOBALE par établissement des chèques ÉMIS fournisseur : un numéro
-- de chèque émis ne peut pas être réutilisé pour une autre facture, même en
-- concurrence (deux transactions simultanées : l'index unique tranche là où
-- le seul contrôle transactionnel de 0053 pourrait laisser passer une course).
-- Les numéros vides (historique) sont exclus de l'index.
create unique index if not exists cheques_emis_fournisseur_number_unique
  on public.cheques(establishment_id, lower(btrim(number)))
  where direction = 'emis_fournisseur' and btrim(coalesce(number, '')) <> '';

create unique index if not exists cheques_photo_path_unique
  on public.cheques(photo_storage_bucket, photo_storage_path)
  where photo_storage_path is not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname='public' and t.relname='cheques' and c.conname='cheques_no_data_url_image'
  ) then
    alter table public.cheques
      add constraint cheques_no_data_url_image
      check (image_url is null or image_url not ilike 'data:%') not valid;
  end if;

  if not exists (
    select 1 from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname='public' and t.relname='cheques' and c.conname='cheques_photo_meta_coherent'
  ) then
    alter table public.cheques
      add constraint cheques_photo_meta_coherent
      check (
        photo_storage_path is null
        or (photo_storage_bucket = 'cheque-docs' and photo_storage_path like (establishment_id::text || '/cheques/%'))
      ) not valid;
  end if;
end $$;

comment on column public.cheques.photo_storage_bucket is 'Bucket Storage privé (cheque-docs) — jamais public.';
comment on column public.cheques.photo_storage_path is 'Chemin privé {establishment_id}/cheques/{uuid}.{ext} — lecture via URL signée temporaire.';

commit;

-- Rollback (préparé, non exécuté) :
-- begin;
-- drop policy if exists cheque_docs_select_own on storage.objects;
-- drop policy if exists cheque_docs_insert_own on storage.objects;
-- drop policy if exists cheque_docs_update_own on storage.objects;
-- drop policy if exists cheque_docs_delete_own on storage.objects;
-- delete from storage.buckets where id = 'cheque-docs' and not exists (select 1 from storage.objects where bucket_id = 'cheque-docs');
-- drop index if exists public.cheques_supplier_payment_unique;
-- drop index if exists public.cheques_supplier_invoice_number_unique;
-- drop index if exists public.cheques_emis_fournisseur_number_unique;
-- drop index if exists public.cheques_photo_path_unique;
-- alter table public.cheques drop constraint if exists cheques_no_data_url_image;
-- alter table public.cheques drop constraint if exists cheques_photo_meta_coherent;
-- commit;
