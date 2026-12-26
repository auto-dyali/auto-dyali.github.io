-- AUTO DYALI — 0103 : Fonctionnalités pilotées par la matrice du forfait effectif
-- ---------------------------------------------------------------------------
-- Cause racine (cas PSR) : `my_features()` / `has_feature()` appliquaient
-- l'intersection « forfait ∩ permissions » (migration 0039 / identity_v2) :
-- dès qu'une establishment possède DES lignes dans `public.permissions`, seules
-- les fonctions explicitement accordées (can_view) sont actives. PSR ( Manager,
-- 10 lignes couvrant uniquement les modules de base) restait donc bloqué sur
-- les fonctionnalités « base » MÊME après passage du forfait en GOLD : le
-- changement de forfait ne se répercutait pas sur les fonctionnalités.
--
-- Exigence mission (§3) : « Les fonctionnalités doivent être déterminées par la
-- matrice plan_features du forfait effectivement actif. »
--
-- Correction : `my_features()` / `has_feature()` renvoient désormais
-- `plan_features[plan_effectif][feature].enabled`, SANS intersection avec
-- `public.permissions`. Le forfait (source de vérité 0102 : plan_effectif)
-- détermine seules les fonctionnalités/modules ouverts.
--
-- Ce que NOUS NE TOUCHONS PAS :
--   - la table `public.permissions` et sa RLS (zone d'analyse d'une autre
--     session) : inchangées ;
--   - `my_permissions()` (droits granulaires PAR RÔLE/UTILISATEUR) : inchangé —
--     il continue de piloter les ACTIONS (voir/créer/éditer/supprimer) par
--     rôle, distinct de l'ouverture d'un module ;
--   - le contrôle serveur premium : une fonction hors forfait reste refusée
--     (plan_features.enabled = false), donc « aucun accès premium non autorisé ».
--   - les quotas (plans.max_users/max_sites/storage_mb) : inchangés.
--
-- Additif/réversible : ne supprime aucune donnée, ne modifie aucune ACL/RLS.
-- Rollback : scripts/plans/rollback-0103.sql.

-- ---------------------------------------------------------------------------
-- my_features() : fonctionnalités du forfait effectif (matrice plan_features)
-- ---------------------------------------------------------------------------
create or replace function public.my_features()
returns table(feature_key text, enabled boolean)
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select pf.feature_key, pf.enabled
    from public.establishments e
    join public.plan_features pf on pf.plan_code = public.plan_effectif(e.id)
   where e.id = public.current_establishment_id();
$$;

comment on function public.my_features() is
  'Fonctionnalités du forfait EFFECTIF (plan_effectif), déterminées par la matrice plan_features. Sans intersection permissions (0103).';

revoke all on function public.my_features() from public;
grant execute on function public.my_features() to authenticated;

-- ---------------------------------------------------------------------------
-- has_feature() : MÊME règle (contrôle serveur d''accès à une fonctionnalité)
-- ---------------------------------------------------------------------------
create or replace function public.has_feature(p_feature text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select coalesce(
    (
      select pf.enabled
        from public.establishments e
        join public.plan_features pf on pf.plan_code = public.plan_effectif(e.id)
       where e.id = public.current_establishment_id()
         and pf.feature_key = p_feature
    ),
    false
  );
$$;

comment on function public.has_feature(text) is
  'Vrai si le forfait EFFECTIF (plan_effectif) inclut la fonctionnalité (matrice plan_features). Sans intersection permissions (0103). Contrôle serveur.';

revoke all on function public.has_feature(text) from public;
grant execute on function public.has_feature(text) to authenticated;

-- Fin de la migration 0103.
