-- =====================================================================
-- AUTO DYALI — MIGRATION 0044 — ROLLBACK (OPÉRATION DE MODIFICATION)
-- Fichier : ops/rollback-0044.sql
-- Cible   : projet Supabase nxmsqqoflskfajqrqddw (PRODUCTION)
--
-- ⚠⚠ EXÉCUTION INTERDITE SANS UN GO EXPLICITE DISTINCT ⚠⚠
--   Ce rollback n'est JAMAIS exécuté automatiquement par un script.
--   Il doit être validé par le propriétaire avec son propre GO.
--
-- Effet : retour à l'état AVANT 0044 :
--   • suppression des 3 colonnes clients et des 7 colonnes suppliers
--     ajoutées par 0044 (ainsi que la contrainte associée) ;
--   • suppression des 2 triggers de synchronisation ;
--   • suppression des fonctions ad_notes_meta, ad_sync_contact_meta et
--     mouvement_stock (elles n'existaient pas avant 0044) ;
--   • RESTAURATION de public.decrement_product_stock (elle n'est JAMAIS
--     supprimée : le module Devis l'appelle) dans sa version 0012.
--
-- Perte de données : les colonnes dedicated supprimées ne contiennent que
-- des valeurs DÉRIVÉES des `notes` (le backfill 0044 les a recopiées) ;
-- les `notes` ne sont jamais touchées par 0044 → relancer 0044 les
-- reconstruit à l'identique. Seules les saisies directes postérieures à
-- 0044 (hors métadonnées) seraient perdues.
--
-- Écart assumé par rapport à 0012 : la ligne `updated_at = now()` est
-- retirée du corps restauré. La colonne `products.updated_at` N'EXISTE
-- PAS sur la base de production : la conserver rendrait la RPC inutilisable
-- (« column updated_at does not exist »), c'est-à-dire l'état cassé
-- actuel. Le comportement de stock est sinon identique à 0012
-- (écrasement à 0 en cas de survente, pas de verrou de ligne).
-- =====================================================================

begin;

-- --- 1. Triggers de synchronisation ------------------------------------
drop trigger if exists trg_clients_ad_meta on public.clients;
drop trigger if exists trg_suppliers_ad_meta on public.suppliers;

-- --- 2. Fonctions ajoutées par 0044 ------------------------------------
drop function if exists public.ad_sync_contact_meta();
drop function if exists public.ad_notes_meta(text);
drop function if exists public.mouvement_stock(uuid, public.stock_move_dir, numeric, text, uuid, uuid);

-- --- 3. Restauration de decrement_product_stock (version 0012) ----------
--      Jamais de DROP : la fonction est appelée par le code déployé.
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
  v_stock integer;
begin
  if not (public.is_manager() or public.is_saas_admin()) then
    raise exception 'Accès refusé : réservé aux managers.';
  end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Quantité invalide : %', p_quantity;
  end if;

  update public.products
     set stock = greatest(coalesce(stock, 0) - p_quantity, 0)
   where id = p_product_id
     and establishment_id = public.current_establishment_id()
  returning stock into v_stock;

  if v_stock is null then
    raise exception 'Produit introuvable dans votre établissement.';
  end if;
end;
$$;

-- Droits : identiques à 0012 pour l'application, mais PLUS strictS que
-- l'état d'origine (PUBLIC/anon restent exclus — pas de régression de
-- sécurité, aucune casse fonctionnelle).
revoke all on function public.decrement_product_stock(uuid, integer) from public;
revoke execute on function public.decrement_product_stock(uuid, integer) from anon;
grant execute on function public.decrement_product_stock(uuid, integer) to authenticated;
grant execute on function public.decrement_product_stock(uuid, integer) to service_role;

-- --- 4. Contrainte et colonnes ajoutées par 0044 -----------------------
alter table public.clients drop constraint if exists clients_client_type_check;
alter table public.clients drop column if exists client_type;
alter table public.clients drop column if exists ice;
alter table public.clients drop column if exists rc;
alter table public.suppliers drop column if exists category;
alter table public.suppliers drop column if exists ice;
alter table public.suppliers drop column if exists rc;
alter table public.suppliers drop column if exists address;
alter table public.suppliers drop column if exists city;
alter table public.suppliers drop column if exists payment_terms;
alter table public.suppliers drop column if exists delivery_delay;

commit;
