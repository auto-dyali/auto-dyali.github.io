-- 0080_reception_validation_manager_only_PREPARED_NOT_APPLIED.sql
-- ACHATS PRO: validation de réception (mouvement de stock) réservée au
-- Manager / Super Admin — décision métier 1.2 (restriction CÔTÉ SERVEUR).
-- PREPARED ONLY. Ne pas appliquer sans GO explicite (STAGING d'abord).
--
-- Dépend de : 0063 (receive_purchase_order_v2 — corps repris à l'identique,
--             seul le contrôle de rôle est restreint).
--
-- Journalisation : table supplier_audit_events (chaque validation réussie est
-- tracée : auteur, BL, lignes, référence). NOTE Postgres : une tentative
-- REFUSÉE lève une exception qui annule la transaction courante — le journal
-- d'audit ne peut donc pas persister dans la même transaction ; le refus est
-- journalisé par le moteur PostgreSQL (logs serveur, horodatés) et remonté à
-- l'interface avec un message explicite.
--
-- Effet : un employé ne peut plus valider de réception via la RPC. La
-- préparation des informations reste possible côté client ; seule la
-- validation (entrée stock) est Manager+.

begin;

create table if not exists public.supplier_audit_events (
  id uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id) on delete cascade,
  supplier_id uuid references public.suppliers(id) on delete set null,
  event_type text not null,
  reference text,
  payload jsonb,
  actor_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists supplier_audit_events_establishment_idx
  on public.supplier_audit_events(establishment_id, created_at desc);
create index if not exists supplier_audit_events_supplier_idx
  on public.supplier_audit_events(supplier_id);

alter table public.supplier_audit_events enable row level security;

drop policy if exists supplier_audit_events_select_tenant on public.supplier_audit_events;
create policy supplier_audit_events_select_tenant on public.supplier_audit_events
  for select to authenticated
  using (establishment_id = public.current_establishment_id());

revoke all on public.supplier_audit_events from anon;
grant select on public.supplier_audit_events to authenticated;
-- Insert réservé aux fonctions SECURITY DEFINER (propriétaire de la table) :
-- aucun insert direct accordé à authenticated.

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
  -- Décision 1.2 : validation de réception (entrée stock) réservée Manager+.
  if v_profile.role not in ('manager','saas_admin') then raise exception 'Rôle non autorisé : la validation d''une réception (mouvement de stock) est réservée au Manager.'; end if;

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
    -- NOTE: plusieurs réceptions partielles autorisées sur même BL.
    -- La protection anti-dépassement/double traitement est assurée par le verrouillage
    -- FOR UPDATE des lignes BL + contrôle cumulatif ci-dessous.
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

  -- Journalisation de la validation (décision 1.2 : traçabilité auteur).
  insert into public.supplier_audit_events
    (establishment_id, supplier_id, event_type, reference, payload, actor_id)
  values (
    v_po.establishment_id, v_po.supplier_id, 'reception_validee', v_po.reference,
    jsonb_build_object('reception_id', v_reception_id, 'lines_received', v_received_total,
                       'delivery_note_id', p_delivery_note_id, 'notes', p_notes),
    v_uid
  );

  return jsonb_build_object('ok', true, 'reception_id', v_reception_id, 'lines_received', v_received_total,
    'po_status', case when v_all_done then 'partially_received'::public.po_status else 'received'::public.po_status end);
end;
$$;

REVOKE ALL ON FUNCTION public.receive_purchase_order_v2(uuid, uuid, text, jsonb) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.receive_purchase_order_v2(uuid, uuid, text, jsonb) FROM anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.receive_purchase_order_v2(uuid, uuid, text, jsonb) TO authenticated;

commit;

-- Rollback manuel (si besoin) : réappliquer la version 0063 de
-- receive_purchase_order_v2 (rôles manager/saas_admin/employee) puis
-- drop table if exists public.supplier_audit_events;
