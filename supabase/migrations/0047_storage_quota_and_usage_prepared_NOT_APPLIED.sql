-- =====================================================================
-- AUTO DYALI — 0047 : Quotas de stockage par établissement
-- STATUT : APPLIQUÉE le 12/12/2026 — Staging (yocufscgninxiihwiepa) puis Production (nxmsqqoflskfajqrqddw), GO explicite du propriétaire.
--
-- Objet :
--   1. Registre des fichiers par établissement et par catégorie
--      (`establishment_storage_files`). Le quota est calculé par
--      établissement, jamais globalement.
--   2. Enregistrement explicite d'un fichier (taille en octets) par les
--      parcours d'upload — aucun fichier n'est deviné.
--   3. Fonction `establishment_storage_status()` : quota du forfait,
--      occupation réelle, pourcentage, alertes 80 % et 95 %.
--   4. Aucune suppression automatique : le registre ne contient aucun
--      DELETE et le quota ne fait que signaler.
--
-- Catégories couvertes :
--   photos_vehicules, documents_clients, devis, factures, fournisseurs,
--   cheques, autres.
--
-- Dépendances : 0001 (establishments), 0009 (plans.storage_mb),
--               0028 (is_saas_admin), 20261125101000 (current_establishment_id).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Registre des fichiers
-- ---------------------------------------------------------------------
create table if not exists public.establishment_storage_files (
  id uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id) on delete cascade,
  category text not null check (category in (
    'photos_vehicules',
    'documents_clients',
    'devis',
    'factures',
    'fournisseurs',
    'cheques',
    'autres'
  )),
  bucket_id text not null,
  object_path text not null,
  size_bytes bigint not null check (size_bytes >= 0),
  uploaded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (bucket_id, object_path)
);

comment on table public.establishment_storage_files is
  'Registre des fichiers stockés par établissement (photos, documents, devis, factures, fournisseurs, chèques, autres). Aucune suppression automatique.';

create index if not exists establishment_storage_files_etab_idx
  on public.establishment_storage_files (establishment_id)
  where deleted_at is null;

create index if not exists establishment_storage_files_categorie_idx
  on public.establishment_storage_files (establishment_id, category)
  where deleted_at is null;

alter table public.establishment_storage_files enable row level security;

drop policy if exists storage_files_select on public.establishment_storage_files;
create policy storage_files_select on public.establishment_storage_files
  for select
  using (public.is_saas_admin() or establishment_id = public.current_establishment_id());

drop policy if exists storage_files_insert on public.establishment_storage_files;
create policy storage_files_insert on public.establishment_storage_files
  for insert
  with check (public.is_saas_admin() or establishment_id = public.current_establishment_id());

drop policy if exists storage_files_update on public.establishment_storage_files;
create policy storage_files_update on public.establishment_storage_files
  for update
  using (public.is_saas_admin() or establishment_id = public.current_establishment_id())
  with check (public.is_saas_admin() or establishment_id = public.current_establishment_id());

-- Pas de policy DELETE : la suppression physique est interdite par l'API.
revoke all on table public.establishment_storage_files from anon, authenticated;
grant select, insert, update on table public.establishment_storage_files to authenticated;
grant all on table public.establishment_storage_files to service_role;

