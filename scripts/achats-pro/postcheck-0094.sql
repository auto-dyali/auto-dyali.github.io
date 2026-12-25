-- POSTCHECK 0094 (LECTURE SEULE) — état APRÈS application, sur CHAQUE base.
-- Attendu sur STAGING ET PRODUCTION après application : TOUS les objets PRESENT/OK.
-- Usage : npx supabase db query --remote=<ref> --read-only -f scripts/achats-pro/postcheck-0094.sql

select 'purchase_orders.order_kind (text NOT NULL default bon_commande)' as controle,
       case when exists (select 1 from information_schema.columns c
                          where c.table_schema='public' and c.table_name='purchase_orders' and c.column_name='order_kind'
                            and c.data_type='text' and c.is_nullable='NO'
                            and c.column_default like '%bon_commande%')
            then 'OK' else 'ECHEC' end as etat
union all
select 'purchase_orders.source_channel (text NULL)',
       case when exists (select 1 from information_schema.columns
                          where table_schema='public' and table_name='purchase_orders' and column_name='source_channel'
                            and data_type='text' and is_nullable='YES')
            then 'OK' else 'ECHEC' end
union all
select 'purchase_orders.ordered_by_name (text NULL)',
       case when exists (select 1 from information_schema.columns
                          where table_schema='public' and table_name='purchase_orders' and column_name='ordered_by_name'
                            and data_type='text' and is_nullable='YES')
            then 'OK' else 'ECHEC' end
union all
select 'supplier_invoice_items : 11 colonnes',
       case when (select count(*) from information_schema.columns
                   where table_schema='public' and table_name='supplier_invoice_items') = 11
            then 'OK' else 'ECHEC' end
union all
select 'supplier_invoice_items : RLS activée',
       case when (select relrowsecurity from pg_class where oid='public.supplier_invoice_items'::regclass)
            then 'OK' else 'ECHEC' end
union all
select 'supplier_invoice_items : policy tenant',
       case when exists (select 1 from pg_policy pol join pg_class c on c.oid=pol.polrelid
                          where c.relname='supplier_invoice_items' and pol.polname='supplier_invoice_items_tenant')
            then 'OK' else 'ECHEC' end
union all
-- NB : has_table_privilege est utilisé (et non information_schema.role_table_grants)
-- car cette vue ne liste les grants que pour l'owner/grantor/membre du rôle —
-- invisible pour un rôle de vérification en lecture seule.
select 'supplier_invoice_items : grants authenticated (select/insert/update/delete)',
       case when has_table_privilege('authenticated', 'public.supplier_invoice_items', 'SELECT')
             and has_table_privilege('authenticated', 'public.supplier_invoice_items', 'INSERT')
             and has_table_privilege('authenticated', 'public.supplier_invoice_items', 'UPDATE')
             and has_table_privilege('authenticated', 'public.supplier_invoice_items', 'DELETE')
            then 'OK' else 'ECHEC' end
union all
select 'supplier_invoice_items : anon sans droits',
       case when not has_table_privilege('anon', 'public.supplier_invoice_items', 'SELECT')
             and not has_table_privilege('anon', 'public.supplier_invoice_items', 'INSERT')
             and not has_table_privilege('anon', 'public.supplier_invoice_items', 'UPDATE')
             and not has_table_privilege('anon', 'public.supplier_invoice_items', 'DELETE')
            then 'OK' else 'ECHEC' end
union all
select 'suppliers : 7 colonnes dédiées',
       case when (select count(*) from information_schema.columns
                   where table_schema='public' and table_name='suppliers'
                     and column_name in ('category','ice','rc','address','city','payment_terms','delivery_delay')) = 7
            then 'OK' else 'ECHEC' end
union all
select 'ad_notes_meta : décode [[AD]]{"ice":"X"}[[/AD]]',
       case when public.ad_notes_meta('[[AD]]{"ice":"X"}[[/AD]]'::text) = '{"ice":"X"}'::jsonb
            then 'OK' else 'ECHEC' end
union all
select 'ad_notes_meta : note invalide → {}',
       case when public.ad_notes_meta('nimporte quoi') = '{}'::jsonb then 'OK' else 'ECHEC' end
union all
select 'ad_sync_contact_meta : SECURITY DEFINER',
       case when (select p.prosecdef from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                   where n.nspname='public' and p.proname='ad_sync_contact_meta')
            then 'OK' else 'ECHEC' end
union all
select 'trg_suppliers_ad_meta : BEFORE INSERT OR UPDATE',
       case when exists (select 1 from pg_trigger t join pg_class c on c.oid=t.tgrelid
                          where c.relname='suppliers' and t.tgname='trg_suppliers_ad_meta'
                            and t.tgtype & 2 <> 0 and t.tgtype & 4 <> 0)  -- 2=INSERT 4=UPDATE (bits tgtype)
            then 'OK' else 'ECHEC' end
union all
select 'ad_notes_meta : EXECUTE anon=false / authenticated=true',
       case when not has_function_privilege('anon', 'public.ad_notes_meta(text)', 'EXECUTE')
              and has_function_privilege('authenticated', 'public.ad_notes_meta(text)', 'EXECUTE')
            then 'OK' else 'ECHEC' end
union all
select 'ad_sync_contact_meta : EXECUTE anon=false / authenticated=true',
       case when not has_function_privilege('anon', 'public.ad_sync_contact_meta()', 'EXECUTE')
              and has_function_privilege('authenticated', 'public.ad_sync_contact_meta()', 'EXECUTE')
            then 'OK' else 'ECHEC' end
-- Fingerprint des deux fonctions (à comparer entre STAGING et PRODUCTION : identique attendu)
union all
select 'fingerprint ad_notes_meta+ad_sync_contact_meta',
       (select md5(string_agg(p.proname || '|' || md5(p.prosrc), ',' order by p.proname))
          from pg_proc p join pg_namespace n on n.oid=p.pronamespace
         where n.nspname='public' and p.proname in ('ad_notes_meta','ad_sync_contact_meta'))
order by controle;
