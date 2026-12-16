-- 0065_intervention_manager_workflow_PREPARED_NOT_APPLIED.sql
-- PREPARED ONLY — DO NOT APPLY IN PRODUCTION WITHOUT EXACT SHA256 + EXPLICIT GO.
-- Purpose: add manager validation/refusal workflow for interventions.
-- Depends on: 0061, 0062, 0064 already applied.
--
-- Design (minimal, backward-compatible):
-- - adds statuses 'soumise_manager' and 'validee' (keeps existing statuses)
-- - existing 'a_encaisser' remains valid (backward compat)
-- - adds RPC intervention_manager_validate (manager only, same establishment)
-- - adds RPC intervention_manager_refuse (manager only, reason required, sets annulee/refusee metadata via event)
--
-- ROLLBACK: restore previous constraint/functions (see 0061/0062/0064) after ensuring no rows use new statuses.

begin;

alter table public.interventions drop constraint if exists interventions_status_check;
alter table public.interventions
  add constraint interventions_status_check
  check (status in ('brouillon','en_cours','en_pause','terminee','soumise_manager','validee','a_encaisser','payee','annulee','refusee'));

alter table public.intervention_time_events drop constraint if exists intervention_time_events_event_type_check;
alter table public.intervention_time_events
  add constraint intervention_time_events_event_type_check
  check (event_type in ('start','pause','resume','finish','submit','cancel','pay','refuse_start','manager_validate','manager_refuse'));

-- Extend submit: terminee -> soumise_manager (instead of direct a_encaisser)
create or replace function public.intervention_submit_to_cashier(p_intervention_id uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_actor uuid; v_role public.user_role; v_estab uuid; v_employee_id uuid;
  v_i public.interventions%rowtype;
  v_now timestamptz := clock_timestamp();
begin
  select actor_profile_id, actor_role, establishment_id, employee_id into v_actor,v_role,v_estab,v_employee_id from public._intervention_actor_context();
  select * into v_i from public.interventions where id=p_intervention_id for update;
  if not found then raise exception 'intervention_not_found'; end if;
  if v_i.establishment_id <> v_estab then raise exception 'forbidden_establishment'; end if;
  if v_role not in ('manager','saas_admin') and v_i.employee_id <> v_employee_id then raise exception 'forbidden_not_owner'; end if;
  if v_i.status = 'soumise_manager' then
    return jsonb_build_object('ok',true,'id',v_i.id,'status',v_i.status,'reference_code',v_i.reference_code,'already_submitted',true);
  end if;
  if v_i.status = 'a_encaisser' then
    return jsonb_build_object('ok',true,'id',v_i.id,'status',v_i.status,'reference_code',v_i.reference_code,'already_submitted',true);
  end if;
  if v_i.status <> 'terminee' then raise exception 'invalid_status_for_submit'; end if;
  update public.interventions set status='soumise_manager', submitted_at=v_now, updated_at=v_now where id=p_intervention_id;
  insert into public.intervention_time_events(intervention_id,establishment_id,employee_id,actor_profile_id,event_type,occurred_at,meta)
  values (v_i.id, v_i.establishment_id, v_i.employee_id, v_actor, 'submit', v_now, jsonb_build_object('previous_status',v_i.status,'new_status','soumise_manager'));
  return jsonb_build_object('ok',true,'id',v_i.id,'status','soumise_manager','reference_code',v_i.reference_code);
end; $$;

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

commit;
