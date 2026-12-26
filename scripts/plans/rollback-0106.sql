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
