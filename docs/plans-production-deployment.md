# Dossier de déploiement Production — Corrections abonnements/forfaits

**Référence** : branche `fix/plans-subscriptions-source-unique`, SHA `25d2cb580096d6a0d664c8e70da1af64a38a3860`
**Base main** : `91ca219` (PR #18 mergée)
**Cible** : Production Supabase `nxmsqqoflskfajqrqddw` — **lecture seule jusqu'à GO explicite**

---

## 1. Migrations à appliquer en Production (ordre exact)

| Ordre | Migration | Objet | Rollback |
|-------|-----------|-------|----------|
| 1 | `0102_plan_source_unique_et_demandes_niveau.sql` | Source de vérité `plan_effectif()` / `my_plan()` ; `my_features()`/`has_feature()` alignés ; `plan_upgrade_requests` + demandes de mise à niveau | `scripts/plans/rollback-0102.sql` |
| 2 | `0103_fonctionnalitesPiloteesParForfait.sql` | Fonctionnalités = matrice `plan_features` (suppression intersection permissions) | `scripts/plans/rollback-0103.sql` |
| 3 | `0105_quotas_commerciaux_corriges.sql` | Quotas corrigés : Managers 1/3/5, Employés 2/4/25, Total 3/7/30 | `scripts/plans/rollback-0105.sql` |
| 4 | `0106_plan_effectif_retrogradation.sql` | `plan_effectif()` : rétrogradation vers STANDARD si aucun abonnement en vigueur | `scripts/plans/rollback-0106.sql` |
| 5 | `0108_rls_permissions_ecriture_manager.sql` | Écriture `public.permissions` réservée Manager/SA | `scripts/plans/rollback-0108.sql` |
| 6 | `0109_rls_establishment_plan_saas.sql` | Modification `establishments.plan` réservée SA (trigger) | `scripts/plans/rollback-0109.sql` |

**Remarques** :
- `0104` est déjà appliquée en Staging et remplacée par `0105` ; en Production, vérifier si `0104` est présente avant d'appliquer `0105`.
- `0107` n'est **pas une migration** : c'est le fichier de test `scripts/plans/test-0107-securite-7-profils.sql`.
- Exécuter chaque migration dans sa propre transaction (`psql -1`, `ON_ERROR_STOP=1`).
- En cas d'erreur, arrêter et appliquer les rollbacks dans l'ordre inverse.

---

## 2. Contrôles pré-déploiement (Production)

Avant toute migration, vérifier en lecture seule sur Production :

- [ ] `auth.instances` contient >= 1 ligne (sinon Auth bloqué — contacter le support Supabase).
- [ ] `public.plans` contient les 3 forfaits (standard, silver, gold).
- [ ] `public.plan_features` contient la matrice de référence.
- [ ] `public.admin_change_plan` et `public.admin_set_subscription` existent (sécurisées).
- [ ] Aucune migration 0092/0093 n'est rejouée.
- [ ] Sauvegarde Production récente et restaurable (exemple : `/Users/hind/backups/auto-dyali/avant-achats-p1-0097-0101-20261225T151659Z/prod.dump` ou équivalent récent).
- [ ] Compte PSR identifié en lecture seule (ne pas modifier).

Commandes de vérification (exemples) :
```sql
SELECT count(*) FROM auth.instances;
SELECT code, max_users, max_employees FROM public.plans ORDER BY code;
SELECT proname FROM pg_proc WHERE proname IN ('admin_change_plan','admin_set_subscription','plan_effectif','my_plan');
```

---

## 3. Contrôles post-déploiement (Production)

Après chaque migration, exécuter `scripts/plans/verify-plans.sql` (adapté Production) et :

- [ ] `plan_effectif()`, `my_plan()`, `my_features()`, `has_feature()` présentes.
- [ ] `verrou_plan_establissement` trigger présent sur `public.establishments`.
- [ ] `plan_upgrade_requests`, `quota_config`, `quota_reservations` présentes.
- [ ] RLS activée sur `establishments`, `plans`, `plan_features`, `permissions`, `plan_upgrade_requests`, `quota_config`, `quota_reservations`.
- [ ] Policies RLS : `permissions_saas_admin_write` avec `is_saas_admin()` en `with_check` ; `own_establishment_update` interdit `NEW.plan <> OLD.plan` sauf SA.
- [ ] Quotas : `max_users` = 1/3/5, `max_employees` = 2/4/25, total = 3/7/30.
- [ ] Compte PSR : `establishments.plan` inchangé (lecture seule, pas de modification).

---

## 4. Rollback complet (en cas d'échec)

Exécuter `scripts/plans/rollback-plans.sql` dans l'ordre :
1. `rollback-0109.sql` (trigger establishments.plan)
2. `rollback-0108.sql` (permissions écriture)
3. `rollback-0106.sql` (retrogradation expiration)
4. `rollback-0105.sql` (quotas commerciaux)
5. `rollback-0103.sql` (fonctionnalités = matrice)
6. `rollback-0102.sql` (source de vérité + demandes niveau)

Chaque rollback est dans sa propre transaction. Aucun rollback ne supprime de donnée métier.

---

## 5. Validation du compte PSR et des nouveaux établissements

**PSR** (Production, lecture seule uniquement) :
- [ ] Vérifier `establishments.plan` = valeur actuelle (ne pas modifier).
- [ ] Vérifier `subscriptions.plan_code` et `status`.
- [ ] Vérifier que `my_plan()` retourne le forfait réel (pas de déduction depuis `ai`/`workshop`/`multisite`).
- [ ] Ne PAS changer le forfait de PSR sans autorisation explicite distincte.

**Nouveaux établissements (validation post-déploiement)** :
- [ ] Créer un client STANDARD : 1 Manager + 2 Employés = 3 comptes, quotas respectés.
- [ ] Créer un client SILVER : 3 Managers + 4 Employés = 7 comptes, quotas respectés.
- [ ] Créer un client GOLD : 5 Managers + 25 Employés = 30 comptes, quotas respectés.
- [ ] Vérifier l'isolation des données et abonnements entre clients.
- [ ] Vérifier le changement de forfait indépendant pour chaque établissement.
- [ ] Vérifier qu'aucune logique spécifique à PSR n'est présente.

---

## 6. Procédure de surveillance après déploiement

- [ ] Surveiller les erreurs d'authentification GoTrue (aucun « Database error querying schema »).
- [ ] Surveiller les appels à `admin_change_plan` et `admin_traiter_demande_niveau` (audit via `public.audit_log`).
- [ ] Surveiller les refus de quotas (`reserve_member_quota_v2` retourne `ok = false`).
- [ ] Vérifier que `auth.instances` reste peuplée (pas de régression).
- [ ] En cas d'anomalie, appliquer le rollback complet et contacter le support Supabase.

---

## 7. Interdictions (à respecter strictement)

- Aucune modification des données Production avant GO explicite.
- Aucun changement de forfait PSR sans autorisation distincte.
- Aucun secret JWT dans les rapports ou les scripts.
- Aucun merge sur `main` sans GO explicite.
- Aucun déploiement GitHub Pages sans GO explicite.

---

## 8. Décision

Le déploiement Production ne peut être effectué que sur **GO explicite et distinct** du propriétaire du projet, après validation des contrôles pré-déploiement et confirmation que l'Auth STAGING est rétabli (tests navigateur réels réussis).
