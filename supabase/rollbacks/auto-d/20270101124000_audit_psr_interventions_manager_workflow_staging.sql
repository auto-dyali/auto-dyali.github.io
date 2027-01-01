-- Rollback de 20270101124000_audit_psr_interventions_manager_workflow_staging.sql
-- Refuse si des interventions/événements utilisent encore le workflow manager,
-- afin de ne jamais bloquer une fiche ou perdre un événement.
begin;

do $$
begin
  if exists (select 1 from public.interventions where status in ('soumise_manager','validee','refusee')) then
    raise exception 'rollback_bloque: interventions utilisent encore un statut du workflow manager';
  end if;
  if exists (select 1 from public.intervention_time_events where event_type in ('manager_validate','manager_refuse')) then
    raise exception 'rollback_bloque: evenements manager_validate/manager_refuse presents';
  end if;
end $$;

drop function if exists public.intervention_manager_validate(uuid);
drop function if exists public.intervention_manager_refuse(uuid, text);

alter table public.interventions drop constraint if exists interventions_status_check;
alter table public.interventions
  add constraint interventions_status_check
  check (status in ('brouillon','en_cours','en_pause','terminee','a_encaisser','payee','annulee'));

alter table public.intervention_time_events drop constraint if exists intervention_time_events_event_type_check;
alter table public.intervention_time_events
  add constraint intervention_time_events_event_type_check
  check (event_type in ('start','pause','resume','finish','submit','cancel','pay','refuse_start'));

commit;
