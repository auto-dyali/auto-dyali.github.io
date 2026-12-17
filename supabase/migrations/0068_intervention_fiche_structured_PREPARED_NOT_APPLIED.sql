-- 0068_intervention_fiche_structured_PREPARED_NOT_APPLIED.sql
-- PREPARED ONLY — DO NOT APPLY IN PRODUCTION WITHOUT EXACT SHA256 + EXPLICIT GO.
-- Purpose: structured professional intake data for clients/vehicles/interventions (additive).
-- Depends on: 0061.
-- Rules: additive only, no drop, no overwrite existing data, RLS preserved.

begin;

-- CLIENTS: additive fields
alter table public.clients add column if not exists client_type text;
alter table public.clients add column if not exists first_name text;
alter table public.clients add column if not exists last_name text;
alter table public.clients add column if not exists phone_secondary text;
alter table public.clients add column if not exists company_name text;
alter table public.clients add column if not exists ice text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname='clients_client_type_chk') then
    alter table public.clients add constraint clients_client_type_chk check (client_type is null or client_type in ('particulier','professionnel'));
  end if;
end $$;

-- VEHICLES: additive fields
alter table public.vehicles add column if not exists version text;
alter table public.vehicles add column if not exists color text;
alter table public.vehicles add column if not exists gearbox text;
alter table public.vehicles add column if not exists vehicle_type text;
alter table public.vehicles add column if not exists notes text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname='vehicles_vehicle_type_chk') then
    alter table public.vehicles add constraint vehicles_vehicle_type_chk check (vehicle_type is null or vehicle_type in ('voiture','utilitaire','camion','moto','autre'));
  end if;
end $$;

-- Normalize plate helper (for search/index). Does not mutate existing plate values.
create or replace function public._normalize_plate(p text)
returns text language sql immutable as $$
  select nullif(upper(regexp_replace(coalesce(p,''), '[^A-Za-z0-9]', '', 'g')), '')
$$;

create index if not exists idx_clients_estab_phone on public.clients (establishment_id, phone);
create index if not exists idx_clients_estab_full_name on public.clients (establishment_id, lower(full_name));
create index if not exists idx_vehicles_estab_plate_norm on public.vehicles (establishment_id, public._normalize_plate(plate));
create index if not exists idx_vehicles_estab_client on public.vehicles (establishment_id, client_id);
-- prevent duplicate plate within same establishment (normalized) when plate present
create unique index if not exists uq_vehicles_estab_plate_norm on public.vehicles (establishment_id, public._normalize_plate(plate)) where public._normalize_plate(plate) is not null;

-- INTERVENTIONS: structured reception/diagnostic fields (additive)
alter table public.interventions add column if not exists arrival_at timestamptz;
alter table public.interventions add column if not exists mileage_km integer;
alter table public.interventions add column if not exists fuel_level text;
alter table public.interventions add column if not exists customer_complaint text;
alter table public.interventions add column if not exists symptoms text;
alter table public.interventions add column if not exists employee_observations text;
alter table public.interventions add column if not exists diagnosis_text text;
alter table public.interventions add column if not exists requested_work text;
alter table public.interventions add column if not exists performed_work text;
alter table public.interventions add column if not exists vehicle_condition_notes text;
alter table public.interventions add column if not exists accessories_notes text;
alter table public.interventions add column if not exists body_damage_notes text;
alter table public.interventions add column if not exists intervention_category text;

create index if not exists idx_interventions_estab_vehicle on public.interventions (establishment_id, vehicle_id, created_at desc);
create index if not exists idx_interventions_estab_client on public.interventions (establishment_id, client_id, created_at desc);

