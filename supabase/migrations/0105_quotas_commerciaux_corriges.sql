-- AUTO DYALI — 0105 : Quotas commerciaux corrigés (1/2/3, 3/4/7, 5/25/30)
-- ---------------------------------------------------------------------------
-- Contexte : la migration 0104 (deja appliquee en Staging) definissait des
-- quotas incoherents (Managers 3/7/30, Employes 5/15/50). La matrice
-- commerciale de reference est :
--
--   Forfait   | Managers | Employes | Total
--   ----------|----------|----------|------
--   STANDARD  | 1        | 2        | 3
--   SILVER    | 3        | 4        | 7
--   GOLD      | 5        | 25       | 30
--
-- Cette migration corrige les valeurs des colonnes existantes
-- public.plans.max_users et public.plans.max_employees (ajoutees par 0104).
-- Elle est additive et reversible (rollback-0105.sql).
-- Elle ne touche pas aux abonnements, profils, permissions ni a Production.
-- Ne pas reecrire 0104 (deja executee en Staging).

-- ---------------------------------------------------------------------------
-- 1. Limite Managers (max_users) : 1 / 3 / 5
-- ---------------------------------------------------------------------------
update public.plans
   set max_users = case code
                     when 'standard' then 1
                     when 'silver'   then 3
                     when 'gold'     then 5
                   end,
       updated_at = now()
 where code in ('standard','silver','gold');

-- ---------------------------------------------------------------------------
-- 2. Limite Employes (max_employees) : 2 / 4 / 25
-- ---------------------------------------------------------------------------
update public.plans
   set max_employees = case code
                         when 'standard' then 2
                         when 'silver'   then 4
                         when 'gold'     then 25
                       end,
       updated_at = now()
 where code in ('standard','silver','gold');

-- Verification de la cohérence : max_users + max_employees = total (3/7/30)
do $$
declare
  v_std int; v_sil int; v_gol int;
begin
  select max_users + max_employees into v_std from public.plans where code='standard';
  select max_users + max_employees into v_sil from public.plans where code='silver';
  select max_users + max_employees into v_gol from public.plans where code='gold';
  if v_std <> 3 then raise exception 'ECHEC 0105: total standard = % (attendu 3)', v_std; end if;
  if v_sil <> 7 then raise exception 'ECHEC 0105: total silver = % (attendu 7)', v_sil; end if;
  if v_gol <> 30 then raise exception 'ECHEC 0105: total gold = % (attendu 30)', v_gol; end if;
end $$;

-- Droits (idempotent)
grant select on public.plans to authenticated;
grant all on public.plans to service_role;

comment on column public.plans.max_users is 'Nombre maximum de Manages pour ce forfait (limite totale avec max_employees).';
comment on column public.plans.max_employees is 'Nombre maximum d Employes pour ce forfait (limite totale avec max_users).';

-- Fin de la migration 0105.
