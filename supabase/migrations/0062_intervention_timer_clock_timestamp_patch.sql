-- 0062_intervention_timer_clock_timestamp_patch.sql
-- CORRECTIF versionné: aligne submit/checkout/cancel sur clock_timestamp() (cohérent avec patch timer 0061 staging)
-- À appliquer uniquement après 0061. N'applique pas 0061 une seconde fois.
begin;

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
  select id into v_existing_sale from public.sales where establishment_id = v_estab and reference = btrim(p_reference) limit 1;
  if v_existing_sale is not null then
    if exists (select 1 from public.interventions i2 where i2.sale_id = v_existing_sale and i2.id <> v_i.id) then
      raise exception 'reference_already_used_by_other_sale';
    end if;
    update public.interventions set status='payee', sale_id=v_existing_sale, paid_at=v_now, updated_at=v_now
    where id=v_i.id and sale_id is null;
    insert into public.intervention_time_events(intervention_id,establishment_id,employee_id,actor_profile_id,event_type,occurred_at,meta)
    values (v_i.id,v_i.establishment_id,v_i.employee_id,v_actor,'pay',v_now,jsonb_build_object('sale_id',v_existing_sale,'reference',p_reference,'idempotent',true));
    return jsonb_build_object('ok',true,'idempotent',true,'sale_id',v_existing_sale,'status','payee');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'product_id',it.product_id,'service_id',it.service_id,'label',it.label,'quantity',it.quantity,
    'unit_price',it.unit_price,'tax_rate',it.tax_rate,'discount',it.discount_amount
  ) order by it.created_at),'[]'::jsonb) into v_items
  from public.intervention_items it where it.intervention_id = v_i.id;
  if jsonb_array_length(v_items) = 0 then raise exception 'intervention_empty'; end if;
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

commit;
