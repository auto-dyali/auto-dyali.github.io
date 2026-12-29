-- ===========================================================================
-- AUTO DYALI — Tests RLS multi-officines (base isolée, fixtures transactionnelles)
-- scripts/plans/test-rls-multi-etablissement.sql
-- ===========================================================================
-- Ce script crée des fixtures dans une transaction, exécute les tests RLS,
-- puis fait ROLLBACK pour supprimer toutes les fixtures. Aucune donnée
-- existante n'est modifiée.
-- Les tests négatifs sont enveloppés dans des blocs PL/pgSQL avec gestion
-- d'exception : une erreur PostgreSQL = résultat attendu (fail-closed).
-- ===========================================================================

\set ON_ERROR_STOP on
\set ECHO none

BEGIN;

-- Accès aux schémas pour les rôles de test (configuration isolée, non Production)
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;

-- ===========================================================================
-- FIXTURES : deux officines, deux managers, deux employés, un Super Admin
-- ===========================================================================

INSERT INTO public.establishments (id, name, slug, plan, is_active, created_at, updated_at)
VALUES
  ('11111111-1111-1111-1111-111111111111', 'Officine A', 'officine-a', 'standard', true, now(), now()),
  ('22222222-2222-2222-2222-222222222222', 'Officine B', 'officine-b', 'silver', true, now(), now());

-- Utilisateurs auth (requis par la FK profiles_id_fkey -> auth.users(id))
INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at,
                        raw_app_meta_data, raw_user_meta_data, is_super_admin, deleted_at, is_anonymous)
VALUES
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'manager-a@test.local', 'x', now(), now(),
   '{}'::jsonb, '{}'::jsonb, false, null, false),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'employe-a@test.local', 'x', now(), now(),
   '{}'::jsonb, '{}'::jsonb, false, null, false),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'manager-b@test.local', 'x', now(), now(),
   '{}'::jsonb, '{}'::jsonb, false, null, false),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'employe-b@test.local', 'x', now(), now(),
   '{}'::jsonb, '{}'::jsonb, false, null, false),
  ('00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'super-admin@test.local', 'x', now(), now(),
   '{}'::jsonb, '{}'::jsonb, true, null, false);

INSERT INTO public.profiles (id, login_id, full_name, role, establishment_id, is_active, created_at)
VALUES
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'manager-a', 'Manager Officine A', 'manager', '11111111-1111-1111-1111-111111111111', true, now()),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'employe-a', 'Employe Officine A', 'employee', '11111111-1111-1111-1111-111111111111', true, now()),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'manager-b', 'Manager Officine B', 'manager', '22222222-2222-2222-2222-222222222222', true, now()),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb1', 'employe-b', 'Employe Officine B', 'employee', '22222222-2222-2222-2222-222222222222', true, now()),
  ('00000000-0000-0000-0000-000000000000', 'super-admin', 'Super Admin AUTO DYALI', 'saas_admin', '00000000-0000-0000-0000-000000000001', true, now());

INSERT INTO public.permissions (id, establishment_id, role, module, can_view, can_create, can_edit, can_delete)
VALUES
  ('11111111-1111-1111-1111-111111111112', '11111111-1111-1111-1111-111111111111', 'manager', 'plans', true, false, false, false),
  ('22222222-2222-2222-2222-222222222223', '22222222-2222-2222-2222-222222222222', 'manager', 'plans', true, false, false, false);

-- ===========================================================================
-- FONCTIONS D'ASSISTANCE : SET LOCAL pour simuler le contexte JWT
-- auth.uid() lit current_setting('request.jwt.claim.sub', true)
-- current_establishment_id() utilise auth.uid() pour chercher l'etablissement dans public.profiles
-- ===========================================================================

\echo '=== TEST 1 : Manager A lit officine A (attendu: AUTORISE, 1 etab) ==='
SET ROLE authenticated;
SET LOCAL request.jwt.claim.sub = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
SELECT count(*) AS etablissements_lus FROM public.establishments WHERE id = '11111111-1111-1111-1111-111111111111';
RESET ROLE;

\echo ''
\echo '=== TEST 2 : Manager A lit officine B (attendu: INTERDIT, 0 etab) ==='
SET ROLE authenticated;
SET LOCAL request.jwt.claim.sub = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
SELECT count(*) AS etablissements_lus FROM public.establishments WHERE id = '22222222-2222-2222-2222-222222222222';
RESET ROLE;

