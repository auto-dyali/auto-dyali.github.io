-- 0074_supplier_bl_items_tva_PREPARED_NOT_APPLIED.sql
-- ACHATS PRO: TVA par ligne de bon de livraison fournisseur.
-- PREPARED ONLY. Ne pas appliquer sans GO explicite (STAGING d'abord).
-- Dépend de : 0059 (supplier_delivery_note_items).
--
-- Objet: le formulaire BL saisit quantités livrées/acceptées/refusées, PU et
-- TVA par ligne (exigence MODULE ACHATS PRO). La colonne est additive et
-- non destructive; défaut 0 pour préserver les données existantes.

begin;

alter table public.supplier_delivery_note_items
  add column if not exists tva_pct numeric not null default 0
  check (tva_pct >= 0 and tva_pct <= 100);

comment on column public.supplier_delivery_note_items.tva_pct is
  'TVA appliquée à la ligne BL (%, 0-100). Saisie fournisseur, informative pour le rapprochement facture.';

commit;

-- Rollback manuel (si besoin):
-- begin;
-- alter table public.supplier_delivery_note_items drop column if exists tva_pct;
-- commit;
