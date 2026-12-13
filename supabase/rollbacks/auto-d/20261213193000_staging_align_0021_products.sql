-- Retour arrière — alignement 0021 sur STAGING.
-- ATTENTION : rétablit la contrainte historique à 5 catégories et retire oem_ref.
-- Le code POS/STOCK doit être aligné avant d'appliquer ce rollback.

alter table public.products drop constraint if exists products_category_check;
alter table public.products add constraint products_category_check check (category in
  ('piece', 'accessoire', 'lubrifiant', 'merchandise', 'autrep'));

alter table public.products drop column if exists oem_ref;
