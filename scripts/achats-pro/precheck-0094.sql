-- PRECHECK 0094 (LECTURE SEULE) — état des objets AVANT application.
-- Usage : npx supabase db query --remote=<ref> --read-only -f scripts/achats-pro/precheck-0094.sql
-- Interprétation : chaque ligne « objet » indique PRESENT/ABSENT.
--   STAGING attendu    : purchase_orders.order_kind/source_channel/ordered_by_name PRESENT,
--                        supplier_invoice_items PRESENT, suppliers.* ABSENT,
--                        ad_notes_meta/ad_sync_contact_meta/trg ABSENTS.
--   PRODUCTION attendu : purchase_orders.order_kind/source_channel/ordered_by_name ABSENT,
--                        supplier_invoice_items ABSENT, suppliers.* PRESENT,
--                        ad_notes_meta/ad_sync_contact_meta/trg SUPPLIERS PRESENTS.
-- Tout autre état = incohérent → NE PAS APPLIQUER, diagnostiquer d'abord.

select 'purchase_orders.order_kind' as objet,
       case when exists (select 1 from information_schema.columns
                          where table_schema='public' and table_name='purchase_orders' and column_name='order_kind')
            then 'PRESENT' else 'ABSENT' end as etat
union all
select 'purchase_orders.source_channel',
       case when exists (select 1 from information_schema.columns
                          where table_schema='public' and table_name='purchase_orders' and column_name='source_channel')
            then 'PRESENT' else 'ABSENT' end
union all
select 'purchase_orders.ordered_by_name',
       case when exists (select 1 from information_schema.columns
                          where table_schema='public' and table_name='purchase_orders' and column_name='ordered_by_name')
            then 'PRESENT' else 'ABSENT' end
union all
select 'supplier_invoice_items (table)',
       case when to_regclass('public.supplier_invoice_items') is not null then 'PRESENT' else 'ABSENT' end
union all
select 'suppliers (7 colonnes dédiées)',
       case when (select count(*) from information_schema.columns
                   where table_schema='public' and table_name='suppliers'
                     and column_name in ('category','ice','rc','address','city','payment_terms','delivery_delay')) = 7
            then 'PRESENT'
            else 'ABSENT (' || (select count(*) from information_schema.columns
                   where table_schema='public' and table_name='suppliers'
                     and column_name in ('category','ice','rc','address','city','payment_terms','delivery_delay')) || '/7)' end
union all
select 'ad_notes_meta (fonction)',
       case when exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                          where n.nspname='public' and p.proname='ad_notes_meta')
            then 'PRESENT' else 'ABSENT' end
union all
select 'ad_sync_contact_meta (fonction)',
       case when exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                          where n.nspname='public' and p.proname='ad_sync_contact_meta')
            then 'PRESENT' else 'ABSENT' end
union all
select 'trg_suppliers_ad_meta (trigger)',
       case when exists (select 1 from pg_trigger where tgname='trg_suppliers_ad_meta')
            then 'PRESENT' else 'ABSENT' end
union all
select 'FK suppliers.establishment_id → establishments',
       case when exists (select 1 from pg_constraint where conrelid='public.suppliers'::regclass
                          and confrelid='public.establishments'::regclass)
            then 'PRESENT' else 'ABSENT' end
union all
select 'FK supplier_invoices (cible de supplier_invoice_items)',
       case when to_regclass('public.supplier_invoices') is not null then 'PRESENT' else 'ABSENT' end
order by objet;
