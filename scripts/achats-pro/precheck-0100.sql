-- PRECHECK 0100 — résolution contestation facture (lecture seule)
select 'factures_contestees' as k, count(*)::text as v
from public.supplier_invoices where status='contestee'
union all
select 'trigger_guard_contestation_exists',
  exists(select 1 from pg_trigger t join pg_class c on c.oid=t.tgrelid
         where c.relname='supplier_invoices' and t.tgname='trg_supplier_invoices_guard_contestation')::text
union all
select 'fn_resoudre_exists',
  exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
         where n.nspname='public' and p.proname='resoudre_contestation_facture')::text
union all
select 'audit_table_exists',
  exists(select 1 from information_schema.tables
         where table_schema='public' and table_name='supplier_invoice_status_audit')::text;
