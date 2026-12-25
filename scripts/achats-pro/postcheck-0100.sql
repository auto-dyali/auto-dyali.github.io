-- POSTCHECK 0100
select 'fn_resoudre_exists' as k,
  exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
         where n.nspname='public' and p.proname='resoudre_contestation_facture')::text as v
union all
select 'guard_trigger_exists',
  exists(select 1 from pg_trigger t join pg_class c on c.oid=t.tgrelid
         where c.relname='supplier_invoices' and t.tgname='trg_supplier_invoices_guard_contestation')::text
union all
select 'audit_table_exists',
  exists(select 1 from information_schema.tables
         where table_schema='public' and table_name='supplier_invoice_status_audit')::text
union all
select 'fn_security_definer',
  (select p.prosecdef::text from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='public' and p.proname='resoudre_contestation_facture')
union all
select 'fn_search_path',
  coalesce((select array_to_string(p.proconfig, ',') from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='public' and p.proname='resoudre_contestation_facture'),'');
