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
