-- AUTO DYALI — Crédit client POS : vente réellement ouverte + solde fiche client.
--
-- Problème corrigé :
--   1. un règlement `credit` était compté comme de l'argent reçu par
--      create_pos_sale_v2 (vente marquée `paid`, paid_total = total) ;
--   2. clients.balance_due n'était jamais mis à jour par une vente à crédit.
--
-- Solution :
--   * `credit` n'est jamais un encaissement : il ne compte pas dans v_recu,
--     n'est pas inséré dans payments, et exige client + permission POS ;
--     la vente reste `open` (ou `partial` si un acompte réel est versé) ;
--   * le solde `clients.balance_due` est recalculé automatiquement (trigger)
--     depuis les ventes non soldées (`open` / `partial`), et une fonction
--     idempotente permet au frontend de resynchroniser le même solde.
--
-- Migration idempotente et non destructive. À exécuter dans le SQL Editor
-- Supabase (compte propriétaire). Rejouable sans erreur.

begin;

-- ---------------------------------------------------------------------
-- 1. create_pos_sale_v2 : le crédit n'est pas un encaissement.
-- ---------------------------------------------------------------------
create or replace function public.create_pos_sale_v2(
  p_reference     text,
  p_client_id     uuid,
  p_vehicle_id    uuid,
  p_work_order_id uuid,
  p_items         jsonb,
  p_payments      jsonb
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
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
  v_credit    boolean := false;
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

  -- Recalcul serveur : la ligne est la seule source de vérité.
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

  -- Somme réellement reçue : ni le crédit, ni un règlement en attente
  -- (chèque non encaissé) ne sont de l'argent encaissé.
  for v_pay in select * from jsonb_array_elements(coalesce(p_payments, '[]'::jsonb)) loop
    if coalesce((v_pay->>'amount')::numeric, 0) < 0 then raise exception 'Règlement négatif interdit.'; end if;
    if lower(coalesce(v_pay->>'method', '')) = 'credit' then
      v_credit := true;
      continue;
    end if;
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

  -- Client obligatoire au crédit ; remise/crédit sous permission (comme 0021).
  if (v_statut = 'open' or v_credit) and p_client_id is null then
    raise exception 'Un client est obligatoire pour une vente à crédit.';
  end if;
  if (v_remise > 0 or v_statut = 'open' or v_credit)
     and v_role not in ('manager', 'saas_admin')
     and not exists (
       select 1 from public.permissions pe
        where pe.establishment_id = v_est
          and pe.role = v_role and pe.module = 'pos' and pe.can_edit
     ) then
    raise exception 'Permission refusée : remise ou vente à crédit non autorisée (module POS).';
  end if;

  -- Vérifier l'appartenance du client à l'établissement courant
  if p_client_id is not null then
    select count(*) > 0 into v_client_ok from public.clients where id = p_client_id and establishment_id = v_est;
    if not v_client_ok then
      raise exception 'Client introuvable ou appartient à un autre établissement.';
    end if;
  end if;

  -- Vérifier l'appartenance du véhicule à l'établissement courant
  if p_vehicle_id is not null then
    select count(*) > 0 into v_vehicule_ok from public.vehicles where id = p_vehicle_id and establishment_id = v_est;
    if not v_vehicule_ok then
      raise exception 'Véhicule introuvable ou appartient à un autre établissement.';
    end if;
  end if;

  -- Vérifier l'appartenance de l'ordre de travail à l'établissement courant
  if p_work_order_id is not null then
    select count(*) > 0 into v_vehicule_ok from public.work_orders where id = p_work_order_id and establishment_id = v_est;
    if not v_vehicule_ok then
      raise exception 'Ordre de travail introuvable ou appartient à un autre établissement.';
    end if;
  end if;

  -- Vente (anti-doublon par référence unique).
  insert into public.sales
    (establishment_id, client_id, vehicle_id, work_order_id, reference, status,
     subtotal, discount, tax_total, total, paid_total)
  values
    (v_est, p_client_id, p_vehicle_id, p_work_order_id, p_reference, v_statut,
     v_ht_nette, v_remise, v_tva, v_total, v_paye)
  returning id into v_sale;

  -- Lignes + stock (les prestations ne décrémentent JAMAIS).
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

  -- Règlements réels (> 0), hors crédit (pas un encaissement).
  for v_pay in select * from jsonb_array_elements(coalesce(p_payments, '[]'::jsonb)) loop
    if coalesce((v_pay->>'amount')::numeric, 0) > 0
       and lower(coalesce(v_pay->>'method', '')) <> 'credit' then
      insert into public.payments
        (establishment_id, sale_id, method, amount, received_by)
      values
        (v_est, v_sale, (v_pay->>'method')::public.payment_method,
         (v_pay->>'amount')::numeric, auth.uid());
    end if;
  end loop;

  return v_sale;
end;
$$;

revoke execute on function public.create_pos_sale_v2(text, uuid, uuid, uuid, jsonb, jsonb) from public, anon;
grant  execute on function public.create_pos_sale_v2(text, uuid, uuid, uuid, jsonb, jsonb) to authenticated;

comment on function public.create_pos_sale_v2(text, uuid, uuid, uuid, jsonb, jsonb) IS
  'Encaissement POS v2 : vérification serveur des totaux, statut dérivé du solde réel, crédit jamais compté comme encaissé, anti-doublon par référence, prestations sans stock, RLS intacte.';

-- Index de calcul du solde client (ventes non soldées).
create index if not exists idx_sales_client_status on public.sales (client_id, status);

-- ---------------------------------------------------------------------
-- 2. Solde client dérivé des ventes non soldées (source de vérité).
-- ---------------------------------------------------------------------
create or replace function public.pos_recalculer_solde_client(p_client_id uuid)
returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  v_est   uuid;
  v_solde numeric(12,2);
begin
  if p_client_id is null then return null; end if;
  select establishment_id into v_est from public.clients where id = p_client_id;
  if v_est is null then return null; end if;

  -- Un utilisateur authentifié ne peut resynchroniser qu'un client de son
  -- propre établissement (les appels internes/owner sans session restent OK).
  if auth.uid() is not null
     and v_est is distinct from public.current_establishment_id()
     and not public.is_saas_admin() then
    raise exception 'forbidden_establishment';
  end if;

  select coalesce(sum(greatest(coalesce(total, 0) - coalesce(paid_total, 0), 0)), 0)::numeric(12,2)
    into v_solde
    from public.sales
   where establishment_id = v_est
     and client_id = p_client_id
     and status in ('open'::public.sale_status, 'partial'::public.sale_status);

  update public.clients
     set balance_due = v_solde
   where id = p_client_id
     and establishment_id = v_est;

  return v_solde;
end;
$$;

revoke all on function public.pos_recalculer_solde_client(uuid) from public, anon;
grant execute on function public.pos_recalculer_solde_client(uuid) to authenticated;

-- Trigger : chaque vente créée/modifiée/supprimée resynchronise le solde
-- du client concerné, atomiquement dans la même transaction.
create or replace function public._sales_sync_client_balance()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    perform public.pos_recalculer_solde_client(old.client_id);
    return old;
  end if;
  perform public.pos_recalculer_solde_client(new.client_id);
  if tg_op = 'UPDATE' and old.client_id is distinct from new.client_id then
    perform public.pos_recalculer_solde_client(old.client_id);
  end if;
  return new;
end;
$$;

revoke all on function public._sales_sync_client_balance() from public, anon, authenticated;

drop trigger if exists trg_sales_sync_client_balance on public.sales;
create trigger trg_sales_sync_client_balance
after insert or update or delete on public.sales
for each row execute function public._sales_sync_client_balance();

-- Backfill : aligne les soldes existants sur les ventes réellement non
-- soldées (source de vérité unique de l'encours client).
update public.clients c
   set balance_due = coalesce((
     select sum(greatest(coalesce(s.total, 0) - coalesce(s.paid_total, 0), 0))
       from public.sales s
      where s.client_id = c.id
        and s.establishment_id = c.establishment_id
        and s.status in ('open'::public.sale_status, 'partial'::public.sale_status)
   ), 0)
 where c.balance_due is distinct from coalesce((
     select sum(greatest(coalesce(s.total, 0) - coalesce(s.paid_total, 0), 0))
       from public.sales s
      where s.client_id = c.id
        and s.establishment_id = c.establishment_id
        and s.status in ('open'::public.sale_status, 'partial'::public.sale_status)
   ), 0);

comment on function public.pos_recalculer_solde_client(uuid) IS
  'Recalcule clients.balance_due depuis les ventes open/partial du client (idempotent, contrôle établissement).';

commit;
