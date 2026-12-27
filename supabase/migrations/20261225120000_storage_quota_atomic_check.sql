-- =====================================================================
-- AUTO DYALI — 20261225120000 : Contrôle quota ATOMIQUE à l'enregistrement
--
-- Objet : durcir le quota de stockage côté serveur contre la CONCURRENCE.
--   La fonction `register_establishment_storage_file` (migration 0047)
--   enregistrait un fichier sans revérifier le quota. L'Edge Function
--   `upload-storage` vérifie le quota AVANT upload, mais deux uploads
--   simultanés près de la limite pouvaient tous deux passer ce contrôle
--   puis s'enregistrer → dépassement du quota (course TOCTOU).
--
--   Correction : verrou de la ligne établissement (`SELECT ... FOR UPDATE`)
--   pendant le contrôle + l'insertion. Les enregistrements d'un même
--   établissement sont ainsi SÉRIALISÉS : deux uploads concurrents ne
--   peuvent plus dépasser le quota ensemble (le second attend le premier,
--   recalcule l'occupation réelle, puis est refusé si le quota est atteint).
--
--   Complément défense en profondeur : l'Edge Function garde son contrôle
--   exact pré-upload (rejet rapide, zéro fichier orphelin) ; ce contrôle
--   atomique RPC est l'autorité finaleAuthoritative.
--
-- Idempotent : CREATE OR REPLACE FUNCTION. Aucune donnée supprimée.
-- Dépendances : 0047 (fonction + table establishment_storage_files),
--               0001 (establishments), 0009 (plans.storage_mb).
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
  v_quota_mb integer;
  v_quota_bytes bigint;
  v_used bigint;
begin
  -- 1. Authentification obligatoire
  if auth.uid() is null then
    raise exception 'ACCES_REFUSE : authentification requise.' using errcode = '42501';
  end if;
  -- 2. Périmètre établissement (Super Admin ou son propre établissement)
  if not (public.is_saas_admin() or p_establishment_id = public.current_establishment_id()) then
    raise exception 'ACCES_REFUSE : établissement hors périmètre.' using errcode = '42501';
  end if;
  -- 3. Catégorie valide
  if p_category not in ('photos_vehicules','documents_clients','devis','factures','fournisseurs','cheques','autres') then
    raise exception 'CATEGORIE_INVALIDE : %', p_category;
  end if;
  -- 4. Chemin requis
  if nullif(btrim(coalesce(p_bucket_id, '')), '') is null
     or nullif(btrim(coalesce(p_object_path, '')), '') is null then
    raise exception 'CHEMIN_REQUIS : bucket et chemin obligatoires.';
  end if;
  -- 5. Taille valide
  if p_size_bytes is null or p_size_bytes < 0 then
    raise exception 'TAILLE_INVALIDE : la taille doit être positive ou nulle.';
  end if;

  -- 6. QUOTA ATOMIQUE — verrou de la ligne établissement : sérialise les
  --    enregistrements concurrents d'un même établissement (pas de course
  --    possible entre deux uploads simultanés dépassant le quota).
  perform 1 from public.establishments where id = p_establishment_id for update;

  select pl.storage_mb into v_quota_mb
    from public.establishments e
    join public.plans pl on pl.code = e.plan
   where e.id = p_establishment_id;

  if v_quota_mb is not null and v_quota_mb > 0 then
    v_quota_bytes := v_quota_mb::bigint * 1048576;
    select coalesce(sum(f.size_bytes), 0)::bigint into v_used
      from public.establishment_storage_files f
     where f.establishment_id = p_establishment_id
       and f.deleted_at is null;
    if v_used + p_size_bytes > v_quota_bytes then
      raise exception 'QUOTA_DEPASSE : quota % octets, utilisé % octets, fichier % octets',
        v_quota_bytes, v_used, p_size_bytes
        using errcode = '53100';
    end if;
  end if;

  -- 7. Enregistrement (upsert idempotent sur le chemin)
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
  'Enregistre un fichier réellement uploadé avec CONTRÔLE QUOTA ATOMIQUE (verrou FOR UPDATE sur l''établissement → sérialise les uploads concurrents). Ne supprime jamais rien.';

-- ---------------------------------------------------------------------
-- Vérification interne
-- ---------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_proc
     where pronamespace = 'public'::regnamespace
       and proname = 'register_establishment_storage_file'
  ) then
    raise exception 'ARRÊT 20261225120000 : fonction register_establishment_storage_file absente.';
  end if;
  raise notice '20261225120000 OK : contrôle quota atomique (verrou FOR UPDATE) en place.';
end $$;

-- FIN 20261225120000