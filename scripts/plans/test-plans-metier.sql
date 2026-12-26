-- ===========================================================================
-- AUTO DYALI — Tests métier forfaits STANDARD / SILVER / GOLD (STAGING)
-- scripts/plans/test-plans-metier.sql
-- ===========================================================================
-- Prérequis : migrations 0102, 0103, 0105, 0106 appliquées en STAGING.
-- Transaction + ROLLBACK : aucune donnée conservée.
--
-- Objectif : vérifier que le forfait effectif (source de vérité) est
-- correctement lu et propagé, et que les fonctionnalités suivent la matrice
-- plan_features, sans déduction depuis ai/workshop/multisite.
--
-- Tous les appels utilisent plan_effectif(uuid) directement (pas de
-- current_establishment_id()/auth.uid()) pour éviter tout problème de
-- contexte d'authentification dans un bloc DO.
--
-- Scénarios :
--   1. Etablissement STANDARD -> forfait standard, fonctions standard only.
--   2. Etablissement SILVER -> forfait silver, fonctions silver.
--   3. Etablissement GOLD -> forfait gold, fonctions gold (tout).
--   4. Changement STANDARD -> SILVER -> GOLD -> STANDARD via
--      admin_change_plan (Super Admin), propagation immédiate.
-- ===========================================================================

BEGIN;
CREATE TEMP TABLE t(k text, v text);
GRANT INSERT, SELECT ON t TO authenticated;

DO $$
DECLARE
  v_sa  UUID := '00000000-0000-0000-0000-000000000010'; -- saas_admin STAGING
  e_std UUID := 'aaaa1111-0000-0000-0000-000000000001';
  e_sil UUID := 'aaaa1111-0000-0000-0000-000000000002';
  e_gol UUID := 'aaaa1111-0000-0000-0000-000000000003';
  p_mgr UUID := 'bbbb2222-0000-0000-0000-000000000001';
  v_plan TEXT; v_cnt INT; v_attendu INT; v_ai BOOLEAN; v_wsh BOOLEAN; v_dash BOOLEAN; v_dummy TEXT;
