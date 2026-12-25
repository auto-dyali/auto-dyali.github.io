-- =====================================================================
-- ROLLBACK — 20261225120000 : rétablit `register_establishment_storage_file`
-- dans son état d'origine (migration 0047), SANS le contrôle quota atomique
-- (verrou FOR UPDATE + contrôle used_bytes + taille).
--
-- À n'exécuter qu'en cas de régression avérée du contrôle quota atomique.
-- Effet de bord : la protection anti-concurrence du quota est retirée
-- (l'Edge Function garde toutefois son contrôle quota pré-upload).
--
-- Idempotent (CREATE OR REPLACE). Aucune donnée touchée.
-- =====================================================================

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
  'Enregistre un fichier réellement uploadé (taille en octets). Ne supprime jamais rien. [ROLLBACK 20261225120000 — sans contrôle quota atomique]';

-- Vérification
do $$
begin
  if not exists (
    select 1 from pg_proc
     where pronamespace = 'public'::regnamespace
       and proname = 'register_establishment_storage_file'
  ) then
    raise exception 'ROLLBACK ÉCHEC : fonction absente.';
  end if;
  raise notice 'ROLLBACK 20261225120000 OK : fonction rétablie sans contrôle quota atomique.';
end $$;