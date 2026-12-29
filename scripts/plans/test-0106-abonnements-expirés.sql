-- TEST 0106 — Comportement des abonnements expirés / suspension / résiliation.
-- STAGING, transaction + ROLLBACK (aucune donnée conservée).
--
-- plan_effectif(uuid) est appelé DIRECTEMENT avec l'UUID de l'etablissement
-- (contournant current_establishment_id()/auth.uid(), peu fiable en simulation).
-- has_feature est verifie via plan_features[plan_effectif][feature].
--
-- Objectif : verifier que plan_effectif() (règle 0106) rétrograde vers
-- STANDARD quand aucun abonnement n'est en vigueur, et qu'un forfait premium
-- ne reste pas accessible indûment après expiration ou suspension.
--
-- Cas testés (8 contrôles) :
--  1. GOLD actif (active) -> gold, ai=true
--  2. GOLD expiré (expired, establishments.plan=gold) -> standard, ai=false
--  3. GOLD suspendu (suspended, establishments.plan=gold) -> standard, ai=false
--  4. GOLD résilié (cancelled, establishments.plan=gold) -> standard, ai=false
--  5. GOLD impayé (past_due, establishments.plan=gold) -> standard, ai=false
--  6. Aucun abonnement (establishments.plan=gold) -> standard, ai=false
--  7. Plusieurs abonnements (active gold + expired standard) -> gold, ai=true
--  8. Passage GOLD -> STANDARD (admin_change_plan) -> standard, ai=false
--
-- UUIDs valides (hex uniquement).
-- Admin_change_plan est appele via bloc DO avec set_config (prouve au test 0104).
begin;
create temp table t(k text, v text);
grant insert, select on t to authenticated;
do $$
declare
  v_sa  uuid := '00000000-0000-0000-0000-000000000010'; -- saas_admin existant STAGING
  e_ga  uuid := 'aaaa1111-0000-0000-0000-000000000001';
  e_ge  uuid := 'aaaa1111-0000-0000-0000-000000000002';
  e_gs  uuid := 'aaaa1111-0000-0000-0000-000000000003';
  e_gr  uuid := 'aaaa1111-0000-0000-0000-000000000004';
  e_gi  uuid := 'aaaa1111-0000-0000-0000-000000000005';
  e_sa6 uuid := 'aaaa1111-0000-0000-0000-000000000006';
  e_mu  uuid := 'aaaa1111-0000-0000-0000-000000000007';
  v_plan text; v_ai boolean;
