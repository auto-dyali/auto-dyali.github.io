# AUTO D — Compte-rendu d'application du GO (12/12/2026)

> **GO reçu du propriétaire** : « go et quand tu fais un test staging passe en production ».
> Interprétation appliquée : application sur **Staging**, vérification complète,
> puis, conditions réunies, application identique sur **Production**.
> Chaque application s'est faite migration par migration, dans **une seule
> transaction**, avec sauvegarde préalable de l'état et contrôle postérieur.

---

## 1. Migrations appliquées

| # | Migration | Staging | Production | Contenu |
|---|---|---|---|---|
| 1 | `0046_subscriptions_lifecycle` | ✅ 12:16 UTC | ✅ | `subscriptions.updated_at` + NOT NULL + trigger `subscriptions_touch_updated_at` ; `admin_renew/reactivate/expire_subscription` en `jsonb` avec audit ; **`subscriptions_audit` recréée sur Staging** (absente — 0026 jamais appliquée intégralement), à l'identique de Production. |
| 2 | `0045_super_admin_accounts_actions` | ✅ 12:20 UTC | ✅ | Policy `saas_admin_insert_profiles` ; `admin_update_member_account` ; `admin_delete_member_account` (fiche `employees` conservée détachée, **toutes les FK applicatives vers `auth.users` anonymisées**, auto-suppression refusée) ; `admin_archive_establishment` ; `get_my_security_state()` enrichi (`is_active`, suspension établissement) ; retrait éventuel de la surcharge legacy de purge. |
| 3 | `0040_admin_set_subscription_upsert` | ✅ 12:22 UTC | ✅ | `admin_set_subscription` en UPSERT : la **création initiale** d'un abonnement fonctionne (fin du « Abonnement introuvable »). |
| 4 | `0047_storage_quota_and_usage` | ✅ 12:25 UTC | ✅ | Registre `establishment_storage_files` (7 catégories), RLS **sans policy DELETE**, `register_/retire_establishment_storage_file`, `establishment_storage_used_bytes`, `establishment_storage_status` avec alertes 80/95 % et `suppression_automatique:false`. |
| 5 | `0048_production_missing_admin_rpcs` | — (déjà présentes) | ✅ | Portage ciblé des **3 RPC absentes de Production** : `admin_get_abonne_details`, `admin_update_establishment` (18 paramètres), `admin_set_permissions`. Définitions = remediation_075 (versions Staging), avec parenthésage corrigé et tri portable `created_at`. |

Ordre respecté : **0046 → 0045 → 0040 → 0047 → 0048**.

## 2. Écarts de schéma découverts et traités pendant l'application

