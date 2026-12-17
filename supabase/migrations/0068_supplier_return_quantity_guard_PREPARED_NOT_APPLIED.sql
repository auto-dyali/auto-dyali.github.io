-- 0068_supplier_return_quantity_guard_PREPARED_NOT_APPLIED.sql
-- Contrôle serveur des quantités retournables + liens documentaires dans validate_supplier_return.
-- PREPARED ONLY. Ne pas appliquer sans GO explicite.
--
-- Objectif: empêcher le retour de quantités supérieures à :
--   (quantité réellement reçue) - (quantité déjà retournée et validée)
-- par produit et par établissement.
--
-- Protection concurrente: advisory lock de transaction par produit
-- (establishment_id:product_id) pour sérialiser les validations concurrentes
-- sur un même produit, sans bloquer les retours sur d'autres produits.
-- Deux retours simultanés sur le même produit ne pourront pas dépasser
-- la quantité réellement reçue et encore retournable.
--
-- Liens documentaires: colonnes linked_bl_id / linked_reception_id sur supplier_returns
-- pour une traçabilité documentaire réelle (FK, pas du texte libre dans reason).

begin;

-- ---------------------------------------------------------------------------
-- 1) Colonnes de lien documentaire sur supplier_returns (non destructif)
-- ---------------------------------------------------------------------------
alter table public.supplier_returns
  add column if not exists linked_bl_id uuid references public.supplier_delivery_notes(id) on delete set null;
alter table public.supplier_returns
  add column if not exists linked_reception_id uuid references public.supplier_receptions(id) on delete set null;

create index if not exists supplier_returns_linked_bl_id_idx on public.supplier_returns(linked_bl_id);
create index if not exists supplier_returns_linked_reception_id_idx on public.supplier_returns(linked_reception_id);

