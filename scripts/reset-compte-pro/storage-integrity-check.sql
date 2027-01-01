-- STORAGE INTEGRITY CHECK — LECTURE SEULE
-- Aucun DELETE / UPDATE / INSERT.
-- Règles:
-- - Tout objet sans propriétaire prouvé est NON ÉLIGIBLE.
-- - Tout objet partagé est NON ÉLIGIBLE.
-- - Tout objet d'un autre établissement est NON ÉLIGIBLE.

BEGIN TRANSACTION READ ONLY;
DO $$
BEGIN
  IF current_setting('transaction_read_only') <> 'on' THEN
    RAISE EXCEPTION 'SECURITY: READ ONLY required';
  END IF;
END $$;

SELECT current_database() AS database_name, current_user AS database_user, now() AS checked_at;

-- Structure registre (si présent)
SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema='public' AND table_name='establishment_storage_files'
ORDER BY ordinal_position;

-- Résumé global
DO $$
DECLARE
  v_total bigint := 0;
  v_no_owner bigint := 0;
  v_orphan_estab bigint := 0;
  v_bad_path bigint := 0;
  v_dup_path bigint := 0;
BEGIN
  IF to_regclass('public.establishment_storage_files') IS NULL THEN
    RAISE NOTICE 'storage_integrity=SKIPPED (table establishment_storage_files absente)';
    RETURN;
  END IF;

  EXECUTE 'SELECT count(*) FROM public.establishment_storage_files' INTO v_total;
  EXECUTE $q$
    SELECT count(*) FROM public.establishment_storage_files f
    WHERE f.establishment_id IS NULL OR btrim(coalesce(f.object_path,'')) = '' OR btrim(coalesce(f.bucket_id,'')) = ''
  $q$ INTO v_no_owner;
  EXECUTE $q$
    SELECT count(*) FROM public.establishment_storage_files f
    LEFT JOIN public.establishments e ON e.id = f.establishment_id
    WHERE e.id IS NULL
  $q$ INTO v_orphan_estab;
  EXECUTE $q$
    SELECT count(*) FROM public.establishment_storage_files f
    WHERE f.establishment_id IS NOT NULL
      AND NOT (f.object_path LIKE f.establishment_id::text || '/%')
  $q$ INTO v_bad_path;
  EXECUTE $q$
    SELECT count(*) FROM (
      SELECT bucket_id, object_path FROM public.establishment_storage_files
      GROUP BY bucket_id, object_path HAVING count(*) > 1
    ) d
  $q$ INTO v_dup_path;

  RAISE NOTICE 'storage_integrity total=% no_owner_or_path=% orphan_establishment=% path_not_prefixed_by_establishment=% duplicate_bucket_path=%',
    v_total, v_no_owner, v_orphan_estab, v_bad_path, v_dup_path;
END $$;

-- Détail objets NON ÉLIGIBLES (sans propriétaire/préfixe incohérent/orphelin)
SELECT
  f.id,
  f.establishment_id,
  f.bucket_id,
  f.category,
  f.object_path,
  f.size_bytes,
  f.deleted_at,
  CASE
    WHEN f.establishment_id IS NULL THEN 'NO_OWNER'
    WHEN e.id IS NULL THEN 'ORPHAN_ESTABLISHMENT'
    WHEN btrim(coalesce(f.object_path,'')) = '' THEN 'MISSING_PATH'
    WHEN btrim(coalesce(f.bucket_id,'')) = '' THEN 'MISSING_BUCKET'
    WHEN NOT (f.object_path LIKE f.establishment_id::text || '/%') THEN 'PATH_NOT_PREFIXED_BY_ESTABLISHMENT'
    ELSE 'OK'
  END AS eligibility
FROM public.establishment_storage_files f
LEFT JOIN public.establishments e ON e.id = f.establishment_id
WHERE f.establishment_id IS NULL
   OR e.id IS NULL
   OR btrim(coalesce(f.object_path,'')) = ''
   OR btrim(coalesce(f.bucket_id,'')) = ''
   OR NOT (f.object_path LIKE f.establishment_id::text || '/%')
ORDER BY eligibility, f.created_at DESC NULLS LAST
LIMIT 200;

-- Doublons bucket+path (risque partage/ambiguïté)
SELECT bucket_id, object_path, count(*) AS duplicate_count,
       array_agg(establishment_id::text) AS establishment_ids
FROM public.establishment_storage_files
GROUP BY bucket_id, object_path
HAVING count(*) > 1
ORDER BY duplicate_count DESC
LIMIT 200;

ROLLBACK;
