-- =====================================================================
-- AUTO DYALI — PRÉCHECK 0047 (LECTURE SEULE)
-- =====================================================================
do $$
declare
  v_missing text[] := array[]::text[];
begin
  if to_regclass('public.establishments') is null then v_missing := array_append(v_missing, 'establishments'); end if;
  if to_regclass('public.plans') is null then v_missing := array_append(v_missing, 'plans'); end if;
  if to_regclass('auth.users') is null then v_missing := array_append(v_missing, 'auth.users'); end if;
  if not exists (select 1 from pg_proc where pronamespace='public'::regnamespace and proname='is_saas_admin') then
    v_missing := array_append(v_missing, 'is_saas_admin');
  end if;
  if not exists (select 1 from pg_proc where pronamespace='public'::regnamespace and proname='current_establishment_id') then
    v_missing := array_append(v_missing, 'current_establishment_id');
  end if;
  if not exists (
    select 1 from information_schema.columns
     where table_schema='public' and table_name='plans' and column_name='storage_mb'
  ) then
    v_missing := array_append(v_missing, 'plans.storage_mb');
  end if;
  if array_length(v_missing, 1) is not null then
    raise exception 'PRÉCHECK 0047 ÉCHEC : %', array_to_string(v_missing, ', ');
  end if;
  raise notice 'PRÉCHECK 0047 OK.';
end $$;

select exists (
  select 1 from information_schema.tables
   where table_schema='public' and table_name='establishment_storage_files'
) as registre_deja_present;

select code, storage_mb,
       case when storage_mb is null or storage_mb <= 0 then null else round(storage_mb::numeric / 1024, 2) end as quota_go
  from public.plans
 order by code;
