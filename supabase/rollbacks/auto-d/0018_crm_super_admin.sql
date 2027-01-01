-- Rollback de 0018_crm_super_admin.sql — STAGING uniquement (tables préexistantes en Production).
do $$
begin
  if to_regclass('public.crm_leads') is not null and exists (select 1 from public.crm_leads) then
    raise exception 'rollback_bloque: leads CRM existants';
  end if;
  if to_regclass('public.crm_events') is not null and exists (select 1 from public.crm_events) then
    raise exception 'rollback_bloque: evenements CRM existants';
  end if;
end $$;
drop table if exists public.crm_events;
drop table if exists public.crm_leads;
