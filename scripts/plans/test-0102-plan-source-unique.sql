-- TEST 0102 — Source de vérité du forfait + demandes de mise à niveau.
-- STAGING, transaction + ROLLBACK (aucune donnée conservée).
-- Motif d'auth : set_config('request.jwt.claim.sub', <uuid>, true) (auth.uid()).
begin;
create temp table t(k text, v text);
grant insert, select on t to authenticated;
do $$
declare
  -- Comptes STAGING existants (autorisés) :
  v_mgr uuid := '69567f3a-f8a4-40ed-9af3-166bb9439c69';  -- Manager (Test Établissement SILVER c4d48b05)
  v_emp uuid := '153f7245-a918-4d6e-9b71-116717c46f3b';  -- Employé (même étab)
  v_sa  uuid := '00000000-0000-0000-0000-000000000010';  -- saas_admin
  v_est uuid := 'c4d48b05-4bba-4529-a14b-7ada05e14313';  -- Test Établissement SILVER
  -- Établissements de test isolés (PARTIE 1) :
  e_a uuid := 'aaaaaaaa-0000-0000-0000-000000000001';
  e_b uuid := 'aaaaaaaa-0000-0000-0000-000000000002';
  e_c uuid := 'aaaaaaaa-0000-0000-0000-000000000003';
  e_d uuid := 'aaaaaaaa-0000-0000-0000-000000000004';
  e_e uuid := 'aaaaaaaa-0000-0000-0000-000000000005';
  v_plan text; v_res jsonb; v_cnt int; v_status text; v_req uuid; v_feat int;
