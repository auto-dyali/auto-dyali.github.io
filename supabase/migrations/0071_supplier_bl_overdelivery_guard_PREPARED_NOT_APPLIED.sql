-- 0071_supplier_bl_overdelivery_guard_PREPARED_NOT_APPLIED.sql
-- ACHATS PRO: garde-fou serveur anti-dépassement BL (PREPARED / NOT APPLIÉ)
-- Objectif: bloquer côté DB les dépassements de quantité acceptée sur une ligne de commande
-- (BC ou commande directe), même en cas de validation concurrente.
-- NE PAS APPLIQUER SANS GO EXPLICITE (STAGING d'abord).

begin;

create or replace function public.guard_supplier_bl_item_overdelivery()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ordered numeric(14,3);
  v_po_id uuid;
  v_establishment_id uuid;
  v_already_accepted numeric(14,3);
  v_new_accepted numeric(14,3);
  v_dn_status text;
begin
  if new.purchase_order_item_id is null then
    return new;
  end if;

  select i.quantity, i.purchase_order_id, i.establishment_id
    into v_ordered, v_po_id, v_establishment_id
  from public.purchase_order_items i
  where i.id = new.purchase_order_item_id
  for update;

  if not found then
    raise exception 'Ligne commande introuvable pour le contrôle de reliquat.';
  end if;

  if new.establishment_id is distinct from v_establishment_id then
    raise exception 'Incohérence établissement sur ligne BL (contrôle reliquat).';
  end if;

  select dn.status into v_dn_status
  from public.supplier_delivery_notes dn
  where dn.id = new.delivery_note_id;

  if v_dn_status = 'annule' then
    return new;
  end if;

  select coalesce(sum(sdni.quantity_accepted), 0)
    into v_already_accepted
  from public.supplier_delivery_note_items sdni
  join public.supplier_delivery_notes dn on dn.id = sdni.delivery_note_id
  where sdni.purchase_order_item_id = new.purchase_order_item_id
    and dn.status <> 'annule'
    and (tg_op = 'INSERT' or sdni.id <> new.id);

  v_new_accepted := coalesce(v_already_accepted, 0) + coalesce(new.quantity_accepted, 0);

  if v_new_accepted > coalesce(v_ordered, 0) then
    raise exception 'Dépassement reliquat: accepté cumulé (%) > commandé (%) pour cette ligne.', v_new_accepted, v_ordered;
  end if;

  if coalesce(new.quantity_accepted,0) + coalesce(new.quantity_rejected,0) > coalesce(new.quantity_delivered,0) then
    raise exception 'Quantité incohérente: accepté + refusé dépasse livré.';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_guard_supplier_bl_item_overdelivery on public.supplier_delivery_note_items;
create trigger trg_guard_supplier_bl_item_overdelivery
before insert or update of quantity_accepted, quantity_rejected, quantity_delivered, purchase_order_item_id, delivery_note_id
on public.supplier_delivery_note_items
for each row
execute function public.guard_supplier_bl_item_overdelivery();

commit;

-- Rollback manuel (si besoin):
-- begin;
-- drop trigger if exists trg_guard_supplier_bl_item_overdelivery on public.supplier_delivery_note_items;
-- drop function if exists public.guard_supplier_bl_item_overdelivery();
-- commit;
