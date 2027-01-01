-- Rollback de 0024_print_pro.sql
do $$
begin
  if to_regclass('public.print_jobs') is not null and exists (select 1 from public.print_jobs) then
    raise exception 'rollback_bloque: historique d impressions existant';
  end if;
  if to_regclass('public.printer_configs') is not null and exists (select 1 from public.printer_configs) then
    raise exception 'rollback_bloque: configurations d imprimantes existantes';
  end if;
end $$;
drop function if exists public.count_print_jobs(text, text);
drop trigger if exists trg_printer_configs_unique_defaut on public.printer_configs;
drop function if exists public.printer_configs_unique_defaut();
drop table if exists public.print_jobs;
drop table if exists public.printer_configs;
