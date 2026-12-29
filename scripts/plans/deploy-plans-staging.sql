-- ===========================================================================
-- AUTO DYALI — Déploiement des corrections abonnements (forfaits) sur STAGING
-- scripts/plans/deploy-plans-staging.sql
-- ===========================================================================
-- Prérequis :
--   * Connexion au projet STAGING `yocufscgninxiihwiepa` (lecture/écriture
--     autorisée, jamais Production `nxmsqqoflskfajqrqddw`).
--   * Aucun secret ni mot de passe en dur dans ce fichier (PGPASSWORD depuis
--     ~/.pgpass, jamais affiché).
--   * L'utilisateur connecté doit pouvoir exécuter les migrations (rôle
--     postgres du pooler ou service_role).
--
-- Ordre d'exécution (IMPORTANT, ne pas modifier) :
--   1. 0102_plan_source_unique_et_demandes_niveau.sql   (source de vérité,
--                                                              demandes niveau)
--   2. 0103_fonctionnalitesPiloteesParForfait.sql         (fonctionnalités =
--                                                              matrice plan)
--   3. 0105_quotas_commerciaux_corriges.sql               (quotas 1/2/3,
--                                                              3/4/7, 5/25/30)
--   4. 0106_plan_effectif_retrogradation.sql              (rétrogradation
--                                                              STD expiration)
--   5. 0108_rls_permissions_ecriture_manager.sql          (permissions écriture
--                                                              Manager/SA)
--   6. 0109_rls_establishment_plan_saas.sql               (forfait etabl. SA
--                                                              uniquement)
--   7. 0110_grant_anon_lecture_plans_publiques.sql        (lecture publique
--                                                              des plans via
--                                                              les policies RLS)
--
-- Remarques :
--   * 0104 est déjà appliquée en STAGING et est remplacée par 0105 ; on ne
--     la réapplique pas.
--   * 0107 n'est PAS une migration : c'est le fichier de test
--     scripts/plans/test-0107-securite-7-profils.sql.
--   * Chaque migration est exécutée dans sa propre transaction (psql -1).
--   * En cas d'erreur, ON_ERROR_STOP arrête le déploiement et la transaction
--     en cours est annulée (les migrations précédentes restent appliquées).
--   * Aucun push, merge ou déploiement Production n'est effectué par ce script.
--
-- Exécution :
--   psql --host=aws-0-eu-west-1.pooler.supabase.com --port=5432 \
--        --dbname=postgres --username=postgres.yocufscgninxiihwiepa \
--        --no-password -v ON_ERROR_STOP=1 -f scripts/plans/deploy-plans-staging.sql
-- ===========================================================================

\echo '=== DEPLOIEMENT ABONNEMENTS STAGING (yocufscgninxiihwiepa) ==='
\echo 'AUCUNE ECRITURE PRODUCTION. Aucune migration 0092/0093 rejouée.'
\echo ''

-- 0102 — Source de vérité du forfait + demandes de mise à niveau
\echo '>> Migration 0102 : source de vérité du forfait + demandes de niveau'
\i supabase/migrations/0102_plan_source_unique_et_demandes_niveau.sql

-- 0103 — Fonctionnalités pilotées par la matrice du forfait effectif
\echo '>> Migration 0103 : fonctionnalités = matrice plan_features (forfait)'
\i supabase/migrations/0103_fonctionnalitesPiloteesParForfait.sql

-- 0105 — Quotas commerciaux corrigés (remplace 0104 déjà appliquée)
\echo '>> Migration 0105 : quotas commerciaux 1/2/3, 3/4/7, 5/25/30'
\i supabase/migrations/0105_quotas_commerciaux_corriges.sql

-- 0106 — Rétrogradation vers STANDARD si aucun abonnement en vigueur
\echo '>> Migration 0106 : retrogradation STD apres expiration/suspension'
\i supabase/migrations/0106_plan_effectif_retrogradation.sql

-- 0108 — Sécurisation écriture permissions (Manager/SA uniquement)
\echo '>> Migration 0108 : RLS permissions ecriture reservee Manager/SA'
\i supabase/migrations/0108_rls_permissions_ecriture_manager.sql

-- 0109 — Forfait établissement : modification réservée au Super Admin
\echo '>> Migration 0109 : RLS establishments.plan reservee au SA'
\i supabase/migrations/0109_rls_establishment_plan_saas.sql

-- 0110 — GRANT EXECUTE de is_saas_admin() vers anon (lecture publique des plans)
\echo '>> Migration 0110 : grant execute is_saas_admin vers anon'
\i supabase/migrations/0110_grant_anon_lecture_plans_publiques.sql

\echo '=== DEPLOIEMENT TERMINE (aucune erreur si ON_ERROR_STOP n a pas arrete) ==='
\echo 'Verification : executer scripts/plans/verify-plans.sql'
