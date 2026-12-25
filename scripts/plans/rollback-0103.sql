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
