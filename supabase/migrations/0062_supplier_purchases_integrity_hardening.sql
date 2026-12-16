-- 0062_supplier_purchases_integrity_hardening.sql
-- Correctif additif (STAGING déjà migré 0020/0059/0060/0061). Non destructif.
-- Objectifs P0/P1: désactiver v1, durcir v2 (BL restant/cumul), contraintes quantités,
-- trigger intégrité complet, intégrité factures/documents, bucket privé, privilèges.
begin;

-- ---------------------------------------------------------------------------
-- 0) Précontrôles diagnostics (non bloquants, pour trace)
-- ---------------------------------------------------------------------------
-- Doublons / incohérences à contrôler manuellement si présents:
-- select delivery_note_id, count(*) from public.supplier_receptions where delivery_note_id is not null group by 1 having count(*)>1;
-- select establishment_id, id, count(*) from public.supplier_delivery_note_items group by 1,2 having count(*)>1;

-- ---------------------------------------------------------------------------
-- 1) P0 - Désactiver l'ancienne RPC receive_purchase_order (contournement)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.receive_purchase_order(
    p_purchase_order_id uuid,
    p_delivery_note_id uuid DEFAULT NULL,
    p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    RAISE EXCEPTION
      'Ancienne méthode désactivée. Utilisez receive_purchase_order_v2 avec les lignes détaillées.';
END;
$$;

REVOKE ALL ON FUNCTION public.receive_purchase_order(uuid, uuid, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.receive_purchase_order(uuid, uuid, text) FROM anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.receive_purchase_order(uuid, uuid, text) TO authenticated; -- signature conservée mais exécution refusée par exception

-- ---------------------------------------------------------------------------
-- 2) P0 - Contraintes quantités réception (refus total possible, pas de stock)
-- ---------------------------------------------------------------------------
ALTER TABLE public.supplier_reception_items
  DROP CONSTRAINT IF EXISTS supplier_reception_items_quantity_received_check;

