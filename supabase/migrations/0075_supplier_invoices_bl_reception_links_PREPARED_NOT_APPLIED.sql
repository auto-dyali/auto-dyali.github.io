-- 0075_supplier_invoices_bl_reception_links_PREPARED_NOT_APPLIED.sql
-- ACHATS PRO: liens documentaires BL et réception sur les factures fournisseur.
-- PREPARED ONLY. Ne pas appliquer sans GO explicite (STAGING d'abord).
-- Dépend de : 0020 (supplier_invoices), 0059 (supplier_delivery_notes,
--             supplier_receptions).
--
-- Objet: rapprochement facture <-> BL <-> réception (exigence MODULE ACHATS
-- PRO: "Factures liées aux commandes, BL et réceptions"). Colonnes additives,
-- on delete set null (pas de suppression en cascade).

begin;

alter table public.supplier_invoices
  add column if not exists delivery_note_id uuid references public.supplier_delivery_notes(id) on delete set null;

alter table public.supplier_invoices
  add column if not exists reception_id uuid references public.supplier_receptions(id) on delete set null;

create index if not exists supplier_invoices_delivery_note_id_idx
  on public.supplier_invoices(delivery_note_id);

create index if not exists supplier_invoices_reception_id_idx
  on public.supplier_invoices(reception_id);

commit;

-- Rollback manuel (si besoin):
-- begin;
-- drop index if exists public.supplier_invoices_delivery_note_id_idx;
-- drop index if exists public.supplier_invoices_reception_id_idx;
-- alter table public.supplier_invoices drop column if exists delivery_note_id;
-- alter table public.supplier_invoices drop column if exists reception_id;
-- commit;