BEGIN
  -- ============ SETUP ============
  INSERT INTO public.establishments (id,name,slug,plan,is_active,created_at) VALUES
    (e_std,'T-MET STD','t-met-std','standard',true,now()),
    (e_sil,'T-MET SIL','t-met-sil','silver',true,now()),
    (e_gol,'T-MET GOL','t-met-gol','gold',true,now());
  INSERT INTO public.subscriptions (establishment_id,plan_code,status,started_at,current_period_end) VALUES
    (e_std,'standard','active',now(),now()+interval '1 year'),
    (e_sil,'silver','active',now(),now()+interval '1 year'),
    (e_gol,'gold','active',now(),now()+interval '1 year');

  INSERT INTO auth.users (id, is_sso_user, is_anonymous) VALUES
    (p_mgr,false,false) ON CONFLICT (id) DO NOTHING;
  INSERT INTO public.profiles (id,role,is_active,establishment_id,full_name,created_at) VALUES
    (p_mgr,'manager',true,e_std,'Mgr Test',now());

  SET LOCAL ROLE authenticated;

  -- ============ 1. STANDARD ============
  v_plan := public.plan_effectif(e_std);
  IF v_plan <> 'standard' THEN RAISE EXCEPTION 'ECHEC 1A plan=% (attendu standard)', v_plan; END IF;
  SELECT count(*) INTO v_cnt FROM public.plan_features pf WHERE pf.plan_code = public.plan_effectif(e_std) AND pf.enabled;
  SELECT count(*) INTO v_attendu FROM public.plan_features WHERE plan_code='standard' AND enabled;
  IF v_cnt <> v_attendu THEN RAISE EXCEPTION 'ECHEC 1B features std=% vs %', v_cnt, v_attendu; END IF;
  SELECT pf.enabled INTO v_ai FROM public.plan_features pf WHERE pf.plan_code = public.plan_effectif(e_std) AND pf.feature_key = 'ai';
  SELECT pf.enabled INTO v_wsh FROM public.plan_features pf WHERE pf.plan_code = public.plan_effectif(e_std) AND pf.feature_key = 'workshop';
  SELECT pf.enabled INTO v_dash FROM public.plan_features pf WHERE pf.plan_code = public.plan_effectif(e_std) AND pf.feature_key = 'dashboard';
  IF v_ai OR v_wsh OR NOT v_dash THEN RAISE EXCEPTION 'ECHEC 1C standard ai=% workshop=% dashboard=% (incoherent)', v_ai, v_wsh, v_dash; END IF;
  INSERT INTO t VALUES ('1_standard', 'OK plan=standard, fonctions standard uniquement');

  -- ============ 2. SILVER ============
  v_plan := public.plan_effectif(e_sil);
  IF v_plan <> 'silver' THEN RAISE EXCEPTION 'ECHEC 2A plan=% (attendu silver)', v_plan; END IF;
  SELECT count(*) INTO v_cnt FROM public.plan_features pf WHERE pf.plan_code = public.plan_effectif(e_sil) AND pf.enabled;
  SELECT count(*) INTO v_attendu FROM public.plan_features WHERE plan_code='silver' AND enabled;
  IF v_cnt <> v_attendu THEN RAISE EXCEPTION 'ECHEC 2B features sil=% vs %', v_cnt, v_attendu; END IF;
  SELECT pf.enabled INTO v_ai FROM public.plan_features pf WHERE pf.plan_code = public.plan_effectif(e_sil) AND pf.feature_key = 'ai';
  SELECT pf.enabled INTO v_wsh FROM public.plan_features pf WHERE pf.plan_code = public.plan_effectif(e_sil) AND pf.feature_key = 'workshop';
  IF v_ai OR NOT v_wsh THEN RAISE EXCEPTION 'ECHEC 2C silver ai=% workshop=% (incoherent)', v_ai, v_wsh; END IF;
  INSERT INTO t VALUES ('2_silver', 'OK plan=silver, fonctions silver (pas ai)');

  -- ============ 3. GOLD ============
  v_plan := public.plan_effectif(e_gol);
  IF v_plan <> 'gold' THEN RAISE EXCEPTION 'ECHEC 3A plan=% (attendu gold)', v_plan; END IF;
  SELECT count(*) INTO v_cnt FROM public.plan_features pf WHERE pf.plan_code = public.plan_effectif(e_gol) AND pf.enabled;
  SELECT count(*) INTO v_attendu FROM public.plan_features WHERE plan_code='gold' AND enabled;
  IF v_cnt <> v_attendu THEN RAISE EXCEPTION 'ECHEC 3B features gol=% vs %', v_cnt, v_attendu; END IF;
  SELECT pf.enabled INTO v_ai FROM public.plan_features pf WHERE pf.plan_code = public.plan_effectif(e_gol) AND pf.feature_key = 'ai';
  SELECT pf.enabled INTO v_wsh FROM public.plan_features pf WHERE pf.plan_code = public.plan_effectif(e_gol) AND pf.feature_key = 'workshop';
  IF NOT v_ai OR NOT v_wsh THEN RAISE EXCEPTION 'ECHEC 3C gold ai=% workshop=% (incoherent)', v_ai, v_wsh; END IF;
  INSERT INTO t VALUES ('3_gold', 'OK plan=gold, toutes fonctions gold');

  -- ============ 4. Changement STANDARD -> SILVER -> GOLD -> STANDARD ============
  -- 4a. Passer e_std en SILVER (Super Admin)
  SELECT set_config('request.jwt.claim.sub', v_sa::text, true) INTO v_dummy;
  PERFORM public.admin_change_plan(e_std, 'silver');
  IF (SELECT plan FROM public.establishments WHERE id=e_std) <> 'silver' THEN
    RAISE EXCEPTION 'ECHEC 4A etablissement pas en silver apres changement';
  END IF;
  INSERT INTO t VALUES ('4a_vers_silver', 'OK etablissement passe en silver');

  -- 4b. Vérifier propagation immédiate (plan_effectif(e_std))
  v_plan := public.plan_effectif(e_std);
  IF v_plan <> 'silver' THEN RAISE EXCEPTION 'ECHEC 4B plan_effectif=% apres passage silver', v_plan; END IF;
  INSERT INTO t VALUES ('4b_propagation_silver', 'OK propagation immediate silver');

  -- 4c. Passer en GOLD
  SELECT set_config('request.jwt.claim.sub', v_sa::text, true) INTO v_dummy;
  PERFORM public.admin_change_plan(e_std, 'gold');
  IF (SELECT plan FROM public.establishments WHERE id=e_std) <> 'gold' THEN
    RAISE EXCEPTION 'ECHEC 4C etablissement pas en gold apres changement';
  END IF;
  INSERT INTO t VALUES ('4c_vers_gold', 'OK etablissement passe en gold');

  -- 4d. Vérifier propagation immédiate
  v_plan := public.plan_effectif(e_std);
  IF v_plan <> 'gold' THEN RAISE EXCEPTION 'ECHEC 4D plan_effectif=% apres passage gold', v_plan; END IF;
  SELECT pf.enabled INTO v_ai FROM public.plan_features pf WHERE pf.plan_code = public.plan_effectif(e_std) AND pf.feature_key = 'ai';
  IF NOT v_ai THEN RAISE EXCEPTION 'ECHEC 4E ai=false apres passage gold'; END IF;
  INSERT INTO t VALUES ('4d_propagation_gold', 'OK propagation immediate gold');

  -- 4e. Revenir en STANDARD
  SELECT set_config('request.jwt.claim.sub', v_sa::text, true) INTO v_dummy;
  PERFORM public.admin_change_plan(e_std, 'standard');
  IF (SELECT plan FROM public.establishments WHERE id=e_std) <> 'standard' THEN
    RAISE EXCEPTION 'ECHEC 4F etablissement pas en standard apres retour';
  END IF;
  INSERT INTO t VALUES ('4e_vers_standard', 'OK retour standard');

  -- 4f. Vérifier propagation retour standard
  v_plan := public.plan_effectif(e_std);
  SELECT pf.enabled INTO v_ai FROM public.plan_features pf WHERE pf.plan_code = public.plan_effectif(e_std) AND pf.feature_key = 'ai';
  IF v_plan <> 'standard' OR v_ai THEN
    RAISE EXCEPTION 'ECHEC 4G plan_effectif=% ai=% apres retour standard (incoherent)', v_plan, v_ai;
  END IF;
  INSERT INTO t VALUES ('4f_retour_standard', 'OK retour standard propage');

  INSERT INTO t VALUES ('RESULTAT', 'test-plans-metier OK');
end $$;
SELECT * FROM t ORDER BY k;
ROLLBACK;
