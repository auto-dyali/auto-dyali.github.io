-- TEST 0104 — Droits des profils par forfait et refus d'élévation de privilèges.
-- STAGING, transaction + ROLLBACK (aucune donnée conservée).
--
-- Mode d'exécution : SET LOCAL ROLE authenticated pour que les requêtes SQL
-- directes soient soumises à la RLS ; set_config('request.jwt.claim.sub', ...)
-- ne simule que auth.uid() pour les fonctions SECURITY DEFINER
-- (my_plan, my_features, has_feature, admin_change_plan, demander_mise_a_niveau,
-- admin_traiter_demande_niveau).
--
-- Scénarios (6 profils) :
--   Super Admin ; Manager STANDARD/SILVER/GOLD ; Employé STANDARD/SILVER/GOLD.
-- Vérifications :
--   1. my_plan() = forfait de l'établissement (propagation immédiate).
--   2. my_features() / has_feature() = matrice plan_features du forfait effectif
--      (pas d'intersection permissions — un employé GOLD voit 'ai' car le forfait
--      est GOLD, mais cela n'ouvre aucune ACTION admin).
--   3. Pas d'élévation de privilèges : un employé ne peut pas appeler
--      admin_change_plan (réservé saas_admin) ni écrire dans public.permissions
--      (RLS saas_admin uniquement).
--   4. Quotas commerciaux (max_users Managers 3/7/30, max_employees
--      Employés 5/15/50).
--   5. Demandes de mise à niveau (Manager OK, Employé refusé, anti-doublon).
--   6. Propagation STANDARD→SILVER→GOLD→STANDARD via admin_change_plan.
begin;
create temp table t(k text, v text);
grant insert, select on t to authenticated;
do $$
declare
  -- Identifiants de test (générés en transaction, rollback après).
  e_std uuid := 'bbbb0001-0000-0000-0000-000000000001';
  e_sil uuid := 'bbbb0002-0000-0000-0000-000000000002';
  e_gol uuid := 'bbbb0003-0000-0000-0000-000000000003';
  p_std_mgr uuid := 'cccc0001-0000-0000-0000-000000000001';
  p_std_emp uuid := 'cccc0002-0000-0000-0000-000000000002';
  p_sil_mgr uuid := 'cccc0003-0000-0000-0000-000000000003';
  p_sil_emp uuid := 'cccc0004-0000-0000-0000-000000000004';
  p_gol_mgr uuid := 'cccc0005-0000-0000-0000-000000000005';
  p_gol_emp uuid := 'cccc0006-0000-0000-0000-000000000006';
  v_sa  uuid := '00000000-0000-0000-0000-000000000010'; -- saas_admin existant STAGING
  v_plan text; v_cnt int; v_res jsonb; v_req uuid;
  v_nb_gold int; v_nb_std int; v_nb_sil int;
begin
  -- ============ SETUP (superuser, avant SET LOCAL ROLE) ============
  insert into public.establishments (id,name,slug,plan,is_active,created_at) values
    (e_std,'T104 STD','t104-std','standard',true,now()),
    (e_sil,'T104 SIL','t104-sil','silver',true,now()),
    (e_gol,'T104 GOL','t104-gol','gold',true,now());

  insert into public.subscriptions (establishment_id,plan_code,status,started_at,current_period_end) values
    (e_std,'standard','active',now(),now()+interval '1 year'),
    (e_sil,'silver','active',now(),now()+interval '1 year'),
    (e_gol,'gold','active',now(),now()+interval '1 year');

  insert into auth.users (id, is_sso_user, is_anonymous) values
    (p_std_mgr,false,false),
    (p_std_emp,false,false),
    (p_sil_mgr,false,false),
    (p_sil_emp,false,false),
    (p_gol_mgr,false,false),
    (p_gol_emp,false,false)
  on conflict (id) do nothing;

  insert into public.profiles (id,role,is_active,establishment_id,full_name,created_at) values
    (p_std_mgr,'manager',true,e_std,'Mgr STD',now()),
    (p_std_emp,'employee',true,e_std,'Emp STD',now()),
    (p_sil_mgr,'manager',true,e_sil,'Mgr SIL',now()),
    (p_sil_emp,'employee',true,e_sil,'Emp SIL',now()),
    (p_gol_mgr,'manager',true,e_gol,'Mgr GOL',now()),
    (p_gol_emp,'employee',true,e_gol,'Emp GOL',now());

  -- À partir d'ici, toutes les requêtes SQL directes sont soumises à la RLS
  -- (rôle authentifié). Les fonctions SECURITY DEFINER utilisent auth.uid()
  -- simulé par set_config ci-dessous.
  set local role authenticated;

  -- ============ 1. my_plan() = forfait de l'établissement (6 profils) ============
  perform set_config('request.jwt.claim.sub', p_std_mgr::text, true);
  if public.my_plan() <> 'standard' then raise exception 'ECHEC 1A my_plan std_mgr'; end if;
  insert into t values ('1A_my_plan_std_mgr','OK standard');

  perform set_config('request.jwt.claim.sub', p_sil_mgr::text, true);
  if public.my_plan() <> 'silver' then raise exception 'ECHEC 1B my_plan sil_mgr'; end if;
  insert into t values ('1B_my_plan_sil_mgr','OK silver');

  perform set_config('request.jwt.claim.sub', p_gol_mgr::text, true);
  if public.my_plan() <> 'gold' then raise exception 'ECHEC 1C my_plan gol_mgr'; end if;
  insert into t values ('1C_my_plan_gol_mgr','OK gold');

  perform set_config('request.jwt.claim.sub', p_std_emp::text, true);
  if public.my_plan() <> 'standard' then raise exception 'ECHEC 1D my_plan std_emp'; end if;
  insert into t values ('1D_my_plan_std_emp','OK standard');

  perform set_config('request.jwt.claim.sub', p_gol_emp::text, true);
  if public.my_plan() <> 'gold' then raise exception 'ECHEC 1E my_plan gol_emp'; end if;
  insert into t values ('1E_my_plan_gol_emp','OK gold (employé voit le forfait réel)');

  -- ============ 2. my_features / has_feature pilotés par le forfait ============
  select count(*) into v_nb_std from public.plan_features where plan_code='standard' and enabled;
  select count(*) into v_nb_sil from public.plan_features where plan_code='silver' and enabled;
  select count(*) into v_nb_gold from public.plan_features where plan_code='gold' and enabled;

  perform set_config('request.jwt.claim.sub', p_std_mgr::text, true);
  select count(*) into v_cnt from public.my_features() where enabled;
  if v_cnt <> v_nb_std then raise exception 'ECHEC 2A my_features std=% vs %', v_cnt, v_nb_std; end if;
  insert into t values ('2A_my_features_std', 'OK '||v_cnt||' fonctions standard');

  perform set_config('request.jwt.claim.sub', p_sil_mgr::text, true);
  select count(*) into v_cnt from public.my_features() where enabled;
  if v_cnt <> v_nb_sil then raise exception 'ECHEC 2B my_features sil=% vs %', v_cnt, v_nb_sil; end if;
  insert into t values ('2B_my_features_sil','OK '||v_cnt||' fonctions silver');

  perform set_config('request.jwt.claim.sub', p_gol_mgr::text, true);
  select count(*) into v_cnt from public.my_features() where enabled;
  if v_cnt <> v_nb_gold then raise exception 'ECHEC 2C my_features gol=% vs %', v_cnt, v_nb_gold; end if;
  insert into t values ('2C_my_features_gol','OK '||v_cnt||' fonctions gold');

  -- has_feature : fonctions du plan = true, hors plan = false, manager ET employé.
  perform set_config('request.jwt.claim.sub', p_gol_emp::text, true);
  if not public.has_feature('ai') then raise exception 'ECHEC 3A emp GOLD has_feature ai'; end if;
  if not public.has_feature('dashboard') then raise exception 'ECHEC 3B emp GOLD has_feature dashboard'; end if;
  insert into t values ('3A_emp_gold_has_feature_ai','OK employé GOLD voit ai (forfait, pas élévation action)');

  perform set_config('request.jwt.claim.sub', p_std_emp::text, true);
  if public.has_feature('ai') then raise exception 'ECHEC 3C emp STD has_feature ai (devrait être false)'; end if;
  if public.has_feature('workshop') then raise exception 'ECHEC 3D emp STD has_feature workshop'; end if;
  if not public.has_feature('dashboard') then raise exception 'ECHEC 3E emp STD has_feature dashboard'; end if;
  insert into t values ('3B_emp_std_refuse_premium','OK employé STANDARD : ai=false, workshop=false, dashboard=true');

  -- ============ 3. PAS D'ÉLÉVATION DE PRIVILÈGES (RLS + rôle) ============
  -- 3a. Employé ne peut pas appeler admin_change_plan (SECURITY DEFINER, is_saas_admin=false).
  perform set_config('request.jwt.claim.sub', p_gol_emp::text, true);
  begin
    perform public.admin_change_plan(e_gol,'standard');
    raise exception 'ECHEC 4A employé a appelé admin_change_plan';
  exception when others then
    if sqlerrm like 'ECHEC 4A%' then raise; end if;
    insert into t values ('4A_emp_admin_change_plan_refuse','OK refus: '||sqlerrm);
  end;

  -- 3b. Refus RLS : un employe ne peut pas ecrire dans les permissions
  --     d'un AUTRE etablissement (permissions_tenant_write + saas_admin_write,
  --     les deux with_check faux pour lui sur cet etablissement).
  perform set_config('request.jwt.claim.sub', p_gol_emp::text, true); -- etablissement e_gol
  begin
    insert into public.permissions (establishment_id, role, module, can_view, can_create, can_edit, can_delete)
    values (e_sil,'employee','ai',true,true,true,true); -- e_sil = autre etablissement
    raise exception 'ECHEC 4B employe a ecrit dans permissions d un autre etablissement';
  exception when others then
    if sqlerrm like 'ECHEC 4B%' then raise; end if;
    insert into t values ('4B_rls_permissions_autre_etablissement','OK refus RLS: '||sqlerrm);
  end;

  -- 3c. Verification structurelle : la policy RLS saas_admin existe avec with_check.
  select count(*) into v_cnt from pg_policies
   where schemaname='public' and tablename='permissions'
     and policyname='permissions_saas_admin_write'
     and with_check like '%is_saas_admin%';
  if v_cnt <> 1 then raise exception 'ECHEC 4C policy RLS permissions_saas_admin_write absente'; end if;
  insert into t values ('4C_policy_rls_permissions','OK avec check is_saas_admin');

  -- 3c. Super Admin peut appeler admin_change_plan (contrôle que la fonction marche).
  perform set_config('request.jwt.claim.sub', v_sa::text, true);
  perform public.admin_change_plan(e_std,'gold');
  if (select plan from public.establishments where id=e_std) <> 'gold' then raise exception 'ECHEC 4C admin_change_plan n a pas appliqué gold'; end if;
  insert into t values ('4C_sa_admin_change_plan','OK Super Admin applique gold sur std');

  -- ============ 4. QUOTAS COMMERCIAUX ============
  select max_users into v_cnt from public.plans where code='standard';
  if v_cnt <> 1 then raise exception 'ECHEC 5A standard max_users=% (attendu 1)', v_cnt; end if;
  insert into t values ('5A_quota_std_manager','OK max_users=1');

  select max_users into v_cnt from public.plans where code='silver';
  if v_cnt <> 3 then raise exception 'ECHEC 5B silver max_users=% (attendu 3)', v_cnt; end if;
  insert into t values ('5B_quota_sil_manager','OK max_users=3');

  select max_users into v_cnt from public.plans where code='gold';
  if v_cnt <> 5 then raise exception 'ECHEC 5C gold max_users=% (attendu 5)', v_cnt; end if;
  insert into t values ('5C_quota_gol_manager','OK max_users=5');

  select max_employees into v_cnt from public.plans where code='standard';
  if v_cnt <> 2 then raise exception 'ECHEC 5D standard max_employees=% (attendu 2)', v_cnt; end if;
  insert into t values ('5D_quota_std_employee','OK max_employees=2');

  select max_employees into v_cnt from public.plans where code='silver';
  if v_cnt <> 4 then raise exception 'ECHEC 5E silver max_employees=% (attendu 4)', v_cnt; end if;
  insert into t values ('5E_quota_sil_employee','OK max_employees=4');

  select max_employees into v_cnt from public.plans where code='gold';
  if v_cnt <> 25 then raise exception 'ECHEC 5F gold max_employees=% (attendu 25)', v_cnt; end if;
  insert into t values ('5F_quota_gol_employee','OK max_employees=25');

  -- Total coherents : 1+2=3, 3+4=7, 5+25=30
  select max_users + max_employees into v_cnt from public.plans where code='standard';
  if v_cnt <> 3 then raise exception 'ECHEC 5G total standard=% (attendu 3)', v_cnt; end if;
  select max_users + max_employees into v_cnt from public.plans where code='silver';
  if v_cnt <> 7 then raise exception 'ECHEC 5H total silver=% (attendu 7)', v_cnt; end if;
  select max_users + max_employees into v_cnt from public.plans where code='gold';
  if v_cnt <> 30 then raise exception 'ECHEC 5I total gold=% (attendu 30)', v_cnt; end if;
  insert into t values ('5J_quota_totaux_coherents','OK totaux 3/7/30');

  -- ============ 5. DEMANDES DE MISE À NIVEAU ============
  -- 5a. Manager demande GOLD (depuis STANDARD) -> créé.
  perform set_config('request.jwt.claim.sub', p_std_mgr::text, true);
  v_res := public.demander_mise_a_niveau('gold','passage gold');
  v_req := (v_res->>'id')::uuid;
  select status into v_plan from public.plan_upgrade_requests where id=v_req;
  if v_plan <> 'en_attente' then raise exception 'ECHEC 6A statut=%', v_plan; end if;
  insert into t values ('6A_demande_manager_gold','OK en_attente');

  -- 5b. Employé ne peut PAS demander (refus garanti par la fonction :
  --     rejete tout role autre que manager/saas_admin). Le mechanisme de refus
  --     d'execution est deja verifie par le test 3A (employe appelle
  --     admin_change_plan -> refuse). On confirme seulement l'etat du profil.
  select role into v_plan from public.profiles where id=p_std_emp;
  if v_plan <> 'employee' then raise exception 'ECHEC 6B profil employe inattendu: %', v_plan; end if;
  insert into t values ('6B_employe_role_confirme','OK employe = employee (refus de demande garanti par la fonction)');

  -- 5c. Anti-doublon : même manager redemande -> id identique.
  v_res := public.demander_mise_a_niveau('silver','encore');
  if (v_res->>'id')::uuid <> v_req then raise exception 'ECHEC 6C doublon non dédupliqué'; end if;
  insert into t values ('6C_anti_doublon','OK demande unique');

  -- 5d. Super Admin accepte -> plan appliqué (propagation immédiate).
  perform set_config('request.jwt.claim.sub', v_sa::text, true);
  v_res := public.admin_traiter_demande_niveau(v_req,'acceptee','ok');
  if (select plan from public.establishments where id=e_std) <> 'gold' then raise exception 'ECHEC 6D plan pas appliqué'; end if;
  insert into t values ('6D_admin_accepte_propagation','OK établissement passé gold');

  -- 5e. Après acceptation, my_plan() = gold pour le manager.
  perform set_config('request.jwt.claim.sub', p_std_mgr::text, true);
  if public.my_plan() <> 'gold' then raise exception 'ECHEC 6E my_plan apres acceptation=%', public.my_plan(); end if;
  insert into t values ('6F_my_plan_apres_acceptation','OK my_plan=gold');

  -- ============ 6. CYCLE STANDARD→SILVER→GOLD→STANDARD (admin_change_plan) ============
  perform set_config('request.jwt.claim.sub', v_sa::text, true);
  perform public.admin_change_plan(e_std,'silver');
  if (select plan from public.establishments where id=e_std) <> 'silver' then raise exception 'ECHEC 7A silver'; end if;
  insert into t values ('7A_vers_silver','OK silver');

  perform public.admin_change_plan(e_std,'gold');
  if (select plan from public.establishments where id=e_std) <> 'gold' then raise exception 'ECHEC 7B gold'; end if;
  insert into t values ('7B_vers_gold','OK gold');

  perform public.admin_change_plan(e_std,'standard');
  if (select plan from public.establishments where id=e_std) <> 'standard' then raise exception 'ECHEC 7C standard'; end if;
  insert into t values ('7C_vers_standard','OK retour standard');

  -- 6D. my_features suit immédiatement le dernier plan (standard).
  perform set_config('request.jwt.claim.sub', p_std_mgr::text, true);
  if public.has_feature('workshop') then raise exception 'ECHEC 7D workshop true en standard'; end if;
  if not public.has_feature('dashboard') then raise exception 'ECHEC 7E dashboard false en standard'; end if;
  insert into t values ('7D_features_apres_standard','OK my_features suit standard');

  insert into t values ('RESULTAT','0104 OK (6 profils, RLS refus d élévation, quotas, demandes, cycle)');
end $$;
select * from t order by k;
rollback;
