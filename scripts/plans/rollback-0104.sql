-- AUTO DYALI — Rollback de la migration 0104
-- ---------------------------------------------------------------------------
-- Restaure les quotas antérieurs (max_users=5 pour tous, pas de
-- max_employees) et remet silver.enabled selon l'état antérieur inconnu
-- (on ne peut pas deviner l'état Prod pré-0104 : on laisse silver.ai=false
-- car c'est la valeur de référence du seed 0009).
--
-- N'affecte pas les abonnements, profils, permissions.

begin;

-- Suppression de la colonne ajoutée par 0104
alter table public.plans
  drop column if exists max_employees;

-- Restauration des quotas max_users antérieurs (tous à 5)
update public.plans
   set max_users = 5,
       updated_at = now()
 where code in ('standard','silver','gold');

commit;
