-- TEST 0103 — Fonctionnalités pilotées par le forfait effectif (cas PSR).
-- STAGING, transaction + ROLLBACK (aucune donnée conservée).
--
-- Scénario PSR : un établissement dont les permissions MANAGER ne couvrent que
-- des modules de base. Avant 0103, my_features()/has_feature() intersectaient
-- le forfait avec `permissions` → les fonctions du forfait (ex. GOLD) restaient
-- bloquées. Après 0103, les fonctionnalités = matrice `plan_features` du forfait
-- effectif (plan_effectif), SANS intersection permissions.
--
-- On simule PSR sur l'établissement de test STAGING « Test Établissement SILVER »
-- (c4d48b05) + son manager (69567f3a), le tout en transaction ROLLBACK.
begin;
create temp table t(k text, v text);
grant insert, select on t to authenticated;
do $$
declare
  v_mgr  uuid := 'eeee4444-0000-0000-0000-000000000001'; -- manager de l'etab test
  v_est  uuid := 'eeee4444-0000-0000-0000-000000000002'; -- etablissement test GOLD
  v_sa   uuid := '00000000-0000-0000-0000-000000000010'; -- saas_admin existant STAGING
  v_cnt  int; v_attendu int; v_wsh boolean; v_ai boolean; v_dash boolean;
begin
  -- (1) Creation d'un etablissement GOLD avec un manager rattache (INSERT,
  --     pas de UPDATE : le trigger 0109 ne se declenche pas).
  insert into public.establishments (id,name,slug,plan,is_active,created_at)
  values (v_est,'T103 Etab GOLD','t103-gold','gold',true,now());
  insert into public.subscriptions (establishment_id,plan_code,status,started_at,current_period_end)
  values (v_est,'gold','active',now(),now()+interval '1 year');

  insert into auth.users (id, is_sso_user, is_anonymous)
  values (v_mgr,false,false) on conflict (id) do nothing;
  insert into public.profiles (id,role,is_active,establishment_id,full_name,created_at)
  values (v_mgr,'manager',true,v_est,'Mgr Test GOLD',now());

  -- (2) Simuler PSR : permissions MANAGER limitées aux modules de base.
  insert into public.permissions (establishment_id, role, module, can_view, can_create, can_edit, can_delete)
  values (v_est,'manager','dashboard',true,true,true,true),
         (v_est,'manager','clients',true,true,true,true);

  perform set_config('request.jwt.claim.sub', v_mgr::text, true);

  select count(*) into v_attendu from public.plan_features where plan_code='gold' and enabled;
  select count(*) into v_cnt from public.my_features() where enabled;
  if v_cnt <> v_attendu then
    raise exception 'ECHEC 1 my_features(gold)=% alors que plan_features(gold)=%', v_cnt, v_attendu;
  end if;
  insert into t values ('1_my_features_gold_propage',
    'OK '||v_cnt||' fonctions GOLD activées malgré 2 permissions de base (intersection supprimée)');

  -- (3) has_feature suit le forfait : workshop (silver+) et ai (gold) = vrai.
  v_wsh := public.has_feature('workshop');
  v_ai  := public.has_feature('ai');
  if not v_wsh then raise exception 'ECHEC 2 workshop refusé en GOLD'; end if;
  if not v_ai  then raise exception 'ECHEC 3 ai refusé en GOLD'; end if;
  insert into t values ('2_has_feature_gold', 'OK workshop=true ET ai=true (permissions de base ignorees)');

  -- (5) Cycle SILVER : le Super Admin repasse l'etablissement en SILVER via
  --     admin_change_plan (seul moyen autorise par le trigger 0109).
  perform set_config('request.jwt.claim.sub', v_sa::text, true);
  perform public.admin_change_plan(v_est, 'silver');
  perform set_config('request.jwt.claim.sub', v_mgr::text, true);
  v_wsh := public.has_feature('workshop');
  v_ai  := public.has_feature('ai');
  if not v_wsh then raise exception 'ECHEC 6 workshop refusé en SILVER'; end if;
  if v_ai then raise exception 'ECHEC 7 ai accepté en SILVER (réservé GOLD)'; end if;
  insert into t values ('4_cycle_silver', 'OK SILVER : workshop=true, ai=false');

  -- (6) my_plan() cohérent avec le forfait affiché (source de vérité 0102).
  if public.my_plan() <> 'silver' then raise exception 'ECHEC 8 my_plan()=% (attendu silver)', public.my_plan(); end if;
  insert into t values ('5_my_plan_coherent', 'OK my_plan()=silver aligné sur establishments.plan');

  insert into t values ('RESULTAT','0103 OK');
end $$;
select * from t order by k;
rollback;