begin
  -- ============ SETUP ============
  insert into public.establishments (id,name,slug,plan,is_active,created_at) values
    (e_ga,'T106 Gold Actif','t106-ga','gold',true,now()),
    (e_ge,'T106 Gold Expire','t106-ge','gold',true,now()),
    (e_gs,'T106 Gold Suspendu','t106-gs','gold',true,now()),
    (e_gr,'T106 Gold Resilie','t106-gr','gold',true,now()),
    (e_gi,'T106 Gold Impaye','t106-gi','gold',true,now()),
    (e_sa6,'T106 Sans Abonnement','t106-sa','gold',true,now()),
    (e_mu,'T106 Multi','t106-multi','standard',true,now());

  insert into public.subscriptions (establishment_id,plan_code,status,started_at,trial_ends_at,current_period_end) values
    (e_ga,'gold','active',now(),null,now()+interval '1 year'),
    (e_ge,'gold','expired',now()-interval '2 years',null,now()-interval '1 year'),
    (e_gs,'gold','suspended',now()-interval '1 year',null,now()+interval '1 year'),
    (e_gr,'gold','cancelled',now()-interval '1 year',null,now()+interval '1 year'),
    (e_gi,'gold','past_due',now()-interval '1 year',null,now()+interval '1 year'),
    (e_mu,'gold','active',now(),null,now()+interval '1 year'),
    (e_mu,'standard','expired',now()-interval '2 years',null,now()-interval '1 year');

  set local role authenticated;

  -- ============ 1. GOLD actif -> gold, ai=true ============
  v_plan := public.plan_effectif(e_ga);
  select pf.enabled into v_ai from public.plan_features pf where pf.plan_code=v_plan and pf.feature_key='ai';
  if v_plan <> 'gold' then raise exception 'ECHEC 1A plan_effectif actif=%', v_plan; end if;
  if not v_ai then raise exception 'ECHEC 1B ai actif=false'; end if;
  insert into t values ('1_Gold_actif', 'OK plan='||v_plan||' ai=true');

  -- ============ 2. GOLD expire -> standard, ai=false ============
  v_plan := public.plan_effectif(e_ge);
  select pf.enabled into v_ai from public.plan_features pf where pf.plan_code=v_plan and pf.feature_key='ai';
  if v_plan <> 'standard' then raise exception 'ECHEC 2A plan_effectif expire=%', v_plan; end if;
  if v_ai then raise exception 'ECHEC 2B ai expire=true'; end if;
  insert into t values ('2_Gold_expire', 'OK plan='||v_plan||' ai=false');

  -- ============ 3. GOLD suspendu -> standard ============
  v_plan := public.plan_effectif(e_gs);
  select pf.enabled into v_ai from public.plan_features pf where pf.plan_code=v_plan and pf.feature_key='ai';
  if v_plan <> 'standard' then raise exception 'ECHEC 3A plan_effectif suspendu=%', v_plan; end if;
  if v_ai then raise exception 'ECHEC 3B ai suspendu=true'; end if;
  insert into t values ('3_Gold_suspendu', 'OK plan='||v_plan||' ai=false');

  -- ============ 4. GOLD resilie -> standard ============
  v_plan := public.plan_effectif(e_gr);
  select pf.enabled into v_ai from public.plan_features pf where pf.plan_code=v_plan and pf.feature_key='ai';
  if v_plan <> 'standard' then raise exception 'ECHEC 4A plan_effectif resilie=%', v_plan; end if;
  if v_ai then raise exception 'ECHEC 4B ai resilie=true'; end if;
  insert into t values ('4_Gold_resilie', 'OK plan='||v_plan||' ai=false');

  -- ============ 5. GOLD impaye -> standard ============
  v_plan := public.plan_effectif(e_gi);
  select pf.enabled into v_ai from public.plan_features pf where pf.plan_code=v_plan and pf.feature_key='ai';
  if v_plan <> 'standard' then raise exception 'ECHEC 5A plan_effectif impaye=%', v_plan; end if;
  if v_ai then raise exception 'ECHEC 5B ai impaye=true'; end if;
  insert into t values ('5_Gold_impaye', 'OK plan='||v_plan||' ai=false');

  -- ============ 6. Aucun abonnement (plan=gold) -> standard ============
  v_plan := public.plan_effectif(e_sa6);
  select pf.enabled into v_ai from public.plan_features pf where pf.plan_code=v_plan and pf.feature_key='ai';
  if v_plan <> 'standard' then raise exception 'ECHEC 6A plan_effectif sansabo=%', v_plan; end if;
  if v_ai then raise exception 'ECHEC 6B ai sansabo=true'; end if;
  insert into t values ('6_Sans_abonnement', 'OK plan='||v_plan||' ai=false');

  -- ============ 7. Plusieurs abonnements (active gold prime) -> gold ============
  v_plan := public.plan_effectif(e_mu);
  select pf.enabled into v_ai from public.plan_features pf where pf.plan_code=v_plan and pf.feature_key='ai';
  if v_plan <> 'gold' then raise exception 'ECHEC 7A plan_effectif multi=%', v_plan; end if;
  if not v_ai then raise exception 'ECHEC 7B ai multi=false'; end if;
  insert into t values ('7_Multiple', 'OK plan='||v_plan||' ai=true');

  -- ============ 8. Passage GOLD -> STANDARD (admin_change_plan) ============
  perform set_config('request.jwt.claim.sub', v_sa::text, true);
  perform public.admin_change_plan(e_ga,'standard');
  v_plan := public.plan_effectif(e_ga);
  select pf.enabled into v_ai from public.plan_features pf where pf.plan_code=v_plan and pf.feature_key='ai';
  if v_plan <> 'standard' then raise exception 'ECHEC 8A plan_effectif apres passage=%', v_plan; end if;
  if v_ai then raise exception 'ECHEC 8B ai apres passage=true'; end if;
  insert into t values ('8_Passage_standard', 'OK plan='||v_plan||' ai=false');

  insert into t values ('RESULTAT','0106 OK (retrogradation standard après expiration/suspension/résiliation/impayé)');
end $$;
select * from t order by k;
rollback;
