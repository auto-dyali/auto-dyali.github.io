-- =============================================================================
-- PR #25 — 07_diagnostic_visibilite.sql  (SECTION 2 — diagnostic forfaits/visibilité IA)
--
-- LECTURE SEULE (BEGIN READ ONLY … ROLLBACK). Aucune écriture, aucune mutation.
-- Exécutable en Production, Staging ou base isolée de test — AVANT la migration
-- chatbot (tables chatbot absentes : verdicts config = N/A) ET APRÈS.
--
-- RÈGLES RÉELLES (lues dans la base via pg_get_functiondef — rien n'est inventé) :
--   chatbot_ai_autorise() = chatbot_est_manager_courant() AND has_feature('ai')
--   has_feature('ai')     = plan_features.enabled WHERE plan_code = plan_effectif(current_establishment_id())
--                           ET feature_key='ai'   (coalesce → false si ligne absente)
--   plan_effectif(e)      = plan_code de l'abonnement VALIDE de l'établissement :
--                           status IN ('active','trial'), current_period_end > now() (ou NULL),
--                           trial non expiré ; priorité active, puis current_period_end/started_at
--                           les plus récents ; FALLBACK 'standard' si aucun abonnement valide.
--                           ⚠ establishments.plan n'est PAS la source : abonnement uniquement.
--   chatbot_est_manager_courant() = profil actif role='manager' de l'utilisateur connecté
--                           dans current_establishment_id().
--   current_establishment_id() = établissement du profil actif de l'utilisateur connecté,
--                           établissement actif/non archivé/non suspendu, abonnement valide.
--   Edge chatbot-ai (action=generate) ajoute : ligne permissions(role='manager',
--   module='ai', can_view=true) + forfait has_feature('ai') (contrôle serveur)
--   + chatbot_ai_config existante + enabled=true et provider≠'local' (sinon
--   local_mode) + quota daily_limit.
--
-- DONNÉES RÉELLES (Staging, lecture du jour) : seul le plan 'gold' a plan_features.ai=true.
--
-- VERDICTS DISTINGUÉS (par ordre de cause racine) :
--   1. ABONNEMENT ACTIF MANQUANT     : aucun abonnement valide → plan_effectif='standard'
--   2. FORFAIT INCOMPATIBLE          : abonnement valide mais plan ≠ 'gold' (ai non inclus)
--   3. FONCTIONNALITÉ IA NON INCLUSE : plan='gold' mais ligne plan_features(gold,'ai')
--                                      absente ou enabled=false (données plans)
--   4. PERMISSION MANAGER ABSENTE    : aucun profil manager actif dans l'établissement
--   5. PERMISSION IA ABSENTE         : manager actif existe, mais pas de ligne
--                                      permissions(manager,'ai',can_view=true)
--   6. CHATBOT NON CONFIGURÉ         : pas de ligne chatbot_ai_config (edge → ai_not_configured)
--   7. CHATBOT DÉSACTIVÉ             : chatbot_ai_config.enabled=false (edge → local_mode)
--   8. ACCÈS AUTORISÉ                : toutes les gates serveur passées
--   NB : le verdict concerne l'ÉTABLISSEMENT (condition nécessaire). Le contrôle
--   individuel (compte connecté) est testé séparément avec les fonctions réelles.
-- =============================================================================

BEGIN READ ONLY;

\echo '=== DIAGNOSTIC VISIBILITÉ IA — par établissement (règles réelles, lecture seule) ==='

-- Le script fonctionne AVANT la migration chatbot (tables chatbot absentes :
-- verdicts config = N/A) ET APRÈS. Partie config conditionnée par \if psql.
SELECT (to_regclass('public.chatbot_ai_config') IS NOT NULL) AS cfg_ok \gset
\if :cfg_ok
WITH abonnement AS (           -- reproduction EXACTE de plan_effectif()
  SELECT DISTINCT ON (s.establishment_id)
         s.establishment_id, s.plan_code, s.status,
         s.current_period_end, s.trial_ends_at
    FROM public.subscriptions s
   WHERE s.status IN ('active','trial')
     AND (s.current_period_end IS NULL OR s.current_period_end > now())
     AND (s.status <> 'trial' OR s.trial_ends_at IS NULL OR s.trial_ends_at > now())
   ORDER BY s.establishment_id,
            CASE WHEN s.status = 'active' THEN 0 ELSE 1 END,
            s.current_period_end DESC NULLS LAST,
            s.started_at DESC,
            s.created_at DESC
),
base AS (
  SELECT
    e.id                          AS etab_id,
    e.name                        AS etab_nom,
    e.plan                        AS plan_historique,
    a.plan_code                   AS plan_effectif_calc,
    COALESCE(a.plan_code,'standard') = 'gold' AS plan_gold,
    COALESCE(pf.enabled, false)   AS feature_ai,
    (SELECT count(*) FROM public.profiles p
      WHERE p.establishment_id = e.id AND p.role = 'manager'
        AND COALESCE(p.is_active, true))                     AS nb_managers_actifs,
    (SELECT count(*) FROM public.permissions x
      WHERE x.establishment_id = e.id AND x.role = 'manager'
        AND x.module = 'ai' AND x.can_view = true)           AS nb_perm_ia,
    cfg.enabled                   AS chatbot_active,
    (cfg.establishment_id IS NOT NULL) AS chatbot_configure,
    a.status                      AS statut_abonnement
  FROM public.establishments e
  LEFT JOIN abonnement a              ON a.establishment_id = e.id
  LEFT JOIN public.plan_features pf   ON pf.plan_code = COALESCE(a.plan_code,'standard')
                                     AND pf.feature_key = 'ai'
  LEFT JOIN public.chatbot_ai_config cfg ON cfg.establishment_id = e.id
  WHERE COALESCE(e.is_active, true)
    AND e.archived_at IS NULL
    AND e.suspended_at IS NULL
)
SELECT
  etab_id,
  etab_nom,
  plan_historique,
  plan_effectif_calc,
  statut_abonnement,
  feature_ai::text,
  nb_managers_actifs,
  nb_perm_ia,
  COALESCE(chatbot_active, true)::text AS chatbot_active,
  CASE
    WHEN plan_effectif_calc IS NULL
         OR statut_abonnement IS NULL                 THEN 'ABONNEMENT ACTIF MANQUANT'
    WHEN NOT plan_gold                                THEN 'FORFAIT INCOMPATIBLE'
    WHEN NOT feature_ai                               THEN 'FONCTIONNALITÉ IA NON INCLUSE'
    WHEN nb_managers_actifs = 0                       THEN 'PERMISSION MANAGER ABSENTE'
    WHEN nb_perm_ia = 0                               THEN 'PERMISSION IA ABSENTE'
    WHEN chatbot_configure IS NOT TRUE                THEN 'CHATBOT NON CONFIGURÉ'
    WHEN chatbot_active IS NOT TRUE                   THEN 'CHATBOT DÉSACTIVÉ'
    ELSE 'ACCÈS AUTORISÉ'
  END AS verdict
FROM base
ORDER BY verdict, etab_nom;
\else
\echo '(chatbot_ai_config absente : base PRÉ-migration chatbot — verdicts config = N/A)'
WITH abonnement AS (
  SELECT DISTINCT ON (s.establishment_id)
         s.establishment_id, s.plan_code, s.status,
         s.current_period_end, s.trial_ends_at
    FROM public.subscriptions s
   WHERE s.status IN ('active','trial')
     AND (s.current_period_end IS NULL OR s.current_period_end > now())
     AND (s.status <> 'trial' OR s.trial_ends_at IS NULL OR s.trial_ends_at > now())
   ORDER BY s.establishment_id,
            CASE WHEN s.status = 'active' THEN 0 ELSE 1 END,
            s.current_period_end DESC NULLS LAST,
            s.started_at DESC,
            s.created_at DESC
),
base AS (
  SELECT
    e.id                          AS etab_id,
    e.name                        AS etab_nom,
    e.plan                        AS plan_historique,
    a.plan_code                   AS plan_effectif_calc,
    COALESCE(a.plan_code,'standard') = 'gold' AS plan_gold,
    COALESCE(pf.enabled, false)   AS feature_ai,
    (SELECT count(*) FROM public.profiles p
      WHERE p.establishment_id = e.id AND p.role = 'manager'
        AND COALESCE(p.is_active, true))                     AS nb_managers_actifs,
    (SELECT count(*) FROM public.permissions x
      WHERE x.establishment_id = e.id AND x.role = 'manager'
        AND x.module = 'ai' AND x.can_view = true)           AS nb_perm_ia,
    a.status                      AS statut_abonnement
  FROM public.establishments e
  LEFT JOIN abonnement a              ON a.establishment_id = e.id
  LEFT JOIN public.plan_features pf   ON pf.plan_code = COALESCE(a.plan_code,'standard')
                                     AND pf.feature_key = 'ai'
  WHERE COALESCE(e.is_active, true)
    AND e.archived_at IS NULL
    AND e.suspended_at IS NULL
)
SELECT
  etab_id,
  etab_nom,
  plan_historique,
  plan_effectif_calc,
  statut_abonnement,
  feature_ai::text,
  nb_managers_actifs,
  nb_perm_ia,
  'N/A (pré-migration)' AS chatbot_active,
  CASE
    WHEN plan_effectif_calc IS NULL
         OR statut_abonnement IS NULL                 THEN 'ABONNEMENT ACTIF MANQUANT'
    WHEN NOT plan_gold                                THEN 'FORFAIT INCOMPATIBLE'
    WHEN NOT feature_ai                               THEN 'FONCTIONNALITÉ IA NON INCLUSE'
    WHEN nb_managers_actifs = 0                       THEN 'PERMISSION MANAGER ABSENTE'
    WHEN nb_perm_ia = 0                               THEN 'PERMISSION IA ABSENTE'
    ELSE 'ACCÈS AUTORISÉ (pré-migration : config à créer après migration)'
  END AS verdict
FROM base
ORDER BY verdict, etab_nom;
\endif

\echo ''
\echo '=== RÉSUMÉ DES CAUSES (nombre d''établissements par verdict) ==='

SELECT (to_regclass('public.chatbot_ai_config') IS NOT NULL) AS cfg_ok \gset
\if :cfg_ok
WITH abonnement AS (
  SELECT DISTINCT ON (s.establishment_id)
         s.establishment_id, s.plan_code, s.status
    FROM public.subscriptions s
   WHERE s.status IN ('active','trial')
     AND (s.current_period_end IS NULL OR s.current_period_end > now())
     AND (s.status <> 'trial' OR s.trial_ends_at IS NULL OR s.trial_ends_at > now())
   ORDER BY s.establishment_id,
            CASE WHEN s.status = 'active' THEN 0 ELSE 1 END,
            s.current_period_end DESC NULLS LAST,
            s.started_at DESC,
            s.created_at DESC
),
base AS (
  SELECT
    COALESCE(a.plan_code,'standard') = 'gold' AS plan_gold,
    COALESCE(pf.enabled, false)               AS feature_ai,
    (SELECT count(*) FROM public.profiles p
      WHERE p.establishment_id = e.id AND p.role = 'manager'
        AND COALESCE(p.is_active, true))      AS nb_managers_actifs,
    (SELECT count(*) FROM public.permissions x
      WHERE x.establishment_id = e.id AND x.role = 'manager'
        AND x.module = 'ai' AND x.can_view = true) AS nb_perm_ia,
    (cfg.establishment_id IS NOT NULL)        AS chatbot_configure,
    COALESCE(cfg.enabled, true)               AS chatbot_active,
    a.status                                  AS statut_abonnement
  FROM public.establishments e
  LEFT JOIN abonnement a            ON a.establishment_id = e.id
  LEFT JOIN public.plan_features pf ON pf.plan_code = COALESCE(a.plan_code,'standard')
                                   AND pf.feature_key = 'ai'
  LEFT JOIN public.chatbot_ai_config cfg ON cfg.establishment_id = e.id
  WHERE COALESCE(e.is_active, true)
    AND e.archived_at IS NULL
    AND e.suspended_at IS NULL
)
SELECT verdict, count(*) AS nb_etablissements
FROM (
  SELECT CASE
    WHEN statut_abonnement IS NULL          THEN 'ABONNEMENT ACTIF MANQUANT'
    WHEN NOT plan_gold                      THEN 'FORFAIT INCOMPATIBLE'
    WHEN NOT feature_ai                     THEN 'FONCTIONNALITÉ IA NON INCLUSE'
    WHEN nb_managers_actifs = 0             THEN 'PERMISSION MANAGER ABSENTE'
    WHEN nb_perm_ia = 0                     THEN 'PERMISSION IA ABSENTE'
    WHEN chatbot_configure IS NOT TRUE      THEN 'CHATBOT NON CONFIGURÉ'
    WHEN chatbot_active IS NOT TRUE         THEN 'CHATBOT DÉSACTIVÉ'
    ELSE 'ACCÈS AUTORISÉ'
  END AS verdict
  FROM base
) v
GROUP BY verdict
ORDER BY nb_etablissements DESC, verdict;
\else
WITH abonnement AS (
  SELECT DISTINCT ON (s.establishment_id)
         s.establishment_id, s.plan_code, s.status
    FROM public.subscriptions s
   WHERE s.status IN ('active','trial')
     AND (s.current_period_end IS NULL OR s.current_period_end > now())
     AND (s.status <> 'trial' OR s.trial_ends_at IS NULL OR s.trial_ends_at > now())
   ORDER BY s.establishment_id,
            CASE WHEN s.status = 'active' THEN 0 ELSE 1 END,
            s.current_period_end DESC NULLS LAST,
            s.started_at DESC,
            s.created_at DESC
),
base AS (
  SELECT
    COALESCE(a.plan_code,'standard') = 'gold' AS plan_gold,
    COALESCE(pf.enabled, false)               AS feature_ai,
    (SELECT count(*) FROM public.profiles p
      WHERE p.establishment_id = e.id AND p.role = 'manager'
        AND COALESCE(p.is_active, true))      AS nb_managers_actifs,
    (SELECT count(*) FROM public.permissions x
      WHERE x.establishment_id = e.id AND x.role = 'manager'
        AND x.module = 'ai' AND x.can_view = true) AS nb_perm_ia,
    a.status                                  AS statut_abonnement
  FROM public.establishments e
  LEFT JOIN abonnement a            ON a.establishment_id = e.id
  LEFT JOIN public.plan_features pf ON pf.plan_code = COALESCE(a.plan_code,'standard')
                                   AND pf.feature_key = 'ai'
  WHERE COALESCE(e.is_active, true)
    AND e.archived_at IS NULL
    AND e.suspended_at IS NULL
)
SELECT verdict, count(*) AS nb_etablissements
FROM (
  SELECT CASE
    WHEN statut_abonnement IS NULL          THEN 'ABONNEMENT ACTIF MANQUANT'
    WHEN NOT plan_gold                      THEN 'FORFAIT INCOMPATIBLE'
    WHEN NOT feature_ai                     THEN 'FONCTIONNALITÉ IA NON INCLUSE'
    WHEN nb_managers_actifs = 0             THEN 'PERMISSION MANAGER ABSENTE'
    WHEN nb_perm_ia = 0                     THEN 'PERMISSION IA ABSENTE'
    ELSE 'ACCÈS AUTORISÉ (pré-migration)'
  END AS verdict
  FROM base
) v
GROUP BY verdict
ORDER BY nb_etablissements DESC, verdict;
\endif

\echo ''
\echo '=== DONNÉES PLANS (plan_features.ai par plan — règle commerciale réelle) ==='
SELECT pf.plan_code, pf.feature_key, pf.enabled
FROM public.plan_features pf
WHERE pf.feature_key = 'ai'
ORDER BY pf.plan_code;

\echo ''
\echo '=== RAPPEL : gate INDIVIDUELLE (compte connecté) — non testable ici (auth.uid requis). ==='
\echo '=== Elle est validée par test isolé avec les fonctions réelles : chatbot_ai_autorise(). ==='

ROLLBACK;
