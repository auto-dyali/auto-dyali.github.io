-- 0079_supplier_documentary_creation_rpcs_PREPARED_NOT_APPLIED.sql
-- ACHATS PRO: RPC transactionnelles de création documentaire + CD de
-- rapprochement depuis BL (décisions métier 1.1 et 1.5).
-- PREPARED ONLY. Ne pas appliquer sans GO explicite (STAGING d'abord).
--
-- Dépend de : 0001 (purchase_orders/items), 0020 (supplier_returns/items,
--             supplier_invoices), 0059 (BL, réceptions, avoirs),
--             0060 (supplier_documents), 0065 (order_kind/source_channel/
--             ordered_by_name), 0072 (supplier_invoice_items),
--             0073 (linked_bl_id/linked_reception_id), 0074 (tva_pct BL),
--             0075 (delivery_note_id facture), 0077 (invoice_receptions).
--
-- Garanties (décision 1.5) : chaque création d'entête + lignes réussit
-- entièrement ou est annulée entièrement (atomicité PostgreSQL native des
-- fonctions). Contrôle d'établissement, rôle Manager/Super Admin, produits
-- réels de l'établissement uniquement (aucun produit fictif), services/frais
-- avec product_id null, erreurs explicites.
--
-- Correctifs additifs inclus (nécessité démontrée) :
--   - purchase_orders.created_by (traçabilité utilisateur, décision §2.1) ;
--   - supplier_return_items.discount_pct / tva_pct (colonnes déjà envoyées par
--     l'UI mais absentes du schéma 0020 — bug runtime corrigé).
--
-- NOTE statut CD de rapprochement (décision 1.1) : l'énumération po_status
-- (0001) ne comporte PAS 'ordered' (values: draft, sent, partially_received,
-- received, cancelled). Le statut initial des CD reconstituées est donc
-- 'sent' (libellé UI "Commandée"), équivalent métier de 'ordered'.

begin;

-- ---------------------------------------------------------------------------
-- 0) Colonnes additives de traçabilité
-- ---------------------------------------------------------------------------
alter table public.purchase_orders
  add column if not exists created_by uuid references auth.users(id) on delete set null;

alter table public.supplier_return_items
  add column if not exists discount_pct numeric not null default 0
    check (discount_pct >= 0 and discount_pct <= 100);

alter table public.supplier_return_items
  add column if not exists tva_pct numeric not null default 0
    check (tva_pct >= 0 and tva_pct <= 100);

-- ---------------------------------------------------------------------------
-- 1) Contexte acteur (Manager / Super Admin, profil actif, établissement)
-- ---------------------------------------------------------------------------
create or replace function public._supplier_moderator_context()
returns table(out_uid uuid, out_establishment_id uuid)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_profile record;
begin
  if v_uid is null then raise exception 'Authentification requise.'; end if;
  select p.establishment_id, p.role, p.is_active into v_profile
    from public.profiles p where p.id = v_uid limit 1;
  if v_profile is null or v_profile.is_active is not true then
    raise exception 'Profil inactif ou introuvable.';
  end if;
  if v_profile.role not in ('manager','saas_admin') then
    raise exception 'Rôle non autorisé : action réservée au Manager.';
  end if;
  if v_profile.establishment_id is null then
    raise exception 'Établissement introuvable pour le profil.';
  end if;
  out_uid := v_uid;
  out_establishment_id := v_profile.establishment_id;
end;
$$;

revoke all on function public._supplier_moderator_context() from public;
revoke execute on function public._supplier_moderator_context() from anon;
revoke execute on function public._supplier_moderator_context() from authenticated;

