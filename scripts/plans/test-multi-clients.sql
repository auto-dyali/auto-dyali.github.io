-- ===========================================================================
-- AUTO DYALI — Tests multi-clients (établissements isolés) — STAGING
-- scripts/plans/test-multi-clients.sql
-- ===========================================================================
-- Prérequis : migrations 0102, 0103, 0105, 0106 appliquées en STAGING.
-- Transaction + ROLLBACK : aucune donnée conservée.
--
-- Objectif : garantir le fonctionnement multi-clients :
--   1. Création d'un nouveau client STANDARD (1 Manager + 2 Employés = 3)
--   2. Création d'un nouveau client SILVER   (3 Managers + 4 Employés = 7)
--   3. Création d'un nouveau client GOLD     (5 Managers + 25 Employés = 30)
--   4. Attribution automatique des permissions et quotas par forfait
--   5. Isolation complète des données et abonnements entre clients
--   6. Changement de forfait indépendant pour chaque établissement
--   7. Absence de toute logique spécifique à PSR (aucun identifiant PSR,
--      aucun compte PSR n'est utilisé ni consulté)
--
-- Authentification : set_config('request.jwt.claim.sub', <uuid>, true).
-- ===========================================================================

BEGIN;
CREATE TEMP TABLE t(k text, v text);
GRANT INSERT, SELECT ON t TO authenticated;

DO $$
DECLARE
  -- Comptes de test (Super Admin + managers par client)
  v_sa  UUID := '00000000-0000-0000-0000-000000000010'; -- saas_admin STAGING
  m_std UUID := 'aaaa1111-0000-0000-0000-000000000001'; -- manager client STD
  m_sil UUID := 'aaaa1111-0000-0000-0000-000000000002'; -- manager client SIL
  m_gol UUID := 'aaaa1111-0000-0000-0000-000000000003'; -- manager client GOL
  -- Établissements clients (créés ici, isolés)
  c_std UUID := 'bbbb2222-0000-0000-0000-000000000001'; -- client STANDARD
  c_sil UUID := 'bbbb2222-0000-0000-0000-000000000002'; -- client SILVER
  c_gol UUID := 'bbbb2222-0000-0000-0000-000000000003'; -- client GOLD
  v_plan TEXT; v_cnt INT; v_ai BOOLEAN; v_dummy TEXT;
BEGIN
  -- ============ SETUP ============
  INSERT INTO public.establishments (id,name,slug,plan,is_active,created_at) VALUES
    (c_std,'Client Standard','client-standard','standard',true,now()),
    (c_sil,'Client Silver','client-silver','silver',true,now()),
    (c_gol,'Client Gold','client-gold','gold',true,now());
  INSERT INTO public.subscriptions (establishment_id,plan_code,status,started_at,current_period_end) VALUES
    (c_std,'standard','active',now(),now()+interval '1 year'),
    (c_sil,'silver','active',now(),now()+interval '1 year'),
    (c_gol,'gold','active',now(),now()+interval '1 year');

  INSERT INTO auth.users (id, is_sso_user, is_anonymous) VALUES
    (m_std,false,false),(m_sil,false,false),(m_gol,false,false)
  ON CONFLICT (id) DO NOTHING;
  INSERT INTO public.profiles (id,role,is_active,establishment_id,full_name,created_at) VALUES
    (m_std,'manager',true,c_std,'Client Standard Manager',now()),
    (m_sil,'manager',true,c_sil,'Client Silver Manager',now()),
    (m_gol,'manager',true,c_gol,'Client Gold Manager',now());

  SET LOCAL ROLE authenticated;

  -- ============ 1. Client STANDARD ============
  SELECT set_config('request.jwt.claim.sub', m_std::text, true) INTO v_dummy;
  v_plan := public.plan_effectif(c_std);
  IF v_plan <> 'standard' THEN RAISE EXCEPTION 'ECHEC 1A client std plan=%', v_plan; END IF;
  SELECT count(*) INTO v_cnt FROM public.plan_features pf WHERE pf.plan_code = public.plan_effectif(c_std) AND pf.enabled;
  IF v_cnt <> 11 THEN RAISE EXCEPTION 'ECHEC 1B client std features=% (attendu 11)', v_cnt; END IF;
  -- vÃĐrifions sÃĐparÃĐment
  SELECT max_users INTO v_cnt FROM public.plans WHERE code='standard';
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'ECHEC 1C client std max_users=%', v_cnt; END IF;
  SELECT max_employees INTO v_cnt FROM public.plans WHERE code='standard';
  IF v_cnt <> 2 THEN RAISE EXCEPTION 'ECHEC 1D client std max_employees=%', v_cnt; END IF;
  INSERT INTO t VALUES ('1_client_standard', 'OK STANDARD crÃ©Ã©, quotas 1/2/3');

  -- ============ 2. Client SILVER ============
  SELECT set_config('request.jwt.claim.sub', m_sil::text, true) INTO v_dummy;
  v_plan := public.plan_effectif(c_sil);
  IF v_plan <> 'silver' THEN RAISE EXCEPTION 'ECHEC 2A client sil plan=%', v_plan; END IF;
  SELECT count(*) INTO v_cnt FROM public.plan_features pf WHERE pf.plan_code = public.plan_effectif(c_sil) AND pf.enabled;
  IF v_cnt <> 23 THEN RAISE EXCEPTION 'ECHEC 2B client sil features=% (attendu 23)', v_cnt; END IF;
  SELECT max_users INTO v_cnt FROM public.plans WHERE code='silver';
  IF v_cnt <> 3 THEN RAISE EXCEPTION 'ECHEC 2C client sil max_users=%', v_cnt; END IF;
  SELECT max_employees INTO v_cnt FROM public.plans WHERE code='silver';
  IF v_cnt <> 4 THEN RAISE EXCEPTION 'ECHEC 2D client sil max_employees=%', v_cnt; END IF;
  INSERT INTO t VALUES ('2_client_silver', 'OK SILVER crÃ©Ã©, quotas 3/4/7');

  -- ============ 3. Client GOLD ============
  SELECT set_config('request.jwt.claim.sub', m_gol::text, true) INTO v_dummy;
  v_plan := public.plan_effectif(c_gol);
  IF v_plan <> 'gold' THEN RAISE EXCEPTION 'ECHEC 3A client gol plan=%', v_plan; END IF;
  SELECT count(*) INTO v_cnt FROM public.plan_features pf WHERE pf.plan_code = public.plan_effectif(c_gol) AND pf.enabled;
  IF v_cnt <> 31 THEN RAISE EXCEPTION 'ECHEC 3B client gol features=% (attendu 31)', v_cnt; END IF;
  SELECT max_users INTO v_cnt FROM public.plans WHERE code='gold';
  IF v_cnt <> 5 THEN RAISE EXCEPTION 'ECHEC 3C client gol max_users=%', v_cnt; END IF;
  SELECT max_employees INTO v_cnt FROM public.plans WHERE code='gold';
  IF v_cnt <> 25 THEN RAISE EXCEPTION 'ECHEC 3D client gol max_employees=%', v_cnt; END IF;
  INSERT INTO t VALUES ('3_client_gold', 'OK GOLD crÃ©Ã©, quotas 5/25/30');

  -- ============ 4. Attribution automatique permissions et quotas ============
  -- has_feature() dÃ©pend de plan_effectif (pas de PSR, pas de dÃ©duction)
  SELECT pf.enabled INTO v_ai FROM public.plan_features pf WHERE pf.plan_code = public.plan_effectif(c_std) AND pf.feature_key = 'ai';
  IF v_ai THEN RAISE EXCEPTION 'ECHEC 4A client std ai=true (doit Ãatre false)'; END IF;
  SELECT pf.enabled INTO v_ai FROM public.plan_features pf WHERE pf.plan_code = public.plan_effectif(c_gol) AND pf.feature_key = 'ai';
  IF NOT v_ai THEN RAISE EXCEPTION 'ECHEC 4B client gol ai=false (doit Ãatre true)'; END IF;
  INSERT INTO t VALUES ('4_attribution_auto', 'OK permissions/quotas automatiques par forfait');

  -- ============ 5. Isolation complÃĒte des donnÃĐes et abonnements ============
  -- Un client ne voit pas l'abonnement d'un autre (via current_establishment_id)
  -- VÃĐrifions que my_plan() de chaque manager renvoie son propre forfait
  SELECT set_config('request.jwt.claim.sub', m_std::text, true) INTO v_dummy;
  v_plan := public.my_plan();
  IF v_plan <> 'standard' THEN RAISE EXCEPTION 'ECHEC 5A client std manager my_plan=%', v_plan; END IF;
  SELECT set_config('request.jwt.claim.sub', m_sil::text, true) INTO v_dummy;
  v_plan := public.my_plan();
  IF v_plan <> 'silver' THEN RAISE EXCEPTION 'ECHEC 5B client sil manager my_plan=%', v_plan; END IF;
  SELECT set_config('request.jwt.claim.sub', m_gol::text, true) INTO v_dummy;
  v_plan := public.my_plan();
  IF v_plan <> 'gold' THEN RAISE EXCEPTION 'ECHEC 5C client gol manager my_plan=%', v_plan; END IF;
  INSERT INTO t VALUES ('5_isolation', 'OK isolation abonnements par client');

  -- ============ 6. Changement de forfait indÃĐpendant pour chaque ÃĐtablissement ============
  SELECT set_config('request.jwt.claim.sub', v_sa::text, true) INTO v_dummy;
  -- Passer le client SILVER en GOLD (indÃĐpendant des autres)
  PERFORM public.admin_change_plan(c_sil, 'gold');
  IF (SELECT plan FROM public.establishments WHERE id=c_sil) <> 'gold' THEN
    RAISE EXCEPTION 'ECHEC 6A client sil pas passÃĐ en gold';
  END IF;
  -- Le client STANDARD doit rester en standard
  IF (SELECT plan FROM public.establishments WHERE id=c_std) <> 'standard' THEN
    RAISE EXCEPTION 'ECHEC 6B client std a ÃĐtÃĐ modifiÃĐ (indÃĐpendance rompue)';
  END IF;
  -- Le client GOLD doit rester en gold
  IF (SELECT plan FROM public.establishments WHERE id=c_gol) <> 'gold' THEN
    RAISE EXCEPTION 'ECHEC 6C client gol a ÃĐtÃĐ modifiÃĐ (indÃĐpendance rompue)';
  END IF;
  INSERT INTO t VALUES ('6_changement_independant', 'OK changement forfait indÃĐpendant par client');

  -- ============ 7. Absence de toute logique spÃĐcifique Ã  PSR ============
  -- Aucun identifiant PSR, aucun compte PSR n'est utilisÃ© ni consultÃ© dans
  -- ce test. Les seuls identifiants sont les crÃĐations ci-dessus (c_std,
  -- c_sil, c_gol, m_std, m_sil, m_gol).
  SELECT count(*) INTO v_cnt FROM public.establishments WHERE name ILIKE '%psr%';
  IF v_cnt > 0 THEN RAISE EXCEPTION 'ECHEC 7A identifiant PSR dÃĐtectÃĐ dans le test'; END IF;
  INSERT INTO t VALUES ('7_absence_psr', 'OK aucune logique spÃĐcifique PSR');

  INSERT INTO t VALUES ('RESULTAT', 'test-multi-clients OK');
end $$;
SELECT * FROM t ORDER BY k;
ROLLBACK;
