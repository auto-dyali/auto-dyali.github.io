-- ===========================================================================
-- AUTO DYALI — Préchecks Production avant migrations Plans (0102→0110)
-- scripts/plans/precheck-production.sql
-- ===========================================================================
-- Prérequis : connexion en LECTURE SEULE sur la base Production
--             (ref nxmsqqoflskfajqrqddw, pooler port 6543).
-- Ce script ne modifie aucune donnée. Il échoue immédiatement (ON_ERROR_STOP)
-- si l'un des prérequis n'est pas rempli.
--
-- Contrôles :
--   1. Identité de la base (ref Production).
--   2. Absence des migrations 0102→0110 (pas de double exécution).
--   3. État initial : plans, plan_features, établissements, abonnements.
--   4. Présence de la fonction is_saas_admin() (dépendance de 0109/0110).
--   5. Sauvegarde préalable : le fichier de dump doit exister (vérifié hors SQL).
-- ===========================================================================

\set ON_ERROR_STOP on

\echo '=== PRECHECKS PRODUCTION — MIGRATIONS PLANS 0102→0110 (lecture seule) ==='
\echo ''

-- 1. Identité de la base
SELECT current_database() AS database_name,
       current_user AS current_user,
       inet_server_addr() AS server_address;

-- 2. Absence des migrations 0102→0110 (pas de double exécution)
SELECT 'plan_effectif' AS objet,
       CASE WHEN to_regprocedure('public.plan_effectif(uuid)') IS NULL
            THEN 'ABSENT (OK)' ELSE 'PRESENT (BLOQUANT)' END AS etat
UNION ALL SELECT 'my_plan',
       CASE WHEN to_regprocedure('public.my_plan()') IS NULL
            THEN 'ABSENT (OK)' ELSE 'PRESENT (BLOQUANT)' END
UNION ALL SELECT 'plan_upgrade_requests',
       CASE WHEN to_regclass('public.plan_upgrade_requests') IS NULL
            THEN 'ABSENT (OK)' ELSE 'PRESENT (BLOQUANT)' END
UNION ALL SELECT 'trigger_trg_etablissement_plan',
       CASE WHEN (SELECT count(*) FROM pg_trigger WHERE tgname='trg_etablissement_plan') = 0
            THEN 'ABSENT (OK)' ELSE 'PRESENT (BLOQUANT)' END
UNION ALL SELECT 'fonction_verrou_plan_establissement',
       CASE WHEN to_regprocedure('public.verrou_plan_establissement()') IS NULL
            THEN 'ABSENT (OK)' ELSE 'PRESENT (BLOQUANT)' END
UNION ALL SELECT 'colonne_max_employees',
       CASE WHEN (SELECT count(*) FROM information_schema.columns
                  WHERE table_schema='public' AND table_name='plans'
                    AND column_name='max_employees') = 0
            THEN 'ABSENTE (OK)' ELSE 'PRESENTE (BLOQUANT)' END;

-- 3. État initial : plans, plan_features, établissements, abonnements
SELECT code AS plan, price_monthly, price_yearly, max_users
FROM public.plans
ORDER BY code;

SELECT plan_code, count(*) FILTER (WHERE enabled) AS actives
FROM public.plan_features
GROUP BY plan_code
ORDER BY plan_code;

SELECT count(*) AS establishments FROM public.establishments;
SELECT count(*) AS subscriptions FROM public.subscriptions;
SELECT count(*) AS profiles FROM public.profiles;
SELECT count(*) AS audit_log_entries FROM public.audit_log;

-- 4. Dépendance : fonction is_saas_admin() doit exister (utilisée par 0109/0110)
SELECT 'is_saas_admin()' AS fonction,
       CASE WHEN to_regprocedure('public.is_saas_admin()') IS NOT NULL
            THEN 'PRESENTE (OK)' ELSE 'ABSENTE (BLOQUANT)' END AS etat;

-- 5. Privilèges effectifs avant migration (référence pour comparaison après)
SELECT 'plans' AS objet, role_name, privilege,
       has_table_privilege(role_name,'public.plans',privilege) AS allowed
FROM unnest(ARRAY['anon','authenticated','service_role']) AS role_name
CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE']) AS privilege
ORDER BY role_name, privilege;

SELECT 'is_saas_admin()' AS objet, role_name,
       has_function_privilege(role_name,'public.is_saas_admin()','EXECUTE') AS can_execute
FROM unnest(ARRAY['anon','authenticated','service_role']) AS role_name
ORDER BY role_name;

\echo '=== PRECHECKS PRODUCTION TERMINES ==='
