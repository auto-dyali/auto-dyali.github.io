-- AUTO_D — B-03 : PLAN d'arbitrage du type de `products.stock` (NON APPLIQUÉ).
--
-- ⚠ CE FICHIER N'EST PAS UNE MIGRATION AUTO-APPLIQUÉE.
-- Il est stocké dans `supabase/apply/` (bucket « en attente d'exécution
-- explicite ») et ne sera JAMAIS appliqué par `supabase db push`.
-- Il exige un GO EXPLICITE sur le type cible (voir le dossier de livraison).
--
-- ══════════════════════════════════════════════════════════════════════════
-- 1. CONSTAT (mesuré sur Staging en lecture seule + reproduit en local)
-- ══════════════════════════════════════════════════════════════════════════
--   products.stock          : integer NOT NULL
--   sale_items.quantity     : numeric(10,2)
--   stock_movements.quantity: numeric(10,2)
--
--   Le compteur physique de stock est le SEUL élément INTEGER du grand
--   livre POS, alors que le panier accepte des quantités à 2 décimales
--   (`arrondi2` dans `src/modules/new-pos/core/cart-engine.ts`) et que le
--   domaine contient des ventes au litre / au mètre (champ `unit` libre).
--
--   Conséquence mesurée (instance PostgreSQL locale, migration 0025 en
--   l'état + RPC B-02) :
--
--       stock initial                 : 10
--       VENTE serveur qté 2,5         : stock 8   (10 - 2,5 = 7,5 → arrondi 8)
--       grand livre (mouvement 'out') : 2,5
--       RETOUR serveur qté 2,5        : stock 11  (8 + arrondi(2,5) = 8 + 3)
--       grand livre (mouvement 'in')  : 2,5
--       ÉCART après un cycle complet  : +1 unité  ✗
--
--   Autrement dit : tant que `products.stock` est un INTEGER, l'opération
--   « vendre puis retourner » N'EST PAS RÉVERSIBLE. L'écart se répète à
--   chaque cycle sur les produits vendus en quantité fractionnaire.
--
-- ══════════════════════════════════════════════════════════════════════════
-- 2. ARBITRAGE PROPOSÉ (verdict B-03)
-- ══════════════════════════════════════════════════════════════════════════
--   VERDICT : `products.stock` doit devenir `numeric(12,2)`.
--
--   Justification :
--   (a) C'est le SEUL type qui rend le grand livre auto-cohérent : le
--       compteur physique doit pouvoir porter la même valeur que la ligne
--       de vente et que le mouvement de stock. numeric ↔ numeric = symétrie
--       totale ; integer ↔ numeric = arrondi non réversible.
--   (b) L'élargissement integer → numeric(12,2) est NON DESTRUCTIF : toutes
--       les valeurs entières existantes sont exactement représentables, il
--       n'y a aucune réécriture de ligne et aucune perte de donnée.
--   (c) AUCUNE modification de code applicatif n'est nécessaire : les
--       expressions serveur existent déjà (`stock = stock - v_qty` dans
--       `create_pos_sale_v2`, `stock = stock + v_delta` dans
--       `refund_pos_sale`) et deviennent exactes automatiquement.
--   (d) La RPC `refund_pos_sale` (migration B-02) détecte le type réel de
--       la colonne à l'exécution : elle reste correcte AVEC integer
--       (arrondi + mesure de la dérive journalisée) et devient exacte
--       AVEC numeric (dérive nulle).
--
--   Option de repli si le type ne peut pas changer (arbitrage métier
--   « quantités entières uniquement ») : la vente serveur doit alors
--   INTERDIRE les quantités fractionnaires (sinon la dérive revient), et
--   le comptage physique devient exact par construction. Cette option
--   dégrade le métier (plus de vente au litre / au mètre) : elle n'est
--   recommandée qu'en cas de refus du type numeric.
--
-- ══════════════════════════════════════════════════════════════════════════
-- 3. SCRIPT D'APPLICATION (à exécuter UNIQUEMENT après GO)
-- ══════════════════════════════════════════════════════════════════════════

\echo '── AUTO_D B-03 : élargissement de products.stock (integer → numeric(12,2)) ──'

-- 1) Sauvegarde de la valeur de référence (traçabilité de la migration).
create table if not exists public.auto_d_b03_stock_backup (
  product_id uuid primary key,
  stock_old   integer not null,
  migrated_at timestamptz not null default now()
);

insert into public.auto_d_b03_stock_backup (product_id, stock_old)
select id, stock from public.products
on conflict (product_id) do nothing;

-- 2) Élargissement du type (verrou ACCESS EXCLUSIVE, écriture courte).
alter table public.products
  alter column stock type numeric(12,2) using stock::numeric(12,2);

-- 3) Contrôles post-application.
do $$
declare
  v_bad integer;
begin
  -- La colonne doit être numeric et plus null.
  if (select format_type(a.atttypid, a.atttypmod)
        from pg_attribute a
       where a.attrelid = 'public.products'::regclass
         and a.attname = 'stock' and not a.attisdropped) not like 'numeric%' then
    raise exception 'B-03 : products.stock n''est pas numeric après migration.';
  end if;
  -- Aucune perte de valeur : chaque stock sauvegardé doit être identique.
  select count(*) into v_bad
    from public.auto_d_b03_stock_backup b
    join public.products p on p.id = b.product_id
   where p.stock <> b.stock_old::numeric;
  if v_bad > 0 then
    raise exception 'B-03 : % produit(s) ont une valeur de stock modifiée (attendu 0).', v_bad;
  end if;
end;
$$;

\echo '✓ B-03 : products.stock est désormais numeric(12,2) — aucune valeur modifiée.'

-- ══════════════════════════════════════════════════════════════════════════
-- 4. ROLLBACK : supabase/rollbacks/auto-d/20261211091500_products_stock_numeric.sql
-- ══════════════════════════════════════════════════════════════════════════