-- ---------------------------------------------------------------------------
-- 2) Contrôle serveur des quantités retournables (validate_supplier_return)
-- ---------------------------------------------------------------------------
create or replace function public.validate_supplier_return(p_return_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_profile record;
  v_ret record;
  v_item record;
  v_moved int := 0;
  v_product record;
  v_current_stock numeric;
  v_received numeric;
  v_already_returned numeric;
  v_returnable numeric;
begin
  if v_uid is null then raise exception 'Authentification requise.'; end if;
  if p_return_id is null then raise exception 'Identifiant retour requis.'; end if;

  select p.establishment_id, p.role, p.is_active
    into v_profile
    from public.profiles p
   where p.id = v_uid
    limit 1;
  if v_profile is null or v_profile.is_active is not true then
    raise exception 'Profil inactif ou introuvable.';
  end if;
  if v_profile.role not in ('manager','saas_admin') then
    raise exception 'Rôle non autorisé.';
  end if;

  select * into v_ret
    from public.supplier_returns
   where id = p_return_id and establishment_id = v_profile.establishment_id
    for update;
  if v_ret is null then raise exception 'Retour introuvable.'; end if;
  if v_ret.status = 'valide' then
    return jsonb_build_object('ok', true, 'already_validated', true, 'moved_lines', 0);
  end if;

  if v_ret.supplier_id is not null then
    if not exists (
      select 1 from public.suppliers s
      where s.id = v_ret.supplier_id and s.establishment_id = v_ret.establishment_id
    ) then
      raise exception 'Fournisseur hors établissement (refusé).';
    end if;
  end if;
  if v_ret.purchase_order_id is not null then
    if not exists (
      select 1 from public.purchase_orders po
      where po.id = v_ret.purchase_order_id and po.establishment_id = v_ret.establishment_id
    ) then
      raise exception 'Commande hors établissement (refusé).';
    end if;
  end if;

  if v_ret.linked_bl_id is not null then
    if not exists (
      select 1 from public.supplier_delivery_notes dn
      where dn.id = v_ret.linked_bl_id
        and dn.establishment_id = v_ret.establishment_id
        and (v_ret.supplier_id is null or dn.supplier_id = v_ret.supplier_id)
    ) then
      raise exception 'BL lié hors établissement ou inexistant (refusé).';
    end if;
  end if;
  if v_ret.linked_reception_id is not null then
    if not exists (
      select 1 from public.supplier_receptions r
      where r.id = v_ret.linked_reception_id
        and r.establishment_id = v_ret.establishment_id
        and (v_ret.supplier_id is null or r.supplier_id = v_ret.supplier_id)
    ) then
      raise exception 'Réception liée hors établissement ou inexistante (refusée).';
    end if;
  end if;

  -- Pour chaque ligne de retour, verrouiller le produit via advisory lock
  -- afin de sérialiser les validations concurrentes sur un même produit,
  -- sans bloquer les retours sur d'autres produits.
  -- On trie par product_id pour éviter les deadlocks entre transactions
  -- concurrentes.
  for v_item in
    select sri.id, sri.product_id, sri.quantity
      from public.supplier_return_items sri
     where sri.return_id = v_ret.id and sri.establishment_id = v_ret.establishment_id
     order by sri.product_id
    for update
  loop
    if v_item.product_id is null then continue; end if;
    if coalesce(v_item.quantity,0) <= 0 then
      raise exception 'Quantité retour invalide.';
    end if;

    -- Verrouiller ce produit spécifique pour sérialiser les validations concurrentes
    select pg_advisory_xact_lock(hashtext(v_ret.establishment_id || ':' || v_item.product_id));

    select * into v_product
      from public.products pr
     where pr.id = v_item.product_id
       and pr.establishment_id = v_ret.establishment_id
      for update;
    if v_product is null then
      raise exception 'Produit hors établissement ou introuvable (refusé).';
    end if;

    select coalesce(sum(ri.quantity_received), 0)
      into v_received
      from public.supplier_reception_items ri
      join public.supplier_receptions r on r.id = ri.reception_id
     where ri.product_id = v_item.product_id
       and ri.establishment_id = v_ret.establishment_id
       and r.status = 'validee';

    select coalesce(sum(sri2.quantity), 0)
      into v_already_returned
      from public.supplier_return_items sri2
      join public.supplier_returns r2 on r2.id = sri2.return_id
     where sri2.product_id = v_item.product_id
       and sri2.establishment_id = v_ret.establishment_id
       and r2.status = 'valide'
       and r2.id <> v_ret.id;

    v_returnable := greatest(0, v_received - v_already_returned);

    if v_item.quantity > v_returnable then
      raise exception
        'Retour excessif pour le produit %: demandé %, retournable % (reçu %, déjà retourné %).',
        v_product.name, v_item.quantity, v_returnable, v_received, v_already_returned;
    end if;

    if exists (
      select 1 from public.stock_movements sm
       where sm.establishment_id = v_ret.establishment_id
         and sm.product_id = v_item.product_id
         and sm.direction = 'out'
         and sm.reference = (v_ret.reference || '#RETLINE:' || v_item.id::text)
    ) then
      continue;
    end if;

    v_current_stock := coalesce(v_product.stock, 0);
    if v_current_stock < v_item.quantity then
      raise exception
        'Stock insuffisant pour le retour (produit %, stock %, demandé %).',
        v_product.name, v_current_stock, v_item.quantity;
    end if;

    insert into public.stock_movements (
      establishment_id, product_id, direction, quantity, reference, actor_id
    ) values (
      v_ret.establishment_id, v_item.product_id, 'out', v_item.quantity,
      (v_ret.reference || '#RETLINE:' || v_item.id::text), v_uid
    );

    update public.products
       set stock = coalesce(stock,0) - v_item.quantity
     where id = v_item.product_id and establishment_id = v_ret.establishment_id;
    v_moved := v_moved + 1;
  end loop;

  update public.supplier_returns set status = 'valide' where id = v_ret.id;
  return jsonb_build_object('ok', true, 'already_validated', false, 'moved_lines', v_moved);
end;
$$;

revoke all on function public.validate_supplier_return(uuid) from public;
revoke execute on function public.validate_supplier_return(uuid) from anon;
revoke execute on function public.validate_supplier_return(uuid) from authenticated;
revoke execute on function public.validate_supplier_return(uuid) from service_role;
grant execute on function public.validate_supplier_return(uuid) to authenticated;

commit;

-- Rollback manuel (si besoin):
-- begin;
-- drop trigger if exists trg_guard_supplier_bl_item_overdelivery on public.supplier_delivery_note_items;
-- drop function if exists public.guard_supplier_bl_item_overdelivery();
-- drop trigger if exists trg_guard_supplier_bl_item_overdelivery on public.supplier_delivery_note_items;
-- drop function if exists public.guard_supplier_bl_item_overdelivery();
-- commit;
