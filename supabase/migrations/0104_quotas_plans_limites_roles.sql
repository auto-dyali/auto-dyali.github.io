-- AUTO DYALI — 0104 : Quotas commerciaux par forfait et limites distinctes
-- Manager / Employé, plus correction de la divergence `silver.ai`.
-- ---------------------------------------------------------------------------
-- Contexte :
--   * Les plans avaient tous max_users=5, max_sites=1, storage_mb=1024
--     (aucune différenciation commerciale).
--   * Le code (souscription/page.tsx) codait en dur des quotas incohérents
--     (standard manager=1, silver manager=3, gold manager=5 ; employés
--     standard=2, silver=4, gold=25) sans lien avec `plans`.
--   * En Production, `plan_features.silver.ai=true` alors que le seed 0009
--     et STAGING le mettent à false : un SILVER avait accès à l'IA (fonction
--     réservée GOLD). Divergence à corriger.
--
-- Cette migration :
--   1. Fixe les quotas commerciaux (limite Managers) :
--        STANDARD : max_users = 3
--        SILVER   : max_users = 7
--        GOLD     : max_users = 30
--   2. Ajoute la colonne `max_employees` à `public.plans` (limite Employés,
--     distincte des Managers) :
--        STANDARD : 5, SILVER : 15, GOLD : 50
--   3. Corrige `silver.ai = false` (idempotent, n'affecte pas STAGING qui est
--     déjà conforme ; ramène la Prod à la matrice de référence si appliquée).
--   4. Maintient max_sites et storage_mb inchangés (1 / 1024 Mo) sauf si déjà
--     configurés autrement par le Super Admin (on ne écrase pas une valeur non
--     nulle déjà paramétrée commercialement).
--
-- Additif / réversible : rollback dans scripts/plans/rollback-0104.sql.
-- N'affecte pas les abonnements, les profils, ni les permissions.

-- ---------------------------------------------------------------------------
-- 1. Quotas commerciaux Managers (max_users) — 3 / 7 / 30
-- ---------------------------------------------------------------------------
update public.plans
   set max_users = case code
                     when 'standard' then 3
                     when 'silver'   then 7
                     when 'gold'     then 30
                   end,
       updated_at = now()
 where code in ('standard','silver','gold');

-- ---------------------------------------------------------------------------
-- 2. Limites Employés distinctes (colonne max_employees)
-- ---------------------------------------------------------------------------
alter table public.plans
  add column if not exists max_employees integer not null default 0;

update public.plans
   set max_employees = case code
                         when 'standard' then 5
                         when 'silver'   then 15
                         when 'gold'     then 50
                       end,
       updated_at = now()
 where code in ('standard','silver','gold');

-- ---------------------------------------------------------------------------
-- 3. Correction divergence silver.ai (réservé GOLD)
-- ---------------------------------------------------------------------------
update public.plan_features
   set enabled = false
 where plan_code = 'silver' and feature_key = 'ai';

-- Droits (idempotent, conserve les grants existants)
grant select on public.plans to authenticated;
grant all on public.plans to service_role;

comment on column public.plans.max_employees is
  'Nombre maximum d Employés autorisés pour ce forfait (distinct de max_users = Managers).';

-- Fin de la migration 0104.
