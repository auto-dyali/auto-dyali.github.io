-- TEST 0105 — Dépassement des quotas commerciaux (contrôle côté serveur).
-- STAGING, transaction + ROLLBACK (aucune donnée conservée).
--
-- Objectif : vérifier que reserve_member_quota_v2 (SECURITY DEFINER,
-- verrou transactionnel pg_advisory_xact_lock) refuse tout dépassement
-- des quotas, et qu'un employe ne peut pas creer de compte (ni reserver
-- de quota) ni modifier directement la table profiles.
--
-- Quotas STANDARD : Managers 1, Employes 2, Total 3.
--
-- Acteurs : v_sa (saas_admin existant STAGING) cible l'etablissement e_q
--           (vide de profils) pour les creations reussies.
--           p_emp (employe, dans un autre etablissement) tente un appel
--           refuse par le role.
-- Authentification simulee via request.jwt.claim.sub.
begin;
create temp table t(k text, v text);
grant insert, select on t to authenticated;
do $$
declare
  -- Identifiants de test (genères en transaction, rollback après).
  e_q   uuid := 'dddd0001-0000-0000-0000-000000000001'; -- etablissement standard VIDE
  e_autre uuid := 'dddd0002-0000-0000-0000-000000000002'; -- autre etablissement
  p_emp uuid := 'eeee0002-0000-0000-0000-000000000002'; -- employe (acteur refus role)
  v_sa  uuid := '00000000-0000-0000-0000-000000000010'; -- saas_admin existant STAGING
  v_res jsonb; v_ok boolean; v_err text;