-- ---------------------------------------------------------------------
-- 2. Enregistrement explicite d'un fichier (appelé après upload réussi)
-- ---------------------------------------------------------------------
create or replace function public.register_establishment_storage_file(
  p_establishment_id uuid,
  p_category text,
  p_bucket_id text,
  p_object_path text,
  p_size_bytes bigint
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'ACCES_REFUSE : authentification requise.' using errcode = '42501';
  end if;
  if not (public.is_saas_admin() or p_establishment_id = public.current_establishment_id()) then
    raise exception 'ACCES_REFUSE : établissement hors périmètre.' using errcode = '42501';
  end if;
  if p_category not in ('photos_vehicules','documents_clients','devis','factures','fournisseurs','cheques','autres') then
    raise exception 'CATEGORIE_INVALIDE : %', p_category;
  end if;
  if nullif(btrim(coalesce(p_bucket_id, '')), '') is null
     or nullif(btrim(coalesce(p_object_path, '')), '') is null then
    raise exception 'CHEMIN_REQUIS : bucket et chemin obligatoires.';
  end if;
  if p_size_bytes is null or p_size_bytes < 0 then
    raise exception 'TAILLE_INVALIDE : la taille doit être positive ou nulle.';
  end if;

  insert into public.establishment_storage_files (
    establishment_id, category, bucket_id, object_path, size_bytes, uploaded_by
  ) values (
    p_establishment_id, p_category, btrim(p_bucket_id), btrim(p_object_path), p_size_bytes, auth.uid()
  )
  on conflict (bucket_id, object_path) do update
    set category = excluded.category,
        establishment_id = excluded.establishment_id,
        size_bytes = excluded.size_bytes,
        uploaded_by = excluded.uploaded_by,
        deleted_at = null
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.register_establishment_storage_file(uuid, text, text, text, bigint) from public;
grant execute on function public.register_establishment_storage_file(uuid, text, text, text, bigint) to authenticated;

comment on function public.register_establishment_storage_file(uuid, text, text, text, bigint) is
  'Enregistre un fichier réellement uploadé (taille en octets). Ne supprime jamais rien.';

-- ---------------------------------------------------------------------
-- 3. Retrait logique d'un fichier (explicite, jamais automatique)
-- ---------------------------------------------------------------------
create or replace function public.retire_establishment_storage_file(
  p_bucket_id text,
  p_object_path text
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ligne public.establishment_storage_files%rowtype;
begin
  if auth.uid() is null then
    raise exception 'ACCES_REFUSE : authentification requise.' using errcode = '42501';
  end if;

  select * into v_ligne
    from public.establishment_storage_files
   where bucket_id = btrim(p_bucket_id)
     and object_path = btrim(p_object_path)
   for update;

  if not found then
    return false;
  end if;

  if not (public.is_saas_admin() or v_ligne.establishment_id = public.current_establishment_id()) then
    raise exception 'ACCES_REFUSE : établissement hors périmètre.' using errcode = '42501';
  end if;

  update public.establishment_storage_files
     set deleted_at = coalesce(deleted_at, now())
   where id = v_ligne.id;

  return true;
end;
$$;

revoke all on function public.retire_establishment_storage_file(text, text) from public;
grant execute on function public.retire_establishment_storage_file(text, text) to authenticated;

comment on function public.retire_establishment_storage_file(text, text) is
  'Marque un fichier comme retiré (soft delete) après une action explicite. Ne supprime aucun fichier physique et ne touche jamais au quota automatiquement.';

-- ---------------------------------------------------------------------
-- 4. Occupation réelle par établissement
-- ---------------------------------------------------------------------
create or replace function public.establishment_storage_used_bytes(p_establishment_id uuid)
returns bigint
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_total bigint;
begin
  if not (public.is_saas_admin() or p_establishment_id = public.current_establishment_id()) then
    raise exception 'ACCES_REFUSE : établissement hors périmètre.' using errcode = '42501';
  end if;

  select coalesce(sum(f.size_bytes), 0)::bigint
    into v_total
    from public.establishment_storage_files f
   where f.establishment_id = p_establishment_id
     and f.deleted_at is null;

  return v_total;
end;
$$;

revoke all on function public.establishment_storage_used_bytes(uuid) from public;
grant execute on function public.establishment_storage_used_bytes(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 5. Statut complet : quota du forfait, occupation, alertes 80/95 %
-- ---------------------------------------------------------------------
create or replace function public.establishment_storage_status(p_establishment_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_storage_mb integer;
  v_plan text;
  v_used_bytes bigint;
  v_quota_bytes bigint;
  v_percent numeric;
  v_alert text;
  v_categories jsonb;
begin
  if not (public.is_saas_admin() or p_establishment_id = public.current_establishment_id()) then
    raise exception 'ACCES_REFUSE : établissement hors périmètre.' using errcode = '42501';
  end if;

  select e.plan, p.storage_mb
    into v_plan, v_storage_mb
    from public.establishments e
    left join public.plans p on p.code = e.plan
   where e.id = p_establishment_id;

  if not found then
    raise exception 'ETABLISSEMENT_INTROUVABLE : %', p_establishment_id;
  end if;

  select coalesce(sum(f.size_bytes), 0)::bigint
    into v_used_bytes
    from public.establishment_storage_files f
   where f.establishment_id = p_establishment_id
     and f.deleted_at is null;

  select coalesce(jsonb_object_agg(t.category, t.octets), '{}'::jsonb)
    into v_categories
    from (
      select f.category, sum(f.size_bytes)::bigint as octets
        from public.establishment_storage_files f
       where f.establishment_id = p_establishment_id
         and f.deleted_at is null
       group by f.category
    ) t;

  if v_storage_mb is null or v_storage_mb <= 0 then
    v_quota_bytes := null;
    v_percent := null;
    v_alert := 'non_configure';
  else
    v_quota_bytes := v_storage_mb::bigint * 1048576;
    v_percent := round((v_used_bytes::numeric * 100) / v_quota_bytes, 1);
    v_alert := case
      when v_percent >= 95 then 'alerte_95'
      when v_percent >= 80 then 'alerte_80'
      else 'ok'
    end;
  end if;

  return jsonb_build_object(
    'establishment_id', p_establishment_id,
    'plan', v_plan,
    'quota_mb', v_storage_mb,
    'quota_go', case when v_storage_mb is null then null else round(v_storage_mb::numeric / 1024, 2) end,
    'used_bytes', v_used_bytes,
    'used_go', round(v_used_bytes::numeric / (1024::numeric * 1024 * 1024), 2),
    'percent', v_percent,
    'alert', v_alert,
    'categories', v_categories,
    'seuils', jsonb_build_object('alerte_80', 80, 'alerte_95', 95),
    'suppression_automatique', false
  );
end;
$$;

revoke all on function public.establishment_storage_status(uuid) from public;
grant execute on function public.establishment_storage_status(uuid) to authenticated;

comment on function public.establishment_storage_status(uuid) is
  'Quota du forfait et occupation réelle par établissement. Alertes 80/95 %, aucune suppression automatique.';

-- ---------------------------------------------------------------------
-- 6. Vérification interne (échoue si le socle manque)
-- ---------------------------------------------------------------------
do $$
begin
  if to_regclass('public.establishment_storage_files') is null then
    raise exception 'ARRÊT 0047 : registre de stockage absent.';
  end if;
  if not exists (
    select 1 from pg_proc
     where pronamespace = 'public'::regnamespace
       and proname = 'establishment_storage_status'
  ) then
    raise exception 'ARRÊT 0047 : fonction establishment_storage_status absente.';
  end if;
  if exists (
    select 1 from pg_policies
     where schemaname = 'public'
       and tablename = 'establishment_storage_files'
       and cmd = 'DELETE'
  ) then
    raise exception 'ARRÊT 0047 : une policy DELETE a été détectée — la suppression automatique est interdite.';
  end if;
  raise notice '0047 OK : registre, quotas, alertes 80/95 %%, aucune suppression automatique.';
end $$;

-- FIN 0047
