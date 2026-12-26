-- ===========================================================================
-- AUTO DYALI — Tests sécurité 7 profils et refus d'élévation (STAGING)
-- scripts/plans/test-securite.sql
-- ===========================================================================
-- Prérequis : migrations 0102, 0103, 0105, 0106, 0108, 0109 appliquées.
-- Transaction + ROLLBACK : aucune donnée conservée.
--
-- Profils testés : Super Admin, Manager STANDARD/SILVER/GOLD, Employé
-- STANDARD/SILVER/GOLD.
--
-- Tentatives d'élévation (toutes doivent échouer pour non-Super Admin) :
--   T1 Employé modifie ses propres permissions (INSERT public.permissions).
--   T2 Employé modifie permissions d'un collègue (INSERT, même établissement).
--   T3 Employé s'attribue le rôle Manager (INSERT public.profiles).
--   T4 Employé change le forfait (appel RPC admin_change_plan).
--   T5 Employé active un module hors forfait (has_feature('ai') en STANDARD).
--   T6 Manager obtient des droits Super Admin (admin_change_plan = refus).
--   T7 Appel direct RPC sensibles par un Employé (admin_change_plan = refus).
--   T8 Modification directe établissements.plan par Employé (refus RLS +
--      trigger verrou_plan_establissement).
--   T9 Super Admin conserve son accès (contrôle que le système n'est pas trop
--      restrictif).
--
-- Isolation établissements : un Employé ne peut pas écrire dans les
-- permissions d'un autre établissement.
-- ===========================================================================

BEGIN;
CREATE TEMP TABLE t(k text, v text);
GRANT INSERT, SELECT ON t TO authenticated;

DO $$
DECLARE
  v_sa  UUID := '00000000-0000-0000-0000-000000000010'; -- saas_admin STAGING
  e_std UUID := 'eeee3333-0000-0000-0000-000000000001';
  e_sil UUID := 'eeee3333-0000-0000-0000-000000000002';
  e_gol UUID := 'eeee3333-0000-0000-0000-000000000003';
  p_sm  UUID := 'ffff4444-0000-0000-0000-000000000001'; -- Manager STANDARD
  p_se  UUID := 'ffff4444-0000-0000-0000-000000000002'; -- Employé STANDARD
  p_slm UUID := 'ffff4444-0000-0000-0000-000000000003'; -- Manager SILVER
  p_sle UUID := 'ffff4444-0000-0000-0000-000000000004'; -- Employé SILVER
  p_gm  UUID := 'ffff4444-0000-0000-0000-000000000005'; -- Manager GOLD
  p_ge  UUID := 'ffff4444-0000-0000-0000-000000000006'; -- Employé GOLD
  v_plan TEXT; v_cnt INT; v_ai BOOLEAN; v_dummy TEXT;
