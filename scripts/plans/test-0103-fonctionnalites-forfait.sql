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
  v_mgr  uuid := '69567f3a-f8a4-40ed-9af3-166bb9439c69';  -- manager de c4d48b05
  v_est  uuid := 'c4d48b05-4bba-4529-a14b-7ada05e14313';  -- Test Établissement SILVER
  v_cnt  int; v_attendu int; v_wsh boolean; v_ai boolean; v_dash boolean;
begin
  -- (1) Simuler PSR : permissions MANAGER limitées aux modules de base.
  insert into public.permissions (establishment_id, role, module, can_view, can_create, can_edit, can_delete)
  values (v_est,'manager','dashboard',true,true,true,true),
         (v_est,'manager','clients',true,true,true,true);

  -- (2) Forfait GOLD (comme si le Super Admin venait de passer PSR en GOLD).
  update public.establishments set plan='gold' where id=v_est;
  update public.subscriptions set plan_code='gold', status='active'
   where establishment_id=v_est and status in ('active','trial');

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
  insert into t values ('2_has_feature_gold', 'OK workshop=true ET ai=true (permissions de base ignorées)');

  -- (4) Repli STANDARD : le premium doit être REFUSÉ (accès non autorisé bloqué).
  update public.establishments set plan='standard' where id=v_est;
  update public.subscriptions set plan_code='standard', status='active'
   where establishment_id=v_est and status in ('active','trial');
  v_wsh := public.has_feature('workshop');
  v_ai  := public.has_feature('ai');
  v_dash:= public.has_feature('dashboard');
  if v_wsh or v_ai then raise exception 'ECHEC 4 premium accepté en STANDARD'; end if;
  if not v_dash then raise exception 'ECHEC 5 dashboard refusé en STANDARD (devrait être inclus)'; end if;
  insert into t values ('3_standard_refuse_premium', 'OK workshop=false, ai=false, dashboard=true en STANDARD');

  -- (5) Cycle SILVER : workshop=true (silver), ai=false (gold uniquement).
  update public.establishments set plan='silver' where id=v_est;
  update public.subscriptions set plan_code='silver', status='active'
   where establishment_id=v_est and status in ('active','trial');
  v_wsh := public.has_feature('workshop');
  v_ai  := public.has_feature('ai');
  if not v_wsh then raise exception 'ECHEC 6 workshop refusé en SILVER'; end if;
  if v_ai then raise exception 'ECHEC 7 ai accepté en SILVER (réservé GOLD)'; end if;
  insert into t values ('4_cycle_silver', 'OK SILVER : workshop=true, ai=false');

  -- (6) my_plan() cohérent avec le forfait affiché (source de vérité 0102).
  if public.my_plan() <> 'silver' then raise exception 'ECHEC 8 my_plan()=% (attendu silver)', public.my_plan(); end if;
  insert into t values ('5_my_plan_coherent', 'OK my_plan()=silver aligné sur establishments.plan');

  reset role;
  insert into t values ('RESULTAT','0103 OK');
end $$;
select * from t order by k;
rollback;
