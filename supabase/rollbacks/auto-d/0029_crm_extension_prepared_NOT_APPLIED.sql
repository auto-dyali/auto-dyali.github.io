-- Rollback de 0029 (colonnes CRM) — STAGING uniquement (colonnes déjà présentes en Production).
-- Rollback non destructif : les colonnes peuvent contenir des données ; on refuse alors.
do $$
begin
  if to_regclass('public.crm_leads') is not null and exists (
    select 1 from public.crm_leads
    where source is not null or priority <> 'normal' or estimated_value is not null
  ) then
    raise exception 'rollback_bloque: donnees CRM utilisees dans source/priority/estimated_value';
  end if;
end $$;
alter table public.crm_leads drop column if exists estimated_value;
alter table public.crm_leads drop column if exists priority;
alter table public.crm_leads drop column if exists source;