-- ---------------------------------------------------------------------------
-- 2) Créer un bon de commande (BC officiel) — transactionnel
-- ---------------------------------------------------------------------------
create or replace function public.creer_bon_commande(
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
  v_reference text;
  v_po_id uuid;
  v_l jsonb;
  v_kind text;
  v_product_id uuid;
  v_label text;
  v_q numeric; v_pu numeric; v_rem numeric;
  v_total numeric;
  v_lines int := 0;
begin
  select out_uid, out_establishment_id into v_uid, v_estab from public._supplier_moderator_context();

  select * into v_fournisseur from public.suppliers
   where id = p_supplier_id and establishment_id = v_estab;
  if v_fournisseur is null then raise exception 'Fournisseur introuvable ou hors établissement.'; end if;

  v_reference := nullif(btrim(coalesce(p_payload->>'reference','')), '');
  if v_reference is null then
    v_reference := 'BC-' || to_char(now(),'YYYY') || '-' || lpad((floor(random()*100000))::int::text, 5, '0');
  end if;

  insert into public.purchase_orders
    (establishment_id, supplier_id, reference, status, ordered_at, expected_at, notes, total_amount, paid_amount, created_by)
  values (
    v_estab, p_supplier_id, v_reference, 'draft'::public.po_status,
    coalesce(nullif(p_payload->>'ordered_at','')::date, current_date),
    nullif(p_payload->>'expected_at','')::date,
    nullif(p_payload->>'notes',''),
    0, 0, v_uid
  ) returning id into v_po_id;

  for v_l in select * from jsonb_array_elements(coalesce(p_payload->'lines','[]'::jsonb))
  loop
    v_kind := coalesce(v_l->>'kind','product');
    v_label := btrim(coalesce(v_l->>'label',''));
    v_q := coalesce((v_l->>'quantity')::numeric, 0);
    v_pu := coalesce((v_l->>'unit_price')::numeric, 0);
    v_rem := coalesce((v_l->>'discount_pct')::numeric, 0);
    if v_label = '' then raise exception 'Ligne de commande sans désignation.'; end if;
    if v_q <= 0 then raise exception 'Ligne "%": quantité invalide.', v_label; end if;
    if v_pu < 0 or v_rem < 0 or v_rem > 100 then raise exception 'Ligne "%": prix/remise invalide(s).', v_label; end if;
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
    insert into public.purchase_order_items
      (establishment_id, purchase_order_id, product_id, label, quantity, received_quantity, unit_price)
    values (v_estab, v_po_id, v_product_id, v_label, v_q, 0, round(v_pu * (1 - v_rem/100), 2));
    v_lines := v_lines + 1;
  end loop;

  v_total := nullif(p_payload->>'total_amount','')::numeric;
  if v_total is null then
    select coalesce(sum(round((l->>'quantity')::numeric * (l->>'unit_price')::numeric * (1 - coalesce((l->>'discount_pct')::numeric,0)/100)
      * (1 + coalesce((l->>'tva_pct')::numeric,0)/100), 2)),0)
      into v_total
      from jsonb_array_elements(coalesce(p_payload->'lines','[]'::jsonb)) l;
  end if;
  update public.purchase_orders set total_amount = coalesce(v_total,0) where id = v_po_id;

  return jsonb_build_object('ok', true, 'id', v_po_id, 'reference', v_reference, 'lines', v_lines, 'total', coalesce(v_total,0));
exception
  when unique_violation then
    raise exception 'Référence % déjà utilisée pour cet établissement.', v_reference;
end;
$$;

revoke all on function public.creer_bon_commande(uuid, jsonb) from public;
revoke execute on function public.creer_bon_commande(uuid, jsonb) from anon;
grant execute on function public.creer_bon_commande(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 3) Créer une commande directe (achat téléphone/comptoir — PAS un BC fictif)
-- ---------------------------------------------------------------------------
create or replace function public.creer_commande_directe(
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
  v_reference text;
  v_po_id uuid;
  v_l jsonb;
  v_kind text; v_product_id uuid; v_label text;
  v_q numeric; v_pu numeric; v_rem numeric;
  v_total numeric;
  v_lines int := 0;
begin
  select out_uid, out_establishment_id into v_uid, v_estab from public._supplier_moderator_context();

  select * into v_fournisseur from public.suppliers
   where id = p_supplier_id and establishment_id = v_estab;
  if v_fournisseur is null then raise exception 'Fournisseur introuvable ou hors établissement.'; end if;

  v_reference := nullif(btrim(coalesce(p_payload->>'reference','')), '');
  if v_reference is null then
    v_reference := 'CD-' || to_char(now(),'YYYY') || '-' || lpad((floor(random()*100000))::int::text, 5, '0');
  end if;

  insert into public.purchase_orders
    (establishment_id, supplier_id, reference, status, order_kind, source_channel, ordered_by_name,
     ordered_at, expected_at, notes, total_amount, paid_amount, created_by)
  values (
    v_estab, p_supplier_id, v_reference, 'draft'::public.po_status,
    'commande_directe',
    coalesce(nullif(p_payload->>'source_channel',''),'telephone'),
    nullif(btrim(coalesce(p_payload->>'ordered_by_name','')),''),
    coalesce(nullif(p_payload->>'ordered_at','')::date, current_date),
    nullif(p_payload->>'expected_at','')::date,
    nullif(p_payload->>'notes',''),
    0, 0, v_uid
  ) returning id into v_po_id;

  for v_l in select * from jsonb_array_elements(coalesce(p_payload->'lines','[]'::jsonb))
  loop
    v_kind := coalesce(v_l->>'kind','product');
    v_label := btrim(coalesce(v_l->>'label',''));
    v_q := coalesce((v_l->>'quantity')::numeric, 0);
    v_pu := coalesce((v_l->>'unit_price')::numeric, 0);
    v_rem := coalesce((v_l->>'discount_pct')::numeric, 0);
    if v_label = '' then raise exception 'Ligne de commande directe sans désignation.'; end if;
    if v_q <= 0 then raise exception 'Ligne "%": quantité invalide.', v_label; end if;
    if v_pu < 0 or v_rem < 0 or v_rem > 100 then raise exception 'Ligne "%": prix/remise invalide(s).', v_label; end if;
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
    insert into public.purchase_order_items
      (establishment_id, purchase_order_id, product_id, label, quantity, received_quantity, unit_price)
    values (v_estab, v_po_id, v_product_id, v_label, v_q, 0, round(v_pu * (1 - v_rem/100), 2));
    v_lines := v_lines + 1;
  end loop;

  v_total := nullif(p_payload->>'total_amount','')::numeric;
  if v_total is null then
    select coalesce(sum(round((l->>'quantity')::numeric * (l->>'unit_price')::numeric * (1 - coalesce((l->>'discount_pct')::numeric,0)/100)
      * (1 + coalesce((l->>'tva_pct')::numeric,0)/100), 2)),0)
      into v_total
      from jsonb_array_elements(coalesce(p_payload->'lines','[]'::jsonb)) l;
  end if;
  update public.purchase_orders set total_amount = coalesce(v_total,0) where id = v_po_id;

  return jsonb_build_object('ok', true, 'id', v_po_id, 'reference', v_reference, 'lines', v_lines, 'total', coalesce(v_total,0));
exception
  when unique_violation then
    raise exception 'Référence % déjà utilisée pour cet établissement.', v_reference;
end;
$$;

revoke all on function public.creer_commande_directe(uuid, jsonb) from public;
revoke execute on function public.creer_commande_directe(uuid, jsonb) from anon;
grant execute on function public.creer_commande_directe(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 4) Créer un bon de livraison (avec ou sans commande associée)
-- ---------------------------------------------------------------------------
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
  v_po record;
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
  if nullif(p_payload->>'purchase_order_id','') is not null then
    select * into v_po from public.purchase_orders
     where id = (p_payload->>'purchase_order_id')::uuid
       and establishment_id = v_estab
       and supplier_id = p_supplier_id
       and status <> 'cancelled'
     for update;
    if v_po is null then
      raise exception 'Commande associée introuvable, hors établissement/fournisseur, ou annulée.';
    end if;
  end if;

  v_reference := 'BL-' || to_char(now(),'YYYY') || '-' || lpad((floor(random()*100000))::int::text, 5, '0');

  insert into public.supplier_delivery_notes
    (establishment_id, supplier_id, purchase_order_id, internal_reference, supplier_reference,
     document_date, status, notes, barcode_value, created_by)
  values (
    v_estab, p_supplier_id, v_po.id, v_reference,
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
    if v_po.id is not null and v_product_id is not null then
      select poi.* into v_po_item
        from public.purchase_order_items poi
       where poi.purchase_order_id = v_po.id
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

-- ---------------------------------------------------------------------------
-- 5) Créer une facture fournisseur (lignes produits + services, liens
--    commande/BL/réceptions multiples via 0077)
-- ---------------------------------------------------------------------------
create or replace function public.creer_facture_fournisseur(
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
  v_number text;
  v_invoice_id uuid;
  v_l jsonb;
  v_kind text; v_product_id uuid; v_label text;
  v_q numeric; v_pu numeric; v_rem numeric; v_tva_pct numeric;
  v_net numeric; v_tva numeric; v_ttc numeric;
  v_total_calc numeric := 0;
  v_total numeric;
  v_paid numeric;
  v_lines int := 0;
  v_r uuid;
  v_receptions int := 0;
  v_first_reception uuid := null;
begin
  select out_uid, out_establishment_id into v_uid, v_estab from public._supplier_moderator_context();

  select * into v_fournisseur from public.suppliers
   where id = p_supplier_id and establishment_id = v_estab;
  if v_fournisseur is null then raise exception 'Fournisseur introuvable ou hors établissement.'; end if;

  v_number := btrim(coalesce(p_payload->>'number',''));
  if v_number = '' then raise exception 'Numéro de facture requis.'; end if;

  -- Totaux calculés depuis les lignes (source de vérité).
  for v_l in select * from jsonb_array_elements(coalesce(p_payload->'lines','[]'::jsonb))
  loop
    v_q := coalesce((v_l->>'quantity')::numeric, 0);
    v_pu := coalesce((v_l->>'unit_price')::numeric, 0);
    v_rem := coalesce((v_l->>'discount_pct')::numeric, 0);
    v_tva_pct := coalesce((v_l->>'tva_pct')::numeric, 0);
    v_total_calc := v_total_calc + round(v_pu * (1 - v_rem/100) * (1 + v_tva_pct/100), 2);
  end loop;

  v_total := coalesce(nullif(p_payload->>'total','')::numeric, v_total_calc);
  v_paid := coalesce(nullif(p_payload->>'paid_amount','')::numeric, 0);
  if v_paid < 0 then raise exception 'Montant payé négatif interdit.'; end if;
  if v_paid > v_total then raise exception 'Montant payé (%, > total facturé (%). Doublon de paiement ?', v_paid, v_total; end if;

  insert into public.supplier_invoices
    (establishment_id, supplier_id, purchase_order_id, delivery_note_id, reception_id,
     number, invoice_date, due_date, total, paid_amount, status, notes, created_by)
  values (
    v_estab, p_supplier_id,
    nullif(p_payload->>'purchase_order_id','')::uuid,
    nullif(p_payload->>'delivery_note_id','')::uuid,
    (p_payload->'reception_ids')::jsonb ->> 0,
    v_number,
    coalesce(nullif(p_payload->>'invoice_date','')::date, current_date),
    nullif(p_payload->>'due_date','')::date,
    v_total, v_paid,
    coalesce(nullif(p_payload->>'status',''),'a_payer'),
    nullif(p_payload->>'notes',''),
    v_uid
  ) returning id into v_invoice_id;

  -- Correction du lien entête sur les lignes (invoice_id provisoire null).
  update public.supplier_invoice_items set invoice_id = v_invoice_id where invoice_id is null;

  -- (les lignes sont insertées APRÈS l'entête dans la boucle dédiée ci-dessous)
  for v_l in select * from jsonb_array_elements(coalesce(p_payload->'lines','[]'::jsonb))
  loop
    v_kind := coalesce(v_l->>'kind','product');
    v_label := btrim(coalesce(v_l->>'label',''));
    v_q := coalesce((v_l->>'quantity')::numeric, 0);
    v_pu := coalesce((v_l->>'unit_price')::numeric, 0);
    v_rem := coalesce((v_l->>'discount_pct')::numeric, 0);
    v_tva_pct := coalesce((v_l->>'tva_pct')::numeric, 0);
    if v_label = '' then raise exception 'Ligne facture sans désignation.'; end if;
    if v_q <= 0 then raise exception 'Ligne "%": quantité invalide.', v_label; end if;
    if v_pu < 0 or v_rem < 0 or v_rem > 100 or v_tva_pct < 0 or v_tva_pct > 100 then
      raise exception 'Ligne "%": prix/remise/TVA invalide(s).', v_label;
    end if;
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
    v_net := round(v_pu * (1 - v_rem/100), 2);
    v_tva := round(v_net * v_tva_pct/100, 2);
    insert into public.supplier_invoice_items
      (establishment_id, invoice_id, product_id, label, quantity, unit_price, discount_pct, tva_amount, ttc_amount)
    values (v_estab, v_invoice_id, v_product_id, v_label, v_q, v_net, v_rem, v_tva, v_net + v_tva);
    v_lines := v_lines + 1;
  end loop;

  -- Réceptions liées (multiple, décision 1.6) : table de jointure 0077.
  for v_r in select (jsonb_array_elements(coalesce(p_payload->'reception_ids','[]'::jsonb)))::uuid
  loop
    if not exists (
      select 1 from public.supplier_receptions sr
       where sr.id = v_r and sr.establishment_id = v_estab
         and (select supplier_id from public.supplier_invoices where id = v_invoice_id) is not null
         and sr.supplier_id = (select supplier_id from public.supplier_invoices where id = v_invoice_id)
    ) then
      raise exception 'Réception % hors établissement/fournisseur de la facture.', v_r;
    end if;
    insert into public.supplier_invoice_receptions (establishment_id, invoice_id, reception_id)
    values (v_estab, v_invoice_id, v_r)
    on conflict (invoice_id, reception_id) do nothing;
    v_receptions := v_receptions + 1;
    if v_first_reception is null then v_first_reception := v_r; end if;
  end loop;
  if v_first_reception is not null then
    update public.supplier_invoices set reception_id = v_first_reception where id = v_invoice_id;
  end if;

  return jsonb_build_object('ok', true, 'id', v_invoice_id, 'number', v_number,
    'lines', v_lines, 'receptions', v_receptions, 'total', v_total);
exception
  when unique_violation then
    raise exception 'Doublon facture : ce numéro existe déjà pour cet établissement.';
end;
$$;

revoke all on function public.creer_facture_fournisseur(uuid, jsonb) from public;
revoke execute on function public.creer_facture_fournisseur(uuid, jsonb) from anon;
grant execute on function public.creer_facture_fournisseur(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 6) Créer un retour fournisseur (total calculé depuis les lignes)
-- ---------------------------------------------------------------------------
create or replace function public.creer_retour_fournisseur(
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
  v_reference text;
  v_return_id uuid;
  v_l jsonb;
  v_kind text; v_product_id uuid; v_label text;
  v_q numeric; v_pu numeric; v_rem numeric; v_tva numeric;
  v_total_calc numeric := 0;
  v_total numeric;
  v_lines int := 0;
begin
  select out_uid, out_establishment_id into v_uid, v_estab from public._supplier_moderator_context();

  select * into v_fournisseur from public.suppliers
   where id = p_supplier_id and establishment_id = v_estab;
  if v_fournisseur is null then raise exception 'Fournisseur introuvable ou hors établissement.'; end if;

  -- Totaux TTC depuis les lignes (décision §2.6 : montant calculé).
  for v_l in select * from jsonb_array_elements(coalesce(p_payload->'lines','[]'::jsonb))
  loop
    v_q := coalesce((v_l->>'quantity')::numeric, 0);
    v_pu := coalesce((v_l->>'unit_price')::numeric, 0);
    v_rem := coalesce((v_l->>'discount_pct')::numeric, 0);
    v_tva := coalesce((v_l->>'tva_pct')::numeric, 0);
    v_total_calc := v_total_calc + round(v_pu * (1 - v_rem/100) * (1 + v_tva/100) * v_q, 2);
  end loop;
  v_total := coalesce(nullif(p_payload->>'total_amount','')::numeric, v_total_calc);

  v_reference := nullif(btrim(coalesce(p_payload->>'reference','')), '');
  if v_reference is null then
    v_reference := 'RET-' || to_char(now(),'YYYY') || '-' || lpad((floor(random()*100000))::int::text, 5, '0');
  end if;

  insert into public.supplier_returns
    (establishment_id, supplier_id, purchase_order_id, reference, reason, total_amount, status, created_by,
     linked_bl_id, linked_reception_id)
  values (
    v_estab, p_supplier_id,
    nullif(p_payload->>'purchase_order_id','')::uuid,
    v_reference,
    coalesce(btrim(coalesce(p_payload->>'reason','')),''),
    v_total, 'en_attente', v_uid,
    nullif(p_payload->>'linked_bl_id','')::uuid,
    nullif(p_payload->>'linked_reception_id','')::uuid
  ) returning id into v_return_id;

  for v_l in select * from jsonb_array_elements(coalesce(p_payload->'lines','[]'::jsonb))
  loop
    v_kind := coalesce(v_l->>'kind','product');
    v_label := btrim(coalesce(v_l->>'label',''));
    v_q := coalesce((v_l->>'quantity')::numeric, 0);
    v_pu := coalesce((v_l->>'unit_price')::numeric, 0);
    v_rem := coalesce((v_l->>'discount_pct')::numeric, 0);
    v_tva := coalesce((v_l->>'tva_pct')::numeric, 0);
    if v_label = '' then raise exception 'Ligne retour sans désignation.'; end if;
    if v_q <= 0 then raise exception 'Ligne "%": quantité invalide.', v_label; end if;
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
    insert into public.supplier_return_items
      (establishment_id, return_id, product_id, label, quantity, unit_price, discount_pct, tva_pct)
    values (v_estab, v_return_id, v_product_id, v_label, v_q, v_pu, v_rem, v_tva);
    v_lines := v_lines + 1;
  end loop;

  return jsonb_build_object('ok', true, 'id', v_return_id, 'reference', v_reference,
    'lines', v_lines, 'total', v_total);
exception
  when unique_violation then
    raise exception 'Doublon retour : cette référence existe déjà pour cet établissement.';
end;
$$;

revoke all on function public.creer_retour_fournisseur(uuid, jsonb) from public;
revoke execute on function public.creer_retour_fournisseur(uuid, jsonb) from anon;
grant execute on function public.creer_retour_fournisseur(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 7) CD de rapprochement depuis un BL autonome (décision 1.1)
--    Pas de faux BC : véritable commande directe (order_kind
--    'commande_directe', canal 'telephone'), statut 'sent' (l'énumération
--    po_status ne contient pas 'ordered'), stock inchangé (la réception
--    physique reste la seule entrée stock, via RPC v2).
-- ---------------------------------------------------------------------------
create or replace function public.creer_commande_directe_depuis_bl(
  p_delivery_note_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid; v_estab uuid;
  v_bl record;
  v_item record;
  v_reference text;
  v_po_id uuid;
  v_total numeric := 0;
  v_qty numeric;
  v_net numeric;
  v_po_item_id uuid;
  v_lines int := 0;
begin
  select out_uid, out_establishment_id into v_uid, v_estab from public._supplier_moderator_context();

  select * into v_bl from public.supplier_delivery_notes
   where id = p_delivery_note_id and establishment_id = v_estab
   for update;
  if v_bl is null then raise exception 'BL introuvable.'; end if;
  if v_bl.status in ('annule','refuse') then
    raise exception 'BL annulé/refusé : rapprochement impossible.';
  end if;
  if v_bl.purchase_order_id is not null then
    raise exception 'BL déjà lié à une commande (%).', v_bl.purchase_order_id;
  end if;

  -- Au moins une ligne produit réelle est requise (services seuls : total 0
  -- acceptable mais la commande doit porter au moins une ligne).
  if not exists (select 1 from public.supplier_delivery_note_items
                  where delivery_note_id = v_bl.id and establishment_id = v_estab) then
    raise exception 'BL sans lignes : impossible de reconstituer une commande.';
  end if;

  v_reference := 'CD-' || to_char(now(),'YYYY') || '-' || lpad((floor(random()*100000))::int::text, 5, '0');

  insert into public.purchase_orders
    (establishment_id, supplier_id, reference, status, order_kind, source_channel, ordered_by_name,
     ordered_at, notes, total_amount, paid_amount, created_by)
  values (
    v_estab, v_bl.supplier_id, v_reference, 'sent'::public.po_status,
    'commande_directe', 'telephone', null,
    coalesce(v_bl.document_date, current_date),
    'Reconstitution depuis BL ' || v_bl.internal_reference || ' — achat téléphonique (aucun BC officiel).',
    0, 0, v_uid
  ) returning id into v_po_id;

  for v_item in
    select * from public.supplier_delivery_note_items
     where delivery_note_id = v_bl.id and establishment_id = v_estab
     order by id
  loop
    if v_item.product_id is not null and not exists (
      select 1 from public.products pr
       where pr.id = v_item.product_id and pr.establishment_id = v_estab
    ) then
      raise exception 'Ligne BL "%": produit hors catalogue STOCK de l''établissement.', v_item.label;
    end if;
    v_qty := greatest(coalesce(v_item.quantity_delivered,0), coalesce(v_item.quantity_accepted,0), 1);
    v_net := coalesce(v_item.unit_price, 0);
    insert into public.purchase_order_items
      (establishment_id, purchase_order_id, product_id, label, quantity, received_quantity, unit_price)
    values (v_estab, v_po_id, v_item.product_id, v_item.label, v_qty, 0, v_net)
    returning id into v_po_item_id;
    update public.supplier_delivery_note_items
       set purchase_order_item_id = v_po_item_id,
           quantity_ordered = v_qty
     where id = v_item.id;
    v_total := v_total + round(v_qty * v_net * (1 + coalesce(v_item.tva_pct,0)/100), 2);
    v_lines := v_lines + 1;
  end loop;

  update public.purchase_orders set total_amount = v_total where id = v_po_id;
  update public.supplier_delivery_notes set purchase_order_id = v_po_id where id = v_bl.id;

  return jsonb_build_object('ok', true, 'purchase_order_id', v_po_id,
    'reference', v_reference, 'lines', v_lines, 'total', v_total);
exception
  when unique_violation then
    raise exception 'Référence % déjà utilisée pour cet établissement.', v_reference;
end;
$$;

revoke all on function public.creer_commande_directe_depuis_bl(uuid) from public;
revoke execute on function public.creer_commande_directe_depuis_bl(uuid) from anon;
grant execute on function public.creer_commande_directe_depuis_bl(uuid) to authenticated;

commit;

-- Rollback manuel (si besoin) : voir en-tête de chaque bloc ; les colonnes
-- additives (created_by, discount_pct, tva_pct) se suppriment par
-- ALTER TABLE ... DROP COLUMN IF EXISTS.
