-- 0067_supplier_invoice_items_PREPARED_NOT_APPLIED.sql
-- Lignes produits des factures fournisseurs (catalogue STOCK unique).
-- PREPARED ONLY. Ne pas appliquer sans GO explicite.
-- Dépend de : 0020 (supplier_invoices).
--
-- Objet: permettre le rapprochement facture <-> produits stock réels
-- avec TRUE product_id, quantités, prix HT/TVA/TTC par ligne.
-- Les lignes de service/frais ont product_id = null (pas de mouvement stock).

begin;

create table if not exists public.supplier_invoice_items (
  id uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id) on delete cascade,
  invoice_id uuid not null references public.supplier_invoices(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  label text not null,
  quantity numeric not null check (quantity >= 0),
  unit_price numeric not null check (unit_price >= 0),
  discount_pct numeric not null default 0 check (discount_pct >= 0 and discount_pct <= 100),
  tva_amount numeric not null default 0 check (tva_amount >= 0),
  ttc_amount numeric not null default 0 check (ttc_amount >= 0),
  created_at timestamptz not null default now()
);

create index if not exists supplier_invoice_items_invoice_idx on public.supplier_invoice_items(invoice_id);
create index if not exists supplier_invoice_items_product_idx on public.supplier_invoice_items(product_id);

alter table public.supplier_invoice_items enable row level security;
drop policy if exists supplier_invoice_items_tenant on public.supplier_invoice_items;
create policy supplier_invoice_items_tenant on public.supplier_invoice_items
  for all to authenticated
  using (establishment_id = public.current_establishment_id())
  with check (establishment_id = public.current_establishment_id());

revoke all on public.supplier_invoice_items from anon;
grant select, insert, update, delete on public.supplier_invoice_items to authenticated;

-- Rollback manuel (si besoin):
-- begin;
-- drop policy if exists supplier_invoice_items_tenant on public.supplier_invoice_items;
-- drop table if exists public.supplier_invoice_items;
-- commit;
