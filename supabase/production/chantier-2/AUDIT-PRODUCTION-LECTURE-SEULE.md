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
| **0070** enum `caissier` | `user_role` = `saas_admin,manager,employee,client` → **`caissier` ABSENT**. Cast `'caissier'::public.user_role` en lecture seule échoue (`invalid input value for enum user_role: "caissier"`). `_intervention_actor_context` référence déjà `'caissier'`. | **À appliquer** : ajout additif de la valeur d'enum. |
| **0071** flux direct submit | `intervention_submit_to_cashier` = `soumise_manager` (corps `0065`, md5 `bade2b6e119197a9f8b715e06eceb615`) ; 0 fiche en `soumise_manager`/`validee`. | **À appliquer** : `CREATE OR REPLACE` avec le corps direct validé Staging (`terminee → a_encaisser`, md5 cible `c75bf921b26acae9d76b063f680b3ed8`), garde anti-fiches `0065`, ACL conservées. |
| **0066** contrôles stock | `insufficient_stock` présent dans `intervention_add_item` et `intervention_update_item` ; ACL conformes ; définitions identiques à Staging post-C2. | **Déjà effectif** — réapplication idempotente. |
| **0067** `GRANT SELECT permissions` | `authenticated` possède déjà `SELECT` sur `public.permissions` (`grant_select_permissions_authenticated = OUI`). | **Déjà effectif** — réapplication sans effet. |
| **0068 fiche** | 24/24 colonnes structurées présentes ; contraintes `clients_client_type_chk` et `vehicles_vehicle_type_chk` présentes ; 7 index présents ; `_normalize_plate` présente ; `intervention_create` 17 args, `intervention_update` 18 args ; anciennes signatures 4/5 args absentes ; aucune surcharge inattendue ; 0 valeur `client_type`/`vehicle_type` invalide ; 0 doublon de plaque normalisée. | **Déjà effectif** — réapplication additive idempotente. |
| **0068 data** | 0 ligne candidate sur tous les contrôles : `clients.ice`, `clients.phone_secondary`, `clients.client_type` (1 client déjà `particulier`, sans `notes`), 0 intervention, 0 véhicule. | **0 ligne modifiée attendue** — migration idempotente sans perte (`notes`/`description` conservés). |
| **0069 multi-timers** | `multi_timer` présent dans `intervention_timer_start` et `intervention_timer_resume` ; ACL conformes. | **Déjà effectif** — réapplication idempotente. |

## 3. Workflow `0065` présent en Production — décision et neutralisation par `0071`

- **Staging** : `0065` absente ; `intervention_submit_to_cashier` réalise le
  flux direct `terminee → a_encaisser` ; c'est ce parcours qui a été validé
  en réel par Playwright (10/10, plus parcours caissier réel) et par l'audit
  SQL Staging.
- **Production (avant paquet)** : `0065` **déjà appliquée** avant ce paquet :
  `intervention_submit_to_cashier` passe par `soumise_manager`
  (md5 prosrc `bade2b6e119197a9f8b715e06eceb615`) et les RPC
  `intervention_manager_validate` (md5 `4f036f922e475b0baf29ed4c89aa2588`) et
  `intervention_manager_refuse` (md5 `77b30618ba036ae2abd35c20c4e868c6`)
  existent. Les contraintes de statut/événements incluent les statuts `0065`.
- **Décision métier actée** : le parcours retenu est le **flux direct
  Employé → Caisse** (`terminee → a_encaisser`), pas `soumise_manager`.
- **Position du paquet C2** : `0071` remplace uniquement le corps de
  `intervention_submit_to_cashier` par celui validé Staging
  (md5 `c75bf921b26acae9d76b063f680b3ed8`) et refuse de s'appliquer si des
  fiches `soumise_manager`/`validee` existent (0 constatée). Aucune suppression
  de statut, de contrainte ni de RPC manager : les RPC manager restent
  présentes (contrôle postcheck #34), simplement plus déclenchées par le
  parcours normal. Le pré-contrôle constate l'état initial (`soumise_manager`)
  et le post-contrôle vérifie le flux direct restauré + ACL + RPC conservées.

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
| `intervention_manager_validate` | `4f036f922e475b0baf29ed4c89aa2588` |
| `intervention_manager_refuse` | `77b30618ba036ae2abd35c20c4e868c6` |

`intervention_submit_to_cashier` n'est plus un invariant inchangé : sa valeur
avant paquet est `bade2b6e119197a9f8b715e06eceb615` (`soumise_manager`) et sa
valeur cible après `0071` est `c75bf921b26acae9d76b063f680b3ed8` (flux direct
Staging), contrôlée par le postcheck (#32) avec ACL (#33). Les RPC manager
restent présentes (#34).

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
(`evidence/c2-prod-postcheck-avant-application-paquet7-20261218.log`) retourne :

- `0070_enum_caissier = ECHEC` ;
- `0071_submit_direct_restaure = ECHEC` ;
- les 33 autres contrôles structurels/ACL/invariants = `OK`
  (dont `0071_acl_submit_direct = OK` et
  `0065_rpcs_manager_conservees = OK`) ;
- `GLOBAL = ECHEC`, code de sortie `1`.

Cela confirme que le post-contrôle détecte effectivement la valeur d'enum
manquante et le flux `0065` non encore remplacé avant le GO, et n'est pas un
contrôle factice. Aucune écriture n'a été effectuée. Le journal de
pré-contrôle `evidence/c2-prod-precheck-paquet7-20261218.log` confirme
`PRECHECK_GLOBAL = OK`, `0071|submit_flux_actuel = soumise_manager (0065
préexistant — 0071 à appliquer)` et `0071|fiches_statut_0065_a_migrer = 0`.

## 7. Protections et limites

- Aucune écriture Production (pas de DDL/DML, pas de migration, pas de
  déploiement, pas de push).
- Worktree original, `achats-pro-recovery`, ACHATS PRO et sauvegardes locales
  (`/Users/hind/Documents/Default Project/auto-plus/.backups/swift-orchid-20261217-212126/`)
  non modifiés par cet audit.
- L'audit ne remplace pas la vérification Backup/PITR Supabase à effectuer au
  moment du GO final, ni la décision/le GO distinct sur l'addendum permissions
  `caissier` et la création séparée d'éventuels comptes caissier (hors
  migrations C2).
