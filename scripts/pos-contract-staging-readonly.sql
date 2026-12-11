-- AUTO_D — B-03 + B-02 : état de la base (lecture seule).
-- 1) Types réels des colonnes monétaires et de stock.
-- 2) Policies RLS et fonctions liées au remboursement.

\pset pager off

\echo '=== 1. TYPES (B-03) ==='
select table_name, column_name, data_type, numeric_precision, numeric_scale, is_nullable
from information_schema.columns
where table_schema = 'public'
  and table_name in ('products','sale_items','stock_movements','payments','sales','audit_log')
  and column_name in ('stock','quantity','amount','total','paid_total','subtotal','price','sale_price','purchase_price','unit_cost')
order by table_name, column_name;

\echo ''
\echo '=== 2. FONCTIONS LIÉES AU REMBOURSEMENT / POS (B-02) ==='
select n.nspname as schema, p.proname, p.prosecdef as security_definer,
       pg_get_function_identity_arguments(p.oid) as args,
       pg_get_function_result(p.oid) as resultat
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname in ('public','api')
  and (p.proname ilike '%refund%' or p.proname ilike '%retour%'
       or p.proname ilike '%pos_sale%' or p.proname ilike '%security_state%'
       or p.proname ilike '%my_permissions%' or p.proname ilike '%get_my_profile%')
order by p.proname;

\echo ''
\echo '=== 3. POLICIES RLS SUR LES TABLES DU PARCOURS DE RETOUR (B-02) ==='
select schemaname, tablename, policyname, permissive,
       roles::text as roles,
       cmd,
       coalesce(nullif(qual, ''), '(aucun)') as using_expr,
       coalesce(nullif(with_check, ''), '(aucun)') as check_expr
from pg_policies
where schemaname = 'public'
  and tablename in ('sales','sale_items','payments','stock_movements','products','audit_log')
order by tablename, policyname;

\echo ''
\echo '=== 4. RLS ACTIVÉ ? ==='
select relname, relrowsecurity as rls_actif, relforcerowsecurity as rls_force
from pg_class
where relnamespace = 'public'::regnamespace
  and relname in ('sales','sale_items','payments','stock_movements','products','audit_log')
order by relname;

\echo ''
\echo '=== 5. RÔLES DISPONIBLES ==='
select rolname, rolcanlogin, rolsuper, rolbypassrls
from pg_roles
where rolname in ('anon','authenticated','service_role','authenticator','postgres','supabase_admin')
order by rolname;

\echo ''
\echo '=== 6. MIGRATIONS APPLIQUÉES (si table de suivi) ==='
select count(*)::text as nb_migrations from supabase_migrations.schema_migrations;
