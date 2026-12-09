-- AUTO DYALI — Réparation de données (PAS une migration)
-- Projet : nxmsqqoflskfajqrqddw (production AUTO DYALI)
-- Objet : remettre products.stock au niveau du stock physique constaté pour le
--         produit a345f967-d6e3-4b46-aa52-37d21f2c1ad2, qui affichait 10 en
--         lots (product_lots) alors que la caisse lit products.stock (= 0).
--
-- Le bloc est idempotent : relancé, il ne crée pas de mouvement en double.
-- À exécuter dans le SQL Editor Supabase, APRÈS validation du diagnostic.
-- Aucun DDL, aucune autre ligne touchée.

-- 1) DIAGNOSTIC (lecture seule) ---------------------------------------------
select
  p.id,
  p.name,
  p.sku,
  p.establishment_id,
  p.stock                                   as stock_caisse,
  coalesce(l.qty_lots, 0)                   as qty_lots,
  coalesce(v.qty_vendue, 0)                 as qty_vendue,
  coalesce(m.qty_in, 0)                      as mouvements_in,
  coalesce(m.qty_out, 0)                     as mouvements_out
from public.products p
left join (
  select product_id, sum(quantity) as qty_lots
  from public.product_lots group by product_id
) l on l.product_id = p.id
left join (
  select si.product_id, sum(si.quantity) as qty_vendue
  from public.sale_items si
  join public.sales s on s.id = si.sale_id
  where s.status not in ('refunded', 'cancelled')
  group by si.product_id
) v on v.product_id = p.id
left join (
  select product_id,
         sum(case when direction = 'in'  then quantity else 0 end) as qty_in,
         sum(case when direction = 'out' then quantity else 0 end) as qty_out
  from public.stock_movements group by product_id
) m on m.product_id = p.id
where p.id = 'a345f967-d6e3-4b46-aa52-37d21f2c1ad2';

-- 2) RÉPARATION (écriture, une seule ligne produit + un mouvement) ----------
-- Stock physique vérifié par la propriétaire : 10 unités.
do $$
declare
  v_produit uuid := 'a345f967-d6e3-4b46-aa52-37d21f2c1ad2';
  v_cible   integer := 10;
  v_est     uuid;
  v_actuel  integer;
  v_delta   integer;
begin
  select establishment_id, coalesce(stock, 0)
    into v_est, v_actuel
    from public.products
   where id = v_produit;

  if v_est is null then
    raise exception 'Produit % introuvable — aucun changement.', v_produit;
  end if;

  v_delta := v_cible - v_actuel;
  if v_delta = 0 then
    raise notice 'Stock déjà à % — aucun changement.', v_cible;
    return;
  end if;

  update public.products
     set stock = v_cible
   where id = v_produit;

  insert into public.stock_movements
    (establishment_id, product_id, direction, quantity, reference)
  values
    (v_est, v_produit,
     case when v_delta > 0 then 'in'::public.stock_move_dir else 'out'::public.stock_move_dir end,
     abs(v_delta),
     'AJUSTEMENT INVENTAIRE — stock physique vérifié (10)');

  raise notice 'Stock % : % -> % (mouvement % de %).', v_produit, v_actuel, v_cible,
    case when v_delta > 0 then 'in' else 'out' end, abs(v_delta);
end $$;