begin
  -- ===================== PARTIE 1 : plan_effectif =====================
  -- A) établi standard + abonnement active silver => silver (abonnement prime)
  insert into establishments(id,name,slug,plan,is_active,created_at) values (e_a,'T102 A','t102-a','standard',true,now());
  insert into subscriptions(establishment_id,plan_code,status,started_at,current_period_end)
  values (e_a,'silver','active',now(),now()+interval '30 days');
  v_plan := public.plan_effectif(e_a);
  if v_plan <> 'silver' then raise exception 'ECHEC 1A: %', v_plan; end if;
  insert into t values ('1A_abonnement_active_primer','OK silver (abonnement active > établi standard)');

  -- B) établi gold + essai EXPIRÉ => rétrogradation standard (0106)
  insert into establishments(id,name,slug,plan,is_active,created_at) values (e_b,'T102 B','t102-b','gold',true,now());
  insert into subscriptions(establishment_id,plan_code,status,started_at,trial_ends_at,current_period_end)
  values (e_b,'gold','trial',now()-interval '40 days',now()-interval '10 days',now()+interval '30 days');
  v_plan := public.plan_effectif(e_b);
  if v_plan <> 'standard' then raise exception 'ECHEC 1B: %', v_plan; end if;
  insert into t values ('1B_essai_expire_retrogradation','OK standard (essai expiré → rétrogradation 0106)');

  -- C) établi silver + AUCUN abonnement => standard (rétrogradation 0106)
  insert into establishments(id,name,slug,plan,is_active,created_at) values (e_c,'T102 C','t102-c','silver',true,now());
  v_plan := public.plan_effectif(e_c);
  if v_plan <> 'standard' then raise exception 'ECHEC 1C: %', v_plan; end if;
  insert into t values ('1C_sans_abonnement_retrogradation','OK standard (aucun abonnement → rétrogradation 0106)');

  -- D) établi standard + abonnement suspended + abonnement active gold => gold
  --    (le suspended est hors (active,trial) ; l'active gold prime, déterministe)
  insert into establishments(id,name,slug,plan,is_active,created_at) values (e_d,'T102 D','t102-d','standard',true,now());
  insert into subscriptions(establishment_id,plan_code,status,started_at,current_period_end)
  values (e_d,'silver','suspended',now()-interval '5 days',now()+interval '10 days');
  insert into subscriptions(establishment_id,plan_code,status,started_at,current_period_end)
  values (e_d,'gold','active',now(),now()+interval '30 days');
  v_plan := public.plan_effectif(e_d);
  if v_plan <> 'gold' then raise exception 'ECHEC 1D: %', v_plan; end if;
  insert into t values ('1D_suspended_ignore_active_primer','OK gold (suspended ignoré, active prime)');

  -- E) établi standard + 2 abonnements active (échéances différentes) => la plus récente prime
  insert into establishments(id,name,slug,plan,is_active,created_at) values (e_e,'T102 E','t102-e','standard',true,now());
  insert into subscriptions(establishment_id,plan_code,status,started_at,current_period_end)
  values (e_e,'silver','active',now()-interval '10 days',now()+interval '10 days');
  insert into subscriptions(establishment_id,plan_code,status,started_at,current_period_end)
  values (e_e,'gold','active',now()-interval '5 days',now()+interval '60 days');
  v_plan := public.plan_effectif(e_e);
  if v_plan <> 'gold' then raise exception 'ECHEC 1E (choix non déterministe): %', v_plan; end if;
  insert into t values ('1E_multiple_choix_deterministe','OK gold (échéance la plus récente, jamais arbitraire)');

  -- F) essai EN VIGUEUR prime sur essai expiré (e_b a déjà un trial gold expiré)
  insert into subscriptions(establishment_id,plan_code,status,started_at,trial_ends_at,current_period_end)
  values (e_b,'silver','trial',now(),now()+interval '20 days',now()+interval '30 days');
  v_plan := public.plan_effectif(e_b);
  if v_plan <> 'silver' then raise exception 'ECHEC 1F (trial valide doit primer): %', v_plan; end if;
  insert into t values ('1F_trial_valide_primer','OK silver (trial en vigueur prime sur expiré)');

  -- ===================== PARTIE 2 : my_features aligné =====================
  perform set_config('request.jwt.claim.sub', v_mgr::text, true);
  select count(*) into v_feat from public.my_features();
  if v_feat = 0 then raise exception 'ECHEC 2A my_features vide'; end if;
  insert into t values ('2A_my_features_fonctionne','OK '||v_feat||' lignes (manager c4d48b05)');
  if public.has_feature('dashboard') is null then raise exception 'ECHEC 2B has_feature null'; end if;
  insert into t values ('2B_has_feature_boolean','OK '||public.has_feature('dashboard')::text);
  reset role;

  -- ===================== PARTIE 3 : demandes de mise à niveau =====================
  -- 3A) Manager demande GOLD => création (en_attente) + audit
  perform set_config('request.jwt.claim.sub', v_mgr::text, true);
  v_res := public.demander_mise_a_niveau('gold','Besoin atelier+IA');
  v_req := (v_res->>'id')::uuid;
  select status into v_status from public.plan_upgrade_requests where id=v_req;
  if v_status <> 'en_attente' then raise exception 'ECHEC 3A: %', v_status; end if;
  select count(*) into v_cnt from public.audit_log where entity='plan_upgrade_request' and entity_id=v_req and action='demande_mise_a_niveau';
  if v_cnt <> 1 then raise exception 'ECHEC 3A audit %', v_cnt; end if;
  insert into t values ('3A_demande_creee','OK en_attente + audit');

  -- 3B) Doublon : le manager redemande => renvoie l'existante (pas de nouvelle ligne)
  v_res := public.demander_mise_a_niveau('silver','encore');
  if (v_res->>'id')::uuid <> v_req then raise exception 'ECHEC 3B doublon non dédupliqué'; end if;
  select count(*) into v_cnt from public.plan_upgrade_requests where establishment_id=v_est and status='en_attente';
  if v_cnt <> 1 then raise exception 'ECHEC 3B count %', v_cnt; end if;
  insert into t values ('3B_anti_doublon','OK demande unique en attente');

  -- 3C) Employé => refus
  perform set_config('request.jwt.claim.sub', v_emp::text, true);
  begin
    v_res := public.demander_mise_a_niveau('gold','emp');
    raise exception 'ECHEC 3C employé accepté';
  exception when others then
    if sqlerrm like 'ECHEC 3C%' then raise; end if;
    insert into t values ('3C_employe_refuse','OK refus: '||sqlerrm);
  end;
  reset role;

  -- 3D) Super Admin accepte => forfait appliqué (établi + abonnement) + audit
  perform set_config('request.jwt.claim.sub', v_sa::text, true);
  v_res := public.admin_traiter_demande_niveau(v_req,'acceptee','valide');
  select plan into v_plan from public.establishments where id=v_est;
  if v_plan <> 'gold' then raise exception 'ECHEC 3D établi non appliqué: %', v_plan; end if;
  select status into v_status from public.plan_upgrade_requests where id=v_req;
  if v_status <> 'acceptee' then raise exception 'ECHEC 3D statut: %', v_status; end if;
  select count(*) into v_cnt from public.audit_log where entity='plan_upgrade_request' and entity_id=v_req and action='traitement_demande_mise_a_niveau';
  if v_cnt <> 1 then raise exception 'ECHEC 3D audit %', v_cnt; end if;
  insert into t values ('3D_admin_accepte_applique','OK établi=gold + statut acceptee + audit');

  -- 3E) Re-traitement => erreur
  begin
    v_res := public.admin_traiter_demande_niveau(v_req,'refusee','double');
    raise exception 'ECHEC 3E re-traitement accepté';
  exception when others then
    if sqlerrm like 'ECHEC 3E%' then raise; end if;
    insert into t values ('3E_retraitement_refuse','OK erreur: '||sqlerrm);
  end;

  -- 3F) Refus : le manager (désormais gold) redemande (silver) puis refus => plan inchangé
  perform set_config('request.jwt.claim.sub', v_mgr::text, true);
  v_res := public.demander_mise_a_niveau('silver','retour silver');
  v_req := (v_res->>'id')::uuid;
  perform set_config('request.jwt.claim.sub', v_sa::text, true);
  v_res := public.admin_traiter_demande_niveau(v_req,'refusee','non');
  select plan into v_plan from public.establishments where id=v_est;
  if v_plan <> 'gold' then raise exception 'ECHEC 3F refus a modifié le plan: %', v_plan; end if;
  select status into v_status from public.plan_upgrade_requests where id=v_req;
  if v_status <> 'refusee' then raise exception 'ECHEC 3F statut: %', v_status; end if;
  insert into t values ('3F_admin_refuse_plan_inchange','OK plan reste gold + statut refusee');
  reset role;

  insert into t values ('RESULTAT','0102 OK');
end $$;
select * from t order by k;
rollback;
