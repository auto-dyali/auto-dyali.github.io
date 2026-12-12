-- =====================================================================
-- AUTO DYALI — POSTCHECK 0047 (LECTURE SEULE)
-- =====================================================================
do $$
declare
  v_def text;
begin
  if to_regclass('public.establishment_storage_files') is null then
    raise exception 'POSTCHECK 0047 ÉCHEC : registre absent.';
  end if;

  if not (select relrowsecurity from pg_class where oid='public.establishment_storage_files'::regclass) then
    raise exception 'POSTCHECK 0047 ÉCHEC : RLS désactivée.';
  end if;

  if not exists (select 1 from pg_policies where schemaname='public' and tablename='establishment_storage_files' and cmd='SELECT')
     or not exists (select 1 from pg_policies where schemaname='public' and tablename='establishment_storage_files' and cmd='INSERT')
     or not exists (select 1 from pg_policies where schemaname='public' and tablename='establishment_storage_files' and cmd='UPDATE') then
    raise exception 'POSTCHECK 0047 ÉCHEC : policies SELECT/INSERT/UPDATE incomplètes.';
  end if;

  if exists (select 1 from pg_policies where schemaname='public' and tablename='establishment_storage_files' and cmd='DELETE') then
    raise exception 'POSTCHECK 0047 ÉCHEC : policy DELETE présente (suppression automatique interdite).';
  end if;

  if has_table_privilege('authenticated','public.establishment_storage_files','DELETE') then
    raise exception 'POSTCHECK 0047 ÉCHEC : authenticated possède DELETE sur le registre.';
  end if;

  if not exists (select 1 from pg_proc where pronamespace='public'::regnamespace and proname='establishment_storage_status')
     or not exists (select 1 from pg_proc where pronamespace='public'::regnamespace and proname='register_establishment_storage_file')
     or not exists (select 1 from pg_proc where pronamespace='public'::regnamespace and proname='retire_establishment_storage_file') then
    raise exception 'POSTCHECK 0047 ÉCHEC : fonctions de stockage incomplètes.';
  end if;

  select pg_get_functiondef(oid) into v_def
    from pg_proc where pronamespace='public'::regnamespace and proname='establishment_storage_status';
  if v_def not like '%alerte_80%' or v_def not like '%alerte_95%' or v_def not like '%suppression_automatique%' then
    raise exception 'POSTCHECK 0047 ÉCHEC : seuils/garantie absents de establishment_storage_status.';
  end if;

  raise notice 'POSTCHECK 0047 OK : registre, RLS, aucune suppression, seuils 80/95.';
end $$;

select conname, pg_get_constraintdef(oid) as definition
  from pg_constraint
 where conrelid='public.establishment_storage_files'::regclass
   and contype='c';
