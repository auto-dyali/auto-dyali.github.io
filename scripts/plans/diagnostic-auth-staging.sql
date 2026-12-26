-- ===========================================================================
-- AUTO DYALI — Diagnostic Auth STAGING (lecture seule, aucun secret)
-- scripts/plans/diagnostic-auth-staging.sql
-- ===========================================================================
-- Contexte : vérifier l'état du schéma `auth` STAGING (yocufscgninxiihwiepa)
-- en lecture seule. Aucun secret n'est affiché ni modifié.
--
-- CONSTATS RÉELS (vérifiés) :
--   * GoTrue STAGING répond HTTP 200 sur /auth/v1/health et /auth/v1/settings
--     (version v2.200.0), comme en Production.
--   * POST /auth/v1/token avec un compte fictif retourne
--     HTTP 400 `invalid_credentials` (la requête touche bien la base).
--   * `auth.instances` est vide (0 ligne) en STAGING **et** en Production :
--     ce n'est donc PAS une anomalie ni la cause d'un blocage Auth.
--   * Le schéma `auth` STAGING est identique à celui de Production
--     (275 colonnes, 35 colonnes pour auth.users, mêmes migrations).
--
-- EN CAS D'ERREUR RÉELLE (« Database error querying schema », etc.) :
--   * Récupérer les logs GoTrue dans Supabase Dashboard > Logs > Auth
--     (horodatage, request_id, code HTTP) — non accessibles sans jeton
--     Management API.
--   * Exécuter aussi scripts/plans/diagnostic-auth-staging.sh (sonde HTTP).
--   * Ne jamais modifier manuellement auth.users / auth.identities ni
--     réinitialiser le projet.
--   * Transmettre les logs à l'administrateur Supabase du projet ; ne
--     jamais inventer ni exposer de secret JWT.
-- ===========================================================================

\echo '=== DIAGNOSTIC AUTH STAGING (yocufscgninxiihwiepa) — lecture seule ==='
\echo ''

-- 1. Instances Auth (0 est normal, également 0 en Production)
\echo '-- 1. auth.instances (0 attendu, non bloquant)'
SELECT count(*) AS instances
FROM auth.instances;

-- 2. Migrations Auth
\echo ''
\echo '-- 2. auth.schema_migrations (nombre total + 5 dernières)'
SELECT count(*) AS total_migrations
FROM auth.schema_migrations;
SELECT version
FROM auth.schema_migrations
ORDER BY version DESC
LIMIT 5;

-- 3. Comptes utilisateurs (la table doit être lisible)
\echo ''
\echo '-- 3. auth.users (nombre de comptes)'
SELECT count(*) AS utilisateurs
FROM auth.users;

-- 4. Structure du schéma auth
\echo ''
\echo '-- 4. Schéma auth (tables / colonnes / colonnes auth.users)'
SELECT count(*) AS tables_auth
FROM information_schema.tables
WHERE table_schema = 'auth' AND table_type = 'BASE TABLE';
SELECT count(*) AS colonnes_auth
FROM information_schema.columns
WHERE table_schema = 'auth';
SELECT count(*) AS colonnes_auth_users
FROM information_schema.columns
WHERE table_schema = 'auth' AND table_name = 'users';

-- 5. Triggers sur auth.users (informatif)
\echo ''
\echo '-- 5. Triggers sur auth.users'
SELECT tgname
FROM pg_trigger
WHERE tgrelid = 'auth.users'::regclass AND NOT tgisinternal
ORDER BY tgname;

-- 6. Rôles Auth présents
\echo ''
\echo '-- 6. Rôles Auth'
SELECT rolname, rolcanlogin
FROM pg_roles
WHERE rolname LIKE '%auth%' OR rolname IN ('anon','authenticated','service_role')
ORDER BY rolname;

\echo ''
\echo '=== DIAGNOSTIC SQL TERMINE ==='
\echo 'Rappel : auth.instances vide est normal (idem Production).'
\echo 'Sonde HTTP : scripts/plans/diagnostic-auth-staging.sh.'
\echo 'En cas d erreur : relever les logs Supabase Dashboard > Logs > Auth.'
