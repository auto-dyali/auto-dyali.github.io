-- 0061_intervention_auto_intelligente.sql
-- PREPARED ONLY — APPLY ONLY WITH EXPLICIT GO
-- CHANTIER 2: INTERVENTION AUTO INTELLIGENTE
-- Source of truth: origin/main 7e19951d56a142d6bbd8a0ee4f74b1c6cd1fae6c
begin;

create extension if not exists pgcrypto;

-- =========================
-- TABLES
-- =========================
create table if not exists public.intervention_daily_counters (
  id uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id) on delete cascade,
  day_date date not null,
  last_number integer not null default 0 check (last_number >= 0 and last_number <= 50),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint intervention_daily_counters_estab_day_uniq unique (establishment_id, day_date)
);

create table if not exists public.interventions (
  id uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id) on delete restrict,
  employee_id uuid not null references public.employees(id) on delete restrict,
  profile_id uuid not null references public.profiles(id) on delete restrict,
  client_id uuid references public.clients(id) on delete restrict,
  vehicle_id uuid references public.vehicles(id) on delete restrict,
  work_order_id uuid references public.work_orders(id) on delete set null,
  sale_id uuid references public.sales(id) on delete restrict,
  day_date date not null,
  daily_number integer not null check (daily_number >= 1 and daily_number <= 50),
  reference_code text not null,
  type_intervention text not null,
  description text,
  status text not null default 'brouillon'
    check (status in ('brouillon','en_cours','en_pause','terminee','a_encaisser','payee','annulee')),
  parts_total numeric(14,2) not null default 0 check (parts_total >= 0),
  labor_total numeric(14,2) not null default 0 check (labor_total >= 0),
  tax_total numeric(14,2) not null default 0 check (tax_total >= 0),
  discount_total numeric(14,2) not null default 0 check (discount_total >= 0),
  grand_total numeric(14,2) not null default 0 check (grand_total >= 0),
  started_at timestamptz,
  last_started_at timestamptz,
  ended_at timestamptz,
  submitted_at timestamptz,
  paid_at timestamptz,
  cancelled_at timestamptz,
  active_seconds integer not null default 0 check (active_seconds >= 0),
  cancel_reason text,
  cancelled_by uuid references public.profiles(id) on delete set null,
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint interventions_estab_day_number_uniq unique (establishment_id, day_date, daily_number),
  constraint interventions_estab_reference_uniq unique (establishment_id, reference_code),
  constraint interventions_sale_uniq unique (sale_id)
);
create index if not exists idx_interventions_estab_day on public.interventions (establishment_id, day_date desc);
create index if not exists idx_interventions_estab_status on public.interventions (establishment_id, status, day_date desc);
create index if not exists idx_interventions_employee_day on public.interventions (establishment_id, employee_id, day_date desc);
create index if not exists idx_interventions_vehicle on public.interventions (establishment_id, vehicle_id);

