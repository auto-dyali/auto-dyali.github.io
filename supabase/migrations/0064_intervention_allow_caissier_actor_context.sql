-- 0064_intervention_allow_caissier_actor_context.sql
-- Staging-safe patch: allow caissier role in intervention actor context (needed for POS checkout RPCs).
-- Does not grant create/start rights without employee record (intervention_create still requires employee_id).
-- Idempotent.
begin;

create or replace function public._intervention_actor_context()
returns table (
  actor_profile_id uuid,
  actor_role public.user_role,
  establishment_id uuid,
  employee_id uuid
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_employee_id uuid;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  select * into v_profile from public.profiles where id = v_uid;
  if not found then raise exception 'profile_not_found'; end if;
  if coalesce(v_profile.is_active,false) is not true then raise exception 'profile_inactive'; end if;
  if v_profile.establishment_id is null then raise exception 'establishment_missing'; end if;
  if not exists (select 1 from public.establishments e where e.id = v_profile.establishment_id and coalesce(e.is_active,true)=true) then
    raise exception 'establishment_inactive';
  end if;
  if v_profile.role not in ('employee','manager','saas_admin','caissier') then
    raise exception 'role_not_allowed';
  end if;

  select e.id into v_employee_id
  from public.employees e
  where e.profile_id = v_profile.id and e.establishment_id = v_profile.establishment_id
  order by e.created_at desc limit 1;

  return query select v_profile.id, v_profile.role, v_profile.establishment_id, v_employee_id;
end;
$$;

commit;
