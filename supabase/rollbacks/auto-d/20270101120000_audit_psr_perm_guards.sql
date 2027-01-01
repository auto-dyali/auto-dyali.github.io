-- AUTO DYALI — Rollback de 20270101120000_audit_psr_perm_guards.sql
-- Retire les policies restrictives, le helper et restaure create_pos_sale_v2
-- dans sa version d'origine (sans la garde pos:create).

drop policy if exists audit_psr_products_insert_guard on public.products;
drop policy if exists audit_psr_products_update_guard on public.products;
drop policy if exists audit_psr_products_delete_guard on public.products;
drop policy if exists audit_psr_stock_movements_insert_guard on public.stock_movements;
drop policy if exists audit_psr_stock_movements_update_guard on public.stock_movements;
drop policy if exists audit_psr_stock_movements_delete_guard on public.stock_movements;
drop policy if exists audit_psr_sales_insert_guard on public.sales;
drop policy if exists audit_psr_sales_update_guard on public.sales;
drop policy if exists audit_psr_sales_delete_guard on public.sales;
drop policy if exists audit_psr_sale_items_insert_guard on public.sale_items;
drop policy if exists audit_psr_sale_items_update_guard on public.sale_items;
drop policy if exists audit_psr_sale_items_delete_guard on public.sale_items;
drop policy if exists audit_psr_payments_insert_guard on public.payments;
drop policy if exists audit_psr_payments_update_guard on public.payments;
drop policy if exists audit_psr_payments_delete_guard on public.payments;
drop policy if exists audit_psr_employees_insert_guard on public.employees;
drop policy if exists audit_psr_employees_update_guard on public.employees;
drop policy if exists audit_psr_employees_delete_guard on public.employees;
drop policy if exists audit_psr_establishments_update_guard on public.establishments;
drop policy if exists audit_psr_establishments_delete_guard on public.establishments;
drop policy if exists audit_psr_clients_insert_guard on public.clients;
drop policy if exists audit_psr_clients_update_guard on public.clients;
drop policy if exists audit_psr_clients_delete_guard on public.clients;
drop policy if exists audit_psr_vehicles_insert_guard on public.vehicles;
drop policy if exists audit_psr_vehicles_update_guard on public.vehicles;
drop policy if exists audit_psr_vehicles_delete_guard on public.vehicles;
drop policy if exists audit_psr_suppliers_insert_guard on public.suppliers;
drop policy if exists audit_psr_suppliers_update_guard on public.suppliers;
drop policy if exists audit_psr_suppliers_delete_guard on public.suppliers;

drop function if exists public.audit_psr_has_permission(text, text);

