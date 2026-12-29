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
