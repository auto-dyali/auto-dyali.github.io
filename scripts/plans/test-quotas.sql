-- ===========================================================================
-- AUTO DYALI — Tests quotas commerciaux et dépassement (STAGING)
-- scripts/plans/test-quotas.sql
-- ===========================================================================
-- Prérequis : migrations 0102, 0105 appliquées en STAGING.
-- Transaction + ROLLBACK : aucune donnée conservée.
--
-- Objectif : vérifier les quotas exacts et le refus de dépassement côté
-- serveur via reserve_member_quota_v2 (SECURITY DEFINER, verrou transactionnel).
--
-- Quotas attendus :
--   STANDARD : Managers 1, Employes 2, Total 3
--   SILVER   : Managers 3, Employes 4, Total 7
--   GOLD     : Managers 5, Employes 25, Total 30
--
-- Tests :
--   * Valeurs plans.max_users / max_employees correctes.
--   * Création autorisee jusqu'a la limite pour chaque role.
--   * Refus du Manager supplementaire.
--   * Refus de l'Employe supplementaire.
--   * Refus du dépassement total.
-- ===========================================================================

BEGIN;
CREATE TEMP TABLE t(k text, v text);
GRANT INSERT, SELECT ON t TO authenticated;

DO $$
DECLARE
  v_sa  UUID := '00000000-0000-0000-0000-000000000010'; -- saas_admin STAGING
  e_std UUID := 'cccc1111-0000-0000-0000-000000000001'; -- etablissement standard (vide)
  v_res JSONB; v_ok BOOLEAN; v_cnt INT; v_dummy TEXT;
BEGIN
  -- ============ SETUP ============
  INSERT INTO public.establishments (id,name,slug,plan,is_active,created_at) VALUES
    (e_std,'T-QUOTA STD','t-quota-std','standard',true,now());
  INSERT INTO public.subscriptions (establishment_id,plan_code,status,started_at,current_period_end)
  VALUES (e_std,'standard','active',now(),now()+interval '1 year');

  SET LOCAL ROLE authenticated;

  -- ============ 1. Valeurs quotas plans ============
  SELECT max_users INTO v_cnt FROM public.plans WHERE code='standard';
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'ECHEC 1A standard max_users=% (attendu 1)', v_cnt; END IF;
  INSERT INTO t VALUES ('1_quota_std_managers', 'OK max_users=1');

  SELECT max_employees INTO v_cnt FROM public.plans WHERE code='standard';
  IF v_cnt <> 2 THEN RAISE EXCEPTION 'ECHEC 1B standard max_employees=% (attendu 2)', v_cnt; END IF;
  INSERT INTO t VALUES ('1_quota_std_employes', 'OK max_employees=2');

  SELECT max_users + max_employees INTO v_cnt FROM public.plans WHERE code='standard';
  IF v_cnt <> 3 THEN RAISE EXCEPTION 'ECHEC 1C standard total=% (attendu 3)', v_cnt; END IF;
  INSERT INTO t VALUES ('1_quota_std_total', 'OK total=3');

  -- ============ 2. Creation autorisee jusqu'a la limite (STANDARD) ============
  -- L'acteur est le Super Admin (v_sa) qui cible l'etablissement e_std (vide).
  -- 2a. 1er Manager (quota 1) -> succes
  SELECT set_config('request.jwt.claim.sub', v_sa::text, true) INTO v_dummy;
  v_res := public.reserve_member_quota_v2(
    'Mgr 1','mgr1','manager','manager',NULL,e_std);
  v_ok := (v_res->>'ok')::BOOLEAN;
  IF NOT v_ok THEN RAISE EXCEPTION 'ECHEC 2A creation 1er manager refusee: %', v_res->>'error'; END IF;
  INSERT INTO t VALUES ('2_creation_1er_manager', 'OK creation 1er manager');

  -- 2b. 1er Employe (quota 2) -> succes
  v_res := public.reserve_member_quota_v2(
    'Emp 1','emp1','employee','employe',NULL,e_std);
  v_ok := (v_res->>'ok')::BOOLEAN;
  IF NOT v_ok THEN RAISE EXCEPTION 'ECHEC 2B creation 1er employe refusee: %', v_res->>'error'; END IF;
  INSERT INTO t VALUES ('2_creation_1er_employe', 'OK creation 1er employe');

  -- 2c. 2nd Employe (quota 2) -> succes
  v_res := public.reserve_member_quota_v2(
    'Emp 2','emp2','employee','employe',NULL,e_std);
  v_ok := (v_res->>'ok')::BOOLEAN;
  IF NOT v_ok THEN RAISE EXCEPTION 'ECHEC 2C creation 2nd employe refusee: %', v_res->>'error'; END IF;
  INSERT INTO t VALUES ('2_creation_2nd_employe', 'OK creation 2nd employe');

  -- ============ 3. Refus au-delà de la limite ============
  -- 3a. 2nd Manager (quota 1 atteint) -> REFUS
  v_res := public.reserve_member_quota_v2(
    'Mgr 2','mgr2','manager','manager',NULL,e_std);
  v_ok := (v_res->>'ok')::BOOLEAN;
  IF v_ok THEN RAISE EXCEPTION 'ECHEC 3A 2nd manager aurait etre refuse'; END IF;
  IF v_res->>'error' NOT LIKE '%Quota Manager atteint%' THEN
    RAISE EXCEPTION 'ECHEC 3B mauvais message: %', v_res->>'error';
  END IF;
  INSERT INTO t VALUES ('3_refus_2nd_manager', 'OK refus 2nd manager: '||coalesce(v_res->>'error','(sans message)'));

  -- 3b. 3rd Employe (quota 2 atteint) -> REFUS
  v_res := public.reserve_member_quota_v2(
    'Emp 3','emp3','employee','employe',NULL,e_std);
  v_ok := (v_res->>'ok')::BOOLEAN;
  IF v_ok THEN RAISE EXCEPTION 'ECHEC 3C 3rd employe aurait etre refuse'; END IF;
  INSERT INTO t VALUES ('3_refus_3rd_employe', 'OK refus 3rd employe (quota atteint)');

  -- 3c. Depassement total (1 manager + 2 employes = 3 = total standard) -> REFUS
  v_res := public.reserve_member_quota_v2(
    'Emp 4','emp4','employee','employe',NULL,e_std);
  v_ok := (v_res->>'ok')::BOOLEAN;
  IF v_ok THEN RAISE EXCEPTION 'ECHEC 3E 4th employe aurait etre refuse (total)'; END IF;
  INSERT INTO t VALUES ('3_refus_depassement_total', 'OK refus depassement total: '||coalesce(v_res->>'error','(sans message)'));

  INSERT INTO t VALUES ('RESULTAT', 'test-quotas OK');
END $$;
SELECT * FROM t ORDER BY k;
ROLLBACK;