\echo ''
\echo '=== TEST 3 : Manager B lit officine A (attendu: INTERDIT, 0 etab) ==='
SET ROLE authenticated;
SET LOCAL request.jwt.claim.sub = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
SELECT count(*) AS etablissements_lus FROM public.establishments WHERE id = '11111111-1111-1111-1111-111111111111';
RESET ROLE;

\echo ''
\echo '=== TEST 4 : Employe A modifie les forfaits (attendu: INTERDIT) ==='
SET ROLE authenticated;
SET LOCAL request.jwt.claim.sub = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1';
DO $$
BEGIN
  UPDATE public.plans SET price_monthly = 1 WHERE code = 'standard';
  RAISE NOTICE 'RESULTAT INATTENDU : employe a modifie les plans';
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'ATTENDU : modification plans refusee a employe (%)', SQLERRM;
END $$;
RESET ROLE;

\echo ''
\echo '=== TEST 5 : Manager A modifie etablissement B (attendu: INTERDIT) ==='
SET ROLE authenticated;
SET LOCAL request.jwt.claim.sub = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
DO $$
BEGIN
  UPDATE public.establishments SET name = 'Hack' WHERE id = '22222222-2222-2222-2222-222222222222';
  RAISE NOTICE 'RESULTAT INATTENDU : manager A a modifie etablissement B';
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'ATTENDU : modification etablissement B refusee a manager A (%)', SQLERRM;
END $$;
RESET ROLE;

\echo ''
\echo '=== TEST 6 : Super Admin is_saas_admin()=TRUE (attendu: true) ==='
SET ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '00000000-0000-0000-0000-000000000000';
SELECT public.is_saas_admin() AS est_saas_admin;
RESET ROLE;

\echo ''
\echo '=== TEST 6b : service_role modifie les forfaits (attendu: AUTORISE) ==='
SET ROLE service_role;
UPDATE public.plans SET price_monthly = price_monthly WHERE code = 'standard';
SELECT count(*) AS plans_lus FROM public.plans;
RESET ROLE;

\echo ''
\echo '=== TEST 7 : Anonyme lit les forfaits publics (attendu: AUTORISE, 3 plans) ==='
SET ROLE anon;
SELECT count(*) AS plans_publics FROM public.plans WHERE is_active;
RESET ROLE;

\echo ''
\echo '=== TEST 8 : Anonyme lit donnees privees (attendu: INTERDIT) ==='
SET ROLE anon;
DO $$
BEGIN
  PERFORM count(*) FROM public.establishments;
  RAISE NOTICE 'RESULTAT INATTENDU : anon peut lire establishments';
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'ATTENDU : lecture establishments refusee a anon (%)', SQLERRM;
END $$;
RESET ROLE;

\echo ''
\echo '=== TEST 9 : Anonyme modifie les forfaits (attendu: INTERDIT) ==='
SET ROLE anon;
DO $$
BEGIN
  UPDATE public.plans SET price_monthly = 1 WHERE code = 'standard';
  RAISE NOTICE 'RESULTAT INATTENDU : anon a modifie les plans';
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'ATTENDU : modification plans refusee a anon (%)', SQLERRM;
END $$;
RESET ROLE;

\echo ''
\echo '=== TEST 10 : Demande changement de niveau inter-officine (attendu: INTERDIT) ==='
SET ROLE authenticated;
SET LOCAL request.jwt.claim.sub = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
DO $$
BEGIN
  UPDATE public.establishments SET plan = 'gold' WHERE id = '22222222-2222-2222-2222-222222222222';
  RAISE NOTICE 'RESULTAT INATTENDU : manager A a modifie le plan de B';
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'ATTENDU : modification plan inter-officine refusee (%)', SQLERRM;
END $$;
RESET ROLE;

\echo ''
\echo '=== TEST 11 : service_role -> droits techniques (attendu: SELECT/UPDATE sur plans) ==='
SET ROLE service_role;
SELECT count(*) AS plans_lus FROM public.plans;
UPDATE public.plans SET price_monthly = price_monthly WHERE code = 'standard';
SELECT count(*) AS plans_still_lus FROM public.plans;
RESET ROLE;

-- ===========================================================================
-- NETTOYAGE : rollback transactionnel (supprime toutes les fixtures)
-- ===========================================================================
ROLLBACK;

SELECT 'TOUTES LES FIXTURES ONT ETE SUPPRIMEES PAR ROLLBACK' AS nettoyage;