ALTER TABLE public.supplier_reception_items
  ADD CONSTRAINT supplier_reception_items_quantity_received_check
  CHECK (quantity_received >= 0);

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace
    WHERE n.nspname='public' AND t.relname='supplier_reception_items' AND c.conname='supplier_reception_items_qty_total_check'
  ) THEN
    ALTER TABLE public.supplier_reception_items
      ADD CONSTRAINT supplier_reception_items_qty_total_check
      CHECK ((coalesce(quantity_received,0) + coalesce(quantity_refused,0)) > 0);
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 3) P0 - receive_purchase_order_v2 durcie (cumul BL/BC, verrouillage, refus total)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.receive_purchase_order_v2(
  p_purchase_order_id uuid,
  p_delivery_note_id uuid default null,
  p_notes text default null,
  p_lines jsonb default '[]'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
declare
  v_uid uuid := auth.uid();
  v_profile record;
  v_po record;
  v_dn record;
  v_reception_id uuid;
  v_line jsonb;
  v_poi record;
  v_dni record;
  v_dni_id uuid;
  v_accepted numeric;
  v_refused numeric;
  v_damaged numeric;
  v_remaining numeric;
  v_received_total int := 0;
  v_all_done boolean := true;
  v_seen_poi jsonb := '{}'::jsonb;
  v_seen_dni jsonb := '{}'::jsonb;
  v_poi_key text;
  v_dni_key text;
  v_product record;
  v_dni_already_handled numeric := 0;
  v_dni_remaining numeric := 0;
begin
  if v_uid is null then raise exception 'Authentification requise.'; end if;
  select p.establishment_id, p.role, p.is_active into v_profile
    from public.profiles p where p.id = v_uid limit 1;
  if v_profile is null or v_profile.is_active is not true then raise exception 'Profil inactif ou introuvable.'; end if;
  if v_profile.role not in ('manager','saas_admin','employee') then raise exception 'Rôle non autorisé.'; end if;

  select * into v_po from public.purchase_orders
   where id = p_purchase_order_id and establishment_id = v_profile.establishment_id
   for update;
  if v_po is null then raise exception 'Bon de commande introuvable pour cet établissement.'; end if;
  if v_po.status = 'cancelled' then raise exception 'Commande annulée.'; end if;

  if p_delivery_note_id is not null then
    select * into v_dn
      from public.supplier_delivery_notes
     where id = p_delivery_note_id
     for update;
    if v_dn is null then raise exception 'Bon de livraison introuvable.'; end if;
    if v_dn.establishment_id <> v_profile.establishment_id then
      raise exception 'Bon de livraison hors établissement (refusé).';
    end if;
    if v_dn.purchase_order_id is distinct from v_po.id then
      raise exception 'Bon de livraison non lié à ce bon de commande (refusé).';
    end if;
    if v_dn.supplier_id <> v_po.supplier_id then
      raise exception 'Fournisseur du BL incohérent avec la commande.';
    end if;
    if exists (select 1 from public.supplier_receptions r where r.delivery_note_id = p_delivery_note_id and r.status = 'validee') then
      raise exception 'Ce bon de livraison a déjà été réceptionné (doublon refusé).';
    end if;
  end if;

  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'Lignes de réception requises (fallback automatique interdit).';
  end if;

  insert into public.supplier_receptions (
    establishment_id, supplier_id, purchase_order_id, delivery_note_id,
    status, received_at, validated_at, received_by, validated_by, notes
  ) values (
    v_po.establishment_id, v_po.supplier_id, v_po.id, p_delivery_note_id,
    'validee', now(), now(), v_uid, v_uid, p_notes
  ) returning id into v_reception_id;

  for v_line in select * from jsonb_array_elements(p_lines)
  loop
    if (v_line->>'purchase_order_item_id') is null then
      raise exception 'Ligne commande manquante dans la réception.';
    end if;

    v_accepted := coalesce((v_line->>'accepted')::numeric, 0);
    v_refused := coalesce((v_line->>'refused')::numeric, 0);
    v_damaged := coalesce((v_line->>'damaged')::numeric, 0);
    if v_accepted < 0 or v_refused < 0 or v_damaged < 0 then
      raise exception 'Quantités négatives interdites.';
    end if;

    select * into v_poi from public.purchase_order_items
     where id = (v_line->>'purchase_order_item_id')::uuid
       and purchase_order_id = v_po.id and establishment_id = v_po.establishment_id
     for update;
    if v_poi is null then raise exception 'Ligne commande introuvable.'; end if;

    v_poi_key := v_poi.id::text;
    if v_seen_poi ? v_poi_key then
      raise exception 'Ligne commande répétée dans la réception (refusé).';
    end if;
    v_seen_poi := v_seen_poi || jsonb_build_object(v_poi_key, true);

    v_remaining := greatest(0, v_poi.quantity - coalesce(v_poi.received_quantity,0));
    if (v_accepted + v_refused) > v_remaining then
      raise exception 'Quantités acceptées/refusées supérieures au restant pour une ligne.';
    end if;
    if v_damaged > (v_accepted + v_refused) then
      raise exception 'Quantité endommagée incohérente (supérieure aux quantités traitées).';
    end if;
    if (v_accepted + v_refused) = 0 then continue; end if;
    v_received_total := v_received_total + 1;

    v_dni_id := nullif(v_line->>'delivery_note_item_id','')::uuid;

    if p_delivery_note_id is not null then
      if v_dni_id is null then
        raise exception 'Ligne BL obligatoire pour une réception liée à un BL.';
      end if;
      v_dni_key := v_dni_id::text;
      if v_seen_dni ? v_dni_key then
        raise exception 'Ligne BL répétée dans la réception (refusé).';
      end if;
      v_seen_dni := v_seen_dni || jsonb_build_object(v_dni_key, true);

      select * into v_dni
        from public.supplier_delivery_note_items
       where id = v_dni_id
         and delivery_note_id = p_delivery_note_id
         and establishment_id = v_profile.establishment_id
       for update;
      if v_dni is null then
        raise exception 'Ligne BL introuvable ou non liée à ce BL/établissement.';
      end if;
      if v_dni.purchase_order_item_id is null then
        raise exception 'Ligne BL sans liaison ligne de commande (refusé).';
      end if;
      if v_dni.purchase_order_item_id <> v_poi.id then
        raise exception 'Ligne BL non liée à cette ligne de commande (refusé).';
      end if;
      if v_dni.product_id is distinct from v_poi.product_id then
        raise exception 'Produit ligne BL différent du produit ligne commande (refusé).';
      end if;

      SELECT
          COALESCE(SUM(
              COALESCE(ri.quantity_received, 0)
              + COALESCE(ri.quantity_refused, 0)
          ), 0)
      INTO v_dni_already_handled
      FROM public.supplier_reception_items ri
      JOIN public.supplier_receptions r
        ON r.id = ri.reception_id
       AND r.establishment_id = ri.establishment_id
      WHERE ri.delivery_note_item_id = v_dni.id
        AND ri.establishment_id = v_profile.establishment_id
        AND r.status = 'validee';

      v_dni_remaining := COALESCE(v_dni.quantity_delivered, 0) - v_dni_already_handled;
      IF v_dni_remaining < 0 THEN
        RAISE EXCEPTION 'Historique BL incohérent : quantité déjà traitée supérieure à la quantité livrée.';
      END IF;
      IF (v_accepted + v_refused) > v_dni_remaining THEN
        RAISE EXCEPTION 'Réception refusée : quantité supérieure au restant du bon de livraison.';
      END IF;
    else
      if v_dni_id is not null then
        raise exception 'Ligne BL fournie sans bon de livraison.';
      end if;
    end if;

    if v_poi.product_id is not null then
      select * into v_product from public.products pr
       where pr.id = v_poi.product_id and pr.establishment_id = v_profile.establishment_id
       for update;
      if v_product is null then
        raise exception 'Produit hors établissement (refusé).';
      end if;
    end if;

    insert into public.supplier_reception_items (
      establishment_id, reception_id, delivery_note_item_id, purchase_order_item_id, product_id,
      quantity_received, quantity_refused, quantity_damaged, anomaly_comment
    ) values (
      v_po.establishment_id, v_reception_id,
      v_dni_id,
      v_poi.id, v_poi.product_id,
      v_accepted, v_refused, v_damaged, nullif(v_line->>'comment','')
    );

    update public.purchase_order_items
       set received_quantity = coalesce(received_quantity,0) + v_accepted
     where id = v_poi.id;

    if v_accepted > 0 and v_poi.product_id is not null then
      insert into public.stock_movements (establishment_id, product_id, direction, quantity, reference, actor_id)
      values (v_po.establishment_id, v_poi.product_id, 'in', v_accepted, v_po.reference, v_uid);
      update public.products
         set stock = coalesce(stock,0) + v_accepted
       where id = v_poi.product_id and establishment_id = v_po.establishment_id;
    end if;
  end loop;

  if v_received_total = 0 then
    raise exception 'Aucune ligne à réceptionner (quantités acceptées/refusées à 0).';
  end if;

  select exists(
    select 1 from public.purchase_order_items poi
     where poi.purchase_order_id = v_po.id and coalesce(poi.received_quantity,0) < poi.quantity
  ) into v_all_done;

  update public.purchase_orders
     set status = case when v_all_done then 'partially_received'::public.po_status else 'received'::public.po_status end,
         received_at = case when v_all_done then null else now() end
   where id = v_po.id;

  return jsonb_build_object('ok', true, 'reception_id', v_reception_id, 'lines_received', v_received_total,
    'po_status', case when v_all_done then 'partially_received'::public.po_status else 'received'::public.po_status end);
end;
$$;

REVOKE ALL ON FUNCTION public.receive_purchase_order_v2(uuid, uuid, text, jsonb) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.receive_purchase_order_v2(uuid, uuid, text, jsonb) FROM anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.receive_purchase_order_v2(uuid, uuid, text, jsonb) TO authenticated;

-- ---------------------------------------------------------------------------
-- 4) P0 - Trigger intégrité tenant/relationnel complet
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_supplier_tenant_integrity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
declare
  v_est uuid;
  v_po_est uuid;
  v_po_supplier uuid;
  v_supplier_est uuid;
  v_return_est uuid;
  v_return_supplier uuid;
  v_invoice_est uuid;
  v_invoice_supplier uuid;
  v_dn_est uuid;
  v_dn_po uuid;
  v_dn_supplier uuid;
  v_dni_est uuid;
  v_dni_po_item uuid;
  v_dni_product uuid;
  v_dni_dn uuid;
  v_poi_est uuid;
  v_poi_po uuid;
  v_poi_product uuid;
  v_reception_est uuid;
  v_reception_po uuid;
  v_reception_dn uuid;
  v_reception_supplier uuid;
  v_cn_est uuid;
  v_cn_supplier uuid;
