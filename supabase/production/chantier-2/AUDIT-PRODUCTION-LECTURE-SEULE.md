# AUDIT PRODUCTION — LECTURE SEULE (CHANTIER 2 AUTO DYALI)

**Date des constats : 2026-12-18** (pré-contrôle de référence :
`2026-12-18T09:06:17Z`).
**Cible : PRODUCTION `nxmsqqoflskfajqrqddw`** (Supabase, PostgreSQL 17.11).
**Mode : LECTURE SEULE STRICTE** — toutes les requêtes passent par
`scripts/psql-readonly.sh --ref=nxmsqqoflskfajqrqddw --allow-production`
(transaction explicite `BEGIN READ ONLY`, `ON_ERROR_STOP=1`) ou par le même
principe `BEGIN READ ONLY` pour la capture d'empreinte. **Aucune écriture,
aucun DDL, aucun DML, aucun déploiement n'a été effectué.** Le mot de passe
n'est jamais affiché ni journalisé.

Journal de pré-contrôle complet : `evidence/c2-prod-precheck-20261218.log`.

## 1. Dépendances et état général

| Contrôle | Constat Production |
|---|---|
| Tables requises (interventions, items, events, compteurs, produits, clients, véhicules, permissions, ventes, paiements, stock, employés, profils, établissements, work_orders) | toutes présentes (`tables_manquantes` vide) |
| Fonctions RPC requises (interventions, POS, `_intervention_actor_context`, `_intervention_recalc`, `create_pos_sale_v2`) | toutes présentes (`fonctions_manquantes` vide) |
| Type `products.stock` | `integer` en Production (`numeric` en Staging) — hors paquet, non modifié |
| RLS | activée sur toutes les tables C2 vérifiées (`tables_sans_rls` vide) |
| `public.permissions` | 21 lignes, toutes `manager` ; aucune ligne `employee` ni `caissier` ; `pos/can_edit` : 2 lignes `manager` |
| ACL exécution fonctions C2 | `anon` : aucune ; `authenticated` : toutes autorisées (`manquantes` vide) |

## 2. État par migration du paquet C2

| Migration | Constat réel Production | Conclusion |
|---|---|---|
| **0070** enum `caissier` | `user_role` = `saas_admin,manager,employee,client` → **`caissier` ABSENT**. Cast `'caissier'::public.user_role` en lecture seule échoue (`invalid input value for enum user_role: "caissier"`). `_intervention_actor_context` référence déjà `'caissier'`. | **À appliquer** : seule mutation fonctionnelle attendue. |
| **0066** contrôles stock | `insufficient_stock` présent dans `intervention_add_item` et `intervention_update_item` ; ACL conformes ; définitions identiques à Staging post-C2. | **Déjà effectif** — réapplication idempotente. |
| **0067** `GRANT SELECT permissions` | `authenticated` possède déjà `SELECT` sur `public.permissions` (`grant_select_permissions_authenticated = OUI`). | **Déjà effectif** — réapplication sans effet. |
| **0068 fiche** | 24/24 colonnes structurées présentes ; contraintes `clients_client_type_chk` et `vehicles_vehicle_type_chk` présentes ; 7 index présents ; `_normalize_plate` présente ; `intervention_create` 17 args, `intervention_update` 18 args ; anciennes signatures 4/5 args absentes ; aucune surcharge inattendue ; 0 valeur `client_type`/`vehicle_type` invalide ; 0 doublon de plaque normalisée. | **Déjà effectif** — réapplication additive idempotente. |
| **0068 data** | 0 ligne candidate sur tous les contrôles : `clients.ice`, `clients.phone_secondary`, `clients.client_type` (1 client déjà `particulier`, sans `notes`), 0 intervention, 0 véhicule. | **0 ligne modifiée attendue** — migration idempotente sans perte (`notes`/`description` conservés). |
| **0069 multi-timers** | `multi_timer` présent dans `intervention_timer_start` et `intervention_timer_resume` ; ACL conformes. | **Déjà effectif** — réapplication idempotente. |

## 3. Divergence majeure : `0065` déjà présente en Production

- **Staging** : `0065` absente ; `intervention_submit_to_cashier` réalise le
  flux direct `terminee → a_encaisser` ; c'est ce parcours qui a été validé
  en réel par Playwright (10/10) et par l'audit SQL Staging.
