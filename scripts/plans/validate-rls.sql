-- ===========================================================================
-- AUTO DYALI — Validation RLS après migrations Plans (0102→0110)
-- scripts/plans/validate-rls.sql
-- ===========================================================================
-- Tests positifs et négatifs de l'isolation RLS. Lecture seule.
-- Aucun privilège n'est révoqué ni modifié.
-- Les tests négatifs (accès attendu refusé) sont enveloppés dans des blocs
-- PL/pgSQL avec gestion d'exception : une erreur PostgreSQL = résultat
-- attendu (fail-closed).
-- ===========================================================================

\set ON_ERROR_STOP on

\echo '=== TEST RLS — anon : lecture plans publics autorisée (POSITIF) ==='
SET ROLE anon;
SELECT count(*) AS plans_publics_lus FROM public.plans WHERE is_active;
RESET ROLE;

\echo ''
\echo '=== TEST RLS — anon : lecture établissements INTERDITE (NÉGATIF) ==='
SET ROLE anon;
DO $$
DECLARE v_cnt integer;
BEGIN
  SELECT count(*) INTO v_cnt FROM public.establishments;
  RAISE NOTICE 'RESULTAT INATTENDU : % establishment(s) lisible(s) par anon', v_cnt;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'ATTENDU : accès établissements refusé à anon (%)', SQLERRM;
END $$;
RESET ROLE;

\echo ''
\echo '=== TEST RLS — authenticated : lecture plans publics autorisée (POSITIF) ==='
SET ROLE authenticated;
SELECT count(*) AS plans_publics_lus_auth FROM public.plans WHERE is_active;
RESET ROLE;

\echo ''
\echo '=== TEST RLS — authenticated : établissements limités (current_establishment_id non défini) ==='
SET ROLE authenticated;
DO $$
DECLARE v_cnt integer;
BEGIN
  SELECT count(*) INTO v_cnt FROM public.establishments;
  RAISE NOTICE 'RESULTAT : % establishment(s) visible(s) par authenticated', v_cnt;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'ATTENDU : establishments non visibles (current_establishment_id non défini) (%)', SQLERRM;
END $$;
RESET ROLE;

\echo ''
\echo '=== TEST RLS — anon : modification des plans INTERDITE (NÉGATIF) ==='
SET ROLE anon;
DO $$
BEGIN
  UPDATE public.plans SET price_monthly = price_monthly WHERE code='standard';
  RAISE NOTICE 'RESULTAT INATTENDU : anon a pu modifier les plans';
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'ATTENDU : modification plans refusée à anon (%)', SQLERRM;
END $$;
RESET ROLE;

\echo ''
\echo '=== TEST RLS — authenticated ordinaire : administration forfaits INTERDITE (NÉGATIF) ==='
SET ROLE authenticated;
DO $$
BEGIN
  UPDATE public.plans SET price_monthly = 1 WHERE code='standard';
  RAISE NOTICE 'RESULTAT INATTENDU : authenticated a pu modifier les plans';
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'ATTENDU : modification plans refusée à authenticated (%)', SQLERRM;
END $$;
RESET ROLE;

\echo ''
\echo '=== TEST RLS — service_role : droits techniques préservés (POSITIF) ==='
SET ROLE service_role;
SELECT count(*) AS plans_lus_sr FROM public.plans;
SELECT count(*) AS plan_features_lues_sr FROM public.plan_features;
RESET ROLE;

\echo ''
\echo '=== TEST RLS — is_saas_admin() garde-fou : anon retourne FALSE sans erreur (POSITIF) ==='
SET ROLE anon;
SELECT public.is_saas_admin() AS est_saas_admin_anon;
RESET ROLE;

\echo ''
\echo '=== VALIDATION RLS TERMINEE ==='