begin
  v_est := NEW.establishment_id;
  if v_est is null then raise exception 'establishment_id requis.'; end if;

  if TG_TABLE_NAME = 'supplier_returns' then
    if NEW.supplier_id is not null then
      select establishment_id into v_supplier_est from public.suppliers where id = NEW.supplier_id;
      if v_supplier_est is null or v_supplier_est <> v_est then raise exception 'Fournisseur hors établissement.'; end if;
    end if;
    if NEW.purchase_order_id is not null then
      select establishment_id, supplier_id into v_po_est, v_po_supplier from public.purchase_orders where id = NEW.purchase_order_id;
      if v_po_est is null or v_po_est <> v_est then raise exception 'Commande hors établissement.'; end if;
      if NEW.supplier_id is not null and v_po_supplier is distinct from NEW.supplier_id then raise exception 'Commande/fournisseur incohérents.'; end if;
    end if;

  elsif TG_TABLE_NAME = 'supplier_return_items' then
    select establishment_id, supplier_id into v_return_est, v_return_supplier from public.supplier_returns where id = NEW.return_id;
    if v_return_est is null or v_return_est <> v_est then raise exception 'Retour hors établissement.'; end if;
    if NEW.product_id is not null then
      select establishment_id into v_supplier_est from public.products where id = NEW.product_id;
      if v_supplier_est is null or v_supplier_est <> v_est then raise exception 'Produit hors établissement.'; end if;
    end if;

  elsif TG_TABLE_NAME = 'supplier_invoices' then
    if NEW.supplier_id is null and NEW.purchase_order_id is not null then
      raise exception 'Facture liée à une commande: fournisseur obligatoire.';
    end if;
    if NEW.supplier_id is not null then
      select establishment_id into v_supplier_est from public.suppliers where id = NEW.supplier_id;
      if v_supplier_est is null or v_supplier_est <> v_est then raise exception 'Fournisseur hors établissement.'; end if;
    end if;
    if NEW.purchase_order_id is not null then
      select establishment_id, supplier_id into v_po_est, v_po_supplier from public.purchase_orders where id = NEW.purchase_order_id;
      if v_po_est is null or v_po_est <> v_est then raise exception 'Commande hors établissement.'; end if;
      if NEW.supplier_id is not null and v_po_supplier is distinct from NEW.supplier_id then raise exception 'Commande/fournisseur incohérents.'; end if;
    end if;

  elsif TG_TABLE_NAME = 'supplier_delivery_notes' then
    select establishment_id into v_supplier_est from public.suppliers where id = NEW.supplier_id;
    if v_supplier_est is null or v_supplier_est <> v_est then raise exception 'Fournisseur hors établissement.'; end if;
    if NEW.purchase_order_id is not null then
      select establishment_id, supplier_id into v_po_est, v_po_supplier from public.purchase_orders where id = NEW.purchase_order_id;
      if v_po_est is null or v_po_est <> v_est then raise exception 'Commande hors établissement.'; end if;
      if v_po_supplier is distinct from NEW.supplier_id then raise exception 'Commande/fournisseur incohérents.'; end if;
    end if;

  elsif TG_TABLE_NAME = 'supplier_delivery_note_items' then
    select establishment_id, purchase_order_id, supplier_id into v_dn_est, v_dn_po, v_dn_supplier from public.supplier_delivery_notes where id = NEW.delivery_note_id;
    if v_dn_est is null or v_dn_est <> v_est then raise exception 'BL hors établissement.'; end if;
    if v_dn_po is not null and NEW.purchase_order_item_id is null then
      raise exception 'Ligne BL liée à un BC: purchase_order_item_id obligatoire.';
    end if;
    if NEW.purchase_order_item_id is not null then
      select establishment_id, purchase_order_id, product_id into v_poi_est, v_poi_po, v_poi_product from public.purchase_order_items where id = NEW.purchase_order_item_id;
      if v_poi_est is null or v_poi_est <> v_est then raise exception 'Ligne commande hors établissement.'; end if;
      if v_dn_po is not null and v_poi_po is distinct from v_dn_po then raise exception 'Ligne commande non liée au BC du BL.'; end if;
      if NEW.product_id is not null and v_poi_product is distinct from NEW.product_id then raise exception 'Produit incohérent avec la ligne commande.'; end if;
    end if;
    if NEW.product_id is not null then
      select establishment_id into v_supplier_est from public.products where id = NEW.product_id;
      if v_supplier_est is null or v_supplier_est <> v_est then raise exception 'Produit hors établissement.'; end if;
    end if;

  elsif TG_TABLE_NAME = 'supplier_receptions' then
    select establishment_id into v_supplier_est from public.suppliers where id = NEW.supplier_id;
    if v_supplier_est is null or v_supplier_est <> v_est then raise exception 'Fournisseur hors établissement.'; end if;
    if NEW.purchase_order_id is not null then
      select establishment_id, supplier_id into v_po_est, v_po_supplier from public.purchase_orders where id = NEW.purchase_order_id;
      if v_po_est is null or v_po_est <> v_est then raise exception 'Commande hors établissement.'; end if;
      if v_po_supplier is distinct from NEW.supplier_id then raise exception 'Commande/fournisseur incohérents.'; end if;
    end if;
    if NEW.delivery_note_id is not null then
      select establishment_id, purchase_order_id, supplier_id into v_dn_est, v_dn_po, v_dn_supplier from public.supplier_delivery_notes where id = NEW.delivery_note_id;
      if v_dn_est is null or v_dn_est <> v_est then raise exception 'BL hors établissement.'; end if;
      if NEW.purchase_order_id is not null and v_dn_po is distinct from NEW.purchase_order_id then raise exception 'BL non lié à la commande.'; end if;
      if v_dn_supplier is distinct from NEW.supplier_id then raise exception 'BL/fournisseur incohérents.'; end if;
    end if;

  elsif TG_TABLE_NAME = 'supplier_reception_items' then
    select establishment_id, purchase_order_id, delivery_note_id, supplier_id
      into v_reception_est, v_reception_po, v_reception_dn, v_reception_supplier
      from public.supplier_receptions where id = NEW.reception_id;
    if v_reception_est is null or v_reception_est <> v_est then raise exception 'Réception hors établissement.'; end if;

    if v_reception_dn is not null and NEW.delivery_note_item_id is null then
      raise exception 'Réception liée à un BL: delivery_note_item_id obligatoire.';
    end if;

    if NEW.purchase_order_item_id is null then
      raise exception 'Ligne BC obligatoire sur ligne de réception.';
    end if;
    select establishment_id, purchase_order_id, product_id into v_poi_est, v_poi_po, v_poi_product
      from public.purchase_order_items where id = NEW.purchase_order_item_id;
    if v_poi_est is null or v_poi_est <> v_est then raise exception 'Ligne commande hors établissement.'; end if;
    if v_reception_po is not null and v_poi_po is distinct from v_reception_po then
      raise exception 'Ligne BC n''appartient pas au BC de la réception.';
    end if;

    if NEW.delivery_note_item_id is not null then
      select establishment_id, delivery_note_id, purchase_order_item_id, product_id
        into v_dni_est, v_dni_dn, v_dni_po_item, v_dni_product
        from public.supplier_delivery_note_items where id = NEW.delivery_note_item_id;
      if v_dni_est is null or v_dni_est <> v_est then raise exception 'Ligne BL hors établissement.'; end if;
      if v_reception_dn is null or v_dni_dn is distinct from v_reception_dn then
        raise exception 'Ligne BL n''appartient pas au BL de la réception.';
      end if;
      if v_dni_po_item is null or v_dni_po_item <> NEW.purchase_order_item_id then
        raise exception 'Ligne BL ne référence pas la ligne BC attendue.';
      end if;
      if v_dni_product is distinct from v_poi_product then
        raise exception 'Produit incohérent entre ligne BL et ligne BC.';
      end if;
    end if;

    if NEW.product_id is distinct from v_poi_product then
      raise exception 'Produit ligne réception incohérent avec la ligne BC.';
    end if;
    if NEW.product_id is not null then
      select establishment_id into v_supplier_est from public.products where id = NEW.product_id;
      if v_supplier_est is null or v_supplier_est <> v_est then raise exception 'Produit hors établissement.'; end if;
    end if;

  elsif TG_TABLE_NAME = 'supplier_credit_notes' then
    if NEW.supplier_id is not null then
      select establishment_id into v_supplier_est from public.suppliers where id = NEW.supplier_id;
      if v_supplier_est is null or v_supplier_est <> v_est then raise exception 'Fournisseur hors établissement.'; end if;
    end if;
    if NEW.supplier_return_id is not null then
      select establishment_id, supplier_id into v_return_est, v_return_supplier from public.supplier_returns where id = NEW.supplier_return_id;
      if v_return_est is null or v_return_est <> v_est then raise exception 'Retour hors établissement.'; end if;
      if NEW.supplier_id is not null and v_return_supplier is distinct from NEW.supplier_id then raise exception 'Retour/fournisseur incohérents.'; end if;
    end if;
    if NEW.supplier_invoice_id is not null then
      select establishment_id, supplier_id into v_invoice_est, v_invoice_supplier from public.supplier_invoices where id = NEW.supplier_invoice_id;
      if v_invoice_est is null or v_invoice_est <> v_est then raise exception 'Facture hors établissement.'; end if;
      if NEW.supplier_id is not null and v_invoice_supplier is distinct from NEW.supplier_id then raise exception 'Facture/fournisseur incohérents.'; end if;
    end if;

  elsif TG_TABLE_NAME = 'supplier_credit_note_usages' then
    select establishment_id, supplier_id into v_cn_est, v_cn_supplier from public.supplier_credit_notes where id = NEW.credit_note_id;
    if v_cn_est is null or v_cn_est <> v_est then raise exception 'Avoir hors établissement.'; end if;
    if NEW.supplier_invoice_id is not null then
      select establishment_id, supplier_id into v_invoice_est, v_invoice_supplier from public.supplier_invoices where id = NEW.supplier_invoice_id;
      if v_invoice_est is null or v_invoice_est <> v_est then raise exception 'Facture hors établissement.'; end if;
      if v_invoice_supplier is distinct from v_cn_supplier then raise exception 'Facture/fournisseur incohérents.'; end if;
    end if;

  elsif TG_TABLE_NAME = 'supplier_documents' then
    if NEW.supplier_id is not null then
      select establishment_id into v_supplier_est from public.suppliers where id = NEW.supplier_id;
      if v_supplier_est is null or v_supplier_est <> v_est then raise exception 'Fournisseur hors établissement.'; end if;
    end if;
    if NEW.related_id is not null then
      if NEW.document_type = 'bon_livraison' then
        if not exists (select 1 from public.supplier_delivery_notes d where d.id = NEW.related_id and d.establishment_id = v_est and (NEW.supplier_id is null or d.supplier_id = NEW.supplier_id)) then
          raise exception 'Document BL lié à un objet invalide/hors établissement.'; end if;
      elsif NEW.document_type = 'retour' then
        if not exists (select 1 from public.supplier_returns r where r.id = NEW.related_id and r.establishment_id = v_est and (NEW.supplier_id is null or r.supplier_id = NEW.supplier_id)) then
          raise exception 'Document retour lié à un objet invalide/hors établissement.'; end if;
      elsif NEW.document_type = 'avoir' then
        if not exists (select 1 from public.supplier_credit_notes c where c.id = NEW.related_id and c.establishment_id = v_est and (NEW.supplier_id is null or c.supplier_id = NEW.supplier_id)) then
          raise exception 'Document avoir lié à un objet invalide/hors établissement.'; end if;
      elsif NEW.document_type = 'facture' then
        if not exists (select 1 from public.supplier_invoices i where i.id = NEW.related_id and i.establishment_id = v_est and (NEW.supplier_id is null or i.supplier_id = NEW.supplier_id)) then
          raise exception 'Document facture lié à un objet invalide/hors établissement.'; end if;
      end if;
    end if;
  end if;

  return NEW;
