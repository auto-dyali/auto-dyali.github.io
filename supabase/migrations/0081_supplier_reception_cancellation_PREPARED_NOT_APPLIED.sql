-- 0081_supplier_reception_cancellation_PREPARED_NOT_APPLIED.sql
-- ACHATS PRO: annulation de réception avec CONTRE-PASSATION contrôlée et
-- traçabilité directe réception → ligne de réception → mouvement de stock.
-- PREPARED ONLY. Ne pas appliquer sans GO explicite (STAGING d'abord).
--
-- Dépend de : 0059 (supplier_receptions/items), 0063 (receive_purchase_order_v2),
--             0079 (_supplier_moderator_context), 0080 (rôle Manager + audit).
--
-- Principe (decision métier 1.4, version révisée) :
--   - Chaque mouvement de stock créé par une réception porte desormais
--     stock_movements.reception_item_id (LIAISON DIRECTE vers la ligne de
--     réception) : plus aucun rapprochement par référence/temporel.
--   - receive_purchase_order_v2 est redéployée (corps 0080 identique) pour
--     renseigner cette liaison à la création.
--   - annuler_reception identifie EXCLUSIVEMENT les mouvements via cette
--     liaison ; toute réception dont les mouvements sont antérieurs à la
--     traçabilité directe (liaison absente) est REFUSÉE (intervention
--     manuelle) — jamais de contre-passation aveugle.
--   - La contre-passation crée des mouvements inverses ('out') traçables,
--     sans supprimer les originaux ; réception fille 'annulee' liée par
--     annulation_de_reception_id (unicité : anti-double-annulation au niveau
--     DB) ; motif + auteur + date conservés ; audit supplier_audit_events.

begin;

-- ---------------------------------------------------------------------------
-- 1) Liaison directe mouvement de stock ↔ ligne de réception
-- ---------------------------------------------------------------------------
alter table public.stock_movements
  add column if not exists reception_item_id uuid references public.supplier_reception_items(id) on delete set null;

create index if not exists stock_movements_reception_item_idx
  on public.stock_movements(reception_item_id)
  where reception_item_id is not null;

-- ---------------------------------------------------------------------------
-- 2) Liaison réception originale ↔ réception d'annulation
-- ---------------------------------------------------------------------------
alter table public.supplier_receptions
  add column if not exists annulation_de_reception_id uuid references public.supplier_receptions(id) on delete set null;

alter table public.supplier_receptions
  add column if not exists motif_annulation text;

create unique index if not exists supplier_receptions_annulation_unique
  on public.supplier_receptions(annulation_de_reception_id)
  where annulation_de_reception_id is not null;

create index if not exists supplier_receptions_annulation_de_idx
  on public.supplier_receptions(annulation_de_reception_id)
  where annulation_de_reception_id is not null;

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
  v_reception_item_id uuid;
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
    ) returning id into v_reception_item_id;

    update public.purchase_order_items
       set received_quantity = coalesce(received_quantity,0) + v_accepted
     where id = v_poi.id;

    if v_accepted > 0 and v_poi.product_id is not null then
      -- Liaison directe mouvement ↔ ligne de réception (traçabilité 0081).
      insert into public.stock_movements (establishment_id, product_id, direction, quantity, reference, reception_item_id, actor_id)
      values (v_po.establishment_id, v_poi.product_id, 'in', v_accepted, v_po.reference, v_reception_item_id, v_uid);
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

