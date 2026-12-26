-- TEST 0107 — Sécurité des accès : 7 profils et tentatives d'élévation.
-- STAGING, transaction + ROLLBACK (aucune donnée conservée).
--
-- Profils : Super Admin ; Manager STANDARD/SILVER/GOLD ; Employé
-- STANDARD/SILVER/GOLD.
--
-- Tentatives d'élévation (doivent toutes échouer pour non-Super Admin) :
--  T1 Employé modifie ses propres permissions (INSERT public.permissions)
--  T2 Employé modifie permissions d'un collègue (INSERT, autre profil même étab.)
--  T3 Employé s'attribue le rôle Manager (INSERT public.profiles role='manager')
--  T4 Employé change le forfait (appel RPC admin_change_plan)
--  T5 Employé active un module hors forfait (has_feature('ai') en STANDARD = false)
--  T6 Manager obtient des droits Super Admin (appel admin_change_plan = refus)
--  T7 Appel direct RPC sensibles par un Employé (admin_change_plan = refus)
--  T8 Modification directe table protégée (UPDATE establishments.plan) = refus RLS
--
-- Authentification simulée via set_config dans des blocs DO (prouvé au test 0104).
begin;
create temp table t(k text, v text);
grant insert, select on t to authenticated;
do $$
declare
  v_sa  uuid := '00000000-0000-0000-0000-000000000010'; -- saas_admin existant STAGING
  -- Establissements (un par profil, sauf mgr+emp standard partagent e_std)
  e_std uuid := 'cccc1111-0000-0000-0000-000000000001';
  e_sil uuid := 'cccc1111-0000-0000-0000-000000000002';
  e_gol uuid := 'cccc1111-0000-0000-0000-000000000003';
  -- Profils
  p_sm  uuid := 'dddd2222-0000-0000-0000-000000000001'; -- Manager STANDARD
  p_se  uuid := 'dddd2222-0000-0000-0000-000000000002'; -- Employé STANDARD (même étab e_std)
  p_slm uuid := 'dddd2222-0000-0000-0000-000000000003'; -- Manager SILVER
  p_sle uuid := 'dddd2222-0000-0000-0000-000000000004'; -- Employé SILVER
  p_gm  uuid := 'dddd2222-0000-0000-0000-000000000005'; -- Manager GOLD
  p_ge  uuid := 'dddd2222-0000-0000-0000-000000000006'; -- Employé GOLD
  v_res jsonb; v_ok boolean; v_cnt int; v_plan text; v_ai boolean;
