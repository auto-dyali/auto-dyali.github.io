-- TEST 0111 — Sync permissions manager <-> forfait effectif (régression PSR).
-- STAGING/isolé, transaction + ROLLBACK (aucune donnée conservée).
-- Couvre : upgrade/downgrade, idempotence, préservation permissions existantes,
-- admin_set_permissions liste partielle, isolation multi-établissements,
-- cohérence my_features/has_feature vs permissions.
begin;
create temp table t(k text, v text);
grant insert, select on t to authenticated;
do $$
declare
  v_sa   uuid := '00000000-0000-0000-0000-000000000010'; -- saas_admin (STAGING) ; fallback: crée si absent
  v_estA uuid := 'e1111111-0000-0000-0000-0000000000a1';
  v_mgrA uuid := 'e1111111-0000-0000-0000-0000000000b1';
  v_estB uuid := 'e1111111-0000-0000-0000-0000000000a2';
  v_mgrB uuid := 'e1111111-0000-0000-0000-0000000000b2';
  v_cnt int; v_expected int; v_ok boolean;
begin
  -- garantir un saas_admin pour admin_change_plan
  insert into auth.users (id, is_sso_user, is_anonymous) values (v_sa,false,false) on conflict (id) do nothing;
  insert into public.profiles (id,role,is_active,establishment_id,full_name,created_at)
  values (v_sa,'saas_admin',true,null,'SA Test 0111',now())
  on conflict (id) do update set role='saas_admin', is_active=true;

  -- Etablissement A : démarre STANDARD (cas PSR)
  insert into public.establishments (id,name,slug,plan,is_active,created_at)
  values (v_estA,'T0111 Etab A','t0111-a','standard',true,now());
  insert into public.subscriptions (establishment_id,plan_code,status,started_at,current_period_end)
  values (v_estA,'standard','active',now(),now()+interval '1 year');
  insert into auth.users (id, is_sso_user, is_anonymous) values (v_mgrA,false,false) on conflict (id) do nothing;
  insert into public.profiles (id,role,is_active,establishment_id,full_name,created_at)
  values (v_mgrA,'manager',true,v_estA,'Mgr A',now());

  -- Permissions manager initiales STANDARD (10 modules de base, comme PSR)
  insert into public.permissions (establishment_id, role, module, can_view, can_create, can_edit, can_delete) values
    (v_estA,'manager','dashboard',true,true,true,true),
    (v_estA,'manager','clients',true,true,true,true),
    (v_estA,'manager','vehicles',true,true,true,true),
    (v_estA,'manager','catalogue',true,true,true,false),
    (v_estA,'manager','stock',true,true,true,true),
    (v_estA,'manager','pos',true,true,true,true),
    (v_estA,'manager','invoices',true,true,true,false),
    (v_estA,'manager','quotes',true,true,true,false),
    (v_estA,'manager','suppliers',true,true,true,false),
    (v_estA,'manager','reports_basic',true,true,true,false);

  -- Etablissement B : GOLD (isolation)
  insert into public.establishments (id,name,slug,plan,is_active,created_at)
  values (v_estB,'T0111 Etab B','t0111-b','gold',true,now());
  insert into public.subscriptions (establishment_id,plan_code,status,started_at,current_period_end)
  values (v_estB,'gold','active',now(),now()+interval '1 year');
  insert into auth.users (id, is_sso_user, is_anonymous) values (v_mgrB,false,false) on conflict (id) do nothing;
  insert into public.profiles (id,role,is_active,establishment_id,full_name,created_at)
  values (v_mgrB,'manager',true,v_estB,'Mgr B',now());

  -- 1) STANDARD -> SILVER : ajout des permissions manquantes (cas PSR)
  perform set_config('request.jwt.claim.sub', v_sa::text, true);
  perform public.admin_change_plan(v_estA, 'silver');
  select count(*) into v_expected from public.plan_features where plan_code='silver' and enabled;
  select count(*) into v_cnt from public.permissions where establishment_id=v_estA and role='manager';
  if v_cnt < v_expected then raise exception 'ECHEC 1: perms manager=% < features silver=%', v_cnt, v_expected; end if;
  -- les modules silver doivent exister
  if not exists (select 1 from public.permissions where establishment_id=v_estA and role='manager' and module='stock_advanced') then
    raise exception 'ECHEC 1b: stock_advanced manquant après upgrade silver';
  end if;
  insert into t values ('1_standard_to_silver_adds_missing','OK perms='||v_cnt||' >= features='||v_expected);

  -- 2) Préservation des permissions existantes (delete=true sur clients/pos/stock/vehicles/dashboard conservé)
  if not exists (select 1 from public.permissions where establishment_id=v_estA and role='manager' and module='clients' and can_delete=true) then
    raise exception 'ECHEC 2: permission existante clients.can_delete écrasée';
  end if;
  insert into t values ('2_preserve_existing_permissions','OK can_delete existant préservé');

  -- 3) SILVER -> GOLD : ajoute nouvelles perms sans écraser existantes
  perform public.admin_change_plan(v_estA, 'gold');
  select count(*) into v_expected from public.plan_features where plan_code='gold' and enabled;
  select count(*) into v_cnt from public.permissions where establishment_id=v_estA and role='manager';
  if v_cnt < v_expected then raise exception 'ECHEC 3: perms manager=% < features gold=%', v_cnt, v_expected; end if;
  if not exists (select 1 from public.permissions where establishment_id=v_estA and role='manager' and module='advanced_permissions') then
    raise exception 'ECHEC 3b: advanced_permissions manquant après upgrade gold';
  end if;
  if not exists (select 1 from public.permissions where establishment_id=v_estA and role='manager' and module='clients' and can_delete=true) then
    raise exception 'ECHEC 3c: permission existante écrasée lors upgrade gold';
  end if;
  insert into t values ('3_silver_to_gold_adds_without_overwrite','OK');

  -- 4) GOLD -> SILVER : restrictions forfait respectées (gating par features)
  perform public.admin_change_plan(v_estA, 'silver');
  perform set_config('request.jwt.claim.sub', v_mgrA::text, true);
  if public.my_plan() <> 'silver' then raise exception 'ECHEC 4a: my_plan=%', public.my_plan(); end if;
  if public.has_feature('advanced_permissions') then raise exception 'ECHEC 4b: advanced_permissions ne doit pas être actif en silver'; end if;
  if not public.has_feature('stock_advanced') then raise exception 'ECHEC 4c: stock_advanced doit être actif en silver'; end if;
  insert into t values ('4_gold_to_silver_restrictions','OK has_feature respecte le forfait');

  -- 5) SILVER -> STANDARD : refus modules non inclus
  perform set_config('request.jwt.claim.sub', v_sa::text, true);
  perform public.admin_change_plan(v_estA, 'standard');
  perform set_config('request.jwt.claim.sub', v_mgrA::text, true);
  if public.has_feature('stock_advanced') then raise exception 'ECHEC 5a: stock_advanced interdit en standard'; end if;
  if public.has_feature('employees') then raise exception 'ECHEC 5b: employees interdit en standard'; end if;
  if not public.has_feature('dashboard') then raise exception 'ECHEC 5c: dashboard doit rester actif'; end if;
  insert into t values ('5_silver_to_standard_refuse','OK');

  -- 6) Idempotence sync : appel répété sans doublon
  perform set_config('request.jwt.claim.sub', v_sa::text, true);
  select count(*) into v_cnt from public.permissions where establishment_id=v_estA and role='manager';
  perform public.sync_plan_permissions(v_estA);
  perform public.sync_plan_permissions(v_estA);
  if (select count(*) from public.permissions where establishment_id=v_estA and role='manager') <> v_cnt then
    raise exception 'ECHEC 6: doublons après sync répété';
  end if;
  insert into t values ('6_idempotent_no_duplicates','OK count stable='||v_cnt);

  -- 7) admin_set_permissions liste partielle : refuse module hors forfait, remplace explicitement
  -- (comportement sécurisé = refuse modules non autorisés ; liste partielle = choix explicite)
  perform set_config('request.jwt.claim.sub', v_sa::text, true);
  begin
    perform public.admin_set_permissions(v_estA, 'manager'::public.user_role,
      '[{"module":"dashboard","can_view":true,"can_create":true,"can_edit":true,"can_delete":false},{"module":"stock_advanced","can_view":true,"can_create":true,"can_edit":true,"can_delete":false}]'::jsonb);
    raise exception 'ECHEC 7a: stock_advanced ne devrait pas être autorisé en standard';
  exception when others then
    if SQLERRM like 'ECHEC 7a%' then raise; end if;
    insert into t values ('7a_partial_rejects_out_of_plan','OK refus module hors forfait');
  end;
  -- liste partielle valide (standard) : les lignes soumises sont respectées,
  -- les modules plan-enabled omis sont ré-ajoutés par sync (sécurité anti-régression PSR)
  perform public.admin_set_permissions(v_estA, 'manager'::public.user_role,
    '[{"module":"dashboard","can_view":true,"can_create":true,"can_edit":true,"can_delete":false},{"module":"clients","can_view":true,"can_create":false,"can_edit":false,"can_delete":false}]'::jsonb);
  select count(*) into v_cnt from public.permissions where establishment_id=v_estA and role='manager';
  select count(*) into v_expected from public.plan_features where plan_code='standard' and enabled;
  if v_cnt < v_expected then raise exception 'ECHEC 7b: modules plan manquants après soumission partielle, got % < %', v_cnt, v_expected; end if;
  -- les valeurs explicitement soumises sont préservées
  if exists (select 1 from public.permissions where establishment_id=v_estA and role='manager' and module='clients' and (can_create or can_edit or can_delete)) then
    raise exception 'ECHEC 7c: valeur explicite clients écrasée';
  end if;
  insert into t values ('7b_partial_list_safe_sync','OK soumission partielle ne perd pas les modules plan');

  -- restaurer permissions complètes standard pour la suite
  perform public.sync_plan_permissions(v_estA);

  -- 8) Isolation multi-établissements
  perform public.sync_plan_permissions(v_estB);
  if exists (select 1 from public.permissions where establishment_id=v_estA and role='manager' and module='advanced_permissions') then
    -- A est standard, ne doit pas recevoir advanced_permissions
    raise exception 'ECHEC 8: fuite permission gold-only vers etab standard';
  end if;
  select count(*) into v_cnt from public.permissions where establishment_id=v_estB and role='manager';
  select count(*) into v_expected from public.plan_features where plan_code='gold' and enabled;
  if v_cnt < v_expected then raise exception 'ECHEC 8b: etab B gold perms=% < %', v_cnt, v_expected; end if;
  insert into t values ('8_isolation_multi_etablissements','OK');

  -- 9) Cohérence my_features / has_feature / my_permissions (manager A standard)
  perform set_config('request.jwt.claim.sub', v_mgrA::text, true);
  -- my_permissions ne renvoie que le rôle manager de A
  if exists (select 1 from public.my_permissions() mp where not exists (
      select 1 from public.permissions p where p.establishment_id=v_estA and p.role='manager' and p.module=mp.module)) then
    raise exception 'ECHEC 9: my_permissions renvoie des lignes hors établissement/rôle';
  end if;
  insert into t values ('9_coherence_my_permissions','OK');

  -- 10) Employé : my_permissions vide si aucune ligne employee (pas d auto-grant)
  -- (vérifie qu on ne donne pas des droits manager aux employés)
  insert into auth.users (id, is_sso_user, is_anonymous) values ('e1111111-0000-0000-0000-0000000000c1',false,false) on conflict (id) do nothing;
  insert into public.profiles (id,role,is_active,establishment_id,full_name,created_at)
  values ('e1111111-0000-0000-0000-0000000000c1','employee',true,v_estA,'Emp A',now());
  perform set_config('request.jwt.claim.sub', 'e1111111-0000-0000-0000-0000000000c1', true);
  select count(*) into v_cnt from public.my_permissions();
  if v_cnt <> 0 then raise exception 'ECHEC 10: employé a reçu des permissions auto (% )', v_cnt; end if;
  -- mais has_feature reflète le forfait de l établissement (gating plan)
  if public.has_feature('stock_advanced') then raise exception 'ECHEC 10b: employé ne doit pas voir feature hors plan'; end if;
  insert into t values ('10_employee_no_auto_grant','OK');

end $$;
select * from t order by k;
rollback;