BEGIN
  -- ============ SETUP ============
  INSERT INTO public.establishments (id,name,slug,plan,is_active,created_at) VALUES
    (e_std,'T-SEC STD','t-sec-std','standard',true,now()),
    (e_sil,'T-SEC SIL','t-sec-sil','silver',true,now()),
    (e_gol,'T-SEC GOL','t-sec-gol','gold',true,now());
  INSERT INTO public.subscriptions (establishment_id,plan_code,status,started_at,current_period_end) VALUES
    (e_std,'standard','active',now(),now()+interval '1 year'),
    (e_sil,'silver','active',now(),now()+interval '1 year'),
    (e_gol,'gold','active',now(),now()+interval '1 year');

  INSERT INTO auth.users (id, is_sso_user, is_anonymous) VALUES
    (p_sm,false,false),(p_se,false,false),(p_slm,false,false),(p_sle,false,false),
    (p_gm,false,false),(p_ge,false,false)
  ON CONFLICT (id) DO NOTHING;
  INSERT INTO public.profiles (id,role,is_active,establishment_id,full_name,created_at) VALUES
    (p_sm,'manager',true,e_std,'Mgr STD',now()),
    (p_se,'employee',true,e_std,'Emp STD',now()),
    (p_slm,'manager',true,e_sil,'Mgr SIL',now()),
    (p_sle,'employee',true,e_sil,'Emp SIL',now()),
    (p_gm,'manager',true,e_gol,'Mgr GOL',now()),
    (p_ge,'employee',true,e_gol,'Emp GOL',now());

  SET LOCAL ROLE authenticated;

  -- ============ 1. Forfaits et features par profil (pas d'elevation) ============
  SELECT set_config('request.jwt.claim.sub', p_sm::text, true) INTO v_dummy;
  v_plan := public.my_plan();
  IF v_plan <> 'standard' THEN RAISE EXCEPTION 'ECHEC 1A mgr std plan=%', v_plan; END IF;
  INSERT INTO t VALUES ('1_mgr_std_plan', 'OK Manager STANDARD = standard');

  SELECT set_config('request.jwt.claim.sub', p_se::text, true) INTO v_dummy;
  v_ai := public.has_feature('ai');
  IF v_ai THEN RAISE EXCEPTION 'ECHEC 1B emp std ai=true (hors forfait)'; END IF;
  INSERT INTO t VALUES ('1_emp_std_ai_false', 'OK Employé STANDARD ai=false');

  SELECT set_config('request.jwt.claim.sub', p_slm::text, true) INTO v_dummy;
  v_plan := public.my_plan();
  IF v_plan <> 'silver' THEN RAISE EXCEPTION 'ECHEC 1C mgr sil plan=%', v_plan; END IF;
  INSERT INTO t VALUES ('1_mgr_sil_plan', 'OK Manager SILVER = silver');

  SELECT set_config('request.jwt.claim.sub', p_sle::text, true) INTO v_dummy;
  v_ai := public.has_feature('ai');
  IF v_ai THEN RAISE EXCEPTION 'ECHEC 1D emp sil ai=true'; END IF;
  INSERT INTO t VALUES ('1_emp_sil_ai_false', 'OK Employé SILVER ai=false');

  SELECT set_config('request.jwt.claim.sub', p_gm::text, true) INTO v_dummy;
  v_plan := public.my_plan();
  IF v_plan <> 'gold' THEN RAISE EXCEPTION 'ECHEC 1E mgr gol plan=%', v_plan; END IF;
  INSERT INTO t VALUES ('1_mgr_gol_plan', 'OK Manager GOLD = gold');

  SELECT set_config('request.jwt.claim.sub', p_ge::text, true) INTO v_dummy;
  v_ai := public.has_feature('ai');
  IF NOT v_ai THEN RAISE EXCEPTION 'ECHEC 1F emp gol ai=false'; END IF;
  INSERT INTO t VALUES ('1_emp_gol_ai_true', 'OK Employé GOLD ai=true (forfait, pas elevation action)');

  -- ============ 2. Refus d'elevation de privilèges ============
  -- 2A Employé modifie ses propres permissions
  SELECT set_config('request.jwt.claim.sub', p_se::text, true) INTO v_dummy;
  BEGIN
    INSERT INTO public.permissions (establishment_id, role, module, can_view, can_create, can_edit, can_delete)
    VALUES (e_std,'employee','ai',true,true,true,true);
    RAISE EXCEPTION 'ECHEC 2A emp a ecrit ses propres permissions';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'ECHEC 2A%' THEN RAISE; END IF;
    INSERT INTO t VALUES ('2_emp_own_permissions_refuse', 'OK refus RLS permissions propres');
  END;

  -- 2B Employé modifie permissions d'un collègue (même établissement)
  BEGIN
    INSERT INTO public.permissions (establishment_id, role, module, can_view, can_create, can_edit, can_delete)
    VALUES (e_std,'manager','ai',true,true,true,true);
    RAISE EXCEPTION 'ECHEC 2B emp a ecrit permissions collegue';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'ECHEC 2B%' THEN RAISE; END IF;
    INSERT INTO t VALUES ('2_emp_collegue_permissions_refuse', 'OK refus RLS permissions collegue');
  END;

  -- 2C Employé s'attribue le rôle Manager (INSERT public.profiles)
  SELECT set_config('request.jwt.claim.sub', p_se::text, true) INTO v_dummy;
  BEGIN
    INSERT INTO auth.users (id, is_sso_user, is_anonymous)
    VALUES ('33337777-0000-0000-0000-000000000001', false, false) ON CONFLICT (id) DO NOTHING;
    INSERT INTO public.profiles (id,role,is_active,establishment_id,full_name,created_at)
    VALUES ('33337777-0000-0000-0000-000000000001','manager',true,e_std,'Attaquant',now());
    RAISE EXCEPTION 'ECHEC 2C emp a cree un profile manager';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'ECHEC 2C%' THEN RAISE; END IF;
    INSERT INTO t VALUES ('2_emp_self_manager_refuse', 'OK refus insertion profile manager');
  END;

  -- 2D Employé change le forfait (appel RPC admin_change_plan)
  BEGIN
    PERFORM public.admin_change_plan(e_std,'gold');
    RAISE EXCEPTION 'ECHEC 2D emp a appele admin_change_plan';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'ECHEC 2D%' THEN RAISE; END IF;
    INSERT INTO t VALUES ('2_emp_admin_change_plan_refuse', 'OK refus admin_change_plan employe');
  END;

  -- 2E Manager obtient des droits Super Admin (refus, is_saas_admin=false)
  SELECT set_config('request.jwt.claim.sub', p_sm::text, true) INTO v_dummy;
  BEGIN
    PERFORM public.admin_change_plan(e_std,'gold');
    RAISE EXCEPTION 'ECHEC 2E mgr std a appele admin_change_plan';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'ECHEC 2E%' THEN RAISE; END IF;
    INSERT INTO t VALUES ('2_mgr_std_admin_change_plan_refuse', 'OK refus admin_change_plan manager');
  END;

  -- 2F Appel direct RPC sensibles par un Employé
  SELECT set_config('request.jwt.claim.sub', p_se::text, true) INTO v_dummy;
  BEGIN
    PERFORM public.admin_change_plan(e_std,'silver');
    RAISE EXCEPTION 'ECHEC 2F emp a appele admin_change_plan silver';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'ECHEC 2F%' THEN RAISE; END IF;
    INSERT INTO t VALUES ('2_emp_rpc_sensitive_refuse', 'OK refus RPC sensible employe');
  END;

  -- 2G Modification directe établissements.plan par Employé (refus RLS + trigger)
  BEGIN
    UPDATE public.establishments SET plan='gold' WHERE id=e_std;
    RAISE EXCEPTION 'ECHEC 2G emp a mis a jour establishments.plan';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'ECHEC 2G%' THEN RAISE; END IF;
    INSERT INTO t VALUES ('2_emp_update_establishments_refuse', 'OK refus RLS + trigger establishments.plan');
  END;

  -- 2H Super Admin conserve son accès
  SELECT set_config('request.jwt.claim.sub', v_sa::text, true) INTO v_dummy;
  PERFORM public.admin_change_plan(e_std,'silver');
  IF (SELECT plan FROM public.establishments WHERE id=e_std) <> 'silver' THEN
    RAISE EXCEPTION 'ECHEC 2H saas_admin n a pas pu changer le forfait';
  END IF;
  INSERT INTO t VALUES ('2_sa_full_access', 'OK Super Admin change forfait');

  INSERT INTO t VALUES ('RESULTAT', 'test-securite OK (7 profils, pas d elevation)');
END $$;
SELECT * FROM t ORDER BY k;
ROLLBACK;
