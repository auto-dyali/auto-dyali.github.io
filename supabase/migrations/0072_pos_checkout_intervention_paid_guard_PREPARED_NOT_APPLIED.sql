-- 0072_pos_checkout_intervention_paid_guard_PREPARED_NOT_APPLIED.sql
-- PREPARED ONLY — NE PAS APPLIQUER SANS GO EXPLICITE ET SANS BACKUP/PITR VÉRIFIÉE.
--
-- Cible : pos_checkout_intervention (checkout d'une intervention en caisse)
-- Défauts corrigés :
--   1. la fiche était marquée « payee » AVANT vérification du statut réel de la
--      vente créée par create_pos_sale_v2 (paiement partiel / crédit / chèque
--      non encaissé → fiche payée à tort) ;
--   2. une vente existante portant la même référence n'était pas refusée : elle
--      pouvait être rattachée à la fiche alors qu'elle n'en est pas issue
--      (lignes, montants, stock et paiements étrangers détournés) ;
--   3. la réponse RPC ne transportait ni le total ni le statut réels de la
--      vente : le frontend fabriquait un ticket « paid » avec le total client.
--
-- Comportement après application :
--   * create_pos_sale_v2 calcule le statut réel (paid / partial / open).
--   * Si la vente n'est PAS encaissée en totalité, la transaction entière est
--     annulée (exception intervention_payment_incomplete) : aucune vente,
--     aucune ligne, aucun paiement, aucun mouvement de stock, aucune fiche
--     mise à « payee ». L'appelant reçoit l'erreur et peut corriger le
--     règlement (chèque encaissé, espèces exactes, crédit client + permission)
--     puis réessayer. L'idempotence reste garantie par la contrainte unique
--     (establishment_id, reference) et par sale_id déjà lié.
--   * Le retour RPC inclut sale_id, sale_status, sale_total (MAD) et
--     paid_total, pour que le ticket/la facture affichent la réalité serveur.
--
-- Aucun autre objet n'est modifié (create_pos_sale_v2, RLS, droits, enums).
-- Rollback : réappliquer le corps précédent (0061 + 0062, équivalent audité
-- ecd36d6b1fb2606a94c6e3a6f0aa849c pour pos_checkout_intervention).

begin;

create or replace function public.pos_checkout_intervention(
  p_intervention_id uuid, p_reference text, p_payments jsonb
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid; v_role public.user_role; v_estab uuid; v_employee_id uuid;
  v_i public.interventions%rowtype;
  v_items jsonb;
  v_sale_id uuid;
  v_existing_sale uuid;
  v_sale_status public.sale_status;
  v_sale_total numeric;
  v_sale_paid numeric;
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

  -- Idempotence : fiche déjà payée → renvoyer la vente réelle (jamais une approximation).
  if v_i.status = 'payee' and v_i.sale_id is not null then
    select s.status, s.total, s.paid_total into v_sale_status, v_sale_total, v_sale_paid
    from public.sales s where s.id = v_i.sale_id;
    return jsonb_build_object(
      'ok', true,
      'idempotent', true,
      'sale_id', v_i.sale_id,
      'status', 'payee',
      'sale_status', coalesce(v_sale_status::text, 'paid'),
      'sale_total', coalesce(v_sale_total, 0),
      'paid_total', coalesce(v_sale_paid, 0)
    );
  end if;
  if v_i.status <> 'a_encaisser' then raise exception 'invalid_status_for_payment'; end if;
  if v_i.sale_id is not null then raise exception 'intervention_already_linked_to_sale'; end if;

  -- Conflit de référence : une vente portant déjà cette référence appartient
  -- TOUJOURS à autre chose que cette fiche (une vente créée par cette même
  -- procédure serait déjà liée via v_i.sale_id, traitée ci-dessus). On refuse
  -- de la rattacher plutôt que de fausser la fiche.
  select id into v_existing_sale from public.sales where establishment_id = v_estab and reference = btrim(p_reference) limit 1;
  if v_existing_sale is not null then
    raise exception 'reference_already_used_by_other_sale';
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

  -- Garde serveur : la fiche ne passe en « payee » que si la vente est réellement encaissée.
  select s.status, s.total, s.paid_total into v_sale_status, v_sale_total, v_sale_paid
  from public.sales s where s.id = v_sale_id;
  if not found then raise exception 'sale_not_found_after_checkout'; end if;
  if coalesce(v_sale_status, 'open'::public.sale_status) <> 'paid'::public.sale_status
     or coalesce(v_sale_paid, 0) < coalesce(v_sale_total, 0) then
    -- Annule TOUT (vente, lignes, paiements, mouvements de stock) : aucune écriture partielle.
    raise exception 'intervention_payment_incomplete';
  end if;

  update public.interventions set status='payee', sale_id=v_sale_id, paid_at=v_now, updated_at=v_now
  where id=v_i.id and sale_id is null;
  if not found then raise exception 'intervention_payment_conflict'; end if;

  insert into public.intervention_time_events(intervention_id,establishment_id,employee_id,actor_profile_id,event_type,occurred_at,meta)
  values (v_i.id,v_i.establishment_id,v_i.employee_id,v_actor,'pay',v_now,jsonb_build_object('sale_id',v_sale_id,'reference',p_reference,'sale_total',v_sale_total,'sale_status',v_sale_status::text));

  return jsonb_build_object(
    'ok', true,
    'sale_id', v_sale_id,
    'status', 'payee',
    'sale_status', coalesce(v_sale_status::text, 'paid'),
    'sale_total', coalesce(v_sale_total, 0),
    'paid_total', coalesce(v_sale_paid, 0)
  );
end; $$;

revoke all on function public.pos_checkout_intervention(uuid,text,jsonb) from public, anon;
grant execute on function public.pos_checkout_intervention(uuid,text,jsonb) to authenticated;

commit;
