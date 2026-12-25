-- PRECHECK 0097 (LECTURE SEULE) — état AVANT application.
-- Attendu AVANT : garde ABSENTE, fonction ABSENTE, trigger tenant PRÉSENT,
-- RLS activée, ACL inchangées (références : authenticated=arwdDxtm factures,
-- arwdDxtm paiements/usages — les droits applicatifs ne sont PAS modifiés par 0097).
select 'trigger garde annulation' as objet,
       case when exists (select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid
                          where c.relname = 'supplier_invoices'
                            and t.tgname = 'trg_supplier_invoices_guard_annulation')
            then 'PRESENT' else 'ABSENT' end as etat
union all
select 'fonction garde',
       case when exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                          where n.nspname = 'public'
                            and p.proname = '_supplier_invoices_guard_annulation')
            then 'PRESENT' else 'ABSENT' end
union all
select 'trigger tenant (préexistant)',
       case when exists (select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid
                          where c.relname = 'supplier_invoices'
                            and t.tgname = 'trg_supplier_invoices_tenant')
            then 'PRESENT' else 'ABSENT' end
union all
select 'RLS supplier_invoices',
       case when (select relrowsecurity from pg_class where oid = 'public.supplier_invoices'::regclass)
            then 'ACTIVEE' else 'DESACTIVEE' end
union all
select 'ACL supplier_invoices',
       (select c.relacl::text from pg_class c where c.oid = 'public.supplier_invoices'::regclass)
union all
select 'ACL supplier_payments',
       (select c.relacl::text from pg_class c where c.oid = 'public.supplier_payments'::regclass)
union all
select 'ACL supplier_credit_note_usages',
       (select c.relacl::text from pg_class c where c.oid = 'public.supplier_credit_note_usages'::regclass)
order by objet;
