-- AUTO_D — B-03 : ROLLBACK de 0033_PLAN_B03_PRODUCTS_STOCK_NUMERIC.sql
--
-- Restitue le type `integer` de `products.stock` et supprime la table
-- de sauvegarde de la migration.
--
-- ⚠ Le retour à `integer` est un RESTRICTIF : il arrondit au plus proche
-- toute valeur fractionnaire du stock. Si des stocks fractionnaires ont été
-- enregistrés entre-temps, ils sont arrondis (écart ≤ 0,5 unité par
-- produit) — la table `auto_d_b03_stock_backup` permet de vérifier qu'aucun
-- écart n'a été introduit par le rollback lui-même.
--
-- Après ce rollback, la RPC `refund_pos_sale` repasse automatiquement en
-- mode « compteur entier » : elle arrondit et journalise de nouveau la
-- dérive (`derive_stock`). Aucun changement de code n'est requis.

\set ON_ERROR_STOP on

alter table public.products
  alter column stock type integer using round(stock)::integer;

drop table if exists public.auto_d_b03_stock_backup;

comment on column public.products.stock is
  'B-03 (rollback) : compteur de stock entier — la quantité fractionnaire reste portée par le grand livre (sale_items / stock_movements, numeric(10,2)).';