end;
$$;

-- Recréer triggers (idempotent)
DROP TRIGGER IF EXISTS trg_supplier_returns_tenant ON public.supplier_returns;
CREATE TRIGGER trg_supplier_returns_tenant BEFORE INSERT OR UPDATE ON public.supplier_returns FOR EACH ROW EXECUTE FUNCTION public.enforce_supplier_tenant_integrity();
DROP TRIGGER IF EXISTS trg_supplier_return_items_tenant ON public.supplier_return_items;
CREATE TRIGGER trg_supplier_return_items_tenant BEFORE INSERT OR UPDATE ON public.supplier_return_items FOR EACH ROW EXECUTE FUNCTION public.enforce_supplier_tenant_integrity();
DROP TRIGGER IF EXISTS trg_supplier_invoices_tenant ON public.supplier_invoices;
CREATE TRIGGER trg_supplier_invoices_tenant BEFORE INSERT OR UPDATE ON public.supplier_invoices FOR EACH ROW EXECUTE FUNCTION public.enforce_supplier_tenant_integrity();
DROP TRIGGER IF EXISTS trg_supplier_delivery_notes_tenant ON public.supplier_delivery_notes;
CREATE TRIGGER trg_supplier_delivery_notes_tenant BEFORE INSERT OR UPDATE ON public.supplier_delivery_notes FOR EACH ROW EXECUTE FUNCTION public.enforce_supplier_tenant_integrity();
DROP TRIGGER IF EXISTS trg_supplier_delivery_note_items_tenant ON public.supplier_delivery_note_items;
CREATE TRIGGER trg_supplier_delivery_note_items_tenant BEFORE INSERT OR UPDATE ON public.supplier_delivery_note_items FOR EACH ROW EXECUTE FUNCTION public.enforce_supplier_tenant_integrity();
DROP TRIGGER IF EXISTS trg_supplier_receptions_tenant ON public.supplier_receptions;
CREATE TRIGGER trg_supplier_receptions_tenant BEFORE INSERT OR UPDATE ON public.supplier_receptions FOR EACH ROW EXECUTE FUNCTION public.enforce_supplier_tenant_integrity();
DROP TRIGGER IF EXISTS trg_supplier_reception_items_tenant ON public.supplier_reception_items;
CREATE TRIGGER trg_supplier_reception_items_tenant BEFORE INSERT OR UPDATE ON public.supplier_reception_items FOR EACH ROW EXECUTE FUNCTION public.enforce_supplier_tenant_integrity();
DROP TRIGGER IF EXISTS trg_supplier_credit_notes_tenant ON public.supplier_credit_notes;
CREATE TRIGGER trg_supplier_credit_notes_tenant BEFORE INSERT OR UPDATE ON public.supplier_credit_notes FOR EACH ROW EXECUTE FUNCTION public.enforce_supplier_tenant_integrity();
DROP TRIGGER IF EXISTS trg_supplier_credit_note_usages_tenant ON public.supplier_credit_note_usages;
CREATE TRIGGER trg_supplier_credit_note_usages_tenant BEFORE INSERT OR UPDATE ON public.supplier_credit_note_usages FOR EACH ROW EXECUTE FUNCTION public.enforce_supplier_tenant_integrity();
DROP TRIGGER IF EXISTS trg_supplier_documents_tenant ON public.supplier_documents;
CREATE TRIGGER trg_supplier_documents_tenant BEFORE INSERT OR UPDATE ON public.supplier_documents FOR EACH ROW EXECUTE FUNCTION public.enforce_supplier_tenant_integrity();

