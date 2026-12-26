-- ===========================================================================
-- AUTO DYALI — Rollback complet des corrections abonnements (forfaits)
-- scripts/plans/rollback-plans.sql
-- ---------------------------------------------------------------------------
-- À n'exécuter qu'en urgence. Annule, dans l'ordre inverse, les migrations :
--   0109 -> 0108 -> 0106 -> 0105 -> 0103 -> 0102
-- (0104 n'est pas incluse : elle a introduit max_employees ; pour une base
--  fraîche, exécuter d'abord scripts/plans/rollback-0104.sql)
--
-- Ce script est prévu pour STAGING (où 0104 est déjà appliquée).
-- En PRODUCTION, 0104 est absente avant déploiement : appliquer d'abord 0104,
-- puis annuler 0104 avec les valeurs pré-déploiement Production constatées
-- (max_users 3/7/30, suppression de max_employees, silver.ai=true) — voir
-- docs/plans-production-deployment.md §4. Ne pas utiliser rollback-0104.sql
-- tel quel en Production (il restaure max_users=5).
--
-- Prérequis : migrations 0102, 0103, 0105, 0106, 0108, 0109 appliquées
-- (0104 déjà appliquée en STAGING).
-- Usage :
--   psql "$STAGING_DB_URL" -X -v ON_ERROR_STOP=1 -f scripts/plans/rollback-plans.sql
-- ===========================================================================

-- AUTO DYALI — Rollback de la migration 0109
-- ---------------------------------------------------------------------------
-- Restaure la policy `own_establishment` ouverte (ALL, with_check vide)
-- telle qu'avant 0109, et supprime le trigger de verrouillage du forfait.
-- N'affecte pas les autres tables.

begin;

drop trigger if exists trg_establissement_plan on public.establishments;
drop function if exists public.verrou_plan_establissement();

drop policy if exists own_establishment_update on public.establishments;
drop policy if exists own_establishment_insert on public.establishments;
drop policy if exists own_establishment_delete on public.establishments;
drop policy if exists tenant_isolation on public.establishments;
drop policy if exists saas_admin_full_access on public.establishments;

create policy own_establishment on public.establishments for all
  using (id = public.current_establishment_id() or public.is_saas_admin())
  with check (id = public.current_establishment_id() or public.is_saas_admin());

create policy tenant_isolation on public.establishments for select
  using (id = public.current_establishment_id());

create policy saas_admin_full_access on public.establishments for all
  using (public.is_saas_admin()) with check (public.is_saas_admin());

commit;

-- AUTO DYALI — Rollback de la migration 0108
-- ---------------------------------------------------------------------------
-- Restaure la policy d'écriture ouverte sur public.permissions (tout
-- utilisateur authentifié de l'établissement peut écrire). N'affecte pas les
-- autres tables.

begin;

drop policy if exists permissions_tenant_write on public.permissions;
create policy permissions_tenant_write on public.permissions for all
  using (establishment_id = public.current_establishment_id())
  with check (establishment_id = public.current_establishment_id());

drop policy if exists permissions_tenant_select on public.permissions;
create policy permissions_tenant_select on public.permissions for select
  using (establishment_id = public.current_establishment_id() or public.is_saas_admin());

commit;

-- AUTO DYALI — Rollback de la migration 0106
-- ---------------------------------------------------------------------------
-- Restaure plan_effectif() dans sa version 0102 (repli sur
-- establishments.plan quand aucun abonnement en vigueur).
-- N'affecte pas les abonnements, profils, permissions.

begin;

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
  'Source de vérité unique du forfait : abonnement courant en vigueur sinon forfait attribué (version 0102).';

commit;

-- AUTO DYALI — Rollback de la migration 0105
-- ---------------------------------------------------------------------------
-- Restaure les valeurs de quotas precedentes (incoherentes, etat post-0104)
-- uniquement en cas d'urgence. N'affecte pas les abonnements, profils,
-- permissions ni Production.

begin;

update public.plans
   set max_users = case code
                     when 'standard' then 3
                     when 'silver'   then 7
                     when 'gold'     then 30
                   end,
       max_employees = case code
                         when 'standard' then 5
                         when 'silver'   then 15
                         when 'gold'     then 50
                       end,
       updated_at = now()
 where code in ('standard','silver','gold');

commit;

-- AUTO DYALI — Rollback de la migration 0103
-- ---------------------------------------------------------------------------
-- Restaure my_features()/has_feature() avec l'intersection « forfait ∩
-- permissions » (état 0102 : forfait = plan_effectif, mais intersection avec
-- public.permissions conservée). N'affecte pas les données.

begin;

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

commit;

-- AUTO DYALI — Rollback de la migration 0102 (plan source unique + demandes niveau)
-- ---------------------------------------------------------------------------
-- À n'exécuter qu'en urgence. Remet my_features()/has_feature() dans leur état
-- antérieur (forfait = establishments.plan), supprime les RPC/fonctions et la
-- table introduites par 0102. N'affecte pas les données métier.
--
-- PRÉREQUIS : les versions antérieures de my_features()/has_feature()
-- (join sur establishments.plan). Recréées ci-dessous pour restoration fidèle.

begin;

-- 1. Restoration de my_features() (état antérieur à 0102 : forfait = e.plan)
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
    join public.plan_features pf on pf.plan_code = e.plan
   where e.id = public.current_establishment_id();
$$;
revoke all on function public.my_features() from public;
grant execute on function public.my_features() to authenticated;

-- 2. Restoration de has_feature() (état antérieur à 0102 : forfait = e.plan)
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
        join public.plan_features pf on pf.plan_code = e.plan
       where e.id = public.current_establishment_id()
         and pf.feature_key = p_feature
    ),
    false
  );
$$;
revoke all on function public.has_feature(text) from public;
grant execute on function public.has_feature(text) to authenticated;

-- 3. Suppression des objets ajoutés par 0102
drop function if exists public.admin_traiter_demande_niveau(uuid, text, text);
drop function if exists public.demander_mise_a_niveau(text, text);
drop function if exists public.my_plan();
drop function if exists public.plan_effectif(uuid);

drop table if exists public.plan_upgrade_requests;

commit;

-- Note : les lignes d'audit_log créées par les tests (actions
-- 'demande_mise_a_niveau' / 'traitement_demande_mise_a_niveau') ne sont pas
-- supprimées (journal conservé). À purger manuellement si besoin.