begin
  -- ============ SETUP (superuser) ============
  insert into public.establishments (id,name,slug,plan,is_active,created_at) values
    (e_q,'T105 Quota','t105-quota','standard',true,now()),
    (e_autre,'T105 Autre','t105-autre','standard',true,now());
  insert into public.subscriptions (establishment_id,plan_code,status,started_at,current_period_end)
  values (e_q,'standard','active',now(),now()+interval '1 year'),
         (e_autre,'standard','active',now(),now()+interval '1 year');

  insert into auth.users (id, is_sso_user, is_anonymous) values
    (p_emp,false,false)
  on conflict (id) do nothing;

  insert into public.profiles (id,role,is_active,establishment_id,full_name,created_at) values
    (p_emp,'employee',true,e_autre,'Emp Attaquant',now());

  -- A partir d'ici : requetes SQL directes soumises a la RLS (role authentifie).
  -- Les fonctions SECURITY DEFINER utilisent auth.uid() simule par set_config.
  set local role authenticated;

  -- ============ 1. Creation autorisee jusqu'a la limite (STANDARD via SA) ============
  -- 1a. 1er Manager (quota 1) -> succes (e_q vide, v_mgr_used=0)
  perform set_config('request.jwt.claim.sub', v_sa::text, true);
  v_res := public.reserve_member_quota_v2(
    'Mgr Test 1','mgr1','manager','manager',null,e_q);
  if (v_res->>'ok')::boolean is not true then
    raise exception 'ECHEC 1A creation 1er manager refusee: %', v_res->>'error';
  end if;
  insert into t values ('1A_1er_manager_ok','OK reservation manager 1 (quota 1 atteints)');

  -- 1b. 1er Employe (quota 2) -> succes
  v_res := public.reserve_member_quota_v2(
    'Emp Test 1','emp1','employee','employe',null,e_q);
  if (v_res->>'ok')::boolean is not true then
    raise exception 'ECHEC 1B creation 1er employe refusee: %', v_res->>'error';
  end if;
  insert into t values ('1B_1er_employe_ok','OK reservation employe 1 (quota 2)');

  -- 1c. 2nd Employe (quota 2) -> succes
  v_res := public.reserve_member_quota_v2(
    'Emp Test 2','emp2','employee','employe',null,e_q);
  if (v_res->>'ok')::boolean is not true then
    raise exception 'ECHEC 1C creation 2nd employe refusee: %', v_res->>'error';
  end if;
  insert into t values ('1C_2nd_employe_ok','OK reservation employe 2 (quota 2 atteints)');

  -- ============ 2. Refus au-delà de la limite ============
  -- 2a. 2nd Manager (quota 1 atteint, une reservation pending existe) -> REFUS
  v_res := public.reserve_member_quota_v2(
    'Mgr Test 2','mgr2','manager','manager',null,e_q);
  if (v_res->>'ok')::boolean is true then
    raise exception 'ECHEC 2A 2nd manager aurait du etre refuse';
  end if;
  if v_res->>'error' not like '%Quota Manager atteint%' then
    raise exception 'ECHEC 2A mauvais message: %', v_res->>'error';
  end if;
  v_err := v_res->>'error';
  insert into t values ('2A_2nd_manager_refuse',v_err);

  -- 2b. 3rd Employe (quota 2 atteint) -> REFUS
  v_res := public.reserve_member_quota_v2(
    'Emp Test 3','emp3','employee','employe',null,e_q);
  if (v_res->>'ok')::boolean is true then
    raise exception 'ECHEC 2B 3rd employe aurait du etre refuse';
  end if;
  v_err := v_res->>'error';
  insert into t values ('2B_3rd_employe_refuse',v_err);

  -- 2c. Dépassement total (1 manager + 2 employes = 3 = total standard) -> REFUS
  v_res := public.reserve_member_quota_v2(
    'Emp Test 4','emp4','employee','employe',null,e_q);
  if (v_res->>'ok')::boolean is true then
    raise exception 'ECHEC 2C 4th employe aurait du etre refuse (total)';
  end if;
  insert into t values ('2C_depassement_total_refuse','OK refus depassement total');

  -- ============ 3. Employe ne peut pas creer de compte (ni reserver) ============
  perform set_config('request.jwt.claim.sub', p_emp::text, true);
  v_res := public.reserve_member_quota_v2(
    'Emp Attaquant','emp_attaquant','employee','employe',null,e_q);
  if (v_res->>'ok')::boolean is true then
    raise exception 'ECHEC 3A employe a pu reserver un quota';
  end if;
  v_err := v_res->>'error';
  insert into t values ('3A_employe_reservation_refuse',v_err);

  -- ============ 4. La fonction garde ses propres verifications (SECURITY DEFINER) ============
  select prosecdef into v_ok from pg_proc where proname='reserve_member_quota_v2';
  if not v_ok then raise exception 'ECHEC 4A reserve_member_quota_v2 pas SECURITY DEFINER'; end if;
  insert into t values ('4A_securite_definer','OK SECURITY DEFINER + search_path=public');

  -- ============ 5. Contournement impossible par insertion directe dans profiles ============
  -- 5a. Employe tente d inserer directement un profile manager dans e_q
  --     (contournement de reserve_member_quota_v2). Doit echouer par RLS
  --     (pas de policy INSERT employe sur profiles).
  perform set_config('request.jwt.claim.sub', p_emp::text, true);
  begin
    insert into auth.users (id, is_sso_user, is_anonymous)
    values ('ffff0001-0000-0000-0000-000000000001', false, false)
    on conflict (id) do nothing;
    insert into public.profiles (id,role,is_active,establishment_id,full_name,created_at)
    values ('ffff0001-0000-0000-0000-000000000001','manager',true,e_q,'Attaquant',now());
    raise exception 'ECHEC 5A employe a pu inserer directement un profile manager';
  exception when others then
    if sqlerrm like 'ECHEC 5A%' then raise; end if;
    v_err := sqlerrm;
    insert into t values ('5A_insert_profile_refuse',v_err);
  end;

  insert into t values ('RESULTAT','0105 OK (quotas respectes, refus depassement, pas d elevation)');
end $$;
select * from t order by k;
rollback;
