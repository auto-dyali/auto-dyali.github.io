-- POSTCHECK 0097 (LECTURE SEULE) — état APRÈS application.
-- Attendu APRÈS : trigger garde PRÉSENT « BEFORE UPDATE OR DELETE ... FOR EACH
-- ROW » (tgtype = 0x1B = 27 : ROW 0x01 + BEFORE 0x02 + DELETE 0x08 + UPDATE 0x10),
-- fonction PRÉSENTE (security INVOKER, search_path pg_catalog/public), trigger
-- tenant toujours PRÉSENT, RLS TOUJOURS activée, ACL IDENTIQUES au precheck
-- (aucun droit applicatif modifié).
select 'trigger garde annulation' as objet,
       case when exists (select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid
                          where c.relname = 'supplier_invoices'
                            and t.tgname = 'trg_supplier_invoices_guard_annulation')
            then 'OK' else 'ECHEC' end as etat
union all
select 'trigger garde : BEFORE UPDATE OR DELETE ROW (tgtype=27)',
       case when (select t.tgtype::int from pg_trigger t join pg_class c on c.oid = t.tgrelid
                   where c.relname = 'supplier_invoices'
                     and t.tgname = 'trg_supplier_invoices_guard_annulation') = 27
            then 'OK' else 'ECHEC' end
union all
select 'fonction garde : security invoker (prosecdef=false)',
       case when (select p.prosecdef from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                   where n.nspname = 'public' and p.proname = '_supplier_invoices_guard_annulation') = false
            then 'OK' else 'ECHEC' end
union all
select 'fonction garde : search_path pg_catalog/public',
       case when (select p.proconfig::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                   where n.nspname = 'public' and p.proname = '_supplier_invoices_guard_annulation')
                  like '%search_path=pg_catalog, public%'
            then 'OK' else 'ECHEC' end
union all
select 'trigger tenant (préexistant, intact)',
       case when exists (select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid
                          where c.relname = 'supplier_invoices'
                            and t.tgname = 'trg_supplier_invoices_tenant')
            then 'OK' else 'ECHEC' end
union all
select 'RLS supplier_invoices (intacte)',
       case when (select relrowsecurity from pg_class where oid = 'public.supplier_invoices'::regclass)
            then 'OK' else 'ECHEC' end
union all
select 'ACL supplier_invoices (inchangée)',
       case when (select c.relacl::text from pg_class c where c.oid = 'public.supplier_invoices'::regclass)
                 = '{postgres=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}'
            then 'OK' else 'ECHEC' end
union all
select 'ACL supplier_payments (inchangée)',
       case when (select c.relacl::text from pg_class c where c.oid = 'public.supplier_payments'::regclass)
                 = '{postgres=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}'
            then 'OK' else 'ECHEC' end
order by objet;
