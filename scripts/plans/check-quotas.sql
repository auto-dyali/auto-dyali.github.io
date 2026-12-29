-- ===========================================================================
-- AUTO DYALI — Contrôle des quotas commerciaux après migrations Plans
-- scripts/plans/check-quotas.sql
-- ===========================================================================
-- Tableau de référence exigé :
-- Plan   | Managers | Employés | Prix mensuel | Prix annuel
-- Standard| 1        | 2        | 149 MAD      | 1490 MAD
-- Silver  | 3        | 4        | 249 MAD      | 2490 MAD
-- Gold    | 5        | 25       | 399 MAD      | 3999 MAD
-- ===========================================================================

\set ON_ERROR_STOP on

\echo '=== QUOTAS COMMERCIAUX APRÈS MIGRATIONS ==='

SELECT code AS plan,
       max_users AS managers,
       max_employees AS employes,
       price_monthly AS prix_mensuel_mad,
       price_yearly AS prix_annuel_mad,
       trial_days AS essai_jours,
       storage_go AS stockage_go,
       max_sites AS etablissements_max
FROM public.plans
ORDER BY code;

\echo ''
\echo '=== VÉRIFICATION DES VALEURS DE RÉFÉRENCE ==='
SELECT 'standard_ok' AS verification,
       CASE WHEN max_users=1 AND max_employees=2 AND price_monthly=149.00
                 AND price_yearly=1490.00 THEN 'CONFORME' ELSE 'NON CONFORME' END
FROM public.plans WHERE code='standard'
UNION ALL
SELECT 'silver_ok',
       CASE WHEN max_users=3 AND max_employees=4 AND price_monthly=249.00
                 AND price_yearly=2490.00 THEN 'CONFORME' ELSE 'NON CONFORME' END
FROM public.plans WHERE code='silver'
UNION ALL
SELECT 'gold_ok',
       CASE WHEN max_users=5 AND max_employees=25 AND price_monthly=399.00
                 AND price_yearly=3999.00 THEN 'CONFORME' ELSE 'NON CONFORME' END
FROM public.plans WHERE code='gold';
