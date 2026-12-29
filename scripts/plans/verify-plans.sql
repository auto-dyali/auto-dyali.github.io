-- ===========================================================================
-- AUTO DYALI — Vérification post-déploiement abonnements (STAGING ou PRODUCTION)
-- scripts/plans/verify-plans.sql
-- ===========================================================================
-- Prérequis : migrations 0102, 0103, 0104, 0105, 0106, 0108, 0109 appliquées.
-- Ce script est en LECTURE SEULE. Il ne modifie aucune donnée.
-- Utilisable en STAGING comme en PRODUCTION (aucune écriture).
--
-- Contrôles :
--   * Présence des fonctions et du trigger de sécurité.
--   * Quotas commerciaux exacts (Managers 1/3/5, Employés 2/4/25, Total
--     3/7/30).
--   * Matrice plan_features (STANDARD 11, SILVER 23, GOLD 31).
--   * RLS activée sur establishments, plans, plan_features, permissions,
--     plan_upgrade_requests, quota_config, quota_reservations.
--   * Policies RLS cohérentes (pas d'employé qui écrit permissions/plan).
-- ===========================================================================

\echo '=== VERIFICATION POST-DEPLOIEMENT ABONNEMENTS (lecture seule) ==='
\echo ''

-- 1. Fonctions présentes
\echo '-- 1. Fonctions et trigger de securite'
SELECT
  'fn_plan_effectif' AS objet, count(*) AS present
FROM pg_proc WHERE proname = 'plan_effectif'
UNION ALL
SELECT 'fn_my_plan', count(*) FROM pg_proc WHERE proname = 'my_plan'
UNION ALL
SELECT 'fn_my_features', count(*) FROM pg_proc WHERE proname = 'my_features'
UNION ALL
SELECT 'fn_has_feature', count(*) FROM pg_proc WHERE proname = 'has_feature'
UNION ALL
SELECT 'fn_demander_mise_a_niveau', count(*) FROM pg_proc WHERE proname = 'demander_mise_a_niveau'
UNION ALL
SELECT 'fn_admin_traiter_demande_niveau', count(*) FROM pg_proc WHERE proname = 'admin_traiter_demande_niveau'
UNION ALL
SELECT 'fn_reserve_member_quota_v2', count(*) FROM pg_proc WHERE proname = 'reserve_member_quota_v2'
UNION ALL
SELECT 'fn_admin_change_plan', count(*) FROM pg_proc WHERE proname = 'admin_change_plan'
UNION ALL
SELECT 'trigger_verrou_plan', count(*)
FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
WHERE c.relname = 'establishments' AND t.tgname = 'trg_establissement_plan';

-- 2. Quotas commerciaux exacts
\echo '-- 2. Quotas commerciaux (Managers / Employes / Total)'
SELECT code AS forfait,
       max_users AS managers,
       max_employees AS employes,
       (max_users + max_employees) AS total
FROM public.plans
WHERE code IN ('standard','silver','gold')
ORDER BY code;

-- 3. Matrice plan_features
\echo '-- 3. Matrice plan_features (nombre de fonctions actives par forfait)'
SELECT plan_code AS forfait, count(*) AS fonctions_actives
FROM public.plan_features
WHERE enabled = true
GROUP BY plan_code
ORDER BY plan_code;

-- 4. RLS activée sur les tables sensibles
\echo '-- 4. RLS activee sur les tables sensibles'
SELECT relname AS table_name,
       relrowsecurity AS rls_active
FROM pg_class
WHERE relnamespace = 'public'::regnamespace
  AND relname IN ('establishments','plans','plan_features','permissions',
                  'subscriptions','plan_upgrade_requests','quota_config',
                  'quota_reservations','audit_log')
ORDER BY relname;

-- 5. Policies RLS critiques (pas d'ecriture employe sur plan/permissions)
\echo '-- 5. Policies RLS critiques'
SELECT polname AS policy_name,
       polrelid::regclass AS table_name,
       polcmd AS commande,
       pg_get_expr(polqual, polrelid) AS using_clause,
       pg_get_expr(polwithcheck, polrelid) AS with_check_clause
FROM pg_policy
WHERE polrelid IN ('public.establishments'::regclass,
                   'public.permissions'::regclass)
ORDER BY polrelid::regclass::text, polname;

-- 6. Table plan_upgrade_requests présente (demandes de mise à niveau)
\echo '-- 6. Table demandes de mise a niveau'
SELECT to_regclass('public.plan_upgrade_requests') AS table_presente;

-- Fin
\echo '=== VERIFICATION TERMINEE ==='
