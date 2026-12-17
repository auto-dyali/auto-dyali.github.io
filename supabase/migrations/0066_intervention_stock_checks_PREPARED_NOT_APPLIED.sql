-- 0066_intervention_stock_checks_PREPARED_NOT_APPLIED.sql
-- PREPARED ONLY — DO NOT APPLY IN PRODUCTION WITHOUT EXACT SHA256 + EXPLICIT GO.
-- Purpose: server-side stock availability checks for intervention items.
-- Depends on: 0061, 0064.
-- Notes:
-- - Adds stock check on add/update item (blocks insufficient available stock).
-- - Does NOT reserve stock (reservation would require schema/RPC changes + conflict UX).
-- - Final atomic stock deduction remains at pos_checkout_intervention -> create_pos_sale_v2.

begin;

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
  if coalesce(v_p.stock,0) < p_quantity then raise exception 'insufficient_stock'; end if;
  insert into public.intervention_items(intervention_id,establishment_id,kind,product_id,service_id,label,quantity,unit_price,tax_rate,discount_amount,line_total)
  values (v_i.id,v_estab,'piece',v_p.id,null,v_p.name,p_quantity,coalesce(v_p.sale_price,0),coalesce(v_p.tax_rate,20),0,round(p_quantity*coalesce(v_p.sale_price,0),2))
  returning id into v_line_id;
  perform public._intervention_recalc(v_i.id);
  return jsonb_build_object('ok',true,'item_id',v_line_id);
end; $$;

create or replace function public.intervention_update_item(p_item_id uuid, p_quantity numeric)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_actor uuid; v_role public.user_role; v_estab uuid; v_employee_id uuid; v_item public.intervention_items%rowtype; v_i public.interventions%rowtype; v_p public.products%rowtype;
begin
  select actor_profile_id, actor_role, establishment_id, employee_id into v_actor,v_role,v_estab,v_employee_id from public._intervention_actor_context();
  if p_quantity is null or p_quantity <= 0 then raise exception 'invalid_quantity'; end if;
  select * into v_item from public.intervention_items where id=p_item_id for update;
  if not found then raise exception 'item_not_found'; end if;
  select * into v_i from public.interventions where id=v_item.intervention_id for update;
  if v_i.establishment_id <> v_estab then raise exception 'forbidden_establishment'; end if;
  if v_role='employee' and v_i.employee_id <> v_employee_id then raise exception 'forbidden_owner'; end if;
  if v_i.status not in ('brouillon','en_cours','en_pause','terminee') then raise exception 'intervention_not_editable'; end if;
  if v_item.kind = 'piece' and v_item.product_id is not null then
    select * into v_p from public.products where id=v_item.product_id and establishment_id=v_estab and is_active=true;
    if not found then raise exception 'product_not_found'; end if;
    if coalesce(v_p.stock,0) < p_quantity then raise exception 'insufficient_stock'; end if;
  end if;
  update public.intervention_items set quantity=p_quantity, line_total=round(p_quantity*unit_price-discount_amount,2), updated_at=now() where id=p_item_id;
  perform public._intervention_recalc(v_i.id);
  return jsonb_build_object('ok',true,'item_id',p_item_id);
end; $$;

revoke all on function public.intervention_add_item(uuid,uuid,numeric) from public, anon;
revoke all on function public.intervention_update_item(uuid,numeric) from public, anon;
grant execute on function public.intervention_add_item(uuid,uuid,numeric) to authenticated;
grant execute on function public.intervention_update_item(uuid,numeric) to authenticated;

commit;