- **Production** : `0065` **déjà appliquée** avant ce paquet :
  `intervention_submit_to_cashier` passe par `soumise_manager`
  (md5 prosrc `bade2b6e119197a9f8b715e06eceb615`) et les RPC
  `intervention_manager_validate` (md5 `4f036f922e475b0baf29ed4c89aa2588`) et
  `intervention_manager_refuse` (md5 `77b30618ba036ae2abd35c20c4e868c6`)
  existent. Les contraintes de statut/événements incluent les statuts `0065`.
- **Conséquence** : en Production, le parcours réel attendu est
  `employé → terminee → soumise_manager → validation manager → a_encaisser →
  encaissement AUTO POS`, et non le transfert direct validé en Staging.
- **Position du paquet C2** : `0065` reste **exclue** du paquet ; aucun des 6
  fichiers ne touche `intervention_submit_to_cashier` ni les RPC manager. Le
  postcheck vérifie que leurs définitions restent strictement inchangées
  (md5 ci-dessus) et signale l'information `INFO_SOUMISE_MANAGER_0065`.
- **Décision requise** : le GO final doit accepter explicitement cette
  divergence (ou déclencher une action séparée hors paquet C2). La validation
  Staging directe ne couvre pas fonctionnellement la branche de validation
  manager `0065` ; un test de fumée dédié en Production (ou une validation
  Staging de `0065` distincte, hors périmètre de ce paquet) est recommandé
  avant de déclarer le parcours employé/manager validé en Production.

## 4. Invariants de fonctions hors paquet (md5 `prosrc`)

Relevés en lecture seule et contrôlés inchangés par le postcheck :

| Fonction | md5 `prosrc` Production |
|---|---|
| `_intervention_actor_context` | `cab972454d12119486f17694afa840d9` |
| `_intervention_recalc` | `2648829912e27e453ae80999d78c11c1` |
| `create_pos_sale_v2` | `12138d1d41282d25d7e32879159aad68` |
| `intervention_get_checkout_payload` | `7f8392fb6a7cfa564316c9fcce460e55` |
| `pos_checkout_intervention` | `ecd36d6b1fb2606a94c6e3a6f0aa849c` |
| `intervention_timer_finish` | `f3a873f6ea38baca9d4b7351a31a9155` |
| `intervention_submit_to_cashier` | `bade2b6e119197a9f8b715e06eceb615` |
| `intervention_manager_validate` | `4f036f922e475b0baf29ed4c89aa2588` |
| `intervention_manager_refuse` | `77b30618ba036ae2abd35c20c4e868c6` |

## 5. Empreinte métier relevée avant toute écriture

Relevé ponctuel du 2026-12-18 (le pré-contrôle au moment du GO fera foi) :

| Donnée | Valeur |
|---|---|
| `interventions` | 0 |
| `intervention_items` | 0 |
| `intervention_time_events` | 0 |
| `clients` | 1 |
| `vehicles` | 0 |
| `products` | 17 |
| `stock_total` | 150 |
| `stock_fingerprint` (md5) | `f38da2683d57d760b6f8fd81920b072f` |
| `sales` | 7 |
| `permissions` | 21 |

## 6. Preuve négative du post-contrôle avant application

`c2-prod-postcheck.sh` exécuté en lecture seule **avant** application
(`evidence/c2-prod-postcheck-avant-application-20261218.log`) retourne :

- `0070_enum_caissier = ECHEC` (seul contrôle en échec) ;
- les 32 autres contrôles structurels/ACL/invariants = `OK` ;
- `0065_workflow_preexistant = INFO_SOUMISE_MANAGER_0065` ;
- `GLOBAL = ECHEC`, code de sortie `1`.

Cela confirme que le post-contrôle détecte effectivement la valeur d'enum
manquante avant le GO et n'est pas un contrôle factice. Aucune écriture n'a
été effectuée.

## 7. Protections et limites

- Aucune écriture Production (pas de DDL/DML, pas de migration, pas de
  déploiement, pas de push).
- Worktree original, `achats-pro-recovery`, ACHATS PRO et sauvegardes locales
  (`/Users/hind/Documents/Default Project/auto-plus/.backups/swift-orchid-20261217-212126/`)
  non modifiés par cet audit.
- L'audit ne remplace pas la vérification Backup/PITR Supabase à effectuer au
  moment du GO final, ni la décision sur `0065` et sur les permissions
  `caissier` (hors migrations C2).