CREATE OR REPLACE FUNCTION public.create_pos_sale_v2(p_reference text, p_client_id uuid, p_vehicle_id uuid, p_work_order_id uuid, p_items jsonb, p_payments jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_est       uuid := public.current_establishment_id();
  v_role      public.user_role := public.autoplus_current_role();
  v_sale      uuid;
  v_item      jsonb;
  v_pay       jsonb;
  v_product   uuid;
  v_produit_ok boolean;
  v_client_ok boolean;
  v_vehicule_ok boolean;
  v_qty       numeric;
  v_qty_int   integer;
  v_stock_actuel numeric;
  v_ligne_brut   numeric;
  v_ligne_remise numeric;
  v_ligne_nette  numeric;
  v_ht_nette  numeric := 0;
  v_remise    numeric := 0;
  v_tva       numeric := 0;
  v_total     numeric;
  v_recu      numeric := 0;
  v_paye      numeric;
  v_statut    public.sale_status;
begin
  if v_est is null then
    raise exception 'Établissement introuvable pour cet utilisateur.';
  end if;
  if v_role is null then
    raise exception 'Rôle utilisateur introuvable.';
  end if;
  if jsonb_array_length(coalesce(p_items, '[]'::jsonb)) = 0 then
    raise exception 'Le panier ne contient aucune ligne.';
  end if;

  for v_item in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    v_qty := coalesce((v_item->>'quantity')::numeric, 1);
    if v_qty <= 0 then raise exception 'Quantité invalide.'; end if;
    if coalesce((v_item->>'unit_price')::numeric, 0) < 0 then raise exception 'Prix unitaire invalide.'; end if;
    v_ligne_brut  := round(v_qty * (v_item->>'unit_price')::numeric, 2);
    v_ligne_remise := coalesce((v_item->>'discount')::numeric, 0);
    if v_ligne_remise < 0 or v_ligne_remise > v_ligne_brut then
      raise exception 'Remise de ligne invalide.';
    end if;
    v_ligne_nette := v_ligne_brut - v_ligne_remise;
    v_ht_nette := v_ht_nette + v_ligne_nette;
    v_remise := v_remise + v_ligne_remise;
    v_tva := v_tva + round(v_ligne_nette * coalesce((v_item->>'tax_rate')::numeric, 20) / 100.0, 2);
  end loop;
  v_total := round(v_ht_nette + v_tva, 2);

  for v_pay in select * from jsonb_array_elements(coalesce(p_payments, '[]'::jsonb)) loop
    if coalesce((v_pay->>'amount')::numeric, 0) < 0 then raise exception 'Règlement négatif interdit.'; end if;
    if coalesce(v_pay->>'status', '') <> 'en_attente' then
      v_recu := v_recu + coalesce((v_pay->>'amount')::numeric, 0);
    end if;
  end loop;

  if v_recu > v_total then
    raise exception 'Paiement excédentaire : le montant des règlements (%) dépasse le total de la vente (%).', v_recu, v_total;
  end if;
  v_paye := least(v_recu, v_total);

  v_statut := case
    when v_paye >= v_total then 'paid'::public.sale_status
    when v_paye > 0 then 'partial'::public.sale_status
    else 'open'::public.sale_status
  end;

  if v_statut = 'open' and p_client_id is null then
    raise exception 'Un client est obligatoire pour une vente à crédit.';
  end if;
  if (v_remise > 0 or v_statut = 'open')
     and v_role not in ('manager', 'saas_admin')
     and not exists (
       select 1 from public.permissions pe
        where pe.establishment_id = v_est
          and pe.role = v_role and pe.module = 'pos' and pe.can_edit
     ) then
    raise exception 'Permission refusée : remise ou vente à crédit non autorisée (module POS).';
  end if;

  if p_client_id is not null then
    select count(*) > 0 into v_client_ok from public.clients where id = p_client_id and establishment_id = v_est;
    if not v_client_ok then
      raise exception 'Client introuvable ou appartient à un autre établissement.';
    end if;
  end if;
  if p_vehicle_id is not null then
    select count(*) > 0 into v_vehicule_ok from public.vehicles where id = p_vehicle_id and establishment_id = v_est;
    if not v_vehicule_ok then
      raise exception 'Véhicule introuvable ou appartient à un autre établissement.';
    end if;
  end if;
  if p_work_order_id is not null then
    select count(*) > 0 into v_vehicule_ok from public.work_orders where id = p_work_order_id and establishment_id = v_est;
    if not v_vehicule_ok then
      raise exception 'Ordre de travail introuvable ou appartient à un autre établissement.';
    end if;
  end if;

  insert into public.sales
    (establishment_id, client_id, vehicle_id, work_order_id, reference, status,
     subtotal, discount, tax_total, total, paid_total)
  values
    (v_est, p_client_id, p_vehicle_id, p_work_order_id, p_reference, v_statut,
     v_ht_nette, v_remise, v_tva, v_total, v_paye)
  returning id into v_sale;

  for v_item in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    v_product := nullif(v_item->>'product_id', '')::uuid;
    if v_product is not null then
      select count(*) > 0 into v_produit_ok from public.products where id = v_product and establishment_id = v_est;
      if not v_produit_ok then
        raise exception 'Produit introuvable ou appartient à un autre établissement.';
      end if;
    end if;
    v_qty := coalesce((v_item->>'quantity')::numeric, 1);
    v_qty_int := greatest(0, round(v_qty))::integer;

    insert into public.sale_items
      (establishment_id, sale_id, product_id, service_id, label,
       quantity, unit_price, tax_rate, discount)
    values
      (v_est, v_sale, v_product, nullif(v_item->>'service_id', '')::uuid,
       coalesce(v_item->>'label', ''),
       v_qty, coalesce((v_item->>'unit_price')::numeric, 0),
       coalesce((v_item->>'tax_rate')::numeric, 20),
       coalesce((v_item->>'discount')::numeric, 0));

    if v_product is not null and v_qty > 0 then
      select stock into v_stock_actuel from public.products where id = v_product and establishment_id = v_est for update;
      if v_stock_actuel < v_qty then
        raise exception 'Stock insuffisant pour le produit %.', v_product;
      end if;
      insert into public.stock_movements
        (establishment_id, product_id, direction, quantity, reference, actor_id)
      values
        (v_est, v_product, 'out', v_qty, p_reference, auth.uid());
      update public.products
         set stock = stock - v_qty
       where id = v_product and establishment_id = v_est;
    end if;
  end loop;

  for v_pay in select * from jsonb_array_elements(coalesce(p_payments, '[]'::jsonb)) loop
    if coalesce((v_pay->>'amount')::numeric, 0) > 0 then
      insert into public.payments
        (establishment_id, sale_id, method, amount, received_by)
      values
        (v_est, v_sale, (v_pay->>'method')::public.payment_method,
         (v_pay->>'amount')::numeric, auth.uid());
    end if;
  end loop;

  return v_sale;
end;
$function$;

