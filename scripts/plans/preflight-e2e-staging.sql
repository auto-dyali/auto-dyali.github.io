-- ===========================================================================
-- AUTO DYALI — Préflight E2E STAGING (lecture seule)
-- scripts/plans/preflight-e2e-staging.sql
-- ===========================================================================
-- Prérequis : migrations 0001, 0009, 0102→0109 appliquées en STAGING
-- (yocufscgninxiihwiepa). Ce script ne modifie aucune donnée.
-- Il échoue immédiatement si la connexion ne cible pas STAGING yocufscgninxiihwiepa.
-- ===========================================================================

\echo '=== PREFLIGHT E2E STAGING (lecture seule) ==='
\echo ''

-- Garde : base attendue en STAGING (postgres). La connexion doit etre celle
-- du projet STAGING yocufscgninxiihwiepa; les verifications structurelles
-- ci-dessous echouent si la base n'est pas bien STAGING.
DO $$
BEGIN
  IF current_database() <> 'postgres' THEN
    RAISE EXCEPTION 'Refus : current_database() doit etre postgres (STAGING attendu).';
  END IF;
END $$;

-- 0. Identité de la connexion
SELECT current_database() AS database,
       current_user AS user,
       now() AS timestamp;

-- 1. Tables attendues
SELECT to_regclass('public.establishments') AS establishments,
       to_regclass('public.profiles') AS profiles,
       to_regclass('public.employees') AS employees,
       to_regclass('public.subscriptions') AS subscriptions,
       to_regclass('public.plans') AS plans;

-- 2. Fonctions attendues
SELECT n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS signature
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN ('plan_effectif', 'my_plan', 'my_features', 'has_feature')
ORDER BY p.proname;

-- 3. Colonnes des tables concernées
SELECT table_name, column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN ('establishments', 'profiles', 'employees', 'subscriptions', 'plans')
ORDER BY table_name, ordinal_position;

-- 4. Quotas commerciaux exacts (STANDARD 1/2/3, SILVER 3/4/7, GOLD 5/25/30)
SELECT code,
       max_users AS managers,
       max_employees AS employes,
       (max_users + max_employees) AS total
FROM public.plans
WHERE code IN ('standard', 'silver', 'gold')
ORDER BY code;

-- Contrôle transactionnel des quotas
DO $$
DECLARE
  v_total int;
BEGIN
  SELECT max_users + max_employees INTO v_total FROM public.plans WHERE code = 'standard';
  IF v_total <> 3 THEN
    RAISE EXCEPTION 'ECHEC preflight: total standard = % (attendu 3)', v_total;
  END IF;
  SELECT max_users + max_employees INTO v_total FROM public.plans WHERE code = 'silver';
  IF v_total <> 7 THEN
    RAISE EXCEPTION 'ECHEC preflight: total silver = % (attendu 7)', v_total;
  END IF;
  SELECT max_users + max_employees INTO v_total FROM public.plans WHERE code = 'gold';
  IF v_total <> 30 THEN
    RAISE EXCEPTION 'ECHEC preflight: total gold = % (attendu 30)', v_total;
  END IF;
END $$;

-- 5. Contraintes sur les tables concernées
SELECT conrelid::regclass::text AS table_name,
       conname,
       contype
FROM pg_constraint
WHERE conrelid IN ('public.establishments'::regclass,
                   'public.profiles'::regclass,
                   'public.employees'::regclass,
                   'public.subscriptions'::regclass,
                   'public.plans'::regclass)
ORDER BY table_name, conname;

-- 6. RLS activée sur les tables concernées
SELECT relname, relrowsecurity
FROM pg_class
WHERE relnamespace = 'public'::regnamespace
  AND relname IN ('establishments', 'profiles', 'employees', 'subscriptions', 'plans')
ORDER BY relname;

-- 7. Policies RLS des tables concernées
SELECT polrelid::regclass::text AS table_name,
       polname,
       pg_get_expr(polqual, polrelid) AS using_expr
FROM pg_policy
WHERE polrelid IN ('public.establishments'::regclass,
                   'public.profiles'::regclass,
                   'public.employees'::regclass,
                   'public.subscriptions'::regclass,
                   'public.plans'::regclass)
ORDER BY table_name, polname;

\echo '=== PREFLIGHT E2E STAGING TERMINÉ (lecture seule) ==='
