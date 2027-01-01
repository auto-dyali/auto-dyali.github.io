-- Audit PSR — alignement STAGING du workflow interventions sur PRODUCTION.
--
-- Constat S-04 : la Production possède déjà les RPC manager
-- `intervention_manager_validate` / `intervention_manager_refuse`, les statuts
-- `soumise_manager` / `validee` et les événements `manager_validate` /
-- `manager_refuse`. Le Staging ne les avait pas, tout en ayant déjà le flux
-- direct `intervention_submit_to_cashier` (terminee -> a_encaisser).
--
-- Cette migration aligne UNIQUEMENT le Staging sur la Production :
--   • élargit les contraintes de statuts et d'événements (sans rien retirer) ;
--   • crée les deux RPC manager (même logique que la Production / 0065) ;
--   • NE MODIFIE PAS `intervention_submit_to_cashier` (flux direct conservé).
--
-- Aucune donnée supprimée ou modifiée. Idempotente.
-- Rollback : supabase/rollbacks/auto-d/20270101124000_audit_psr_interventions_manager_workflow_staging.sql

alter table public.interventions drop constraint if exists interventions_status_check;
alter table public.interventions
  add constraint interventions_status_check
  check (status in ('brouillon','en_cours','en_pause','terminee','soumise_manager','validee','a_encaisser','payee','annulee','refusee'));

alter table public.intervention_time_events drop constraint if exists intervention_time_events_event_type_check;
alter table public.intervention_time_events
  add constraint intervention_time_events_event_type_check
  check (event_type in ('start','pause','resume','finish','submit','cancel','pay','refuse_start','manager_validate','manager_refuse'));

create or replace function public.intervention_manager_validate(p_intervention_id uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_actor uuid; v_role public.user_role; v_estab uuid; v_employee_id uuid;
  v_i public.interventions%rowtype;
  v_now timestamptz := clock_timestamp();
begin
  select actor_profile_id, actor_role, establishment_id, employee_id into v_actor,v_role,v_estab,v_employee_id from public._intervention_actor_context();
  if v_role not in ('manager','saas_admin') then raise exception 'forbidden_manager_only'; end if;
  select * into v_i from public.interventions where id=p_intervention_id for update;
  if not found then raise exception 'intervention_not_found'; end if;
  if v_i.establishment_id <> v_estab then raise exception 'forbidden_establishment'; end if;
  if v_i.status = 'a_encaisser' then return jsonb_build_object('ok',true,'id',v_i.id,'status',v_i.status,'already_validated',true); end if;
  if v_i.status not in ('soumise_manager','terminee') then raise exception 'invalid_status_for_validation'; end if;
  update public.interventions set status='a_encaisser', updated_at=v_now where id=p_intervention_id;
  insert into public.intervention_time_events(intervention_id,establishment_id,employee_id,actor_profile_id,event_type,occurred_at,meta)
  values (v_i.id, v_i.establishment_id, v_i.employee_id, v_actor, 'manager_validate', v_now, jsonb_build_object('previous_status',v_i.status,'new_status','a_encaisser'));
  return jsonb_build_object('ok',true,'id',v_i.id,'status','a_encaisser');
end; $$;

create or replace function public.intervention_manager_refuse(p_intervention_id uuid, p_reason text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_actor uuid; v_role public.user_role; v_estab uuid; v_employee_id uuid;
  v_i public.interventions%rowtype;
  v_now timestamptz := clock_timestamp();
begin
  select actor_profile_id, actor_role, establishment_id, employee_id into v_actor,v_role,v_estab,v_employee_id from public._intervention_actor_context();
  if v_role not in ('manager','saas_admin') then raise exception 'forbidden_manager_only'; end if;
  if p_reason is null or btrim(p_reason)='' then raise exception 'refusal_reason_required'; end if;
  select * into v_i from public.interventions where id=p_intervention_id for update;
  if not found then raise exception 'intervention_not_found'; end if;
  if v_i.establishment_id <> v_estab then raise exception 'forbidden_establishment'; end if;
  if v_i.status = 'payee' then raise exception 'intervention_paid_cannot_refuse'; end if;
  if v_i.status = 'refusee' then return jsonb_build_object('ok',true,'id',v_i.id,'status',v_i.status,'already_refused',true); end if;
  if v_i.status not in ('soumise_manager','terminee','a_encaisser') then raise exception 'invalid_status_for_refusal'; end if;
  update public.interventions set status='refusee', updated_at=v_now where id=p_intervention_id;
  insert into public.intervention_time_events(intervention_id,establishment_id,employee_id,actor_profile_id,event_type,occurred_at,meta)
  values (v_i.id, v_i.establishment_id, v_i.employee_id, v_actor, 'manager_refuse', v_now, jsonb_build_object('reason',p_reason,'previous_status',v_i.status,'new_status','refusee'));
  return jsonb_build_object('ok',true,'id',v_i.id,'status','refusee');
end; $$;

revoke all on function public.intervention_manager_validate(uuid) from public, anon;
revoke all on function public.intervention_manager_refuse(uuid, text) from public, anon;
grant execute on function public.intervention_manager_validate(uuid) to authenticated;
grant execute on function public.intervention_manager_refuse(uuid, text) to authenticated;

