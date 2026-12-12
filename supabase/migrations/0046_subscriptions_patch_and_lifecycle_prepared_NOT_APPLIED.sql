-- =====================================================================
-- AUTO DYALI — 0046 : Cycle de vie des abonnements réparé
-- STATUT : APPLIQUÉE le 12/12/2026 — Staging (yocufscgninxiihwiepa) puis Production (nxmsqqoflskfajqrqddw), GO explicite du propriétaire.
--
-- Constats read-only :
--   • Production : `public.subscriptions` n'a PAS `updated_at`, alors que
--     admin_renew_subscription / admin_reactivate_subscription /
--     admin_expire_subscription l'écrivent. Les trois RPC échouent donc à
--     l'exécution (« column updated_at does not exist »).
--   • Staging : `admin_expire_subscription` et `admin_reactivate_subscription`
--     sont absentes (la migration 0026 n'y a pas été appliquée entièrement).
--
-- Objet :
--   1. Ajouter `subscriptions.updated_at` (aligné sur Staging) + déclencheur
--      de mise à jour automatique.
--   2. Recréer les trois RPC de cycle de vie, durcies, avec audit réel dans
--      `subscriptions_audit` et `audit_log`.
--   3. Aucun prix, aucune durée commerciale n'est imposée ici.
--
-- Dépendances : 0009 (subscriptions), 0026 (subscriptions_audit/audit_log),
--               0028 (is_saas_admin).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0. Pré-contrôle
-- ---------------------------------------------------------------------
do $$
begin
  if to_regclass('public.subscriptions') is null then
    raise exception 'ARRÊT 0046 : table public.subscriptions absente.';
  end if;
  if not exists (
    select 1 from pg_proc
     where pronamespace = 'public'::regnamespace and proname = 'is_saas_admin'
  ) then
    raise exception 'ARRÊT 0046 : fonction is_saas_admin absente.';
  end if;
  -- NB : subscriptions_audit n'est plus exigée ici — absente de Staging, elle
  -- est créée par la section 1bis ci-dessous (à l'identique de Production).
  raise notice '0046 pré-contrôle OK.';
end $$;

-- ---------------------------------------------------------------------
-- 1. Colonne updated_at manquante en Production
-- ---------------------------------------------------------------------
alter table public.subscriptions
  add column if not exists updated_at timestamptz;

update public.subscriptions
   set updated_at = coalesce(created_at, now())
 where updated_at is null;

alter table public.subscriptions
  alter column updated_at set default now();

alter table public.subscriptions
  alter column updated_at set not null;

create or replace function public.subscriptions_touch_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists subscriptions_touch_updated_at on public.subscriptions;
create trigger subscriptions_touch_updated_at
  before update on public.subscriptions
  for each row
  execute function public.subscriptions_touch_updated_at();

comment on column public.subscriptions.updated_at is
  'Dernière modification de l''abonnement (aligné Staging). Alimenté par déclencheur.';

-- ---------------------------------------------------------------------
-- 1bis. Table `subscriptions_audit` — ABSENTE de Staging (0026 jamais
--       appliquée intégralement). Recréée à l'identique de Production
--       (structure, contraintes, index, RLS). `create table if not exists`
--       rend la section sans effet là où la table existe déjà.
-- ---------------------------------------------------------------------
create table if not exists public.subscriptions_audit (
  id uuid primary key default uuid_generate_v4(),
  subscription_id uuid not null
    references public.subscriptions(id) on delete cascade,
  establishment_id uuid not null
    references public.establishments(id) on delete cascade,
  actor_id uuid references auth.users(id),
  action text not null check (action in (
    'create', 'change_plan', 'renew', 'suspend', 'reactivate', 'expire', 'cancel'
  )),
  ancien_plan text,
  nouveau_plan text,
  ancien_statut text,
  nouveau_statut text,
  ancien_heure_essai timestamptz,
  nouveau_heure_essai timestamptz,
  ancien_fin_periode timestamptz,
  nouveau_fin_periode timestamptz,
  payload_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists subscriptions_audit_subscription_idx
  on public.subscriptions_audit (subscription_id);
create index if not exists subscriptions_audit_establishment_idx
  on public.subscriptions_audit (establishment_id);
create index if not exists subscriptions_audit_created_at_idx
  on public.subscriptions_audit (created_at);

alter table public.subscriptions_audit enable row level security;

drop policy if exists subscriptions_audit_saas_admin on public.subscriptions_audit;
create policy subscriptions_audit_saas_admin on public.subscriptions_audit
  for all
  using (public.is_saas_admin())
  with check (public.is_saas_admin());

drop policy if exists subscriptions_audit_tenant on public.subscriptions_audit;
create policy subscriptions_audit_tenant on public.subscriptions_audit
  for select
  using (establishment_id = public.current_establishment_id() or public.is_saas_admin());

revoke all on table public.subscriptions_audit from anon, authenticated;
grant select, insert, update on table public.subscriptions_audit to authenticated;
grant all on table public.subscriptions_audit to service_role;

comment on table public.subscriptions_audit is
  'Journal des transitions d''abonnement (recréé sur Staging à l''identique de Production).';

-- ---------------------------------------------------------------------
-- 2. Renouvellement
--    Le retour passe de void à jsonb : DROP obligatoire (changement de type).
-- ---------------------------------------------------------------------
drop function if exists public.admin_renew_subscription(uuid, integer);

create function public.admin_renew_subscription(
  p_establishment_id uuid,
  p_months integer default 12
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sub public.subscriptions%rowtype;
  v_base date;
  v_fin date;
  v_etab_plan text;
begin
  if auth.uid() is null then
    raise exception 'ACCES_REFUSE : authentification requise.' using errcode = '42501';
  end if;
  if not public.is_saas_admin() then
    raise exception 'ACCES_REFUSE : réservé au Super Admin.' using errcode = '42501';
  end if;
  if p_months is null or p_months < 1 or p_months > 120 then
    raise exception 'DUREE_INVALIDE : la durée doit être comprise entre 1 et 120 mois.';
  end if;

  select * into v_sub
    from public.subscriptions
   where establishment_id = p_establishment_id
     and status in ('active','trial','past_due','suspended','expired')
   order by created_at desc
   limit 1
   for update;

  if not found then
    raise exception 'ABONNEMENT_INTROUVABLE : aucun abonnement renouvelable.';
  end if;

  v_base := greatest(coalesce(v_sub.current_period_end::date, current_date), current_date);
  v_fin := (v_base + (p_months || ' months')::interval)::date;

  select plan into v_etab_plan from public.establishments where id = p_establishment_id;
  if v_etab_plan is null then
    raise exception 'ETABLISSEMENT_INTROUVABLE : %', p_establishment_id;
  end if;

  update public.subscriptions
     set status = 'active',
         current_period_end = v_fin,
         cancelled_at = null
   where id = v_sub.id;

  update public.establishments
     set plan = v_sub.plan_code,
         is_active = true,
         suspended_at = null
   where id = p_establishment_id;

  insert into public.subscriptions_audit (
    subscription_id, establishment_id, actor_id, action,
    ancien_plan, nouveau_plan, ancien_statut, nouveau_statut,
    ancien_fin_periode, nouveau_fin_periode, payload_json
  ) values (
    v_sub.id, p_establishment_id, auth.uid(), 'renew',
    v_sub.plan_code, v_sub.plan_code, v_sub.status, 'active',
    v_sub.current_period_end, v_fin,
    jsonb_build_object('months', p_months)
  );

  insert into public.audit_log (establishment_id, actor_id, action, entity, entity_id, payload_json)
  values (
    p_establishment_id, auth.uid(), 'renew_subscription', 'subscription', v_sub.id,
    jsonb_build_object('months', p_months, 'ancienne_echeance', v_sub.current_period_end, 'nouvelle_echeance', v_fin)
  );

  return jsonb_build_object('ok', true, 'current_period_end', v_fin, 'plan', v_sub.plan_code);
end;
$$;

revoke all on function public.admin_renew_subscription(uuid, integer) from public;
grant execute on function public.admin_renew_subscription(uuid, integer) to authenticated;

comment on function public.admin_renew_subscription(uuid, integer) is
  'Renouvelle l''abonnement (1 à 120 mois), réactive l''établissement et journalise. Super Admin uniquement.';

-- ---------------------------------------------------------------------
-- 3. Réactivation
-- ---------------------------------------------------------------------
drop function if exists public.admin_reactivate_subscription(uuid);

create function public.admin_reactivate_subscription(p_establishment_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sub public.subscriptions%rowtype;
begin
  if auth.uid() is null then
    raise exception 'ACCES_REFUSE : authentification requise.' using errcode = '42501';
  end if;
  if not public.is_saas_admin() then
    raise exception 'ACCES_REFUSE : réservé au Super Admin.' using errcode = '42501';
  end if;

  select * into v_sub
    from public.subscriptions
   where establishment_id = p_establishment_id
     and status in ('suspended','expired','cancelled')
   order by created_at desc
   limit 1
   for update;

  if not found then
    raise exception 'ABONNEMENT_INTROUVABLE : aucun abonnement suspendu/expiré à réactiver.';
  end if;

  update public.subscriptions
     set status = 'active',
         cancelled_at = null
   where id = v_sub.id;

  update public.establishments
     set plan = v_sub.plan_code,
         is_active = true,
         suspended_at = null
   where id = p_establishment_id;

  insert into public.subscriptions_audit (
    subscription_id, establishment_id, actor_id, action,
    ancien_plan, nouveau_plan, ancien_statut, nouveau_statut, payload_json
  ) values (
    v_sub.id, p_establishment_id, auth.uid(), 'reactivate',
    v_sub.plan_code, v_sub.plan_code, v_sub.status, 'active',
    jsonb_build_object('raison', 'réactivation manuelle Super Admin')
  );

  insert into public.audit_log (establishment_id, actor_id, action, entity, entity_id, payload_json)
  values (
    p_establishment_id, auth.uid(), 'reactivate_subscription', 'subscription', v_sub.id,
    jsonb_build_object('ancien_statut', v_sub.status, 'nouveau_statut', 'active')
  );

  return jsonb_build_object('ok', true, 'plan', v_sub.plan_code);
end;
$$;

revoke all on function public.admin_reactivate_subscription(uuid) from public;
grant execute on function public.admin_reactivate_subscription(uuid) to authenticated;

comment on function public.admin_reactivate_subscription(uuid) is
  'Réactive un abonnement suspendu/expiré/résilié et rétablit l''établissement. Super Admin uniquement.';

-- ---------------------------------------------------------------------
-- 4. Expiration (aucune donnée métier supprimée)
-- ---------------------------------------------------------------------
drop function if exists public.admin_expire_subscription(uuid);

create function public.admin_expire_subscription(p_establishment_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sub public.subscriptions%rowtype;
begin
  if auth.uid() is null then
    raise exception 'ACCES_REFUSE : authentification requise.' using errcode = '42501';
  end if;
  if not public.is_saas_admin() then
    raise exception 'ACCES_REFUSE : réservé au Super Admin.' using errcode = '42501';
  end if;

  select * into v_sub
    from public.subscriptions
   where establishment_id = p_establishment_id
     and status in ('active','trial','past_due')
   order by created_at desc
   limit 1
   for update;

  if not found then
    raise exception 'ABONNEMENT_INTROUVABLE : aucun abonnement actif à expirer.';
  end if;

  update public.subscriptions
     set status = 'expired'
   where id = v_sub.id;

  update public.establishments
     set is_active = false,
         suspended_at = now()
   where id = p_establishment_id;

  insert into public.subscriptions_audit (
    subscription_id, establishment_id, actor_id, action,
    ancien_plan, nouveau_plan, ancien_statut, nouveau_statut, payload_json
  ) values (
    v_sub.id, p_establishment_id, auth.uid(), 'expire',
    v_sub.plan_code, v_sub.plan_code, v_sub.status, 'expired',
    jsonb_build_object('raison', 'expiration manuelle Super Admin ; données conservées')
  );

  insert into public.audit_log (establishment_id, actor_id, action, entity, entity_id, payload_json)
  values (
    p_establishment_id, auth.uid(), 'expire_subscription', 'subscription', v_sub.id,
    jsonb_build_object('ancien_statut', v_sub.status, 'nouveau_statut', 'expired')
  );

  return jsonb_build_object('ok', true, 'plan', v_sub.plan_code);
end;
$$;

revoke all on function public.admin_expire_subscription(uuid) from public;
grant execute on function public.admin_expire_subscription(uuid) to authenticated;

comment on function public.admin_expire_subscription(uuid) is
  'Marque l''abonnement expiré et suspend l''établissement sans supprimer ses données. Super Admin uniquement.';

-- ---------------------------------------------------------------------
-- 5. Vérification
-- ---------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'subscriptions' and column_name = 'updated_at'
  ) then
    raise exception 'ARRÊT 0046 : subscriptions.updated_at absente après migration.';
  end if;
  if not exists (
    select 1 from pg_proc
     where pronamespace = 'public'::regnamespace
       and proname = 'admin_expire_subscription'
       and pg_get_function_result(oid) = 'jsonb'
  ) then
    raise exception 'ARRÊT 0046 : admin_expire_subscription (jsonb) absente.';
  end if;
  raise notice '0046 OK : updated_at + renouvellement/réactivation/expiration.';
end $$;

-- FIN 0046
