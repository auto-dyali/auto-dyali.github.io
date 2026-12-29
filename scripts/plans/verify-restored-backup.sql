-- ===========================================================================
-- AUTO DYALI — Vérification de la sauvegarde logique restaurée (isolée)
-- scripts/plans/verify-restored-backup.sql
-- ===========================================================================
-- Prérequis : plans_pre_migration.dump (schémas public, auth) restauré
-- dans une base isolée (env. PostgreSQL local compatible 17.11+).
-- Ce script est en LECTURE SEULE. Il ne modifie aucune donnée.
--
-- Contrôles :
--   * Base de référence restaurée.
--   * Schémas et tables présentes.
--   * Tables réellement modifiées par les migrations 0102→0110
--     (plans, plan_features, permissions, establishments,
--      subscriptions, profiles, audit_log) et leurs volumes initiaux.
--   * Fonctions publiques de base (is_saas_admin, current_establishment_id,
--     my_features, has_feature) présentes avant les migrations.
--   * Trigger trg_etablissement_plan absent avant les migrations.
--   * Contraintes sur plans et plan_features.
-- ===========================================================================

\set ON_ERROR_STOP on

\echo '=== VERIFICATION DE LA SAUVEGARDE RESTOREE (lecture seule) ==='

-- 1. Base de référence
SELECT current_database() AS restored_database;

-- 2. Schémas et tables
SELECT
  schemaname,
  count(*) AS tables
FROM pg_tables
WHERE schemaname NOT IN ('pg_catalog', 'information_schema')
GROUP BY schemaname
ORDER BY schemaname;

-- 3. Tables clés de l'inventaire Production
SELECT
  to_regclass('public.plans') AS plans,
  to_regclass('public.plan_features') AS plan_features,
  to_regclass('public.permissions') AS permissions,
  to_regclass('public.establishments') AS establishments,
  to_regclass('public.subscriptions') AS subscriptions,
  to_regclass('public.profiles') AS profiles,
  to_regclass('public.audit_log') AS audit_log,
  to_regclass('public.plan_upgrade_requests') AS plan_upgrade_requests;

-- 4. Volumes initiaux des tables modifiées par les migrations
SELECT 'plans' AS table_name, count(*) AS lignes FROM public.plans
UNION ALL SELECT 'plan_features', count(*) FROM public.plan_features
UNION ALL SELECT 'permissions', count(*) FROM public.permissions
UNION ALL SELECT 'establishments', count(*) FROM public.establishments
UNION ALL SELECT 'subscriptions', count(*) FROM public.subscriptions
UNION ALL SELECT 'profiles', count(*) FROM public.profiles
UNION ALL SELECT 'audit_log', count(*) FROM public.audit_log
ORDER BY table_name;

-- 5. Fonctions publiques de base (celles créées par les migrations)
SELECT
  routine_schema,
  routine_name
FROM information_schema.routines
WHERE routine_schema = 'public'
  AND routine_name IN (
    'is_saas_admin',
    'current_establishment_id',
    'my_features',
    'has_feature'
  )
ORDER BY routine_name;

-- 6. Trigger trg_etablissement_plan (absent avant 0109)
SELECT
  tgname,
  tgenabled
FROM pg_trigger
WHERE NOT tgisinternal
  AND tgname = 'trg_etablissement_plan';

-- 7. Contraintes sur plans et plan_features
SELECT
  conrelid::regclass AS table_name,
  conname,
  pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE connamespace = 'public'::regnamespace
  AND conrelid IN (
    'public.plans'::regclass,
    'public.plan_features'::regclass
  )
ORDER BY table_name, conname;

-- Fin
\echo '=== VERIFICATION DE LA SAUVEGARDE RESTOREE TERMINEE ==='
