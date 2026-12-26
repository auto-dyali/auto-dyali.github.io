-- AUTO DYALI — 0106 : plan_effectif() — rétrogradation vers STANDARD
-- ---------------------------------------------------------------------------
-- Contexte : la regle actuelle de plan_effectif() (0102) replie sur
-- establishments.plan quand aucun abonnement n'est en vigueur. Conséquence :
-- un etablissement passé en GOLD (establishments.plan = gold) dont l'abonnement
-- est EXPIRÉ, SUSPENDU, RESILIÉ ou IMPAYÉ garde GOLD comme forfait effectif,
-- donc les fonctionnalités premium restent accessibles indûment.
--
-- Règle proposée (rétrogradation vers STANDARD) :
--   1. Abonnement en vigueur (active/trial non expiré) -> son plan_code
--   2. Sinon (expired/suspended/cancelled/past_due/aucun) -> 'standard'
--      Le forfait attribué (establishments.plan) est conservé dans l'historique
--      mais ne donne plus accès aux fonctions premium tant qu'aucun abonnement
--      n'est en vigueur.
--
-- Cette règle est une PROPOSITION de logique métier. Elle est appliquée en
-- Staging pour test, mais NE DOIT PAS être imposée en Production sans
-- validation explicite du propriétaire (changement de comportement d'accès).
--
-- Additive / réversible : rollback-0106.sql restaure la version 0102.
-- N'affecte pas les abonnements, les profils, ni les permissions.

create or replace function public.plan_effectif(p_establishment_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_sub text;
begin
  -- Abonnement en vigueur : active ou trial non expiré.
  -- Choix déterministe : active d'abord, puis échéance/started les plus récents.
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

  if v_sub is not null then
    return v_sub;
  end if;

  -- Aucun abonnement en vigueur (expired/suspended/cancelled/past_due/aucun) :
  -- rétrogradation vers STANDARD. establishments.plan est conservé pour
  -- l'historique mais ne confère plus l'accès aux fonctions premium.
  return 'standard';
end;
$$;

comment on function public.plan_effectif(uuid) is
  'Source de vérité unique du forfait : abonnement courant en vigueur sinon STANDARD (retrogradation). Règle proposée en attente de validation pour Production.';

-- Fin de la migration 0106.
