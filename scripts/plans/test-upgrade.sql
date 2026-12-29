-- ===========================================================================
-- AUTO DYALI — Tests parcours de mise à niveau (STAGING)
-- scripts/plans/test-upgrade.sql
-- ===========================================================================
-- Prérequis : migrations 0102, 0105 appliquées en STAGING.
-- Transaction + ROLLBACK : aucune donnée conservée.
--
-- Objectif : vérifier le parcours complet de demande de mise à niveau :
--   1. Manager sélectionne le nouveau forfait.
--   2. Demande enregistrée dans plan_upgrade_requests (statut en_attente).
--   3. Super Admin consulte et traite la demande.
--   4. Approbation -> abonnement modifié via admin_change_plan (RPC sécurisée).
--   5. Refus -> forfait initial inchangé.
--   6. Une simple demande ne modifie PAS directement l'abonnement.
--   7. Anti-doublon : une seule demande en attente par établissement.
--
-- Authentification : set_config('request.jwt.claim.sub', <uuid>, true).
-- ===========================================================================

BEGIN;
CREATE TEMP TABLE t(k text, v text);
GRANT INSERT, SELECT ON t TO authenticated;

DO $$
DECLARE
  v_sa  UUID := '00000000-0000-0000-0000-000000000010'; -- saas_admin STAGING
  e_std UUID := '11115555-0000-0000-0000-000000000001'; -- etablissement standard
  p_mgr UUID := '22226666-0000-0000-0000-000000000001'; -- manager de e_std
  v_res JSONB; v_req UUID; v_statut TEXT; v_plan TEXT; v_cnt INT; v_dummy TEXT; v_attendu INT;
