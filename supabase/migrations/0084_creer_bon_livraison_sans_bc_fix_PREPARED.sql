-- ACHATS PRO — 0084 : correctif creer_bon_livraison (BL sans BC)
-- La version 0079 déclarait "v_po record" assigné uniquement si purchase_order_id
-- était fourni ; le code lisait ensuite v_po.id inconditionnellement → erreur
-- plpgsql "record "v_po" is not assigned yet" pour tout BL sans commande
-- (cas explicitement supporté par la décision 1.1 et le code de l'UI).
-- Correctif minimal : v_po_id uuid nullable ; aucune autre logique modifiée.
-- Aucune modification de données. Idempotent (create or replace).

create or replace function public.creer_bon_livraison(
  p_supplier_id uuid,
  p_payload jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid; v_estab uuid;
  v_fournisseur record;
  v_po_id uuid;
  v_reference text;
  v_bl_id uuid;
  v_l jsonb;
  v_kind text; v_product_id uuid; v_label text;
  v_qd numeric; v_qa numeric; v_qr numeric;
  v_pu numeric; v_tva numeric;
  v_po_item record;
  v_used_po_items uuid[] := '{}'::uuid[];
  v_total numeric := 0;
  v_lines int := 0;
begin
  select out_uid, out_establishment_id into v_uid, v_estab from public._supplier_moderator_context();

  select * into v_fournisseur from public.suppliers
   where id = p_supplier_id and establishment_id = v_estab;
  if v_fournisseur is null then raise exception 'Fournisseur introuvable ou hors établissement.'; end if;

  -- Commande associée (BC ou commande directe) : obligatoire si fournie,
  -- jamais inventée. Un BL sans commande reste possible (p_payload sans
  -- purchase_order_id) ; sa réception passera par la CD de rapprochement.
  v_po_id := null;
  if nullif(p_payload->>'purchase_order_id','') is not null then
    select p.id into v_po_id
      from public.purchase_orders p
     where p.id = (p_payload->>'purchase_order_id')::uuid
       and p.establishment_id = v_estab
       and p.supplier_id = p_supplier_id
       and p.status <> 'cancelled'
     for update;
    if v_po_id is null then
      raise exception 'Commande associée introuvable, hors établissement/fournisseur, ou annulée.';
    end if;
  end if;

  v_reference := 'BL-' || to_char(now(),'YYYY') || '-' || lpad((floor(random()*100000))::int::text, 5, '0');

  insert into public.supplier_delivery_notes
    (establishment_id, supplier_id, purchase_order_id, internal_reference, supplier_reference,
     document_date, status, notes, barcode_value, created_by)
  values (
    v_estab, p_supplier_id, v_po_id, v_reference,
    nullif(btrim(coalesce(p_payload->>'supplier_reference','')),''),
    nullif(p_payload->>'document_date','')::date,
    'enregistre',
    nullif(p_payload->>'notes',''),
    nullif(btrim(coalesce(p_payload->>'barcode','')),''),
    v_uid
  ) returning id into v_bl_id;

  for v_l in select * from jsonb_array_elements(coalesce(p_payload->'lines','[]'::jsonb))
  loop
    v_kind := coalesce(v_l->>'kind','product');
    v_label := btrim(coalesce(v_l->>'label',''));
    v_qd := coalesce((v_l->>'quantity_delivered')::numeric, 0);
    v_qa := coalesce((v_l->>'quantity_accepted')::numeric, 0);
    v_qr := coalesce((v_l->>'quantity_refused')::numeric, 0);
    v_pu := coalesce((v_l->>'unit_price')::numeric, 0);
    v_tva := coalesce((v_l->>'tva_pct')::numeric, 0);
    if v_label = '' then raise exception 'Ligne BL sans désignation.'; end if;
    if v_qd < 0 or v_qa < 0 or v_qr < 0 or v_pu < 0 then raise exception 'Ligne "%": quantités/prix négatifs interdits.', v_label; end if;
    if v_qd + v_qa + v_qr <= 0 then raise exception 'Ligne "%": aucune quantité.', v_label; end if;
    if v_tva < 0 or v_tva > 100 then raise exception 'Ligne "%": TVA invalide.', v_label; end if;

    if v_kind = 'product' then
      v_product_id := nullif(v_l->>'product_id','')::uuid;
      if v_product_id is null then
        raise exception 'Ligne produit "%": produit du catalogue STOCK obligatoire.', v_label;
      end if;
      if not exists (select 1 from public.products pr
                      where pr.id = v_product_id and pr.establishment_id = v_estab) then
        raise exception 'Ligne "%": produit hors catalogue STOCK de l''établissement.', v_label;
      end if;
    elsif v_kind = 'service' then
      v_product_id := null;
    else
      raise exception 'Ligne "%": type invalide (product/service).', v_label;
    end if;

    -- Liaison automatique à la ligne de commande (même produit, non encore
    -- reliée sur ce BL ni sur une ligne sœur de cet insert) : active le
    -- contrôle de reliquat (trigger 0071).
    v_po_item := null;
    if v_po_id is not null and v_product_id is not null then
      select poi.* into v_po_item
        from public.purchase_order_items poi
       where poi.purchase_order_id = v_po_id
         and poi.product_id = v_product_id
         and not (poi.id = any(v_used_po_items))
         and not exists (
           select 1 from public.supplier_delivery_note_items sdni
            where sdni.purchase_order_item_id = poi.id
              and sdni.delivery_note_id = v_bl_id
         )
       order by poi.id
         for update of poi;
      if v_po_item.id is not null then
        v_used_po_items := v_used_po_items || v_po_item.id;
      end if;
    end if;

    insert into public.supplier_delivery_note_items
      (establishment_id, delivery_note_id, purchase_order_item_id, product_id, label,
       quantity_ordered, quantity_delivered, quantity_accepted, quantity_rejected,
       unit_price, tva_pct, discrepancy_status, notes)
    values (
      v_estab, v_bl_id, v_po_item.id, v_product_id, v_label,
      case when v_po_item.id is not null
           then greatest(0, v_po_item.quantity - coalesce(v_po_item.received_quantity,0))
           else 0 end,
      v_qd, v_qa, v_qr, v_pu, v_tva,
      case when v_qr > 0 or btrim(coalesce(v_l->>'anomaly','')) <> '' then 'partiel' else 'a_controler' end,
      nullif(btrim(coalesce(v_l->>'anomaly','')),'')
    );
    v_lines := v_lines + 1;
  end loop;

  return jsonb_build_object('ok', true, 'id', v_bl_id, 'internal_reference', v_reference, 'lines', v_lines);
exception
  when unique_violation then
    raise exception 'Doublon BL : référence fournisseur ou référence interne déjà existante.';
end;
$$;

revoke all on function public.creer_bon_livraison(uuid, jsonb) from public;
revoke execute on function public.creer_bon_livraison(uuid, jsonb) from anon;
grant execute on function public.creer_bon_livraison(uuid, jsonb) to authenticated;
