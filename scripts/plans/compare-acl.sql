-- ===========================================================================
-- AUTO DYALI — Comparaison ACL exhaustive avant / après migrations Plans (0102→0110)
-- scripts/plans/compare-acl.sql
-- ===========================================================================
-- Exécuter ce script AVANT et APRÈS application des migrations 0102→0110,
-- puis comparer les deux sorties. Aucune donnée n'est modifiée.
-- Rôles couverts : PUBLIC, anon, authenticated, service_role.
-- Objets couverts : tables, vues, fonctions, séquences, schémas, politiques RLS,
-- propriétaires, SECURITY DEFINER, search_path.
-- ===========================================================================

\set ON_ERROR_STOP on

\echo '=== 1. SCHÉMAS ET PROPRIÉTAIRES ==='
SELECT nspname AS schema_name,
       n.nspacl::text AS acl,
       pg_get_userbyid(n.nspowner) AS owner
FROM pg_namespace n
WHERE nspname NOT IN ('pg_catalog', 'information_schema')
ORDER BY nspname;

\echo ''
\echo '=== 2. TABLES ET VUES — PRIVILÈGES EFFECTIFS ==='
SELECT c.relname AS object_name,
       c.relkind AS kind,
       pg_get_userbyid(c.relowner) AS owner,
       c.relrowsecurity AS rls_enabled,
       c.relacl::text AS raw_acl,
       role.rolname AS role_name,
       has_table_privilege(role.rolname, c.oid, 'SELECT') AS can_select,
       has_table_privilege(role.rolname, c.oid, 'INSERT') AS can_insert,
       has_table_privilege(role.rolname, c.oid, 'UPDATE') AS can_update,
       has_table_privilege(role.rolname, c.oid, 'DELETE') AS can_delete,
       has_table_privilege(role.rolname, c.oid, 'TRUNCATE') AS can_truncate,
       has_table_privilege(role.rolname, c.oid, 'REFERENCES') AS can_references,
       has_table_privilege(role.rolname, c.oid, 'TRIGGER') AS can_trigger
FROM pg_class c
CROSS JOIN (SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role')) AS role(rolname)
WHERE c.relnamespace='public'::regnamespace
  AND c.relkind IN ('r','v','m','f','p')
ORDER BY c.relname, role.rolname;

\echo ''
\echo '=== 3. FONCTIONS — PRIVILÈGES EFFECTIFS ET SÉCURITÉ ==='
SELECT p.proname AS function_name,
       pg_get_userbyid(p.proowner) AS owner,
       p.prosecdef AS security_definer,
       p.proconfig AS search_path_config,
       role.rolname AS role_name,
       has_function_privilege(role.rolname, p.oid, 'EXECUTE') AS can_execute
FROM pg_proc p
JOIN pg_namespace n ON n.oid=p.pronamespace
CROSS JOIN (SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role')) AS role(rolname)
WHERE n.nspname='public'
ORDER BY p.proname, role.rolname;

\echo ''
\echo '=== 4. SÉQUENCES — PRIVILÈGES EFFECTIFS ==='
SELECT s.relname AS sequence_name,
       pg_get_userbyid(s.relowner) AS owner,
       role.rolname AS role_name,
       has_sequence_privilege(role.rolname, s.oid, 'USAGE') AS can_usage,
       has_sequence_privilege(role.rolname, s.oid, 'SELECT') AS can_select,
       has_sequence_privilege(role.rolname, s.oid, 'UPDATE') AS can_update
FROM pg_class s
CROSS JOIN (SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role')) AS role(rolname)
WHERE s.relnamespace='public'::regnamespace
  AND s.relkind = 'S'
ORDER BY s.relname, role.rolname;

\echo ''
\echo '=== 5. PRIVILÈGES PAR DÉFAUT (DEFAULT ACL) ==='
SELECT defaclobjtype,
       defaclnamespace::regnamespace::text AS namespace,
       defaclrole::regrole::text AS role_name,
       defaclacl::text AS default_acl
FROM pg_default_acl
WHERE defaclnamespace = 'public'::regnamespace
ORDER BY defaclobjtype, defaclrole::regrole::text;

\echo ''
\echo '=== 6. POLICIES RLS (STRUCTURELLE) ==='
SELECT c.relname AS table_name,
       pol.polname AS policy_name,
       polcmd AS commande,
       pg_get_expr(pol.polqual, pol.polrelid) AS using_clause,
       pg_get_expr(pol.polwithcheck, pol.polrelid) AS with_check_clause
FROM pg_policy pol
JOIN pg_class c ON c.oid=pol.polrelid
WHERE c.relnamespace='public'::regnamespace
ORDER BY c.relname, pol.polname;

\echo ''
\echo '=== 7. PRIVILÈGES PUBLIC (entrées ACL "=" = PUBLIC) ==='
SELECT c.relname AS object_name,
       c.relkind AS kind,
       c.relacl::text AS raw_acl
FROM pg_class c
WHERE c.relnamespace='public'::regnamespace
  AND c.relkind IN ('r','v','m','f','p')
  AND c.relacl IS NOT NULL
  AND c.relacl::text LIKE '%=/%'
ORDER BY c.relname;

\echo ''
\echo '=== 8. PRIVILÈGES PUBLIC — FONCTIONS ==='
SELECT p.proname AS function_name,
       p.proacl::text AS raw_acl
FROM pg_proc p
JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public'
  AND p.proacl IS NOT NULL
  AND p.proacl::text LIKE '%=/%'
ORDER BY p.proname;

\echo ''
\echo '=== COMPARAISON ACL EXHAUSTIVE TERMINÉE ==='