-- ---------------------------------------------------------------------------
-- 5) P1 - Bucket privé (même si existant) + policies
-- ---------------------------------------------------------------------------
UPDATE storage.buckets SET public = false WHERE id = 'supplier-docs';
INSERT INTO storage.buckets (id, name, public)
VALUES ('supplier-docs', 'supplier-docs', false)
ON CONFLICT (id) DO UPDATE SET public = false;

DROP POLICY IF EXISTS supplier_docs_select ON storage.objects;
CREATE POLICY supplier_docs_select ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'supplier-docs'
    AND (storage.foldername(name))[1] = public.current_establishment_id()::text
  );
DROP POLICY IF EXISTS supplier_docs_insert ON storage.objects;
CREATE POLICY supplier_docs_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'supplier-docs'
    AND (storage.foldername(name))[1] = public.current_establishment_id()::text
  );
DROP POLICY IF EXISTS supplier_docs_delete ON storage.objects;
CREATE POLICY supplier_docs_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'supplier-docs'
    AND (storage.foldername(name))[1] = public.current_establishment_id()::text
  );

-- ---------------------------------------------------------------------------
-- 6) P1 - Privilèges effectifs RPC sensibles
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.receive_purchase_order(uuid, uuid, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.receive_purchase_order(uuid, uuid, text) FROM anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.receive_purchase_order(uuid, uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.receive_purchase_order_v2(uuid, uuid, text, jsonb) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.receive_purchase_order_v2(uuid, uuid, text, jsonb) FROM anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.receive_purchase_order_v2(uuid, uuid, text, jsonb) TO authenticated;

REVOKE ALL ON FUNCTION public.validate_supplier_return(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.validate_supplier_return(uuid) FROM anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.validate_supplier_return(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.apply_supplier_credit_note_usage(uuid, numeric, text, uuid, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.apply_supplier_credit_note_usage(uuid, numeric, text, uuid, text) FROM anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.apply_supplier_credit_note_usage(uuid, numeric, text, uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.enforce_supplier_tenant_integrity() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.enforce_supplier_tenant_integrity() FROM anon, authenticated, service_role;

-- Tables: retirer anon (idempotent)
REVOKE ALL ON public.supplier_returns FROM anon;
REVOKE ALL ON public.supplier_return_items FROM anon;
REVOKE ALL ON public.supplier_invoices FROM anon;
REVOKE ALL ON public.supplier_delivery_notes FROM anon;
REVOKE ALL ON public.supplier_delivery_note_items FROM anon;
REVOKE ALL ON public.supplier_receptions FROM anon;
REVOKE ALL ON public.supplier_reception_items FROM anon;
REVOKE ALL ON public.supplier_credit_notes FROM anon;
REVOKE ALL ON public.supplier_credit_note_usages FROM anon;
REVOKE ALL ON public.supplier_documents FROM anon;

commit;
