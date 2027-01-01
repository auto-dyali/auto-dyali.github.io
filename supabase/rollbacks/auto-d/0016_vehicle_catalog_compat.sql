-- Rollback de 0016_vehicle_catalog_compat.sql
do $$
begin
  if to_regclass('public.vehicle_catalog') is not null and exists (select 1 from public.vehicle_catalog) then
    raise exception 'rollback_bloque: vehicules cataloguises existants';
  end if;
  if to_regclass('public.part_compatibilities') is not null and exists (select 1 from public.part_compatibilities) then
    raise exception 'rollback_bloque: compatibilites pieces existantes';
  end if;
end $$;
drop table if exists public.part_compatibilities;
drop table if exists public.vehicle_catalog;
