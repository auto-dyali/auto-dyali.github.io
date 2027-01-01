-- Audit PSR — RPC `decrement_product_stock` manquante en STAGING (déjà présente en Production).
--
-- Le module Devis (`quotes-module.tsx`) convertit un devis en vente puis appelle
-- `decrement_product_stock(p_product_id, p_quantity)`. La Production possède
-- cette RPC (version durcie de 0044 : verrouillage de ligne, refus de survente,
-- contrôle manager/saas_admin) ; le Staging ne l'avait pas (0044 partiellement
-- absente). On aligne le Staging sur le corps exact de la Production, sans
-- modifier la Production.
--
-- Rollback : supabase/rollbacks/auto-d/20270101124500_audit_psr_decrement_stock_rpc_staging.sql

create or replace function public.decrement_product_stock(
  p_product_id uuid,
  p_quantity integer
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_est   uuid := public.current_establishment_id();
  v_stock integer;
begin
  if public.is_manager() is not true and public.is_saas_admin() is not true then
    raise exception 'Accès refusé : réservé aux managers.' using errcode = '42501';
  end if;

  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Quantité invalide : %', p_quantity using errcode = '22023';
  end if;

  select stock
    into v_stock
    from public.products
   where id = p_product_id
     and establishment_id = v_est
   for update;

  if not found then
    raise exception 'Produit introuvable dans votre établissement.' using errcode = 'P0002';
  end if;

  if v_stock < p_quantity then
    raise exception 'Stock insuffisant : demandé %, disponible %.', p_quantity, v_stock
      using errcode = 'P0001';
  end if;

  update public.products
     set stock = v_stock - p_quantity
   where id = p_product_id;
end;
$$;

revoke all on function public.decrement_product_stock(uuid, integer) from public;
revoke execute on function public.decrement_product_stock(uuid, integer) from anon;
grant execute on function public.decrement_product_stock(uuid, integer) to authenticated;
grant execute on function public.decrement_product_stock(uuid, integer) to service_role;