create table if not exists public.intervention_items (
  id uuid primary key default gen_random_uuid(),
  intervention_id uuid not null references public.interventions(id) on delete cascade,
  establishment_id uuid not null references public.establishments(id) on delete restrict,
  kind text not null check (kind in ('piece','main_oeuvre')),
  product_id uuid references public.products(id) on delete restrict,
  service_id uuid references public.services(id) on delete restrict,
  label text not null,
  quantity numeric(14,3) not null default 1 check (quantity > 0),
  unit_price numeric(14,2) not null default 0 check (unit_price >= 0),
  tax_rate numeric(7,4) not null default 0 check (tax_rate >= 0),
  discount_amount numeric(14,2) not null default 0 check (discount_amount >= 0),
  line_total numeric(14,2) not null default 0 check (line_total >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint intervention_items_piece_product_chk check (kind <> 'piece' or product_id is not null),
  constraint intervention_items_mo_no_product_chk check (kind <> 'main_oeuvre' or product_id is null),
  constraint intervention_items_mo_no_discount_chk check (kind <> 'main_oeuvre' or discount_amount = 0)
);
create index if not exists idx_intervention_items_intervention on public.intervention_items (intervention_id);
create unique index if not exists idx_intervention_items_one_mo on public.intervention_items (intervention_id) where kind = 'main_oeuvre';

create table if not exists public.intervention_time_events (
  id uuid primary key default gen_random_uuid(),
  intervention_id uuid not null references public.interventions(id) on delete cascade,
  establishment_id uuid not null references public.establishments(id) on delete restrict,
  employee_id uuid not null references public.employees(id) on delete restrict,
  actor_profile_id uuid not null references public.profiles(id) on delete restrict,
  event_type text not null check (event_type in ('start','pause','resume','finish','submit','cancel','pay','refuse_start')),
  occurred_at timestamptz not null default now(),
  meta jsonb not null default '{}'::jsonb
);
create index if not exists idx_intervention_events_intervention on public.intervention_time_events (intervention_id, occurred_at desc);

create or replace function public._interventions_touch_updated_at()
returns trigger language plpgsql as $$ begin new.updated_at = now(); return new; end; $$;
drop trigger if exists trg_interventions_updated_at on public.interventions;
create trigger trg_interventions_updated_at before update on public.interventions for each row execute function public._interventions_touch_updated_at();
drop trigger if exists trg_intervention_items_updated_at on public.intervention_items;
create trigger trg_intervention_items_updated_at before update on public.intervention_items for each row execute function public._interventions_touch_updated_at();
drop trigger if exists trg_intervention_counters_updated_at on public.intervention_daily_counters;
create trigger trg_intervention_counters_updated_at before update on public.intervention_daily_counters for each row execute function public._interventions_touch_updated_at();

-- =========================
-- HELPERS
-- =========================
create or replace function public._intervention_actor_context()
returns table (actor_profile_id uuid, actor_role public.user_role, establishment_id uuid, employee_id uuid)
language plpgsql security definer set search_path = public as $$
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
  if v_profile.role not in ('employee','manager','saas_admin') then
    raise exception 'role_not_allowed';
  end if;

  select e.id into v_employee_id
  from public.employees e
  where e.profile_id = v_profile.id and e.establishment_id = v_profile.establishment_id
  order by e.created_at desc limit 1;

  return query select v_profile.id, v_profile.role, v_profile.establishment_id, v_employee_id;
end;
$$;

create or replace function public._intervention_recalc(p_intervention_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_parts numeric(14,2):=0; v_labor numeric(14,2):=0; v_tax numeric(14,2):=0; v_discount numeric(14,2):=0; v_net numeric(14,2):=0;
begin
  select
    coalesce(sum(case when kind='piece' then round(quantity*unit_price,2) else 0 end),0),
    coalesce(sum(case when kind='main_oeuvre' then round(quantity*unit_price,2) else 0 end),0),
    coalesce(sum(round(((quantity*unit_price) - discount_amount) * tax_rate / 100.0, 2)),0),
    coalesce(sum(discount_amount),0)
  into v_parts, v_labor, v_tax, v_discount
  from public.intervention_items where intervention_id = p_intervention_id;

  v_net := round(v_parts + v_labor - v_discount, 2);
  update public.interventions
  set parts_total = round(v_parts,2),
      labor_total = round(v_labor,2),
      discount_total = round(v_discount,2),
      tax_total = round(v_tax,2),
      grand_total = round(v_net + round(v_tax,2), 2),
      updated_at = now()
  where id = p_intervention_id;
end;
$$;

-- =========================
-- RPC: CREATE
-- =========================
create or replace function public.intervention_create(
  p_client_id uuid,
  p_vehicle_id uuid,
  p_type_intervention text,
  p_description text
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid; v_role public.user_role; v_estab uuid; v_employee_id uuid;
  v_day date; v_counter public.intervention_daily_counters%rowtype;
  v_number integer; v_ref text; v_intervention public.interventions%rowtype;
  v_client_estab uuid; v_vehicle_estab uuid; v_vehicle_client uuid;
begin
  select actor_profile_id, actor_role, establishment_id, employee_id
    into v_actor, v_role, v_estab, v_employee_id from public._intervention_actor_context();

  if v_role not in ('employee','manager','saas_admin') then raise exception 'role_not_allowed'; end if;
  -- No fictive employee id. Actor must have a real employee record in same establishment.
  if v_employee_id is null then
    raise exception 'employee_record_missing: Votre fiche employé doit être rattachée par le manager avant de pouvoir créer une intervention.';
  end if;
  if p_type_intervention is null or btrim(p_type_intervention) = '' then raise exception 'type_intervention_required'; end if;

  if p_client_id is not null then
    select establishment_id into v_client_estab from public.clients where id = p_client_id;
    if v_client_estab is null or v_client_estab <> v_estab then raise exception 'client_not_in_establishment'; end if;
  end if;
  if p_vehicle_id is not null then
    select establishment_id, client_id into v_vehicle_estab, v_vehicle_client from public.vehicles where id = p_vehicle_id;
    if v_vehicle_estab is null or v_vehicle_estab <> v_estab then raise exception 'vehicle_not_in_establishment'; end if;
    if p_client_id is not null and v_vehicle_client <> p_client_id then
      raise exception 'vehicle_client_mismatch';
    end if;
  end if;

  v_day := (now() at time zone 'Africa/Casablanca')::date;

  insert into public.intervention_daily_counters (establishment_id, day_date, last_number)
  values (v_estab, v_day, 0)
  on conflict (establishment_id, day_date) do nothing;

  select * into v_counter
  from public.intervention_daily_counters
  where establishment_id = v_estab and day_date = v_day
  for update;

  if v_counter.last_number >= 50 then
    raise exception 'daily_limit_reached: Limite de 50 interventions atteinte pour aujourd''hui. Contactez le manager.';
  end if;

  v_number := v_counter.last_number + 1;
  update public.intervention_daily_counters set last_number = v_number, updated_at = now()
  where establishment_id = v_estab and day_date = v_day;

  v_ref := 'INT-' || to_char(v_day,'YYYYMMDD') || '-' || lpad(v_number::text,2,'0');

  insert into public.interventions (
    establishment_id, employee_id, profile_id, client_id, vehicle_id,
    day_date, daily_number, reference_code, type_intervention, description, status, created_by
  ) values (
    v_estab, v_employee_id, v_actor, p_client_id, p_vehicle_id,
    v_day, v_number, v_ref, btrim(p_type_intervention), nullif(btrim(coalesce(p_description,'')),''),
    'brouillon', v_actor
  ) returning * into v_intervention;

  insert into public.audit_log (establishment_id, actor_id, action, entity, entity_id, payload_json)
  values (v_estab, v_actor, 'intervention_create', 'intervention', v_intervention.id,
    jsonb_build_object('reference_code',v_ref,'daily_number',v_number,'day_date',v_day,'employee_id',v_employee_id));

  return jsonb_build_object('ok',true,'id', v_intervention.id, 'reference_code', v_ref, 'daily_number', v_number, 'day_date', v_day, 'status', v_intervention.status);
end;
$$;

-- =========================
-- RPC: UPDATE / ITEMS / LABOR
-- =========================
create or replace function public.intervention_update(
  p_intervention_id uuid, p_client_id uuid, p_vehicle_id uuid, p_type_intervention text, p_description text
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
  update public.interventions set client_id=p_client_id, vehicle_id=p_vehicle_id,
    type_intervention=coalesce(nullif(btrim(p_type_intervention),''), type_intervention),
    description=nullif(btrim(coalesce(p_description,'')),'') , updated_at=now()
  where id=p_intervention_id;
  return jsonb_build_object('ok',true,'id',p_intervention_id);
end; $$;

create or replace function public.intervention_add_item(
  p_intervention_id uuid, p_product_id uuid, p_quantity numeric
) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_actor uuid; v_role public.user_role; v_estab uuid; v_employee_id uuid; v_i public.interventions%rowtype; v_p public.products%rowtype; v_line_id uuid;
begin
  select actor_profile_id, actor_role, establishment_id, employee_id into v_actor,v_role,v_estab,v_employee_id from public._intervention_actor_context();
  if p_quantity is null or p_quantity <= 0 then raise exception 'invalid_quantity'; end if;
  select * into v_i from public.interventions where id=p_intervention_id for update;
  if not found then raise exception 'intervention_not_found'; end if;
  if v_i.establishment_id <> v_estab then raise exception 'forbidden_establishment'; end if;
  if v_role='employee' and v_i.employee_id <> v_employee_id then raise exception 'forbidden_owner'; end if;
  if v_i.status not in ('brouillon','en_cours','en_pause','terminee') then raise exception 'intervention_not_editable'; end if;
  select * into v_p from public.products where id=p_product_id and establishment_id=v_estab and is_active=true;
  if not found then raise exception 'product_not_found'; end if;
  insert into public.intervention_items(intervention_id,establishment_id,kind,product_id,service_id,label,quantity,unit_price,tax_rate,discount_amount,line_total)
  values (v_i.id,v_estab,'piece',v_p.id,null,v_p.name,p_quantity,coalesce(v_p.sale_price,0),coalesce(v_p.tax_rate,20),0,round(p_quantity*coalesce(v_p.sale_price,0),2))
  returning id into v_line_id;
  perform public._intervention_recalc(v_i.id);
  return jsonb_build_object('ok',true,'item_id',v_line_id);
end; $$;

create or replace function public.intervention_update_item(p_item_id uuid, p_quantity numeric)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_actor uuid; v_role public.user_role; v_estab uuid; v_employee_id uuid; v_item public.intervention_items%rowtype; v_i public.interventions%rowtype;
begin
  select actor_profile_id, actor_role, establishment_id, employee_id into v_actor,v_role,v_estab,v_employee_id from public._intervention_actor_context();
  if p_quantity is null or p_quantity <= 0 then raise exception 'invalid_quantity'; end if;
  select * into v_item from public.intervention_items where id=p_item_id for update;
  if not found then raise exception 'item_not_found'; end if;
  select * into v_i from public.interventions where id=v_item.intervention_id for update;
  if v_i.establishment_id <> v_estab then raise exception 'forbidden_establishment'; end if;
  if v_role='employee' and v_i.employee_id <> v_employee_id then raise exception 'forbidden_owner'; end if;
  if v_i.status not in ('brouillon','en_cours','en_pause','terminee') then raise exception 'intervention_not_editable'; end if;
  update public.intervention_items set quantity=p_quantity, line_total=round(p_quantity*unit_price-discount_amount,2), updated_at=now() where id=p_item_id;
  perform public._intervention_recalc(v_i.id);
  return jsonb_build_object('ok',true,'item_id',p_item_id);
end; $$;

create or replace function public.intervention_remove_item(p_item_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_actor uuid; v_role public.user_role; v_estab uuid; v_employee_id uuid; v_item public.intervention_items%rowtype; v_i public.interventions%rowtype;
begin
  select actor_profile_id, actor_role, establishment_id, employee_id into v_actor,v_role,v_estab,v_employee_id from public._intervention_actor_context();
  select * into v_item from public.intervention_items where id=p_item_id for update;
  if not found then raise exception 'item_not_found'; end if;
  select * into v_i from public.interventions where id=v_item.intervention_id for update;
  if v_i.establishment_id <> v_estab then raise exception 'forbidden_establishment'; end if;
  if v_role='employee' and v_i.employee_id <> v_employee_id then raise exception 'forbidden_owner'; end if;
  if v_i.status not in ('brouillon','en_cours','en_pause','terminee') then raise exception 'intervention_not_editable'; end if;
  delete from public.intervention_items where id=p_item_id;
  perform public._intervention_recalc(v_i.id);
  return jsonb_build_object('ok',true);
end; $$;

create or replace function public.intervention_set_labor(
  p_intervention_id uuid, p_label text, p_amount numeric, p_tax_rate numeric default 0
) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_actor uuid; v_role public.user_role; v_estab uuid; v_employee_id uuid; v_i public.interventions%rowtype; v_item_id uuid;
begin
  select actor_profile_id, actor_role, establishment_id, employee_id into v_actor,v_role,v_estab,v_employee_id from public._intervention_actor_context();
  if p_amount is null or p_amount < 0 then raise exception 'invalid_amount'; end if;
  if coalesce(p_tax_rate,0) < 0 then raise exception 'invalid_tax_rate'; end if;
  select * into v_i from public.interventions where id=p_intervention_id for update;
  if not found then raise exception 'intervention_not_found'; end if;
  if v_i.establishment_id <> v_estab then raise exception 'forbidden_establishment'; end if;
  if v_role='employee' and v_i.employee_id <> v_employee_id then raise exception 'forbidden_owner'; end if;
  if v_i.status not in ('brouillon','en_cours','en_pause','terminee') then raise exception 'intervention_not_editable'; end if;
  select id into v_item_id from public.intervention_items where intervention_id=v_i.id and kind='main_oeuvre' limit 1 for update;
  if v_item_id is null then
    insert into public.intervention_items(intervention_id,establishment_id,kind,product_id,service_id,label,quantity,unit_price,tax_rate,discount_amount,line_total)
    values (v_i.id,v_estab,'main_oeuvre',null,null,coalesce(nullif(btrim(p_label),''),'Main-d''œuvre'),1,round(p_amount,2),coalesce(p_tax_rate,0),0,round(p_amount,2))
    returning id into v_item_id;
  else
    update public.intervention_items set label=coalesce(nullif(btrim(p_label),''),label), unit_price=round(p_amount,2), tax_rate=coalesce(p_tax_rate,0), discount_amount=0, quantity=1, line_total=round(p_amount,2), updated_at=now() where id=v_item_id;
  end if;
  perform public._intervention_recalc(v_i.id);
  return jsonb_build_object('ok',true,'item_id',v_item_id);
end; $$;

-- =========================
-- RPC: TIMER
-- - lock: pg_advisory_xact_lock on (establishment_id, owner employee_id)
-- - no auto-pause
-- - refuse_start persisted (returned as structured error, NOT exception)
-- =========================
create or replace function public.intervention_timer_start(p_intervention_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid; v_role public.user_role; v_estab uuid; v_actor_employee_id uuid;
  v_i public.interventions%rowtype; v_active uuid; v_now timestamptz := clock_timestamp();
begin
  select actor_profile_id, actor_role, establishment_id, employee_id into v_actor,v_role,v_estab,v_actor_employee_id from public._intervention_actor_context();
  select * into v_i from public.interventions where id=p_intervention_id for update;
  if not found then raise exception 'intervention_not_found'; end if;
  if v_i.establishment_id <> v_estab then raise exception 'forbidden_establishment'; end if;
  if v_role='employee' and v_i.employee_id <> v_actor_employee_id then raise exception 'forbidden_owner'; end if;
  if v_actor_employee_id is null then raise exception 'employee_record_missing'; end if;
  if v_i.status not in ('brouillon','en_pause') then raise exception 'invalid_status_for_start'; end if;

  perform pg_advisory_xact_lock(hashtext(v_i.establishment_id::text), hashtext(v_i.employee_id::text));

  select id into v_active from public.interventions
  where establishment_id=v_i.establishment_id and employee_id=v_i.employee_id and status='en_cours' and id <> v_i.id
  limit 1;

  if v_active is not null then
    insert into public.intervention_time_events(intervention_id,establishment_id,employee_id,actor_profile_id,event_type,occurred_at,meta)
    values (v_i.id,v_i.establishment_id,v_i.employee_id,v_actor,'refuse_start',v_now,
      jsonb_build_object('reason','active_intervention_exists','active_intervention_id',v_active));
    return jsonb_build_object('ok',false,'error','timer_refused','message','Une autre intervention est déjà en cours. Mettez-la en pause manuellement avant de démarrer celle-ci.','active_intervention_id',v_active);
  end if;

  update public.interventions
  set status='en_cours', started_at=coalesce(started_at,v_now), last_started_at=v_now, updated_at=v_now
  where id=v_i.id;

  insert into public.intervention_time_events(intervention_id,establishment_id,employee_id,actor_profile_id,event_type,occurred_at,meta)
  values (v_i.id,v_i.establishment_id,v_i.employee_id,v_actor,'start',v_now,'{}'::jsonb);

  return jsonb_build_object('ok',true,'status','en_cours','started_at',v_now);
end; $$;

create or replace function public.intervention_timer_pause(p_intervention_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid; v_role public.user_role; v_estab uuid; v_actor_employee_id uuid;
  v_i public.interventions%rowtype; v_now timestamptz := clock_timestamp(); v_delta integer;
begin
  select actor_profile_id, actor_role, establishment_id, employee_id into v_actor,v_role,v_estab,v_actor_employee_id from public._intervention_actor_context();
  select * into v_i from public.interventions where id=p_intervention_id for update;
  if not found then raise exception 'intervention_not_found'; end if;
  if v_i.establishment_id <> v_estab then raise exception 'forbidden_establishment'; end if;
  if v_role='employee' and v_i.employee_id <> v_actor_employee_id then raise exception 'forbidden_owner'; end if;
  if v_actor_employee_id is null then raise exception 'employee_record_missing'; end if;

  perform pg_advisory_xact_lock(hashtext(v_i.establishment_id::text), hashtext(v_i.employee_id::text));

  if v_i.status <> 'en_cours' or v_i.last_started_at is null then raise exception 'invalid_status_for_pause'; end if;
  v_delta := greatest(0, floor(extract(epoch from (v_now - v_i.last_started_at)))::integer);

  update public.interventions
  set status='en_pause', active_seconds=active_seconds+v_delta, last_started_at=null, updated_at=v_now
  where id=v_i.id;

  insert into public.intervention_time_events(intervention_id,establishment_id,employee_id,actor_profile_id,event_type,occurred_at,meta)
  values (v_i.id,v_i.establishment_id,v_i.employee_id,v_actor,'pause',v_now,jsonb_build_object('delta_seconds',v_delta));

  return jsonb_build_object('ok',true,'status','en_pause','delta_seconds',v_delta,'active_seconds',v_i.active_seconds+v_delta);
end; $$;

create or replace function public.intervention_timer_resume(p_intervention_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid; v_role public.user_role; v_estab uuid; v_actor_employee_id uuid;
  v_i public.interventions%rowtype; v_active uuid; v_now timestamptz := clock_timestamp();
begin
  select actor_profile_id, actor_role, establishment_id, employee_id into v_actor,v_role,v_estab,v_actor_employee_id from public._intervention_actor_context();
  select * into v_i from public.interventions where id=p_intervention_id for update;
  if not found then raise exception 'intervention_not_found'; end if;
  if v_i.establishment_id <> v_estab then raise exception 'forbidden_establishment'; end if;
  if v_role='employee' and v_i.employee_id <> v_actor_employee_id then raise exception 'forbidden_owner'; end if;
  if v_actor_employee_id is null then raise exception 'employee_record_missing'; end if;
  if v_i.status <> 'en_pause' then raise exception 'invalid_status_for_resume'; end if;

  perform pg_advisory_xact_lock(hashtext(v_i.establishment_id::text), hashtext(v_i.employee_id::text));

  select id into v_active from public.interventions
  where establishment_id=v_i.establishment_id and employee_id=v_i.employee_id and status='en_cours' and id<>v_i.id
  limit 1;

  if v_active is not null then
    insert into public.intervention_time_events(intervention_id,establishment_id,employee_id,actor_profile_id,event_type,occurred_at,meta)
    values (v_i.id,v_i.establishment_id,v_i.employee_id,v_actor,'refuse_start',v_now,
      jsonb_build_object('reason','active_intervention_exists','active_intervention_id',v_active,'action','resume'));
    return jsonb_build_object('ok',false,'error','timer_refused','message','Une autre intervention est déjà en cours. Mettez-la en pause manuellement avant de reprendre celle-ci.','active_intervention_id',v_active);
  end if;

  update public.interventions set status='en_cours', last_started_at=v_now, updated_at=v_now where id=v_i.id;
  insert into public.intervention_time_events(intervention_id,establishment_id,employee_id,actor_profile_id,event_type,occurred_at,meta)
  values (v_i.id,v_i.establishment_id,v_i.employee_id,v_actor,'resume',v_now,'{}'::jsonb);
  return jsonb_build_object('ok',true,'status','en_cours','resumed_at',v_now);
end; $$;

create or replace function public.intervention_timer_finish(p_intervention_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid; v_role public.user_role; v_estab uuid; v_actor_employee_id uuid;
  v_i public.interventions%rowtype; v_now timestamptz := clock_timestamp(); v_delta integer:=0;
begin
  select actor_profile_id, actor_role, establishment_id, employee_id into v_actor,v_role,v_estab,v_actor_employee_id from public._intervention_actor_context();
  select * into v_i from public.interventions where id=p_intervention_id for update;
  if not found then raise exception 'intervention_not_found'; end if;
  if v_i.establishment_id <> v_estab then raise exception 'forbidden_establishment'; end if;
  if v_role='employee' and v_i.employee_id <> v_actor_employee_id then raise exception 'forbidden_owner'; end if;
  if v_actor_employee_id is null then raise exception 'employee_record_missing'; end if;

  perform pg_advisory_xact_lock(hashtext(v_i.establishment_id::text), hashtext(v_i.employee_id::text));

  if v_i.status not in ('en_cours','en_pause') then raise exception 'invalid_status_for_finish'; end if;
  if v_i.status='en_cours' and v_i.last_started_at is not null then
    v_delta := greatest(0, floor(extract(epoch from (v_now - v_i.last_started_at)))::integer);
  end if;

  update public.interventions
  set status='terminee', ended_at=v_now, last_started_at=null, active_seconds=active_seconds+v_delta, updated_at=v_now
  where id=v_i.id;

  insert into public.intervention_time_events(intervention_id,establishment_id,employee_id,actor_profile_id,event_type,occurred_at,meta)
  values (v_i.id,v_i.establishment_id,v_i.employee_id,v_actor,'finish',v_now,jsonb_build_object('delta_seconds',v_delta));

  return jsonb_build_object('ok',true,'status','terminee','active_seconds',v_i.active_seconds+v_delta);
end; $$;

-- =========================
-- RPC: SUBMIT / CHECKOUT / CANCEL
-- =========================
create or replace function public.intervention_submit_to_cashier(p_intervention_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid; v_role public.user_role; v_estab uuid; v_employee_id uuid;
  v_i public.interventions%rowtype; v_now timestamptz := clock_timestamp(); v_items_count integer;
begin
  select actor_profile_id, actor_role, establishment_id, employee_id into v_actor,v_role,v_estab,v_employee_id from public._intervention_actor_context();
  select * into v_i from public.interventions where id=p_intervention_id for update;
  if not found then raise exception 'intervention_not_found'; end if;
  if v_i.establishment_id <> v_estab then raise exception 'forbidden_establishment'; end if;
  if v_role='employee' and v_i.employee_id <> v_employee_id then raise exception 'forbidden_owner'; end if;
  if v_i.status='a_encaisser' then return jsonb_build_object('ok',true,'id',v_i.id,'status','a_encaisser','idempotent',true); end if;
  if v_i.status <> 'terminee' then raise exception 'invalid_status_for_submit'; end if;
  select count(*) into v_items_count from public.intervention_items where intervention_id=v_i.id;
  if v_items_count = 0 then raise exception 'intervention_empty'; end if;

  perform public._intervention_recalc(v_i.id);

  update public.interventions set status='a_encaisser', submitted_at=v_now, updated_at=v_now where id=v_i.id;

  insert into public.intervention_time_events(intervention_id,establishment_id,employee_id,actor_profile_id,event_type,occurred_at,meta)
  values (v_i.id,v_i.establishment_id,v_i.employee_id,v_actor,'submit',v_now,'{}'::jsonb);

  return jsonb_build_object('ok',true,'id',v_i.id,'status','a_encaisser');
end; $$;

create or replace function public.intervention_get_checkout_payload(p_intervention_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid; v_role public.user_role; v_estab uuid; v_employee_id uuid;
  v_i public.interventions%rowtype; v_items jsonb;
begin
  select actor_profile_id, actor_role, establishment_id, employee_id into v_actor,v_role,v_estab,v_employee_id from public._intervention_actor_context();
  if v_role not in ('manager','saas_admin') then
    if not exists (select 1 from public.permissions p where p.establishment_id=v_estab and p.role=v_role and p.module='pos' and p.can_edit=true) then
      raise exception 'forbidden_pos_checkout';
    end if;
  end if;

  select * into v_i from public.interventions where id=p_intervention_id;
  if not found then raise exception 'intervention_not_found'; end if;
  if v_i.establishment_id <> v_estab then raise exception 'forbidden_establishment'; end if;
  if v_i.status <> 'a_encaisser' then raise exception 'invalid_status_for_checkout'; end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'product_id',it.product_id,'service_id',it.service_id,'label',it.label,'quantity',it.quantity,
    'unit_price',it.unit_price,'tax_rate',it.tax_rate,'discount',it.discount_amount,'kind',it.kind,
    'line_total',it.line_total
  ) order by it.created_at),'[]'::jsonb) into v_items
  from public.intervention_items it where it.intervention_id=v_i.id;

  return jsonb_build_object('ok',true,'intervention',jsonb_build_object(
    'id',v_i.id,'reference_code',v_i.reference_code,'status',v_i.status,
    'client_id',v_i.client_id,'vehicle_id',v_i.vehicle_id,'work_order_id',v_i.work_order_id,
    'parts_total',v_i.parts_total,'labor_total',v_i.labor_total,'tax_total',v_i.tax_total,
    'discount_total',v_i.discount_total,'grand_total',v_i.grand_total
  ),'items',v_items);
end; $$;

create or replace function public.pos_checkout_intervention(
  p_intervention_id uuid, p_reference text, p_payments jsonb
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid; v_role public.user_role; v_estab uuid; v_employee_id uuid;
  v_i public.interventions%rowtype;
  v_items jsonb;
  v_sale_id uuid;
  v_existing_sale uuid;
  v_now timestamptz := clock_timestamp();
begin
  select actor_profile_id, actor_role, establishment_id, employee_id into v_actor,v_role,v_estab,v_employee_id from public._intervention_actor_context();
  if v_role not in ('manager','saas_admin') then
    if not exists (select 1 from public.permissions p where p.establishment_id=v_estab and p.role=v_role and p.module='pos' and p.can_edit=true) then
      raise exception 'forbidden_pos_checkout';
    end if;
  end if;
  if p_reference is null or btrim(p_reference) = '' then raise exception 'reference_required'; end if;

  select * into v_i from public.interventions where id=p_intervention_id for update;
  if not found then raise exception 'intervention_not_found'; end if;
  if v_i.establishment_id <> v_estab then raise exception 'forbidden_establishment'; end if;

  if v_i.status = 'payee' and v_i.sale_id is not null then
    return jsonb_build_object('ok',true,'idempotent',true,'sale_id',v_i.sale_id,'status','payee');
  end if;
  if v_i.status <> 'a_encaisser' then raise exception 'invalid_status_for_payment'; end if;
  if v_i.sale_id is not null then raise exception 'intervention_already_linked_to_sale'; end if;

  -- Idempotence guard on reference (same establishment). If same sale already exists, do not create a second one.
  select id into v_existing_sale from public.sales where establishment_id = v_estab and reference = btrim(p_reference) limit 1;
  if v_existing_sale is not null then
    -- if this intervention was already linked to that sale, return idempotent; otherwise conflict
    if exists (select 1 from public.interventions i2 where i2.sale_id = v_existing_sale and i2.id <> v_i.id) then
      raise exception 'reference_already_used_by_other_sale';
    end if;
    update public.interventions set status='payee', sale_id=v_existing_sale, paid_at=v_now, updated_at=v_now
    where id=v_i.id and sale_id is null;
    insert into public.intervention_time_events(intervention_id,establishment_id,employee_id,actor_profile_id,event_type,occurred_at,meta)
    values (v_i.id,v_i.establishment_id,v_i.employee_id,v_actor,'pay',v_now,jsonb_build_object('sale_id',v_existing_sale,'reference',p_reference,'idempotent',true));
    return jsonb_build_object('ok',true,'idempotent',true,'sale_id',v_existing_sale,'status','payee');
  end if;

  -- Build items server-side only (prices frozen in DB)
  select coalesce(jsonb_agg(jsonb_build_object(
    'product_id',it.product_id,'service_id',it.service_id,'label',it.label,'quantity',it.quantity,
    'unit_price',it.unit_price,'tax_rate',it.tax_rate,'discount',it.discount_amount
  ) order by it.created_at),'[]'::jsonb) into v_items
  from public.intervention_items it where it.intervention_id = v_i.id;
  if jsonb_array_length(v_items) = 0 then raise exception 'intervention_empty'; end if;

  -- SAME TRANSACTION: create_pos_sale_v2 recalcs/validates/locks stock/creates sale+items+payments+movements
  v_sale_id := public.create_pos_sale_v2(p_reference, v_i.client_id, v_i.vehicle_id, v_i.work_order_id, v_items, p_payments);

  update public.interventions set status='payee', sale_id=v_sale_id, paid_at=v_now, updated_at=v_now
  where id=v_i.id and sale_id is null;
  if not found then raise exception 'intervention_payment_conflict'; end if;

  insert into public.intervention_time_events(intervention_id,establishment_id,employee_id,actor_profile_id,event_type,occurred_at,meta)
  values (v_i.id,v_i.establishment_id,v_i.employee_id,v_actor,'pay',v_now,jsonb_build_object('sale_id',v_sale_id,'reference',p_reference));

  return jsonb_build_object('ok',true,'sale_id',v_sale_id,'status','payee');
end; $$;

create or replace function public.intervention_cancel(p_intervention_id uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid; v_role public.user_role; v_estab uuid; v_employee_id uuid;
  v_i public.interventions%rowtype; v_now timestamptz := clock_timestamp();
begin
  select actor_profile_id, actor_role, establishment_id, employee_id into v_actor,v_role,v_estab,v_employee_id from public._intervention_actor_context();
  if v_role not in ('manager','saas_admin') then raise exception 'manager_only'; end if;
  if p_reason is null or btrim(p_reason)='' then raise exception 'cancel_reason_required'; end if;

  select * into v_i from public.interventions where id=p_intervention_id for update;
  if not found then raise exception 'intervention_not_found'; end if;
  if v_i.establishment_id <> v_estab and v_role <> 'saas_admin' then raise exception 'forbidden_establishment'; end if;
  if v_i.status in ('payee','annulee') then raise exception 'invalid_status_for_cancel'; end if;

  update public.interventions
  set status='annulee', cancelled_at=v_now, cancelled_by=v_actor, cancel_reason=btrim(p_reason), updated_at=v_now
  where id=v_i.id;

  insert into public.intervention_time_events(intervention_id,establishment_id,employee_id,actor_profile_id,event_type,occurred_at,meta)
  values (v_i.id,v_i.establishment_id,v_i.employee_id,v_actor,'cancel',v_now,jsonb_build_object('reason',btrim(p_reason)));

  return jsonb_build_object('ok',true,'status','annulee');
end; $$;

-- =========================
-- RLS
-- =========================
alter table public.intervention_daily_counters enable row level security;
alter table public.interventions enable row level security;
alter table public.intervention_items enable row level security;
alter table public.intervention_time_events enable row level security;

drop policy if exists intervention_counters_select on public.intervention_daily_counters;
drop policy if exists interventions_select on public.interventions;
drop policy if exists intervention_items_select on public.intervention_items;
drop policy if exists intervention_events_select on public.intervention_time_events;

-- Counters: manager/saas_admin of same establishment only.
create policy intervention_counters_select on public.intervention_daily_counters
for select to authenticated
using (
  establishment_id = public.current_establishment_id()
  and (
    public.is_saas_admin()
    or exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.is_active = true and p.role = 'manager'
        and p.establishment_id = intervention_daily_counters.establishment_id
    )
  )
);

-- Interventions: manager sees all estab; employee sees own; any role with POS can_edit sees a_encaisser (cashier flow); saas_admin per admin.
create policy interventions_select on public.interventions
for select to authenticated
using (
  establishment_id = public.current_establishment_id()
  and (
    public.is_saas_admin()
    or exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.is_active = true and p.establishment_id = interventions.establishment_id
      and (
        p.role = 'manager'
        or exists (select 1 from public.employees e where e.id = interventions.employee_id and e.profile_id = auth.uid())
        or (
          interventions.status = 'a_encaisser'
          and exists (
            select 1 from public.permissions perm
            where perm.establishment_id = interventions.establishment_id
              and perm.role = p.role and perm.module = 'pos' and perm.can_edit = true
          )
        )
      )
    )
  )
);

create policy intervention_items_select on public.intervention_items
for select to authenticated
using (
  exists (
    select 1 from public.interventions i
    where i.id = intervention_items.intervention_id
      and i.establishment_id = public.current_establishment_id()
      and (
        public.is_saas_admin()
        or exists (
          select 1 from public.profiles p
          where p.id = auth.uid() and p.is_active = true and p.establishment_id = i.establishment_id
          and (
            p.role = 'manager'
            or exists (select 1 from public.employees e where e.id = i.employee_id and e.profile_id = auth.uid())
            or (
              i.status = 'a_encaisser'
              and exists (
                select 1 from public.permissions perm
                where perm.establishment_id = i.establishment_id
                  and perm.role = p.role and perm.module = 'pos' and perm.can_edit = true
              )
            )
          )
        )
      )
  )
);

create policy intervention_events_select on public.intervention_time_events
for select to authenticated
using (
  exists (
    select 1 from public.interventions i
    where i.id = intervention_time_events.intervention_id
      and i.establishment_id = public.current_establishment_id()
      and (
        public.is_saas_admin()
        or exists (
          select 1 from public.profiles p
          where p.id = auth.uid() and p.is_active = true and p.establishment_id = i.establishment_id
          and (
            p.role = 'manager'
            or exists (select 1 from public.employees e where e.id = i.employee_id and e.profile_id = auth.uid())
          )
        )
      )
  )
);

-- =========================
-- REVOKE / GRANT (explicit)
-- =========================
revoke all on table public.intervention_daily_counters from public, anon, authenticated;
revoke all on table public.interventions from public, anon, authenticated;
revoke all on table public.intervention_items from public, anon, authenticated;
revoke all on table public.intervention_time_events from public, anon, authenticated;

grant select on table public.intervention_daily_counters to authenticated;
grant select on table public.interventions to authenticated;
grant select on table public.intervention_items to authenticated;
grant select on table public.intervention_time_events to authenticated;

-- helpers / trigger function: no client execute
revoke all on function public._intervention_actor_context() from public, anon, authenticated;
revoke all on function public._intervention_recalc(uuid) from public, anon, authenticated;
revoke all on function public._interventions_touch_updated_at() from public, anon, authenticated;

-- RPC functions
revoke all on function public.intervention_create(uuid,uuid,text,text) from public, anon;
revoke all on function public.intervention_update(uuid,uuid,uuid,text,text) from public, anon;
revoke all on function public.intervention_add_item(uuid,uuid,numeric) from public, anon;
revoke all on function public.intervention_update_item(uuid,numeric) from public, anon;
revoke all on function public.intervention_remove_item(uuid) from public, anon;
revoke all on function public.intervention_set_labor(uuid,text,numeric,numeric) from public, anon;
revoke all on function public.intervention_timer_start(uuid) from public, anon;
revoke all on function public.intervention_timer_pause(uuid) from public, anon;
revoke all on function public.intervention_timer_resume(uuid) from public, anon;
revoke all on function public.intervention_timer_finish(uuid) from public, anon;
revoke all on function public.intervention_submit_to_cashier(uuid) from public, anon;
revoke all on function public.intervention_get_checkout_payload(uuid) from public, anon;
revoke all on function public.pos_checkout_intervention(uuid,text,jsonb) from public, anon;
revoke all on function public.intervention_cancel(uuid,text) from public, anon;

grant execute on function public.intervention_create(uuid,uuid,text,text) to authenticated;
grant execute on function public.intervention_update(uuid,uuid,uuid,text,text) to authenticated;
grant execute on function public.intervention_add_item(uuid,uuid,numeric) to authenticated;
grant execute on function public.intervention_update_item(uuid,numeric) to authenticated;
grant execute on function public.intervention_remove_item(uuid) to authenticated;
grant execute on function public.intervention_set_labor(uuid,text,numeric,numeric) to authenticated;
grant execute on function public.intervention_timer_start(uuid) to authenticated;
grant execute on function public.intervention_timer_pause(uuid) to authenticated;
grant execute on function public.intervention_timer_resume(uuid) to authenticated;
grant execute on function public.intervention_timer_finish(uuid) to authenticated;
grant execute on function public.intervention_submit_to_cashier(uuid) to authenticated;
grant execute on function public.intervention_get_checkout_payload(uuid) to authenticated;
grant execute on function public.pos_checkout_intervention(uuid,text,jsonb) to authenticated;
grant execute on function public.intervention_cancel(uuid,text) to authenticated;

commit;
