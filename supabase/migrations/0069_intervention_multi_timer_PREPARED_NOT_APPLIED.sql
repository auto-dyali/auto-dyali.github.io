-- 0069_intervention_multi_timer_PREPARED_NOT_APPLIED.sql
-- PREPARED ONLY — DO NOT APPLY IN PRODUCTION WITHOUT EXACT SHA256 + EXPLICIT GO.
-- Purpose: allow multiple active intervention timers per employee (one timer per ticket).
-- Depends on: 0061.
-- Safety: keeps per-ticket status guards, server timestamps, advisory lock per intervention row,
-- establishment/ownership checks, and audit events. Does not drop data.

begin;

create or replace function public.intervention_timer_start(p_intervention_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid; v_role public.user_role; v_estab uuid; v_actor_employee_id uuid;
  v_i public.interventions%rowtype; v_now timestamptz := clock_timestamp();
begin
  select actor_profile_id, actor_role, establishment_id, employee_id into v_actor,v_role,v_estab,v_actor_employee_id from public._intervention_actor_context();
  select * into v_i from public.interventions where id=p_intervention_id for update;
  if not found then raise exception 'intervention_not_found'; end if;
  if v_i.establishment_id <> v_estab then raise exception 'forbidden_establishment'; end if;
  if v_role='employee' and v_i.employee_id <> v_actor_employee_id then raise exception 'forbidden_owner'; end if;
  if v_actor_employee_id is null then raise exception 'employee_record_missing'; end if;
  if v_i.status not in ('brouillon','en_pause') then raise exception 'invalid_status_for_start'; end if;

  perform pg_advisory_xact_lock(hashtext(v_i.id::text));

  -- Multi-ticket: do NOT refuse because another intervention of same employee is active.
  -- Each ticket has its own timer/state.

  update public.interventions
  set status='en_cours', started_at=coalesce(started_at,v_now), last_started_at=v_now, updated_at=v_now
  where id=v_i.id;

  insert into public.intervention_time_events(intervention_id,establishment_id,employee_id,actor_profile_id,event_type,occurred_at,meta)
  values (v_i.id,v_i.establishment_id,v_i.employee_id,v_actor,'start',v_now,jsonb_build_object('multi_timer',true));

  return jsonb_build_object('ok',true,'status','en_cours','started_at',v_now);
end; $$;

create or replace function public.intervention_timer_resume(p_intervention_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid; v_role public.user_role; v_estab uuid; v_actor_employee_id uuid;
  v_i public.interventions%rowtype; v_now timestamptz := clock_timestamp();
begin
  select actor_profile_id, actor_role, establishment_id, employee_id into v_actor,v_role,v_estab,v_actor_employee_id from public._intervention_actor_context();
  select * into v_i from public.interventions where id=p_intervention_id for update;
  if not found then raise exception 'intervention_not_found'; end if;
  if v_i.establishment_id <> v_estab then raise exception 'forbidden_establishment'; end if;
  if v_role='employee' and v_i.employee_id <> v_actor_employee_id then raise exception 'forbidden_owner'; end if;
  if v_actor_employee_id is null then raise exception 'employee_record_missing'; end if;
  if v_i.status <> 'en_pause' then raise exception 'invalid_status_for_resume'; end if;

  perform pg_advisory_xact_lock(hashtext(v_i.id::text));

  -- Multi-ticket: allow resume even if another intervention is active.

  update public.interventions set status='en_cours', last_started_at=v_now, updated_at=v_now where id=v_i.id;
  insert into public.intervention_time_events(intervention_id,establishment_id,employee_id,actor_profile_id,event_type,occurred_at,meta)
  values (v_i.id,v_i.establishment_id,v_i.employee_id,v_actor,'resume',v_now,jsonb_build_object('multi_timer',true));
  return jsonb_build_object('ok',true,'status','en_cours','resumed_at',v_now);
end; $$;

revoke all on function public.intervention_timer_start(uuid) from public, anon;
revoke all on function public.intervention_timer_resume(uuid) from public, anon;
grant execute on function public.intervention_timer_start(uuid) to authenticated;
grant execute on function public.intervention_timer_resume(uuid) to authenticated;

commit;