-- Update RPC to accept structured fields (backward compatible defaults)
drop function if exists public.intervention_create(uuid,uuid,text,text);
create or replace function public.intervention_create(
  p_client_id uuid, p_vehicle_id uuid, p_type_intervention text, p_description text,
  p_arrival_at timestamptz default null,
  p_mileage_km integer default null,
  p_fuel_level text default null,
  p_customer_complaint text default null,
  p_symptoms text default null,
  p_employee_observations text default null,
  p_diagnosis_text text default null,
  p_requested_work text default null,
  p_performed_work text default null,
  p_vehicle_condition_notes text default null,
  p_accessories_notes text default null,
  p_body_damage_notes text default null,
  p_intervention_category text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid; v_role public.user_role; v_estab uuid; v_employee_id uuid;
  v_day date; v_number integer; v_ref text; v_intervention public.interventions%rowtype;
  v_client_estab uuid; v_vehicle_estab uuid; v_vehicle_client uuid;
begin
  select actor_profile_id, actor_role, establishment_id, employee_id into v_actor,v_role,v_estab,v_employee_id from public._intervention_actor_context();
  if v_employee_id is null then raise exception 'employee_record_missing'; end if;
  if p_type_intervention is null or btrim(p_type_intervention) = '' then raise exception 'type_intervention_required'; end if;

  if p_client_id is not null then
    select establishment_id into v_client_estab from public.clients where id = p_client_id;
    if v_client_estab is null or v_client_estab <> v_estab then raise exception 'client_not_in_establishment'; end if;
  end if;
  if p_vehicle_id is not null then
    select establishment_id, client_id into v_vehicle_estab, v_vehicle_client from public.vehicles where id = p_vehicle_id;
    if v_vehicle_estab is null or v_vehicle_estab <> v_estab then raise exception 'vehicle_not_in_establishment'; end if;
    if p_client_id is not null and v_vehicle_client <> p_client_id then raise exception 'vehicle_client_mismatch'; end if;
  end if;

  v_day := (now() at time zone 'Africa/Casablanca')::date;
  insert into public.intervention_daily_counters(establishment_id, day_date, last_number)
  values (v_estab, v_day, 1)
  on conflict (establishment_id, day_date) do update
    set last_number = public.intervention_daily_counters.last_number + 1, updated_at = now()
    where public.intervention_daily_counters.last_number < 50
  returning last_number into v_number;
  if v_number is null then raise exception 'daily_limit_reached'; end if;
  v_ref := 'INT-' || to_char(v_day,'YYYYMMDD') || '-' || lpad(v_number::text,2,'0');

  insert into public.interventions(
    establishment_id, employee_id, profile_id, client_id, vehicle_id,
    day_date, daily_number, reference_code, type_intervention, description, status, created_by,
    arrival_at, mileage_km, fuel_level, customer_complaint, symptoms, employee_observations, diagnosis_text,
    requested_work, performed_work, vehicle_condition_notes, accessories_notes, body_damage_notes, intervention_category
  ) values (
    v_estab, v_employee_id, v_actor, p_client_id, p_vehicle_id,
    v_day, v_number, v_ref, btrim(p_type_intervention), nullif(btrim(coalesce(p_description,'')),''), 'brouillon', v_actor,
    p_arrival_at, p_mileage_km, nullif(btrim(coalesce(p_fuel_level,'')),''), nullif(btrim(coalesce(p_customer_complaint,'')),''),
    nullif(btrim(coalesce(p_symptoms,'')),''), nullif(btrim(coalesce(p_employee_observations,'')),''),
    nullif(btrim(coalesce(p_diagnosis_text,'')),''), nullif(btrim(coalesce(p_requested_work,'')),''),
    nullif(btrim(coalesce(p_performed_work,'')),''), nullif(btrim(coalesce(p_vehicle_condition_notes,'')),''),
    nullif(btrim(coalesce(p_accessories_notes,'')),''), nullif(btrim(coalesce(p_body_damage_notes,'')),''),
    nullif(btrim(coalesce(p_intervention_category,'')),'')
  ) returning * into v_intervention;

  return jsonb_build_object('ok',true,'id', v_intervention.id, 'reference_code', v_ref, 'daily_number', v_number, 'day_date', v_day, 'status', v_intervention.status);
end; $$;

drop function if exists public.intervention_update(uuid,uuid,uuid,text,text);
create or replace function public.intervention_update(
  p_intervention_id uuid, p_client_id uuid, p_vehicle_id uuid, p_type_intervention text, p_description text,
  p_arrival_at timestamptz default null,
  p_mileage_km integer default null,
  p_fuel_level text default null,
  p_customer_complaint text default null,
  p_symptoms text default null,
  p_employee_observations text default null,
  p_diagnosis_text text default null,
  p_requested_work text default null,
  p_performed_work text default null,
  p_vehicle_condition_notes text default null,
  p_accessories_notes text default null,
  p_body_damage_notes text default null,
  p_intervention_category text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid; v_role public.user_role; v_estab uuid; v_employee_id uuid; v_i public.interventions%rowtype;
  v_client_estab uuid; v_vehicle_estab uuid; v_vehicle_client uuid;
begin
  select actor_profile_id, actor_role, establishment_id, employee_id into v_actor,v_role,v_estab,v_employee_id from public._intervention_actor_context();
  select * into v_i from public.interventions where id=p_intervention_id for update;
  if not found then raise exception 'intervention_not_found'; end if;
  if v_i.establishment_id <> v_estab then raise exception 'forbidden_establishment'; end if;
  if v_role='employee' and v_i.employee_id <> v_employee_id then raise exception 'forbidden_owner'; end if;
  if v_i.status in ('a_encaisser','payee','annulee') then raise exception 'intervention_locked'; end if;
  if p_client_id is not null then
    select establishment_id into v_client_estab from public.clients where id = p_client_id;
    if v_client_estab is null or v_client_estab <> v_estab then raise exception 'client_not_in_establishment'; end if;
  end if;
  if p_vehicle_id is not null then
    select establishment_id, client_id into v_vehicle_estab, v_vehicle_client from public.vehicles where id = p_vehicle_id;
    if v_vehicle_estab is null or v_vehicle_estab <> v_estab then raise exception 'vehicle_not_in_establishment'; end if;
    if p_client_id is not null and v_vehicle_client <> p_client_id then raise exception 'vehicle_client_mismatch'; end if;
  end if;
  update public.interventions set
    client_id=p_client_id, vehicle_id=p_vehicle_id,
    type_intervention=coalesce(nullif(btrim(p_type_intervention),''), type_intervention),
    description=nullif(btrim(coalesce(p_description,'')),''),
    arrival_at=coalesce(p_arrival_at, arrival_at),
    mileage_km=coalesce(p_mileage_km, mileage_km),
    fuel_level=coalesce(nullif(btrim(coalesce(p_fuel_level,'')),''), fuel_level),
    customer_complaint=coalesce(nullif(btrim(coalesce(p_customer_complaint,'')),''), customer_complaint),
    symptoms=coalesce(nullif(btrim(coalesce(p_symptoms,'')),''), symptoms),
    employee_observations=coalesce(nullif(btrim(coalesce(p_employee_observations,'')),''), employee_observations),
    diagnosis_text=coalesce(nullif(btrim(coalesce(p_diagnosis_text,'')),''), diagnosis_text),
    requested_work=coalesce(nullif(btrim(coalesce(p_requested_work,'')),''), requested_work),
    performed_work=coalesce(nullif(btrim(coalesce(p_performed_work,'')),''), performed_work),
    vehicle_condition_notes=coalesce(nullif(btrim(coalesce(p_vehicle_condition_notes,'')),''), vehicle_condition_notes),
    accessories_notes=coalesce(nullif(btrim(coalesce(p_accessories_notes,'')),''), accessories_notes),
    body_damage_notes=coalesce(nullif(btrim(coalesce(p_body_damage_notes,'')),''), body_damage_notes),
    intervention_category=coalesce(nullif(btrim(coalesce(p_intervention_category,'')),''), intervention_category),
    updated_at=now()
  where id=p_intervention_id;
  return jsonb_build_object('ok',true,'id',p_intervention_id);
end; $$;

-- Grants (same signatures replaced)
revoke all on function public.intervention_create(uuid,uuid,text,text,timestamptz,integer,text,text,text,text,text,text,text,text,text,text,text) from public, anon;
revoke all on function public.intervention_update(uuid,uuid,uuid,text,text,timestamptz,integer,text,text,text,text,text,text,text,text,text,text,text) from public, anon;
grant execute on function public.intervention_create(uuid,uuid,text,text,timestamptz,integer,text,text,text,text,text,text,text,text,text,text,text) to authenticated;
grant execute on function public.intervention_update(uuid,uuid,uuid,text,text,timestamptz,integer,text,text,text,text,text,text,text,text,text,text,text) to authenticated;

commit;