BEGIN
  -- ============ SETUP ============
  INSERT INTO public.establishments (id,name,slug,plan,is_active,created_at) VALUES
    (e_std,'T-UPGRADE STD','t-upgrade-std','standard',true,now());
  INSERT INTO public.subscriptions (establishment_id,plan_code,status,started_at,current_period_end)
  VALUES (e_std,'standard','active',now(),now()+interval '1 year');

  INSERT INTO auth.users (id, is_sso_user, is_anonymous) VALUES
    (p_mgr,false,false) ON CONFLICT (id) DO NOTHING;
  INSERT INTO public.profiles (id,role,is_active,establishment_id,full_name,created_at) VALUES
    (p_mgr,'manager',true,e_std,'Mgr Upgrade',now());

  SET LOCAL ROLE authenticated;

  -- ============ 1. Manager STANDARD demande une mise à niveau SILVER ============
  SELECT set_config('request.jwt.claim.sub', p_mgr::text, true) INTO v_dummy;
  v_res := public.demander_mise_a_niveau('silver','Besoin stock avance');
  v_req := (v_res->>'id')::UUID;
  SELECT status INTO v_statut FROM public.plan_upgrade_requests WHERE id=v_req;
  IF v_statut <> 'en_attente' THEN RAISE EXCEPTION 'ECHEC 1A statut=% (attendu en_attente)', v_statut; END IF;
  IF (v_res->>'ok')::BOOLEAN IS NOT TRUE THEN
    RAISE EXCEPTION 'ECHEC 1B demande refusee: %', v_res->>'error';
  END IF;
  INSERT INTO t VALUES ('1_demande_silver', 'OK demande SILVER enregistree (en_attente)');

  -- ============ 2. Une simple demande ne modifie PAS l'abonnement ============
  SELECT plan INTO v_plan FROM public.establishments WHERE id=e_std;
  IF v_plan <> 'standard' THEN
    RAISE EXCEPTION 'ECHEC 2A etablissement=% apres demande (attendu standard)', v_plan;
  END IF;
  INSERT INTO t VALUES ('2_demande_sans_modification', 'OK forfait inchangé apres demande');

  -- ============ 3. Anti-doublon : une seule demande en attente ============
  v_res := public.demander_mise_a_niveau('gold','encore une demande');
  IF (v_res->>'id')::UUID <> v_req THEN
    RAISE EXCEPTION 'ECHEC 3A doublon non dedupplique (nouvelle id %)', (v_res->>'id')::UUID;
  END IF;
  SELECT count(*) INTO v_cnt FROM public.plan_upgrade_requests WHERE establishment_id=e_std AND status='en_attente';
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'ECHEC 3B count=% (attendu 1)', v_cnt; END IF;
  INSERT INTO t VALUES ('3_anti_doublon', 'OK une seule demande en attente');

  -- ============ 4. Super Admin approuve -> abonnement modifie ============
  SELECT set_config('request.jwt.claim.sub', v_sa::text, true) INTO v_dummy;
  v_res := public.admin_traiter_demande_niveau(v_req,'acceptee','valide');
  IF (v_res->>'ok')::BOOLEAN IS NOT TRUE THEN
    RAISE EXCEPTION 'ECHEC 4A approbation refusee: %', v_res->>'error';
  END IF;
  SELECT plan INTO v_plan FROM public.establishments WHERE id=e_std;
  IF v_plan <> 'silver' THEN
    RAISE EXCEPTION 'ECHEC 4B etablissement=% apres approbation (attendu silver)', v_plan;
  END IF;
  SELECT status INTO v_statut FROM public.plan_upgrade_requests WHERE id=v_req;
  IF v_statut <> 'acceptee' THEN
    RAISE EXCEPTION 'ECHEC 4C statut demande=% (attendu acceptee)', v_statut;
  END IF;
  INSERT INTO t VALUES ('4_approbation', 'OK approbation -> etablissement passe en silver');

  -- ============ 5. Propagation des fonctionnalités après validation ============
  UPDATE public.profiles SET establishment_id=e_std WHERE id=p_mgr;
  SELECT set_config('request.jwt.claim.sub', p_mgr::text, true) INTO v_dummy;
  v_plan := public.my_plan();
  IF v_plan <> 'silver' THEN RAISE EXCEPTION 'ECHEC 5A my_plan=% apres approbation', v_plan; END IF;
  SELECT count(*) INTO v_cnt FROM public.my_features() WHERE enabled;
  SELECT count(*) INTO v_attendu FROM public.plan_features WHERE plan_code='silver' AND enabled;
  IF v_cnt <> v_attendu THEN
    RAISE EXCEPTION 'ECHEC 5B features=% vs % apres approbation', v_cnt, v_attendu;
  END IF;
  INSERT INTO t VALUES ('5_propagation_apres_approbation', 'OK fonctionnalites silver activees');

  -- ============ 6. Refus -> forfait initial inchangé ============
  -- Nouvelle demande SILVER (depuis GOLD maintenant? non, e_std est silver).
  -- On teste le refus sur une demande depuis silver vers gold, puis refus.
  SELECT set_config('request.jwt.claim.sub', p_mgr::text, true) INTO v_dummy;
  v_res := public.demander_mise_a_niveau('gold','Retour gold');
  v_req := (v_res->>'id')::UUID;
  SELECT set_config('request.jwt.claim.sub', v_sa::text, true) INTO v_dummy;
  v_res := public.admin_traiter_demande_niveau(v_req,'refusee','Non prioritaire');
  IF (v_res->>'ok')::BOOLEAN IS NOT TRUE THEN
    RAISE EXCEPTION 'ECHEC 6A refus refusee: %', v_res->>'error';
  END IF;
  SELECT plan INTO v_plan FROM public.establishments WHERE id=e_std;
  IF v_plan <> 'silver' THEN
    RAISE EXCEPTION 'ECHEC 6B etablissement=% apres refus (attendu silver inchangé)', v_plan;
  END IF;
  SELECT status INTO v_statut FROM public.plan_upgrade_requests WHERE id=v_req;
  IF v_statut <> 'refusee' THEN
    RAISE EXCEPTION 'ECHEC 6C statut demande=% (attendu refusee)', v_statut;
  END IF;
  INSERT INTO t VALUES ('6_refus_inchange', 'OK refus -> forfait inchangé (silver)');

  -- ============ 7. Re-traitement d'une demande déjà traitée -> refus ============
  BEGIN
    PERFORM public.admin_traiter_demande_niveau(v_req,'acceptee','double');
    RAISE EXCEPTION 'ECHEC 7A retraitement accepte';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'ECHEC 7A%' THEN RAISE; END IF;
    INSERT INTO t VALUES ('7_retraitement_refuse', 'OK retraitement refuse (deja traite)');
  END;

  INSERT INTO t VALUES ('RESULTAT', 'test-upgrade OK (parcours complet)');
END $$;
SELECT * FROM t ORDER BY k;
ROLLBACK;
