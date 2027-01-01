-- Diagnostic en lecture seule (Phase 3 de la finalisation du bloc
-- `secure-update-password`). Aucune écriture, aucune modification.
-- À exécuter avec les identifiants du projet Staging (lecture seule).

-- 1) Rôles et rowsecurity des tables concernées (auth.users, public.profiles).
SELECT
    schemaname,
    tablename,
    rowsecurity
FROM pg_tables
WHERE schemaname IN ('public', 'auth')
ORDER BY schemaname, tablename;

-- 2) Politiques RLS sur profiles / establishments (inventaire, aucune modification).
SELECT
    schemaname,
    tablename,
    policyname,
    roles,
    cmd,
    qual,
    with_check
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN ('profiles', 'establishments')
ORDER BY tablename, policyname;

-- 3) Fonctions liées à l'authentification (lecture seule).
SELECT
    n.nspname AS schema_name,
    p.proname AS function_name,
    pg_get_function_identity_arguments(p.oid) AS arguments,
    p.prosecdef AS security_definer
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname IN ('public', 'auth')
  AND (
      p.proname ILIKE '%password%'
      OR p.proname ILIKE '%auth%'
  )
ORDER BY n.nspname, p.proname;
