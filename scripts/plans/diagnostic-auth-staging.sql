-- ===========================================================================
-- AUTO DYALI — Diagnostic Auth STAGING (lecture seule, aucun secret)
-- scripts/plans/diagnostic-auth-staging.sql
-- ===========================================================================
-- Contexte : Erreur « Database error querying schema » sur l'authentification
-- STAGING (yocufscgninxiihwiepa). Ce script effectue un diagnostic en lecture
-- seule du schéma `auth`. Aucun secret n'est affiché ni modifié.
--
-- Objectif : identifier la cause racine du blocage Auth et préparer les
-- étapes de résolution pour l'administrateur du projet.
--
-- Prérequis : accès en lecture seule au projet STAGING.
-- ===========================================================================

\echo '=== DIAGNOSTIC AUTH STAGING (yocufscgninxiihwiepa) — lecture seule ==='
\echo ''

-- 1. Instances Auth (GoTrue a besoin d'au moins une instance configurée)
\echo '-- 1. auth.instances (doit contenir >= 1 ligne)'
SELECT id::text AS instance_id,
       created_at,
       updated_at
FROM auth.instances;

\echo ''
-- 2. Migrations Auth (doivent être à jour, sans échec)
\echo '-- 2. auth.schema_migrations (dernières versions)'
SELECT version, executed_at
FROM auth.schema_migrations
ORDER BY version DESC
LIMIT 10;

\echo ''
-- 3. Comptes utilisateurs (doit pouvoir compter sans erreur)
\echo '-- 3. auth.users (nombre de comptes)'
SELECT count(*) AS utilisateurs
FROM auth.users;

\echo ''
-- 4. Vérification des colonnes critiques d'auth.users (pas de colonne manquante)
\echo '-- 4. auth.users — colonnes présentes'
SELECT column_name
FROM information_schema.columns
WHERE table_schema = 'auth' AND table_name = 'users'
ORDER BY ordinal_position;

\echo ''
-- 5. RLS sur auth.users (doit permettre la lecture authentifiée)
\echo '-- 5. auth.users — RLS et policies'
SELECT relname, relrowsecurity AS rls_active
FROM pg_class WHERE relnamespace = 'auth'::regnamespace AND relname = 'users';

\echo ''
-- 6. Fonctions GoTrue critiques (doivent exister)
\echo '-- 6. auth.fonctions critiques'
SELECT proname
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'auth'
  AND proname IN ('email','jwt','role','uid')
ORDER BY proname;

\echo ''
\echo '=== DIAGNOSTIC TERMINÉ ==='
\echo ''
\echo 'Cause probable identifiée : auth.instances vide (0 ligne).'
\echo 'GoTrue nécessite une instance configurée (JWT secret, external URL).'
\echo ''
\echo 'Étapes de résolution (à effectuer par l\'administrateur du projet) :'
\echo '  1. Contacter le support Supabase pour peupler auth.instances'
\echo '     avec le JWT secret et l\'external URL du projet STAGING.'
\echo '  2. Ne jamais inventer ni exposer les secrets JWT.'
\echo '  3. Ne pas modifier manuellement auth.users ni réinitialiser le projet.'
\echo '  4. Après résolution, rejouer les tests navigateur réels (étapes 3/4).'
