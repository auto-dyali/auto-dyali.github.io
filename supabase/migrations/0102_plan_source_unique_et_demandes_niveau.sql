-- AUTO DYALI — 0102 : Source de vérité unique du forfait + demandes de mise à niveau
-- ---------------------------------------------------------------------------
-- Contexte (cas PSR) : le forfait affiché était DÉDUIT côté UI à partir des
-- fonctionnalités actives (ai/multisite/workshop). Comme `my_features()` croise
-- le forfait avec les permissions granulaires (`public.permissions`), un
-- établissement SILVER dont les permissions ne couvrent que les modules de base
-- recevait `workshop=false` → l'UI déduisait « standard ». Le forfait réellement
-- attribué (establishments.plan / abonnement courant) n'était jamais lu.
--
-- Cette migration :
--   1. introduit `plan_effectif(establishment_id)` = SOURCE DE VÉRITÉ UNIQUE :
--      abonnement courant en vigueur (active/trial non expiré, choix
--      déterministe) sinon le forfait attribué par le Super Admin.
--   2. expose `my_plan()` (RPC) pour que l'UI lise le forfait réel (plus de
--      déduction à partir des fonctionnalités).
--   3. aligne `my_features()` / `has_feature()` sur `plan_effectif()` (mêmes
--      règles d'accès, même source de forfait).
--   4. ajoute le circuit de DEMANDE DE MISE À NIVEAU :
--        - table `plan_upgrade_requests` (RLS tenant/super admin),
--        - RPC `demander_mise_a_niveau` (Manager, anti-doublon, journalisée),
--        - RPC `admin_traiter_demande_niveau` (Super Admin ; acceptation =
--          applique le forfait via `admin_change_plan`, refus journalisé).
--      Une demande ne change JAMAIS le forfait automatiquement.
--
-- Additif : ne supprime aucune donnée, ne modifie aucune ACL existante, ne
-- désactive aucune RLS. Réversible via scripts/plans/rollback-0102.sql.

-- ---------------------------------------------------------------------------
-- 1. SOURCE DE VÉRITÉ : forfait effectif d'un établissement
-- ---------------------------------------------------------------------------
-- Règle explicite (documentée) :
--   * abonnement « en vigueur » = status IN ('active','trial') ET
--     (current_period_end NULL ou futur) ET (si trial : trial_ends_at NULL ou futur) ;
--   * si un abonnement en vigueur existe → son plan_code fait foi (choix
--     déterministe : active d'abord, puis échéance la plus récente, puis début) ;
--   * sinon (expiré / suspendu / résilié / past_due / aucun abonnement) →
--     repli sur le forfait attribué par le Super Admin (establishments.plan).
-- On ne sélectionne JAMAIS un abonnement arbitraire ni expiré.
create or replace function public.plan_effectif(p_establishment_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_assigne text;
  v_sub     text;
begin
  select e.plan into v_assigne
    from public.establishments e
   where e.id = p_establishment_id;

  select s.plan_code into v_sub
    from public.subscriptions s
   where s.establishment_id = p_establishment_id
     and s.status in ('active','trial')
     and (s.current_period_end is null or s.current_period_end > now())
     and (s.status <> 'trial' or s.trial_ends_at is null or s.trial_ends_at > now())
   order by
     case when s.status = 'active' then 0 else 1 end,
     s.current_period_end desc nulls last,
     s.started_at desc,
     s.created_at desc
   limit 1;

  return coalesce(v_sub, v_assigne);
end;
$$;

comment on function public.plan_effectif(uuid) is
  'Source de vérité unique du forfait : abonnement courant en vigueur sinon forfait attribué. Ne jamais déduire le forfait depuis les fonctionnalités.';

-- Pas de grant authenticated sur plan_effectif (usage interne via les RPC definer) :
-- évite qu'un tenant sonde le forfait d'un autre établissement.
revoke all on function public.plan_effectif(uuid) from public;

-- ---------------------------------------------------------------------------
-- 2. RPC de lecture du forfait courant (utilisée par l'UI)
-- ---------------------------------------------------------------------------
create or replace function public.my_plan()
returns text
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select public.plan_effectif(public.current_establishment_id());
$$;

comment on function public.my_plan() is
  'Forfait effectif du compte connecté (standard/silver/gold) ou NULL si aucun établissement actif. Source unique pour l''affichage.';

revoke all on function public.my_plan() from public;
grant execute on function public.my_plan() to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Alignement de my_features() / has_feature() sur plan_effectif()
--    (mêmes règles d'accès ; seule la source du forfait change : plan_effectif)
-- ---------------------------------------------------------------------------
create or replace function public.my_features()
returns table(feature_key text, enabled boolean)
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select pf.feature_key,
         pf.enabled and (
           not exists (
             select 1 from public.permissions p0
              where p0.establishment_id = e.id
           )
           or exists (
             select 1 from public.permissions p1
              where p1.establishment_id = e.id
                and p1.module = pf.feature_key
                and p1.can_view = true
           )
         ) as enabled
    from public.establishments e
    join public.plan_features pf on pf.plan_code = public.plan_effectif(e.id)
   where e.id = public.current_establishment_id();
$$;

revoke all on function public.my_features() from public;
grant execute on function public.my_features() to authenticated;

create or replace function public.has_feature(p_feature text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select coalesce(
    (
      select pf.enabled
             and (
               not exists (
                 select 1 from public.permissions p0
                  where p0.establishment_id = e.id
               )
               or exists (
                 select 1 from public.permissions p1
                  where p1.establishment_id = e.id
                    and p1.module = pf.feature_key
                    and p1.can_view = true
               )
             )
        from public.establishments e
        join public.plan_features pf on pf.plan_code = public.plan_effectif(e.id)
       where e.id = public.current_establishment_id()
         and pf.feature_key = p_feature
    ),
    false
  );
$$;

revoke all on function public.has_feature(text) from public;
grant execute on function public.has_feature(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Demandes de mise à niveau (Manager → Super Admin)
-- ---------------------------------------------------------------------------
create table if not exists public.plan_upgrade_requests (
  id                   uuid primary key default uuid_generate_v4(),
  establishment_id     uuid not null references public.establishments(id) on delete cascade,
  requested_by         uuid not null references public.profiles(id),
  plan_courant         text,
  plan_demande         text not null check (plan_demande in ('silver','gold')),
  commentaire          text,
  status               text not null default 'en_attente'
                       check (status in ('en_attente','acceptee','refusee')),
  created_at           timestamptz not null default now(),
  decidee_at           timestamptz,
  decidee_par          uuid references public.profiles(id),
  decision_commentaire text
);

comment on table public.plan_upgrade_requests is
  'Demandes de mise à niveau de forfait. Une demande ne modifie JAMAIS le forfait ; seul le Super Admin (admin_traiter_demande_niveau) peut accepter (applique admin_change_plan) ou refuser.';

create index if not exists plan_upgrade_requests_etab_status_idx
  on public.plan_upgrade_requests(establishment_id, status);
create index if not exists plan_upgrade_requests_status_idx
  on public.plan_upgrade_requests(status);

alter table public.plan_upgrade_requests enable row level security;

-- Le tenant (Manager) consulte les demandes de SON établissement.
drop policy if exists pur_tenant_select on public.plan_upgrade_requests;
create policy pur_tenant_select on public.plan_upgrade_requests for select
  using (establishment_id = public.current_establishment_id() or public.is_saas_admin());

-- Pas de policy INSERT/UPDATE/DELETE tenant : les écritures passent par les RPC
-- SECURITY DEFINER (validation, anti-doublon, audit). Le Super Admin traite via
-- sa policy ci-dessous (UPDATE) et la RPC admin_traiter_demande_niveau.
drop policy if exists pur_saas_admin on public.plan_upgrade_requests;
create policy pur_saas_admin on public.plan_upgrade_requests for all
  using (public.is_saas_admin()) with check (public.is_saas_admin());

grant select on public.plan_upgrade_requests to authenticated;
grant all on public.plan_upgrade_requests to service_role;

-- 4a. Demande d'un Manager (anti-doublon : une seule demande en attente / étab.)
create or replace function public.demander_mise_a_niveau(p_plan_demande text, p_commentaire text default null)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_uid           uuid := auth.uid();
  v_role          text;
  v_etab          uuid;
  v_plan_courant  text;
  v_existing      uuid;
  v_id            uuid;
begin
  if v_uid is null then
    raise exception 'Authentification requise.';
  end if;

  select p.role, p.establishment_id into v_role, v_etab
    from public.profiles p
   where p.id = v_uid and coalesce(p.is_active, true);

  if v_etab is null then
    raise exception 'Aucun établissement rattaché à ce compte.';
  end if;
  if v_role not in ('manager','saas_admin') then
    raise exception 'Seul un Manager peut demander une mise à niveau.';
  end if;
  if p_plan_demande not in ('silver','gold') then
    raise exception 'Forfait demandé invalide (silver ou gold attendu).';
  end if;

  v_plan_courant := public.plan_effectif(v_etab);

  -- Anti-doublon : une seule demande « en_attente » par établissement.
  select id into v_existing
    from public.plan_upgrade_requests
   where establishment_id = v_etab and status = 'en_attente'
   order by created_at desc
   limit 1;
  if v_existing is not null then
    return jsonb_build_object('ok', true, 'id', v_existing, 'status', 'en_attente',
      'message', 'Une demande de mise à niveau est déjà en cours.');
  end if;

  insert into public.plan_upgrade_requests
    (establishment_id, requested_by, plan_courant, plan_demande, commentaire, status)
  values (v_etab, v_uid, v_plan_courant, p_plan_demande, p_commentaire, 'en_attente')
  returning id into v_id;

  insert into public.audit_log (establishment_id, actor_id, action, entity, entity_id, payload_json)
  values (v_etab, v_uid, 'demande_mise_a_niveau', 'plan_upgrade_request', v_id,
          jsonb_build_object('plan_courant', v_plan_courant, 'plan_demande', p_plan_demande,
                             'commentaire', p_commentaire));

  return jsonb_build_object('ok', true, 'id', v_id, 'status', 'en_attente',
    'message', 'Demande de mise à niveau enregistrée.');
end;
$$;

comment on function public.demander_mise_a_niveau(text, text) is
  'Manager : crée une demande de mise à niveau (silver/gold). Anti-doublon, journalisée, ne change jamais le forfait.';

revoke all on function public.demander_mise_a_niveau(text, text) from public;
grant execute on function public.demander_mise_a_niveau(text, text) to authenticated;

-- 4b. Traitement par le Super Admin (acceptation = applique le forfait)
create or replace function public.admin_traiter_demande_niveau(p_request_id uuid, p_decision text, p_commentaire text default null)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_uid           uuid := auth.uid();
  v_req           public.plan_upgrade_requests%rowtype;
  v_plan_applique text := null;
begin
  if not public.is_saas_admin() then
    raise exception 'Accès refusé : réservé au Super Admin.';
  end if;
  if p_decision not in ('acceptee','refusee') then
    raise exception 'Décision invalide (acceptee ou refusee attendu).';
  end if;

  select * into v_req
    from public.plan_upgrade_requests
   where id = p_request_id
     for update;
  if not found then
    raise exception 'Demande introuvable.';
  end if;
  if v_req.status <> 'en_attente' then
    raise exception 'Cette demande a déjà été traitée (%).', v_req.status;
  end if;

  update public.plan_upgrade_requests
     set status               = p_decision,
         decidee_at           = now(),
         decidee_par          = v_uid,
         decision_commentaire = p_commentaire
   where id = p_request_id;

  if p_decision = 'acceptee' then
    -- Application ATOMIQUE du forfait (admin_change_plan synchronise
    -- establishments.plan + abonnements ouverts + audit).
    perform public.admin_change_plan(v_req.establishment_id, v_req.plan_demande);
    v_plan_applique := v_req.plan_demande;
  end if;

  insert into public.audit_log (establishment_id, actor_id, action, entity, entity_id, payload_json)
  values (v_req.establishment_id, v_uid, 'traitement_demande_mise_a_niveau', 'plan_upgrade_request', p_request_id,
          jsonb_build_object('decision', p_decision, 'plan_demande', v_req.plan_demande,
                             'plan_applique', v_plan_applique, 'commentaire', p_commentaire));

  return jsonb_build_object('ok', true, 'status', p_decision, 'plan_applique', v_plan_applique);
end;
$$;

comment on function public.admin_traiter_demande_niveau(uuid, text, text) is
  'Super Admin : accepte (applique le forfait via admin_change_plan) ou refuse une demande de mise à niveau. Journalisé.';

revoke all on function public.admin_traiter_demande_niveau(uuid, text, text) from public;
grant execute on function public.admin_traiter_demande_niveau(uuid, text, text) to authenticated;

-- Fin de la migration 0102.