-- ---------------------------------------------------------------------------
-- 3) RPC d'annulation avec contre-passation contrôlée
-- ---------------------------------------------------------------------------
create or replace function public.annuler_reception(
  p_reception_id uuid,
  p_motif text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid; v_estab uuid;
  v_rec record;
  v_item record;
  v_prod record;
  v_mvt record;
  v_stock numeric;
  v_recu_total numeric;
  v_retourne_total numeric;
  v_retours_attributes numeric;
  v_net numeric;
  v_reste numeric;
  v_q numeric;
  v_produits uuid[] := '{}'::uuid[];
  v_nets numeric[] := '{}'::numeric[];
  v_i int := 1;
  v_mvt_annules int := 0;
  v_qty_restituee numeric := 0;
begin
  select out_uid, out_establishment_id into v_uid, v_estab from public._supplier_moderator_context();

  if p_reception_id is null then raise exception 'Réception requise.'; end if;
  if btrim(coalesce(p_motif,'')) = '' then raise exception 'Motif d''annulation obligatoire.'; end if;

  select * into v_rec from public.supplier_receptions
   where id = p_reception_id and establishment_id = v_estab
   for update;
  if v_rec is null then raise exception 'Réception introuvable.'; end if;
  if v_rec.status <> 'validee' then
    raise exception 'Seule une réception validée peut être annulée (statut actuel: %).', v_rec.status;
  end if;
  if exists (select 1 from public.supplier_receptions r2
              where r2.annulation_de_reception_id = p_reception_id) then
    raise exception 'Annulation déjà enregistrée pour cette réception (double annulation interdite).';
  end if;

  -- Traçabilité directe obligatoire : tout mouvement attendu sans liaison =
  -- réception antérieure à 0081 → refus (jamais de contre-passation aveugle).
  if exists (
    select 1 from public.supplier_reception_items sri
     where sri.reception_id = p_reception_id
       and sri.quantity_received > 0
       and not exists (
         select 1 from public.stock_movements sm
          where sm.reception_item_id = sri.id and sm.direction = 'in'
       )
  ) then
    raise exception 'Contre-passation impossible : mouvements de stock sans liaison directe à une ligne de réception (réception antérieure à la traçabilité 0081). Intervention manuelle requise.';
  end if;

  -- Contrôles d'incohérence AVANT toute contre-passation, avec calcul de la
  -- QUANTITÉ NETTE par produit :
  --   net = quantité reçue sur CETTE réception
  --       − retours validés déjà sortis physiquement du stock et attribués
  --         à cette réception :
  --   (a) retours à lien explicite (linked_reception_id = cette réception,
  --       ou linked_bl_id = un BL de cette réception — liens 0073) ;
  --   (b) retours validés NON liés créés APRÈS la validation de cette
  --       réception (attribution conservatrice : la quantité à contre-passer
  --       est réduite, donc les unités déjà sorties par un retour validé ne
  --       sont JAMAIS retirées une seconde fois du stock).
  --   Exemple démontré : réception 10 + retour validé 3 → net = 7 ; la
  --   contre-passation retire 7 (jamais 10), les 3 unités déjà sorties par
  --   le retour ne sont pas retirées deux fois.
  for v_prod in
    select sri.product_id, sum(sri.quantity_received) as q_recue
      from public.supplier_reception_items sri
     where sri.reception_id = p_reception_id
       and sri.quantity_received > 0
       and sri.product_id is not null
     group by sri.product_id
     order by sri.product_id
  loop
    select coalesce(pr.stock,0) into v_stock from public.products pr
     where pr.id = v_prod.product_id and pr.establishment_id = v_estab
     for update;
    if v_stock is null then
      raise exception 'Produit introuvable pour la contre-passation.';
    end if;

    select coalesce(sum(sri3.quantity),0) into v_retours_attributes
      from public.supplier_return_items sri3
      join public.supplier_returns r4 on r4.id = sri3.return_id and r4.status = 'valide'
     where sri3.product_id = v_prod.product_id
       and sri3.establishment_id = v_estab
       and (
         r4.linked_reception_id = p_reception_id
         or (r4.linked_bl_id is not null and r4.linked_bl_id in (
              select distinct sdni.delivery_note_id
                from public.supplier_reception_items sri_x
                join public.supplier_delivery_note_items sdni on sdni.id = sri_x.delivery_note_item_id
               where sri_x.reception_id = p_reception_id
            ))
         or (r4.linked_reception_id is null and r4.linked_bl_id is null
             and coalesce(v_rec.validated_at, v_rec.received_at) is not null
             and r4.created_at >= coalesce(v_rec.validated_at, v_rec.received_at))
       );

    -- Garde-fou d'intégrité global : retours validés <= reçus validés
    -- (invariant garanti à la validation des retours par 0073, re-vérifié ici).
    select coalesce(sum(sri2.quantity_received),0) into v_recu_total
      from public.supplier_reception_items sri2
      join public.supplier_receptions r3 on r3.id = sri2.reception_id and r3.status = 'validee'
      join public.stock_movements sm2 on sm2.reception_item_id = sri2.id and sm2.direction = 'in'
     where sri2.product_id = v_prod.product_id and sri2.establishment_id = v_estab;

    select coalesce(sum(sri4.quantity),0) into v_retourne_total
      from public.supplier_return_items sri4
      join public.supplier_returns r5 on r5.id = sri4.return_id and r5.status = 'valide'
     where sri4.product_id = v_prod.product_id and sri4.establishment_id = v_estab;

    if v_retourne_total > v_recu_total then
      raise exception 'Contre-passation refusée : retours validés (% supérieurs aux reçus validés (%) pour le produit % (données incohérentes).',
        v_retourne_total, v_recu_total, v_prod.product_id;
    end if;

    v_net := greatest(0, v_prod.q_recue - v_retours_attributes);
    if v_stock < v_net then
      raise exception 'Contre-passation refusée : stock courant (%) insuffisant pour retirer le net (%) du produit % (reçu sur cette réception : %, déjà sorti par retours attribués : %).',
        v_stock, v_net, v_prod.product_id, v_prod.q_recue, v_retours_attributes;
    end if;

    v_produits := v_produits || v_prod.product_id;
    v_nets := v_nets || v_net;
  end loop;

  -- Contre-passation : mouvements inverses 'out' traçables (originaux
  -- JAMAIS supprimés). Quantité NETTE par produit (retours attribués déjà
  -- déduits) répartie sur les mouvements de cette réception, identifiés
  -- EXCLUSIVEMENT via la liaison directe reception_item_id, avec
  -- verrouillage FOR UPDATE des mouvements originaux.
  while v_i <= coalesce(array_length(v_produits, 1), 0) loop
    v_reste := v_nets[v_i];
    if v_reste > 0 then
      for v_mvt in
        select sm.id, sm.quantity, sm.reception_item_id
          from public.stock_movements sm
          join public.supplier_reception_items sri2 on sri2.id = sm.reception_item_id
         where sri2.reception_id = p_reception_id
           and sm.product_id = v_produits[v_i]
           and sm.direction = 'in'
         order by sm.id
         for update of sm
      loop
        v_q := least(v_mvt.quantity, v_reste);
        if v_q > 0 then
          insert into public.stock_movements
            (establishment_id, product_id, direction, quantity, reference, reception_item_id, actor_id)
          values (
            v_estab, v_produits[v_i], 'out', v_q,
            (case when v_rec.purchase_order_id is not null
                  then (select po.reference from public.purchase_orders po where po.id = v_rec.purchase_order_id)
                  else 'RECEPTION' end) || '#ANNULATION:' || p_reception_id::text,
            v_mvt.reception_item_id, v_uid
          );
          update public.products
             set stock = coalesce(stock,0) - v_q
           where id = v_produits[v_i] and establishment_id = v_estab;
          v_qty_restituee := v_qty_restituee + v_q;
          v_reste := v_reste - v_q;
          v_mvt_annules := v_mvt_annules + 1;
        end if;
      end loop;
    end if;
    v_i := v_i + 1;
  end loop;

  -- Restitution des quantités reçues sur les lignes de commande (le reliquat
  -- redevient réceptionnable). Les BL/factures/retours restent historiques.
  for v_item in
    select sri.purchase_order_item_id, sri.quantity_received
      from public.supplier_reception_items sri
     where sri.reception_id = p_reception_id and sri.quantity_received > 0
  loop
    if v_item.purchase_order_item_id is not null then
      update public.purchase_order_items
         set received_quantity = greatest(0, coalesce(received_quantity,0) - v_item.quantity_received)
       where id = v_item.purchase_order_item_id;
    end if;
  end loop;

  -- Statut de la commande recalculé CORRECTEMENT pour les réceptions
  -- multiples : annuler la réception A ne change jamais le traitement de la
  -- réception B (ses lignes, mouvements et stock restent intacts).
  --   - toutes lignes à received_quantity = 0        -> 'sent' (Commandée)
  --   - toutes lignes received_quantity >= quantity   -> 'received' (Reçue)
  --   - sinon                                         -> 'partially_received'
  if v_rec.purchase_order_id is not null then
    update public.purchase_orders
       set status = case
         when not exists (select 1 from public.purchase_order_items poi
                           where poi.purchase_order_id = v_rec.purchase_order_id
                             and coalesce(poi.received_quantity,0) > 0)
           then 'sent'::public.po_status
         when not exists (select 1 from public.purchase_order_items poi
                           where poi.purchase_order_id = v_rec.purchase_order_id
                             and coalesce(poi.received_quantity,0) < poi.quantity)
           then 'received'::public.po_status
         else 'partially_received'::public.po_status
       end,
       received_at = case
         when exists (select 1 from public.purchase_order_items poi
                       where poi.purchase_order_id = v_rec.purchase_order_id
                         and coalesce(poi.received_quantity,0) > 0)
           then received_at else null
       end
     where id = v_rec.purchase_order_id;
  end if;

  -- Réception fille d'annulation (historique conservé, lien + motif + auteur).
  insert into public.supplier_receptions
    (establishment_id, supplier_id, purchase_order_id, delivery_note_id,
     status, received_at, validated_at, received_by, validated_by, notes,
     annulation_de_reception_id, motif_annulation)
  values (
    v_estab, v_rec.supplier_id, v_rec.purchase_order_id, v_rec.delivery_note_id,
    'annulee', now(), now(), v_uid, v_uid,
    'Contre-passation de la réception ' || p_reception_id::text,
    p_reception_id, btrim(p_motif)
  );

  insert into public.supplier_audit_events
    (establishment_id, supplier_id, event_type, reference, payload, actor_id)
  values (
    v_estab, v_rec.supplier_id, 'reception_annulee',
    (select po.reference from public.purchase_orders po where po.id = v_rec.purchase_order_id),
    jsonb_build_object('reception_id', p_reception_id, 'mouvements_inverse', v_mvt_annules,
                       'quantite_restituee', v_qty_restituee, 'motif', btrim(p_motif)),
    v_uid
  );

  return jsonb_build_object('ok', true, 'mouvements_inverse', v_mvt_annules,
    'quantite_restituee', v_qty_restituee, 'reception_origine', p_reception_id);
end;
$$;

revoke all on function public.annuler_reception(uuid, text) from public;
revoke execute on function public.annuler_reception(uuid, text) from anon;
grant execute on function public.annuler_reception(uuid, text) to authenticated;

commit;

-- Rollback manuel (si besoin) : réappliquer la version 0080 de
-- receive_purchase_order_v2, puis drop function annuler_reception et les
-- colonnes additives (reception_item_id, annulation_de_reception_id,
-- motif_annulation) + index correspondants.
