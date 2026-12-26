# Dossier de déploiement Production — Corrections abonnements/forfaits

**Branche** : `fix/plans-subscriptions-source-unique`
**Base de référence mission** : `25d2cb580096d6a0d664c8e70da1af64a38a3860`
**Base main** : `91ca219dc6a33d827d965e56745dc790cc370658` (PR #18 mergée — achats P1)
**Cible** : Production Supabase `nxmsqqoflskfajqrqddw` — **lecture seule jusqu'à GO explicite**

---

## 0. État réel vérifié de la Production (lecture seule, aucun changement)

Constats exécutés en lecture seule (`default_transaction_read_only=on`) :

- `public.plans` : `max_users` = `standard 3`, `silver 7`, `gold 30` ; **colonne `max_employees` absente**.
  ⇒ **`0104` n'est pas appliquée en Production** ; `0105` ne peut pas s'exécuter sans `0104` (elle met à jour `max_employees`).
- `public.plan_features` : `standard 11`, `silver 27`, `gold 31` ; **`silver.ai = true`** en Production
  ⇒ la matrice de référence doit être ramenée à `silver 23` (corrigé par `0104`).
- Fonctions/objets absents : `plan_effectif`, `my_plan`, `plan_upgrade_requests`, trigger `trg_etablissement_plan`, fonction `verrou_plan_etablissement`.
- Présents avant déploiement : `admin_change_plan`, policies `permissions_tenant_select`, `permissions_tenant_write`, `permissions_saas_admin_write`.
- **Compte PSR** : `establishments.plan = silver`, abonnement `subscriptions.plan_code/status = silver:active` (5 établissements au total).
- GoTrue Production : `/auth/v1/health` et `/auth/v1/settings` HTTP 200 (`v2.200.0`) ; `auth.instances` = 0 ligne (normal, identique STAGING) ; 8 comptes `auth.users`.

**Aucune écriture Production n'a été effectuée.**

---

## 1. SQL exact à appliquer en Production — ordre impératif

**7 migrations**, dans cet ordre exact (ne pas sauter `0104`, ne pas inclure `0107`) :

| Ordre | Migration | Objet | Rollback |
|-------|-----------|-------|----------|
| 1 | `supabase/migrations/0102_plan_source_unique_et_demandes_niveau.sql` | Source de vérité `plan_effectif()` / `my_plan()` ; alignement `my_features()`/`has_feature()` ; table `plan_upgrade_requests` + RPC de demande/traitement | `scripts/plans/rollback-0102.sql` |
| 2 | `supabase/migrations/0103_fonctionnalitesPiloteesParForfait.sql` | Fonctionnalités = matrice `plan_features` (suppression de l'intersection permissions) | `scripts/plans/rollback-0103.sql` |
| 3 | `supabase/migrations/0104_quotas_plans_limites_roles.sql` | Ajoute `plans.max_employees` ; corrige `silver.ai = false` (matrice SILVER 23) | Restauration Production spécifique (voir §4) |
| 4 | `supabase/migrations/0105_quotas_commerciaux_corriges.sql` | Quotas commerciaux : Managers 1/3/5, Employés 2/4/25, Total 3/7/30 | `scripts/plans/rollback-0105.sql` |
| 5 | `supabase/migrations/0106_plan_effectif_retrogradation.sql` | `plan_effectif()` retombe sur STANDARD si aucun abonnement en vigueur | `scripts/plans/rollback-0106.sql` |
| 6 | `supabase/migrations/0108_rls_permissions_ecriture_manager.sql` | Écriture `public.permissions` réservée Manager/SA | `scripts/plans/rollback-0108.sql` |
| 7 | `supabase/migrations/0109_rls_establishment_plan_saas.sql` | Modification `establishments.plan` réservée Super Admin (trigger) | `scripts/plans/rollback-0109.sql` |

**Notes** :
- `0107` n'est **pas une migration** : c'est le test `scripts/plans/test-0107-securite-7-profils.sql`.
- `0104` est déjà appliquée en STAGING ; elle est **indispensable** en Production (colonne `max_employees` + correction `silver.ai`).
- Chaque migration est exécutée dans **sa propre transaction** (`psql --single-transaction`), avec `ON_ERROR_STOP=1`. En cas d'échec, la migration en cours est annulée ; appliquer le rollback (§4) avant toute reprise.
- Aucune migration 0092/0093 n'est rejouée.
- Ne jamais exécuter ces migrations sans **GO explicite et distinct** du propriétaire.

### Commandes exactes (à lancer uniquement après GO explicite)

```bash
export PGHOST=aws-0-eu-west-1.pooler.supabase.com
export PGPORT=6543
export PGDATABASE=postgres
export PGUSER=postgres.nxmsqqoflskfajqrqddw
# PGPASSWORD lu depuis ~/.pgpass (jamais affiché ni écrit dans un fichier du dépôt)

for f in \
  supabase/migrations/0102_plan_source_unique_et_demandes_niveau.sql \
  supabase/migrations/0103_fonctionnalitesPiloteesParForfait.sql \
  supabase/migrations/0104_quotas_plans_limites_roles.sql \
  supabase/migrations/0105_quotas_commerciaux_corriges.sql \
  supabase/migrations/0106_plan_effectif_retrogradation.sql \
  supabase/migrations/0108_rls_permissions_ecriture_manager.sql \
  supabase/migrations/0109_rls_establishment_plan_saas.sql
do
  echo ">> Application de $f"
  psql -X --no-password --single-transaction -v ON_ERROR_STOP=1 -f "$f" || break
done
```

---

## 2. Contrôles pré-déploiement (Production, lecture seule)

À exécuter et archiver **avant** le GO :

- [ ] Sauvegarde logique Production récente, vérifiée restaurable (exigence bloquante).
- [ ] `auth.instances` = 0 (normal) et GoTrue `/auth/v1/health` = 200 (ne pas conclure à un blocage sur `auth.instances`).
- [ ] `plans` : `max_users` = 3/7/30, `max_employees` absente (état attendu avant `0104`).
- [ ] `plan_features` : standard 11, silver 27 (`silver.ai=true`), gold 31 (état attendu avant `0104`).
- [ ] `plan_upgrade_requests`, `plan_effectif`, `my_plan`, `trg_etablissement_plan` absents (confirme que 0102→0109 ne sont pas déjà appliquées).
- [ ] Noter l'état du compte PSR en lecture seule : `plan=silver`, abonnement `silver:active` (ne rien modifier).
- [ ] Aucune migration 0092/0093 en attente/rejeu.

Requêtes de contrôle :

```sql
-- Quotas et colonne max_employees (doit être absente avant déploiement)
SELECT column_name FROM information_schema.columns
 WHERE table_schema='public' AND table_name='plans'
   AND column_name IN ('max_users','max_employees');
SELECT code, max_users FROM public.plans
 WHERE code IN ('standard','silver','gold') ORDER BY code;

-- Matrice attendue avant 0104 : silver = 27 avec silver.ai = true
SELECT plan_code, count(*) FILTER (WHERE enabled) AS actives
  FROM public.plan_features GROUP BY plan_code ORDER BY plan_code;
SELECT enabled FROM public.plan_features
 WHERE plan_code='silver' AND feature_key='ai';

-- Objets attendus absents avant déploiement
SELECT to_regprocedure('public.plan_effectif(uuid)') AS plan_effectif,
       to_regprocedure('public.my_plan()') AS my_plan,
       to_regclass('public.plan_upgrade_requests') AS demandes,
       EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='trg_etablissement_plan') AS trigger_plan;

-- Compte PSR (lecture seule, ne pas modifier)
SELECT e.id, e.plan AS forfait_etablissement
  FROM public.establishments e
 WHERE e.name ILIKE '%PSR%' OR e.slug ILIKE '%psr%';
SELECT establishment_id, plan_code, status, current_period_end
  FROM public.subscriptions
 WHERE establishment_id IN
       (SELECT id FROM public.establishments WHERE name ILIKE '%PSR%' OR slug ILIKE '%psr%');
```

---

## 3. Contrôles post-déploiement (Production, lecture seule)

Exécuter `scripts/plans/verify-plans.sql` (lecture seule, valable STAGING/Production) puis vérifier :

- [ ] Fonctions présentes : `plan_effectif`, `my_plan`, `my_features`, `has_feature`, `demander_mise_a_niveau`, `admin_traiter_demande_niveau`, `reserve_member_quota_v2`, `admin_change_plan`, `verrou_plan_etablissement`.
- [ ] Trigger `trg_establissement_plan` présent sur `public.establishments`.
- [ ] Table `plan_upgrade_requests` présente ; RLS active sur `establishments`, `plans`, `plan_features`, `permissions`, `subscriptions`, `plan_upgrade_requests`, `quota_config`, `quota_reservations`, `audit_log`.
- [ ] Quotas exacts : `max_users` 1/3/5 ; `max_employees` 2/4/25 ; total 3/7/30.
- [ ] Matrice `plan_features` : STANDARD 11, SILVER 23 (`silver.ai=false`), GOLD 31.
- [ ] Policies : `permissions_tenant_write` réservée Manager/SA ; `own_establishment_update` + trigger bloquent toute modification de `plan` par non-SA.
- [ ] **Compte PSR inchangé** : `establishments.plan = silver`, abonnement `silver:active` ; aucun UPDATE effectué sur PSR. Contrôle lecture seule : `SELECT public.plan_effectif(<id_psr>)` doit retourner `silver`.
- [ ] Aucune erreur dans `psql` (chaque migration terminée sur `COMMIT`).

Requêtes complémentaires :

```sql
SELECT public.plan_effectif(id) AS forfait_effectif
  FROM public.establishments
 WHERE name ILIKE '%PSR%' OR slug ILIKE '%psr%';  -- attendu : silver

SELECT plan_code, count(*) FILTER (WHERE enabled) AS actives
  FROM public.plan_features GROUP BY plan_code ORDER BY plan_code; -- 11 / 23 / 31
```

---

## 4. Rollback complet Production

**Important** : ne pas utiliser `scripts/plans/rollback-0104.sql` en Production. Ce rollback
restaure `max_users=5` pour tous et laisse `silver.ai=false`, ce qui ne correspond pas à
l'état pré-déploiement Production constaté (`max_users=3/7/30`, pas de `max_employees`,
`silver.ai=true`). Utiliser la restauration Production spécifique ci-dessous à l'étape 5.

Appliquer dans l'ordre exact, chaque étape dans sa propre transaction :

1. `scripts/plans/rollback-0109.sql` — supprime le trigger et la fonction de verrouillage, restaure les policies `establishments`.
2. `scripts/plans/rollback-0108.sql` — restaure la policy d'écriture ouverte `permissions_tenant_write`.
3. `scripts/plans/rollback-0106.sql` — restaure `plan_effectif()` version 0102 (repli sur `establishments.plan`).
4. `scripts/plans/rollback-0105.sql` — restaure les quotas post-0104 (`max_users` 3/7/30, `max_employees` 5/15/50).
5. **Restauration Production spécifique de `0104`** — annule `0104` en revenant exactement à l'état pré-déploiement :
   ```sql
   BEGIN;
   ALTER TABLE public.plans DROP COLUMN IF EXISTS max_employees;
   UPDATE public.plans
      SET max_users = CASE code
                        WHEN 'standard' THEN 3
                        WHEN 'silver'   THEN 7
                        WHEN 'gold'     THEN 30
                      END,
          updated_at = now()
    WHERE code IN ('standard','silver','gold');
   UPDATE public.plan_features
      SET enabled = true
    WHERE plan_code = 'silver' AND feature_key = 'ai';
   COMMIT;
   ```
6. `scripts/plans/rollback-0103.sql` — restaure `my_features()`/`has_feature()` avec intersection permissions.
7. `scripts/plans/rollback-0102.sql` — restaure les anciennes fonctions et supprime `plan_upgrade_requests` + RPC ajoutées.

Commandes (uniquement en cas d'échec après GO, ou test de rollback autorisé) :

```bash
for f in \
  scripts/plans/rollback-0109.sql \
  scripts/plans/rollback-0108.sql \
  scripts/plans/rollback-0106.sql \
  scripts/plans/rollback-0105.sql \
  scripts/plans/rollback-0103.sql \
  scripts/plans/rollback-0102.sql
do
  psql -X --no-password --single-transaction -v ON_ERROR_STOP=1 -f "$f" || break
done
# Puis exécuter le bloc SQL "Restauration Production spécifique de 0104" ci-dessus.
```

Le rollback ne supprime aucune donnée métier (établissements, profils, abonnements,
permissions). Le journal `audit_log` est conservé.

---

## 5. Validation du compte PSR et de plusieurs nouveaux établissements

### Compte PSR (Production, lecture seule — aucune modification)

- [ ] Avant déploiement : `plan=silver`, abonnement `silver:active` (déjà constaté).
- [ ] Après déploiement : `plan_effectif(<id_psr>)` = `silver` ; `establishments.plan` toujours `silver` ; aucun changement de forfait PSR.
- [ ] Ne **pas** exécuter `admin_change_plan`, `admin_set_subscription` ni `UPDATE ... plan` sur PSR.
- [ ] Vérifier que l'interface lira `my_plan()` et affichera SILVER (plus de déduction depuis `ai`/`workshop`/`multisite`).

### Nouveaux établissements (validation post-GO)

Validation déjà prouvée en STAGING par `scripts/plans/test-multi-clients.sql` (8 PASS :
création STANDARD/SILVER/GOLD, quotas, attribution auto, isolation RLS
`establishments`/`subscriptions`, changement indépendant, absence de logique PSR).

En Production, après GO uniquement, valider par création contrôlée de 3 établissements de
test (ou en transaction `BEGIN; ... ROLLBACK;` si le GO autorise cette validation) :

- [ ] Client STANDARD : forfait `standard`, quotas 1 Manager / 2 Employés / 3 total, 11 fonctions.
- [ ] Client SILVER : forfait `silver`, quotas 3 / 4 / 7, 23 fonctions (`ai=false`).
- [ ] Client GOLD : forfait `gold`, quotas 5 / 25 / 30, 31 fonctions (`ai=true`).
- [ ] Isolation : chaque manager ne voit que son établissement et son abonnement (RLS).
- [ ] Changement de forfait d'un client sans impact sur les autres.
- [ ] Nettoyage immédiat des données de validation (aucun résidu).

---

## 6. Surveillance après déploiement

- [ ] Supabase Dashboard > Logs > Postgres : aucune erreur sur les migrations et les RPC.
- [ ] Logs Auth : aucune recrudescence de « Database error querying schema » ; GoTrue `/auth/v1/health` = 200.
- [ ] Logs API/PostgREST : surveiller les 4xx/5xx sur `admin_change_plan`, `admin_traiter_demande_niveau`, `demander_mise_a_niveau`, `reserve_member_quota_v2`.
- [ ] `public.audit_log` : vérifier les actions `change_plan` et `demande_mise_a_niveau`/`traitement_demande_mise_a_niveau` ; aucune action inattendue sur PSR.
- [ ] Quota refusé : `reserve_member_quota_v2` retourne `{ok:false, error:...}` sans dépassement.
- [ ] Contrôle périodique : `plans` conserve 1/2/3, 3/4/7, 5/25/30 ; `plan_features` 11/23/31 ; trigger `trg_establissement_plan` présent.
- [ ] En cas d'anomalie : exécuter le rollback complet (§4) et contacter le support Supabase.

---

## 7. Interdictions (strictes)

- Aucune modification Production avant **GO explicite et distinct**.
- Aucun changement de forfait PSR.
- Aucun secret (JWT, mot de passe, service key, etc.) dans les rapports, scripts ou commits.
- Aucun merge sur `main` sans GO explicite.
- Aucun déploiement GitHub Pages sans GO explicite.
- Aucune modification manuelle des tables internes `auth.*`.

---

## 8. Décision

Le dépôt est prêt pour le GO final (code, migrations 0102→0109, dossier et scripts).
La validation navigateur réelle reste à exécuter avec des comptes de test réels avant le
merge/déploiement. Toute action Production (migrations, merge, Pages) reste soumise à un
**GO explicite et distinct** du propriétaire.