| Écart | Environnement | Traitement |
|---|---|---|
| `subscriptions_audit` absente | Staging | Créée par 0046 §1bis, à l'identique de Production (contraintes, index, RLS `subscriptions_audit_saas_admin` + `subscriptions_audit_tenant`). |
| `support_tickets` / `ticket_messages` / `crm_leads` absentes | Staging | La boucle d'anonymisation de 0045 saute désormais table **et** colonne absentes (garde `to_regclass` + `information_schema`) ; le précheck les liste en informatif. |
| `RAISE` contenant « 95 % » | 0047 | `%` non échappé → `%%` (transaction annulée avant correction : **rien n'avait été écrit**). |
| Parenthésage invalide dans `admin_get_abonne_details` (hérité de remediation_075 : `FROM` hors de la sous-requête) | 0048 | Réécrit avec des sous-requêtes correctes. |
| Vérification interne trop stricte (signature) | 0048 | Remplacée par `to_regprocedure` (résolution par types nus). |

Chaque erreur a **annulé la transaction** : aucun état intermédiaire n'a été
laissé sur l'un ou l'autre environnement.

## 3. Contrôles exécutés (preuves)

**Préchecks (lecture seule) — verts sur Staging ET Production :**
0040, 0045, 0046, 0047, 0048.

**Applications Staging** (`scripts/psql-write-staging.sh --go`) :
- 0046 : `0046 OK : updated_at + renouvellement/réactivation/expiration.` + inscription `schema_migrations` (version `0046_subscriptions_lifecycle`).
- 0045 : `0045 OK : actions comptes installées.` + inscription.
- 0040 : pré-contrôle OK, appliquée, inscription.
- 0047 : `0047 OK : registre, quotas, alertes 80/95 %%, aucune suppression automatique.` + inscription.

**Sauvegardes avant application (traçabilité)** :
`supabase/verification/auto-d/20261212151651_avant_0046_subscriptions_lifecycle.txt`
et `20261212152043_avant_0045_super_admin_accounts_actions.txt` (Staging) ;
`supabase/verification/auto-d/production/20261212*_avant_*.txt` (Production,
une par migration, avec empreinte du stock).

**Postchecks (lecture seule) — verts sur Staging ET Production :**
- `POSTCHECK 0046 OK : colonne, déclencheur, trois RPC, privilèges.`
- `POSTCHECK 0045 OK : fonctions, policy, suspension, conservation.`
- `POSTCHECK 0040 OK : UPSERT portables, garde Super Admin.`
- `POSTCHECK 0047 OK : registre, RLS, aucune suppression, seuils 80/95.`
- `POSTCHECK 0048 OK : trois RPC présentes, exécutables, portables.`

**Empreinte du stock** : inchangée après chaque migration Production
(contrôle automatique du script d'écriture — aucune donnée métier touchée).

## 4. État final vérifié (lecture seule)

**Production** : les 12 RPC appelées par l'interface existent et sont
exécutables par `authenticated` :
`admin_set_subscription` (jsonb), `admin_set_permissions`, `admin_get_abonne_details`,
`admin_update_establishment`, `admin_archive_establishment`, `admin_renew/reactivate/expire_subscription` (jsonb),
`admin_update_member_account`, `admin_delete_member_account`, `establishment_storage_status`,
`get_my_security_state` (+ `admin_update_manager`, purge, save_plan, features déjà présents).

- `subscriptions.updated_at` : présente (NOT NULL + trigger).
- `establishment_storage_files` : créée, RLS activée, **0 policy DELETE**.
- `get_my_security_state()` : renvoie `is_active`, `establishment_is_active`,
  `establishment_suspended_at` → la connexion refuse un compte/établissement suspendu.

**Staging** : mêmes vérifications, toutes vertes (postchecks §3).

**Seule RPC encore absente des deux environnements** : `add_product_barcode`
— elle appartient au chantier distinct « scan-barcode / gv5-97 » et **n'est pas
couverte par ce GO** (aucune migration préparée dans ce périmètre).

## 5. Ce qui reste à valider (exigences fonctionnelles, pas structurelles)

Ces points nécessitent des **comptes réels** et un **parcours utilisateur** :
ils ne peuvent pas être prouvés par du SQL.

1. Connexion refusée/rétablie après suspension/réactivation d'un manager (UI).
2. Modification et suppression de bout en bout d'un manager/employé via les
   menus (UI), y compris conservation présence/paie.
3. Double approbation de purge jouée par deux Super Admin distincts.
4. Création d'un abonnement depuis le studio (parcours complet).
5. Saisie des tarifs **sur Staging** (Prix Production déjà configurés).
6. Alertes stockage réellement mesurées : il faut **créer les buckets** et
   brancher les parcours d'upload sur `register_establishment_storage_file`
   (aucun bucket n'existe encore ; aucune donnée client n'a été créée).
7. Parcours d'invitation employé (identifiants de connexion) : inexistant.
8. `add_product_barcode` : chantier gv5-97 (hors périmètre).

## 6. Rollbacks disponibles (GO séparé, en ordre inverse)

`0048 → 0047 → 0040 → 0045 → 0046` dans `supabase/rollbacks/auto-d/`.
Rappels : 0047 détruit le registre d'occupation ; 0046 retire les RPC de cycle
de vie ; 0045 retire les fonctions comptes.

## 7. Déploiement du site

**Non effectué.** Le code UI (Go, quotas, menus, purge, studio) est commité
nulle part : `git status` reste « non commité » sur la branche `main`
(HEAD `6fd2936`). Le déploiement GitHub Pages exige un **GO de commit/push**.

## 8. Tests locaux après application

`npm test` : **272/272** (rejoué après application, sans régression).