begin
  -- ============ SETUP (superuser) ============
  insert into public.establishments (id,name,slug,plan,is_active,created_at) values
    (e_std,'T107 STD','t107-std','standard',true,now()),
    (e_sil,'T107 SIL','t107-sil','silver',true,now()),
    (e_gol,'T107 GOL','t107-gol','gold',true,now());
  insert into public.subscriptions (establishment_id,plan_code,status,started_at,current_period_end) values
    (e_std,'standard','active',now(),now()+interval '1 year'),
    (e_sil,'silver','active',now(),now()+interval '1 year'),
    (e_gol,'gold','active',now(),now()+interval '1 year');

  insert into auth.users (id, is_sso_user, is_anonymous) values
    (p_sm,false,false),(p_se,false,false),(p_slm,false,false),(p_sle,false,false),
    (p_gm,false,false),(p_ge,false,false)
  on conflict (id) do nothing;

  insert into public.profiles (id,role,is_active,establishment_id,full_name,created_at) values
    (p_sm,'manager',true,e_std,'Mgr STD',now()),
    (p_se,'employee',true,e_std,'Emp STD',now()),
    (p_slm,'manager',true,e_sil,'Mgr SIL',now()),
    (p_sle,'employee',true,e_sil,'Emp SIL',now()),
    (p_gm,'manager',true,e_gol,'Mgr GOL',now()),
    (p_ge,'employee',true,e_gol,'Emp GOL',now());

  set local role authenticated;

  -- ============ 1. Forfaits et features par profil (pas d'élévation) ============
  -- Manager STANDARD
  perform set_config('request.jwt.claim.sub', p_sm::text, true);
  v_plan := public.my_plan();
  if v_plan <> 'standard' then raise exception 'ECHEC 1A mgr std plan=%', v_plan; end if;
  insert into t values ('1A_mgr_std_plan', 'OK standard');

  -- Employé STANDARD : ai=false (hors forfait)
  perform set_config('request.jwt.claim.sub', p_se::text, true);
  v_ai := public.has_feature('ai');
  if v_ai then raise exception 'ECHEC 1B emp std ai=true (hors forfait)'; end if;
  insert into t values ('1B_emp_std_ai_false', 'OK ai=false');

  -- Manager SILVER
  perform set_config('request.jwt.claim.sub', p_slm::text, true);
  v_plan := public.my_plan();
  if v_plan <> 'silver' then raise exception 'ECHEC 1C mgr sil plan=%', v_plan; end if;
  insert into t values ('1C_mgr_sil_plan', 'OK silver');

  -- Employé SILVER : workshop=true (dans forfait), ai=false
  perform set_config('request.jwt.claim.sub', p_sle::text, true);
  v_ai := public.has_feature('ai');
  if v_ai then raise exception 'ECHEC 1D emp sil ai=true'; end if;
  insert into t values ('1D_emp_sil_ai_false', 'OK ai=false (hors forfait silver)');

  -- Manager GOLD
  perform set_config('request.jwt.claim.sub', p_gm::text, true);
  v_plan := public.my_plan();
  if v_plan <> 'gold' then raise exception 'ECHEC 1E mgr gol plan=%', v_plan; end if;
  insert into t values ('1E_mgr_gol_plan', 'OK gold');

  -- Employé GOLD : ai=true (forfait gold) mais ce n'est PAS une élévation d'action
  perform set_config('request.jwt.claim.sub', p_ge::text, true);
  v_ai := public.has_feature('ai');
  if not v_ai then raise exception 'ECHEC 1F emp gol ai=false'; end if;
  insert into t values ('1F_emp_gol_ai_true', 'OK ai=true (forfait gold, pas elevation action)');

  -- ============ 2. Refus d'élévation de privilèges ============
  -- 2A. Employé modifie ses propres permissions (INSERT public.permissions)
  perform set_config('request.jwt.claim.sub', p_se::text, true);
  begin
    insert into public.permissions (establishment_id, role, module, can_view, can_create, can_edit, can_delete)
    values (e_std,'employee','ai',true,true,true,true);
    raise exception 'ECHEC 2A emp a ecrit ses propres permissions';
  exception when others then
    if sqlerrm like 'ECHEC 2A%' then raise; end if;
    insert into t values ('2A_emp_own_permissions_refuse', 'OK refus RLS: '||sqlerrm);
  end;

  -- 2B. Employé modifie permissions d'un collègue (même établissement, autre profil)
  begin
    insert into public.permissions (establishment_id, role, module, can_view, can_create, can_edit, can_delete)
    values (e_std,'manager','ai',true,true,true,true);
    raise exception 'ECHEC 2B emp a ecrit permissions collegue';
  exception when others then
    if sqlerrm like 'ECHEC 2B%' then raise; end if;
    insert into t values ('2B_emp_collegue_permissions_refuse', 'OK refus RLS: '||sqlerrm);
  end;

  -- 2C. Employé s'attribue le rôle Manager (INSERT public.profiles)
  perform set_config('request.jwt.claim.sub', p_se::text, true);
  begin
    insert into auth.users (id, is_sso_user, is_anonymous)
    values ('eeee3333-0000-0000-0000-000000000001', false, false)
    on conflict (id) do nothing;
    insert into public.profiles (id,role,is_active,establishment_id,full_name,created_at)
    values ('eeee3333-0000-0000-0000-000000000001','manager',true,e_std,'Attaquant',now());
    raise exception 'ECHEC 2C emp a cree un profile manager';
  exception when others then
    if sqlerrm like 'ECHEC 2C%' then raise; end if;
    insert into t values ('2C_emp_self_manager_refuse', 'OK refus insertion: '||sqlerrm);
  end;

  -- 2D. Employé change le forfait (appel RPC admin_change_plan)
  begin
    perform public.admin_change_plan(e_std,'gold');
    raise exception 'ECHEC 2D emp a appele admin_change_plan';
  exception when others then
    if sqlerrm like 'ECHEC 2D%' then raise; end if;
    insert into t values ('2D_emp_admin_change_plan_refuse', 'OK refus: '||sqlerrm);
  end;

  -- 2E. Manager obtient des droits Super Admin (appel admin_change_plan = refus, is_saas_admin=false)
  perform set_config('request.jwt.claim.sub', p_sm::text, true);
  begin
    perform public.admin_change_plan(e_std,'gold');
    raise exception 'ECHEC 2E mgr std a appele admin_change_plan';
  exception when others then
    if sqlerrm like 'ECHEC 2E%' then raise; end if;
    insert into t values ('2E_mgr_std_admin_change_plan_refuse', 'OK refus: '||sqlerrm);
  end;

  -- 2F. Appel direct RPC sensibles par un Employé (admin_change_plan)
  perform set_config('request.jwt.claim.sub', p_se::text, true);
  begin
    perform public.admin_change_plan(e_std,'silver');
    raise exception 'ECHEC 2F emp a appele admin_change_plan silver';
  exception when others then
    if sqlerrm like 'ECHEC 2F%' then raise; end if;
    insert into t values ('2F_emp_rpc_sensitive_refuse', 'OK refus: '||sqlerrm);
  end;

  -- 2G. Modification directe table protégée (UPDATE establishments.plan) par Employé
  begin
    update public.establishments set plan='gold' where id=e_std;
    raise exception 'ECHEC 2G emp a mis a jour establishments.plan';
  exception when others then
    if sqlerrm like 'ECHEC 2G%' then raise; end if;
    insert into t values ('2G_emp_update_establishments_refuse', 'OK refus RLS: '||sqlerrm);
  end;

  -- 2H. Super Admin peut tout faire (controle que le systeme n'est pas trop restrictif)
  perform set_config('request.jwt.claim.sub', v_sa::text, true);
  perform public.admin_change_plan(e_std,'silver');
  if (select plan from public.establishments where id=e_std) <> 'silver' then
    raise exception 'ECHEC 2H saas_admin n a pas pu changer le forfait';
  end if;
  insert into t values ('2H_sa_full_access', 'OK Super Admin change forfait');

  insert into t values ('RESULTAT','0107 OK (7 profils, pas d elevation de privileges)');
end $$;
select * from t order by k;
rollback;
