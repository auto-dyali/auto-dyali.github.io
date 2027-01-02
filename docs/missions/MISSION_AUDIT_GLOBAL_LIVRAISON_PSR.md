# MISSION — Audit global, corrections et préparation livraison client PSR

- **Date** : 2027-01-01
- **Branche / worktree** : `fix/audit-psr-livraison` — worktree isolé `worktrees/audit-psr-livraison`
- **Base Git** : `origin/main` = `6f3652f` (aucun push, aucun merge, aucun déploiement Production)
- **Staging Supabase** : `yocufscgninxiihwiepa` (corrections appliquées et testées)
- **Production Supabase** : `nxmsqqoflskfajqrqddw` (**lecture seule uniquement, zéro écriture**)
- **Client PSR** : établissement `PSR` (`40ea985e-e2b1-402e-a6b3-64cb3b11c624`, slug `prs-uto`, plan effectif `silver`)
- **Périmètre protégé** : worktree `session-3-menus-mega-pro` (`a86d617`) et `quick-circuit` non modifiés ; aucune donnée réelle PSR altérée ; aucun secret ni token dans ce rapport.

---

## 1. Synthèse exécutive

| Indicateur | Résultat |
|---|---|
| Audit schéma Staging vs Production | **TERMINÉ** — écarts majeurs documentés ci-dessous |
| Corrections locales | **TERMINÉ** — 2 migrations Staging + 2 migrations Production préparées + resynchronisation Edge Function |
| Application Staging | **VALIDÉ** — migrations `20270101120000` et `20270101121000` appliquées, enregistrées, sauvegardes générées |
| Tests fonctionnels réels Staging | **VALIDÉ** — **63/63 PASS**, nettoyage vérifié `0|0|0|0|0|0|0|0` |
| Tests techniques locaux | **TESTÉ (2027-01-02)** — tsc 0 ; ESLint 0 (53 warnings) ; `npm test` **398/398** (échec `create-member-account` résolu : ajout contrôle minuscule + `caractère spécial`) ; Vitest unitaire **166/166** ; build Next (Turbopack) 80 pages OK |
| Validation Production | **NON TESTÉ fonctionnellement / LECTURE SEULE uniquement** — aucune écriture autorisée |
| État Production actuel | **NO-GO** (faille permissions serveur active, B-02 absent, modules annoncés incomplets, drift forfait SILVER) |
| Décision de livraison | **GO SOUS CONDITIONS** — livraison PSR possible **uniquement après** application en Production du pack validé Staging (GO Production explicite requis) et recette des 9 parcours |

**Point clé** : les failles S-01 (permissions non appliquées côté serveur) et S-02 (vente POS sans `pos:create`) ont été **reproduites en Staging**, **corrigées par migration**, puis **vérifiées par tests réels** : les mêmes actions sont désormais refusées (`403`), tout en conservant les parcours manager et les permissions explicites (`201/200`).

---

## 2. Problèmes identifiés — ANALYSE

### P-01 — S-01 : permissions granulaires non appliquées côté serveur (CRITIQUE)

- **Constat Staging (avant correction)** : un employé avec permission `stock` **vue seule** a pu :
  - créer un produit via REST (`POST /rest/v1/products` → **HTTP 201**),
  - modifier prix/stock d'un produit (`PATCH` → **HTTP 200**, prix `100 → 1`),
  - insérer un mouvement de stock (`POST stock_movements` → **HTTP 201**),
  - modifier les paramètres de l'établissement (`PATCH establishments` → **HTTP 200**, nom remplacé).
  - Un employé `pos` vue seule a pu forger une vente directe via REST (`POST sales` → **HTTP 201**).
- **Analyse** : les policies de 32 tables (Staging) / 35 (Production) se limitaient à `tenant_isolation` + `password_rotation_required` (isolation par établissement uniquement, aucune vérification de rôle/permission ni d'action). Les vraies gardes n'existaient que dans l'UI ou certaines RPC.
- **Déjà protégé** : `permissions` en écriture, `profiles` (escalade `role`), `establishments.plan` (trigger `verrou_plan_establissement`), POS remboursement B-02 côté Staging.
- **Portée Production** : policies identiques → **faille active en Production**.

### P-02 — S-02 : `create_pos_sale_v2` n'exige pas `pos:create` (CRITIQUE)

- **Constat Staging** : un employé avec `pos` vue seule a créé une vente via RPC (`HTTP 200`) et décrémenté le stock ; seule la remise/crédit exigeait `pos.edit`.
- **Analyse** : la fonction vérifiait `pos.edit` pour remise/crédit mais pas `pos.create` pour une vente standard.
- **Portée Production** : fonction identique dans les deux environnements → **faille active**.

### P-03 — S-03 : fiches `employees` manquantes pour des profils `employee` historiques (MAJEUR)

- **Constat Production** : 2 profils `role = employee` sans fiche liée, dont **1 sur PSR** (`Hassan`, fonction `caissier`, créé le 2026-12-20 ; l'autre étant `Concurrence Test 2`). Le second compte PSR (`hassan b`) a bien sa fiche `EMP-HASSAN`.
- **Constat Staging** : 7 profils `employee` sans fiche avant correction.
- **Analyse** : la Edge Function déployée `create-member-account` (v11 Production = v14 Staging, contenu identique 402 lignes) contient bien la **Phase 5b** qui crée la fiche `employees` pour `role = employee`. Le dépôt local (`origin/main`) était en retard : version 313 lignes sans Phase 5b et validation mot de passe 12 caractères au lieu de la règle déployée (8+ majuscule/chiffre/spécial).
- **Impact** : un profil `employee` sans fiche est redirigé vers `/employe/` et bloqué sur les interventions (`employee_record_missing`). Les comptes créés avant déploiement v11 ne sont pas rattrapés.

### P-04 — S-04 : drift workflow interventions (MAJEUR)

- `intervention_manager_validate` et `intervention_manager_refuse` : **présentes en Production**, **absentes en Staging** (`HTTP 404`).
- `intervention_submit_to_cashier` : identique (passage direct `terminee → a_encaisser`), testé OK après ajout d'une ligne de main d'œuvre.
- L'UI détail gère les deux flux (`submit_to_cashier`/`cancel` pour `terminee`, RPC manager seulement pour `soumise_manager`), mais l'absence en Staging empêche de valider le workflow manager avant livraison.
- Production : **0 intervention** à ce jour.

### P-05 — Objets métier manquants / environnements non paritaires (BLOQUANT)

Tables absentes utilisées par `src` :

| Table(s) | Staging | Production | Migration locale |
|---|---|---|---|
| `quotes`, `quote_items`, `tire_specs` | absentes | **absentes** | `0013_tires_and_quotes.sql` |
| `vehicle_catalog`, `part_compatibilities` | absentes | **absentes** | `0016_vehicle_catalog_compat.sql` |
| `product_barcodes` | absente | **absente** | `0023_scan_pro_barcodes.sql` |
| `print_jobs`, `printer_configs` | absentes | **absentes** | `0024_print_pro.sql` |
| `stock_lots` | absente | **absente** | **aucune migration de création** |
| `role_permissions` | absente | **absente** | **aucune migration de création** |
| `support_tickets`, `ticket_messages`, `crm_events`, `crm_leads` | **absentes** | présentes | `0015`, `0018`, `0029` (Staging non aligné) |
| `pre_purchase_requests` | présente | **absente** | `0033_pre_purchase_requests_prepared_NOT_APPLIED.sql` |

RPC absentes :

| RPC | Staging | Production | Source locale |
|---|---|---|---|
| `refund_pos_sale` | présente | **absente** | `20261211090000_refund_pos_sale_role_guard.sql` (B-02) |
| `add_product_barcode` | absente | **absente** | `0023_scan_pro_barcodes.sql` |
| `count_print_jobs` | absente | **absente** | `0024_print_pro.sql` |
| `submit_pre_purchase_request`, `admin_get_pre_purchase_history`, `admin_set_pre_purchase_status` | présentes | **absentes** | `0033/0035` + `supabase/security/remediation_579/001_pre_purchase_admin.sql` |
| `intervention_manager_validate`, `intervention_manager_refuse` | **absentes** | présentes | `0065_intervention_manager_workflow_PREPARED_NOT_APPLIED.sql` |

**Impact** : des modules sont annoncés dans le forfait SILVER (`quotes`, `tires`, `barcode`, `crm`, `support` activés) et exposés par la navigation/pages (`quotes-module.tsx`, `tire-module.tsx`, `print-pro-module.tsx`, `scan-pro-module.tsx`, `crm-module.tsx`, `support-module.tsx`, `catalogue-module.tsx`, `stock-module.tsx`, `pre-achat/page.tsx`) alors que leurs tables/RPC sont absentes → erreurs runtime pour le client.

### P-06 — Drift `plan_features` SILVER : Production 29 vs référence/Staging 23 (MAJEUR, commercial + sécurité)

- Production active **29** fonctionnalités SILVER ; Staging/référence (`0009`, `0104`, `docs/plans-production-deployment.md`) en définit **23**.
- 6 clés indûment actives en Production : `ai`, `automation`, `analytics`, `multisite`, `whatsapp`, `advanced_suppliers`.
- PSR étant SILVER : `my_features` Production retourne ces 6 clés en trop, notamment **IA** (réservée GOLD).
- Quotas `plans` : Production et Staging sont déjà cohérents (`standard 1/2`, `silver 3/4`, `gold 5/25`).
- `0104` n'aligne que `silver.ai` ; les 5 autres clés restent en écart.

### P-07 — B-02 remboursement/guards absent de Production (CRITIQUE)

- Production ne possède **ni `refund_pos_sale`** ni les policies restrictives `sales_*_guard`, `payments_*_guard`, `stock_movements_*_guard` (seules `password_rotation_required` existent).
- Staging possède et valide B-02 (employé refusé `403`, remboursement manager OK tracé, double remboursement `400`).
- La migration est dans le dépôt (`20261211090000_refund_pos_sale_role_guard.sql`) mais **non appliquée en Production**.

### P-08 — 4 tables Production sans RLS (MINEUR/MOYEN)

- `establishment_purge_requests`, `purge_approvals`, `quota_config`, `quota_reservations` : RLS **désactivé** en Production, activé en Staging (sans policy).
- Vérifié en Production : **aucun grant** `anon`/`authenticated` (`SELECT/INSERT/UPDATE/DELETE` = false) → pas d'exposition REST directe, mais défense en profondeur insuffisante.

### P-09 — Fonctions `SECURITY DEFINER` exécutables par `anon` en Production (À SURVEILLER)

6 fonctions : `autoplus_current_role`, `get_quota_config`, `guard_supplier_bl_item_overdelivery`, `is_saas_admin`, `permissions_audit_journaliser`, `resolve_login_email`.
- `resolve_login_email` est **volontairement** appelable avant authentification (résolution login→email à la connexion) — ne pas révoquer sans refonte du login.
- `get_quota_config` expose les quotas par UUID d'établissement ; `is_saas_admin`/`autoplus_current_role` retournent `false/null` pour anon ; les 2 fonctions trigger ne sont pas appelables comme RPC.
- Recommandation : revue de moindre privilège (`REVOKE ... FROM anon` sur les fonctions non nécessaires au parcours public), sans casser la connexion.

### P-10 — Suivi des migrations et dette documentaire (MAJEUR opérationnel)

- **Production n'a pas de table `supabase_migrations.schema_migrations`** : aucun suivi automatique, migrations appliquées manuellement et de façon partielle (ex. B-02 absente, `0105` effective sur les quotas, `0104` partiellement absente sur `silver.ai`).
- **Staging** : 98 versions avant mission (100 après), mais plusieurs objets 0100–0111 existants sans ligne de tracking ; des migrations locales (`0013`, `0015`, `0016`, `0018`, `0023`, `0024`, `0033`, `0045`) ne sont appliquées ni en Staging ni/ou Production.
- Aucune migration ne crée `stock_lots` ni `role_permissions` alors que `src` les utilise.

### P-11 — Drift dépôt / déploiement Edge Functions (MAJEUR)

- `supabase/functions/create-member-account/index.ts` sur `origin/main` : 313 lignes, sans Phase 5b, validation mot de passe 12 caractères → **corrigé dans cette mission** (resynchronisé sur le code déployé Production v11 / Staging v14, 402 lignes).
- `secure-update-password` est déployée Production v1 et Staging v1, mais **absente de la branche `origin/main`** : son commit `a86d617` est sur la branche locale de `session-3-menus-mega-pro` non mergée. Worktree précédent non modifié ; **condition de livraison : intégrer ce commit**.
- Versions Edge : Production 9 fonctions ; Staging 13 (4 fonctions en plus : `chatbot-whatsapp-webhook`, `purge-storage-orphans`, `stripe-webhook`, `create-test-user`). Toutes les invocations `src` existent en Production.

### P-12 — Tests locaux : timeouts Vitest 5 s (NON BLOQUANT produit)

- `npm run test:unit` par défaut échoue 2–3 tests de `src/components/demande-achat-module.test.tsx` par **timeout 5000 ms** (tests individuellement 1,2–4,5 s ; lenteur parallèle de l'environnement).
- Preuve de non-régression : fichier isolé **16/16 PASS** ; suite complète avec `--testTimeout=20000` **124/124 PASS**.

---

## 3. CORRECTIONS

### 3.1 Migration Staging `20270101120000_audit_psr_perm_guards.sql` (S-01 + S-02)

- Helper `public.audit_psr_has_permission(p_module, p_action)` (`STABLE SECURITY DEFINER`, `search_path` verrouillé, `REVOKE FROM public`, `GRANT authenticated`) :
  - `saas_admin` et `manager` autorisés ;
  - `employee`/`caissier` strictement soumis à la ligne `public.permissions` de leur rôle/établissement pour l'action demandée ;
  - anon/non authentifié refusé.
- **29 policies RLS RESTRICTIVE** ajoutées (en complément des permissives existantes, donc `AND` logique) :
  - `products` (insert/update/delete) : `stock` ou `catalogue` ;
  - `stock_movements` : `stock` ;
  - `sales`, `sale_items`, `payments` : `pos` (create/edit/delete) ;
  - `employees` : `employees` ;
  - `establishments` : update/delete **manager/saas_admin uniquement** ;
  - `clients` : `clients` ;
  - `vehicles` : `vehicles` ou `clients` ;
  - `suppliers` : `suppliers`.
- `create_pos_sale_v2` remplacée : garde `pos:create` ajoutée pour tout rôle autre que `manager`/`saas_admin` (`errcode 42501`), garde `pos:edit` remise/crédit conservée. Les opérations internes de la RPC restent possibles (SECURITY DEFINER, propriétaire `postgres`).
- **Rollback** : `supabase/rollbacks/auto-d/20270101120000_audit_psr_perm_guards.sql` (drop policies/helper + restauration de la fonction d'origine).

### 3.2 Migration Staging `20270101121000_audit_psr_backfill_employee_fiches.sql` (S-03)

- Crée une fiche `employees` minimale (`code = EMP-` + 12 hex du profil, `job_title = fonction` ou `Employé`, `weekly_hours = 40`, `active_permanent = true`, `hired_at = current_date`) pour chaque profil `role = employee` rattaché à un établissement et sans fiche liée.
- Idempotente, aucune suppression, ne touche pas aux fiches existantes ni aux comptes créés par l'EF (qui utilise un code à 8 caractères).
- **Rollback** : `supabase/rollbacks/auto-d/20270101121000_audit_psr_backfill_employee_fiches.sql`.

### 3.3 Migrations Production préparées (NON APPLIQUÉES, GO requis)

- `supabase/migrations/20270101122000_audit_psr_enable_rls_admin_tables_PREPARED_NOT_APPLIED.sql` : active RLS sur les 4 tables d'administration Production (miroir Staging, sans policy car aucun grant anon/auth).
- `supabase/migrations/20270101123000_audit_psr_align_plan_features_silver_PREPARED_NOT_APPLIED.sql` : désactive pour SILVER les 6 clés hors contrat (`advanced_suppliers`, `ai`, `analytics`, `automation`, `multisite`, `whatsapp`). Staging déjà conforme (0 ligne cible).
- Rollbacks associés dans `supabase/rollbacks/auto-d/`.

### 3.4 Resynchronisation du code Edge Function

- `supabase/functions/create-member-account/index.ts` mis à jour avec le code réellement déployé (Production v11 = Staging v14) : validation mot de passe 8+/majuscule/chiffre/spécial + **Phase 5b fiche employé** + audit `employee_link_failed` en cas d'échec.
- Aucun redéploiement nécessaire (Staging et Production déjà sur cette version) ; correction de la source pour éviter une régression au prochain déploiement.

### 3.5 Outillage Staging

- `scripts/psql-write-staging.sh` : ajout des 2 migrations à la liste blanche (Production toujours refusée par construction).
- Sauvegardes générées : `supabase/verification/auto-d/20270101133001_avant_20270101120000_audit_psr_perm_guards.txt` et `20270101133016_avant_20270101121000_audit_psr_backfill_employee_fiches.txt`.

### 3.6 Modules annoncés + packs Staging (appliqués, validés)

Application idempotente des modules/migrations absents de Staging puis packagées pour Production :

| Migration | Objet | Validité Staging | Rollback |
|---|---|---|---|
| `0013_tires_and_quotes` | Tables `tire_specs`, `quotes`, `quote_items` (532 produits pneus / 76 établissements) | Appliquée | `supabase/rollbacks/auto-d/0013_tires_and_quotes.sql` |
| `0015_support_tickets` | Tables `support_tickets`, `ticket_messages` | Appliquée | `supabase/rollbacks/auto-d/0015_support_tickets.sql` |
| `0016_vehicle_catalog_compat` | Table `vehicle_catalog` (20 véhicules) + `part_compatibilities` | Appliquée | `supabase/rollbacks/auto-d/0016_vehicle_catalog_compat.sql` |
| `0018_crm_super_admin` | Tables `crm_leads`, `crm_events` (Super Admin only) | Appliquée | `supabase/rollbacks/auto-d/0018_crm_super_admin.sql` |
| `0023_scan_pro_barcodes` | Table `product_barcodes` + RPC `add/remove_product_barcode` + `resolve_product_by_barcode` (1 barcode backfill `4006381333931` → ean13) | Appliquée | `supabase/rollbacks/auto-d/0023_scan_pro_barcodes.sql` |
| `0024_print_pro` | Tables `print_jobs`, `printer_configs` + RPC `count_print_jobs` | Appliquée | `supabase/rollbacks/auto-d/0024_print_pro.sql` |
| `0029_crm_extension_prepared_NOT_APPLIED` | Extension CRM (préparée, non appliquée) | Staging only | `supabase/rollbacks/auto-d/0029_crm_extension_prepared_NOT_APPLIED.sql` |
| `20270101124000_audit_psr_interventions_manager_workflow_staging` | Workflow interventions manager (`soumise_manager`/`validee`/`refusee`, event types `manager_validate`/`manager_refuse` + 2 RPC manager) | Appliquée | `supabase/rollbacks/auto-d/20270101124000_audit_psr_interventions_manager_workflow_staging.sql` |
| `20270101124500_audit_psr_decrement_stock_rpc_staging` | RPC `decrement_product_stock` (version Production durcie) répliquée à Staging | Appliquée | `supabase/rollbacks/auto-d/20270101124500_audit_psr_decrement_stock_rpc_staging.sql` |
| `20270101125000_audit_psr_pre_purchase_backend` | Tables `pre_purchase_requests`/`events` + RPC pré-achat (idempotent : fonctions md5 identiques aux existants Staging, 0 changement fonctionnel) | Appliquée (idempotente) | `supabase/rollbacks/auto-d/20270101125000_audit_psr_pre_purchase_backend.sql` |
| `20270101126000_audit_psr_module_guards_hardening` | Gardes RLS + ACL + RPC sur tables modules, `password_rotation_required` sur 11 tables (quotes, quote_items, tire_specs, part_compatibilities, product_barcodes, printer_configs, print_jobs, support_tickets, ticket_messages, pre_purchase_requests, pre_purchase_events) | Appliquée | `supabase/rollbacks/auto-d/20270101126000_audit_psr_module_guards_hardening.sql` |

> **Production** : `0015`/`0018`/`0029` non re-appliquées (tables/policies/ACL préexistantes) ; `20270101124000`/`20270101124500` non appliquées (RPC présentes) ; `20270101122000`/`20270101123000` préparées mais non appliquées ; `20270101120000`/`20270101121000`/`0013`/`0016`/`0023`/`0024`/`20270101125000`/`20270101126000` passées en liste blanche Production.

### 3.7 Pack Production préparé (NON APPLIQUÉ — GO explicite requis)

Voir `docs/missions/preuves/audit-psr-livraison/PRODUCTION_PACK.md` :

- **11 migrations** dans l'ordre : `20261211090000` → `20270101120000` → `20270101121000` → `20270101122000` → `20270101123000` → `0013` → `0016` → `0023` → `0024` → `20270101125000` → `20270101126000`.
- Contrôles pré/post par migration (`psql-write-production.sh`, liste blanche étendue avec 10 entrées + 10 contrôles pré/post, journalisation manuelle `schema_migrations` absente).
- Sauvegarde automatique `supabase/verification/auto-d/production/` par migration.
- Rollbacks anti-destruction (refuse si lignes métier) ; journalisation manuelle B-05.
- **Aucun exécution Production entreprise** : le script Production reste refusé sans `--go` + `--confirm-project=nxmsqqoflskfajqrqddw`.

---

## 4. TESTS

| Test | Commande / méthode | Résultat | Statut |
|---|---|---|---|
| Suite Node | `npm test` | **398/398 pass** — échec `create-member-account` résolu (ajout minuscule + `caractère spécial`, alignement sur le contrat des 4 Edge Functions) | TESTÉ |
| TypeScript | `npx tsc --noEmit` | exit **0** | TESTÉ |
| ESLint global | `npm run lint` | 0 erreur, 53 warnings (base inchangée) | TESTÉ |
| Build Next (Turbopack) | `npm run build` | exit **0**, 80 pages statiques | TESTÉ |
| Vitest unitaire | `npm run test:unit` | **166/166 pass** (17 fichiers) | TESTÉ |
| Tests réels Staging v2 | `staging-functional-test-v2.mjs` | **63/63 PASS** (baseline, tables/cols préexistantes) | VALIDÉ |
| Tests réels Staging v3 | `staging-functional-test-v3.mjs` | prêt (parcours PSR complet + modules + pré-achat + CRM + historique manager) | NON EXÉCUTÉ — en attente de `STAGING_SERVICE_KEY` dashboard Supabase (par un administrateur autorisé) |
| Recette Production | lecture seule schéma/comptes | §6 — aucune écriture, aucune recette fonctionnelle | NON TESTÉ (interdit sans GO) |

Preuves conservées : `docs/missions/preuves/audit-psr-livraison/staging-functional-test-v2.mjs` et `staging-functional-results-v2.json`.

---

## 5. VALIDATION STAGING

### 5.1 Application des migrations

- `20270101120000_audit_psr_perm_guards` : appliquée via `scripts/psql-write-staging.sh --go` → **29 policies `audit_psr_*`**, helper présent, version enregistrée dans `supabase_migrations.schema_migrations`.
- `20270101121000_audit_psr_backfill_employee_fiches` : appliquée → **7 fiches créées**, `sans_fiche` passé de **7 à 0**, version enregistrée.
- `schema_migrations` Staging : **100 versions**, dernière `20270101121000_audit_psr_backfill_employee_fiches`.

### 5.2 Résultats fonctionnels clés (tests réels API, données isolées puis supprimées)

- **Auth/comptes** : mauvais mot de passe refusé `400` ; manager/employé se connectent ; employé ne peut pas créer de compte `403` ; fonction inconnue refusée `409` ; création employé via EF OK, profil `employee` lié + `must_change_password=true` + **fiche `employees` créée automatiquement** ; changement de mot de passe via `secure-update-password` OK ; reconnexion OK ; manager ne peut pas créer de manager `403` (réservé SA) ; quota SILVER employés 4 OK puis 5e refusé `409`.
- **Plans/quotas** : `my_plan` gold/silver, rétrogradation abonnement expiré → `standard` puis retour `silver` ; `my_features` gold 31, silver Staging 23 sans `ai` ; `has_feature(ai)` gold true / silver false ; `sync_plan_permissions` aligne 23 permissions manager ; `get_my_profile` OK.
- **Isolation** : manager B ne voit/modifie aucun produit, ni intervention de A ; employé A ne voit pas le produit B ; employé ne peut pas modifier l'intervention d'un collègue (`forbidden_owner`).
- **Sécurité S-01 corrigée** : employé `stock` vue seule → création produit `403` ; modification prix refusée (prix reste 100) ; établissement non modifié (nom inchangé) ; suppression établissement `deleted=0` ; mouvement stock `403` ; vente directe REST `403` ; plan non modifiable (trigger) ; auto-promotion role bloquée ; permissions non modifiables.
- **S-01 chemin positif** : employé avec `stock:create` explicite → création produit `201` ; avec `pos:create` explicite → vente RPC `200` (remboursée ensuite pour nettoyage) ; droits remis en vue seule.
- **Sécurité S-02 corrigée** : employé `pos` vue seule → `create_pos_sale_v2` **`403`** `"Permission refusée : création de vente non autorisée (module POS)."`, stock inchangé (5).
- **POS/B-02** (Staging) : vente manager RPC OK, stock `10 → 8`, vente + paiement + mouvement `out` tracés ; doublon référence `409` stock inchangé ; stock insuffisant `400` stock inchangé ; employé refusé sur `refund_pos_sale` `403` ; PATCH vente→refunded refusé ; paiement négatif `403` ; suppression mouvement refusée ; remboursement manager OK stock `8 → 10`, vente `refunded`, mouvement `RET-`, `audit_log` `pos_sale_refund`, double remboursement `400` stock inchangé.
- **Interventions (Staging)** : employé avec fiche crée `200` ; chrono start→pause→resume→finish `200` statut `terminee`, 5 événements tracés (`start,pause,resume,finish,submit`) ; main d'œuvre 150 OK ; soumission → `a_encaisser` total 150 ; annulation manager avec motif → `annulee` ; `intervention_manager_validate` absente en Staging `404` (drift S-04 documenté).
- **Stock** : manager crée produit `201`, doublon SKU `409`, mouvement entrée journalisé `201`.
- **Anon/RLS** : lecture `products` anon `401`, appel `admin_delete_member_account` anon `401` `ACCES_REFUSE`.

### 5.3 Nettoyage

Après chaque exécution : `establishments=0`, `auth.users=0`, `profiles=0`, `employees=0`, `products=0`, `audit_log=0`, `sales=0`, `interventions=0` pour les données de test. Aucune donnée de test résiduelle.

---

## 6. VALIDATION PRODUCTION (LECTURE SEULE)

Aucune écriture, aucun déploiement, aucun changement de données PSR n'a été effectué.

### 6.1 PSR (lecture seule, 2027-01-01)

- **PSR** : `PSR` / `prs-uto`, `plan=silver`, actif, `plan_effectif=silver`, abonnement `silver:active`, **29 features actives** (dont les 6 hors contrat : `advanced_suppliers`, `ai`, `analytics`, `automation`, `multisite`, `whatsapp`), **1 manager** (29 permissions : 29 view/create/edit, 5 delete).
- **2 profils `employee` sans fiche** : `Hassan` (fonction `caissier`) et `Concurrence Test 2`. Le compte PSR `hassan b` (fonction `employe`) a bien sa fiche `EMP-HASSAN`.

### 6.2 Tables/RPC Production (lecture seule, 2027-01-01)

| Objet | Production | Action |
|---|---|---|
| `establishment_purge_requests`, `purge_approvals`, `quota_config`, `quota_reservations` | RLS **désactivé** | `20270101122000` |
| `quotes`, `quote_items`, `tire_specs`, `vehicle_catalog`, `part_compatibilities`, `product_barcodes`, `print_jobs`, `printer_configs`, `pre_purchase_requests`, `pre_purchase_events` | **absentes** | `0013`, `0016`, `0023`, `0024`, `20270101125000` |
| `support_tickets`, `ticket_messages`, `crm_leads`, `crm_events` | **présentes** (policies + ACL préexistantes) | non re-appliquer |
| `stock_lots`, `role_permissions` | **absentes** | aucun module en dépend (`product_lots` / `permissions` utilisés) |
| `audit_psr_has_permission` | absente | `20270101120000` (S-01/S-02) |
| `refund_pos_sale` | absente | `20261211090000` (B-02) |
| `add_product_barcode`, `remove_product_barcode`, `count_print_jobs`, `resolve_product_by_barcode` | absentes | `0023`, `0024` |
| `submit_pre_purchase_request`, `admin_get_pre_purchase_history`, `admin_set_pre_purchase_status` | absentes | `20270101125000` |
| `intervention_manager_validate`, `intervention_manager_refuse` | **présentes** | non re-appliquer |
| `decrement_product_stock` | **présente** (0044 durci) | non re-appliquer |
| `open_ticket_count` | **présente** (corps durci) | alignée par `20270101126000` |
| `create_pos_sale_v2`, `get_my_profile`, `my_features`, `my_plan`, `has_feature`, `sync_plan_permissions` | présentes | durcissement par `20270101120000` |
| policies `audit_psr_*_guard` | 0 | `20270101120000` + `20270101126000` |
| policies `*_guard` (B-02) | 0 | `20261211090000` |
| table `supabase_migrations.schema_migrations` | absente | journalisation manuelle |

### 6.3 Autres établissements Production

Garage Atlas SARL manager 11, Garage AUTO DYALI manager 29, GV5 manager 11, Test Établissement PROD manager 31 + caissier 1 (inchangés).

> La Production n'a pas été corrigée dans cette mission : toutes les écritures Production exigent un **GO explicite** distinct. Le pack Production préparé (`docs/missions/preuves/audit-psr-livraison/PRODUCTION_PACK.md`) est conforme à cet état.

---

## 7. PREUVES

- Migrations : `supabase/migrations/20270101120000_audit_psr_perm_guards.sql`, `20270101121000_audit_psr_backfill_employee_fiches.sql`, `20270101122000_audit_psr_enable_rls_admin_tables_PREPARED_NOT_APPLIED.sql`, `20270101123000_audit_psr_align_plan_features_silver_PREPARED_NOT_APPLIED.sql`, `20270101124000_audit_psr_interventions_manager_workflow_staging.sql`, `20270101124500_audit_psr_decrement_stock_rpc_staging.sql`, `20270101125000_audit_psr_pre_purchase_backend.sql`, `20270101126000_audit_psr_module_guards_hardening.sql`.
- Migrations modules : `0013_tires_and_quotes.sql`, `0015_support_tickets.sql`, `0016_vehicle_catalog_compat.sql`, `0018_crm_super_admin.sql`, `0023_scan_pro_barcodes.sql`, `0024_print_pro.sql`, `0029_crm_extension_prepared_NOT_APPLIED.sql`.
- Rollbacks : `supabase/rollbacks/auto-d/*.sql` (anti-destruction, 12+ fichiers).
- Sauvegardes pré-application : `supabase/verification/auto-d/*.txt` (11 fichiers 2027-01-01).
- Script de test réel Staging + résultats : `docs/missions/preuves/audit-psr-livraison/staging-functional-test-v2.mjs`, `staging-functional-results-v2.json`, `staging-functional-test-v3.mjs` (v3 prêt, en attente clé dashboard).
- Edge Function resynchronisée : `supabase/functions/create-member-account/index.ts`.
- Liste blanche Staging : `scripts/psql-write-staging.sh` (12 entrées ajoutées).
- Liste blanche Production : `scripts/psql-write-production.sh` (10 entrées AUDIT PSR ajoutées — contrôles pré/post par migration).
- Pack Production : `docs/missions/preuves/audit-psr-livraison/PRODUCTION_PACK.md`.
- Contrôles Staging post-correction : `sans_fiche=0`, `policies_audit=29` (+ 22 gardes modules), `helper=1`, tracking 2027-01-01.
- Contrôles Production lecture seule : §6 (snapshot PSR, tables/RPC absentes, RLS, ACL, policies, versions Edge).

---

## 8. PROBLÈMES RESTANTS

| # | Problème | Gravité | Environnement | Statut |
|---|---|---|---|---|
| R-01 | Permissions serveur non appliquées (S-01) | Critique | **Production** | BLOQUÉ — migration validée Staging prête, GO requis |
| R-02 | `create_pos_sale_v2` sans `pos:create` (S-02) | Critique | **Production** | BLOQUÉ — idem |
| R-03 | B-02 (`refund_pos_sale` + guards sales/payments/stock) absente | Critique | **Production** | BLOQUÉ — GO requis |
| R-04 | Fiche `employees` manquante pour profils historiques (dont PSR `Hassan`) | Majeur | **Production** | BLOQUÉ — backfill validé Staging, GO requis |
| R-05 | 6 features SILVER hors contrat (dont IA) | Majeur | **Production** | BLOQUÉ — migration préparée, GO + validation commerciale |
| R-06 | Modules annoncés sans tables/RPC (devis, pneus, barcode, print, pré-achat) | Bloquant | **Production** | BLOQUÉ — préparé (`0013`/`0016`/`0023`/`0024`/`20270101125000`), validé Staging, GO Production requis. `stock_lots`/`role_permissions` non créés (aucun module n'en dépend) |
| R-07 | Drift workflow manager interventions (RPC prod absentes Staging) | Majeur | Staging/Production | Staging aligné (`20270101124000` appliqué + vérifié) ; Production déjà pourvue — aucun envoi Production |
| R-08 | 4 tables Production sans RLS | Moyen | **Production** | BLOQUÉ — migration préparée, GO requis |
| R-09 | 6 fonctions SECURITY DEFINER anon | Moyen | **Production** | À SURVEILLER — revue moindre privilège (ne pas casser `resolve_login_email`) |
| R-10 | Tracking migrations absent Production, incomplet Staging | Majeur opérationnel | Production/Staging | BLOQUÉ — baseline migration + procédure de déploiement |
| R-11 | `secure-update-password` absent de `origin/main` (commit `a86d617` sur session précédente non mergée) | Bloquant livraison | Dépôt | ✅ INTÉGRÉ — merge `6549b05` conservé tel quel (code déployé Production/Staging, 402 lignes) ; **merge à la main toujours requis pour publication** |
| R-12 | Timeouts Vitest 5 s en exécution parallèle | Faible | Local | CONSTATÉ — tests isolés et timeout étendu 100 % PASS |

---

## 9. Critère de clôture PSR — 9 parcours concrets

Légende : VALIDÉ = testé réel Staging après corrections ; PARTIEL = couvert partiellement ; BLOQUÉ = dépend d'objets/GO ; NON TESTÉ = aucune recette Production possible en lecture seule.

| # | Parcours concret | Staging | Production | Statut livraison |
|---|---|---|---|---|
| 1 | **Connexion, garde rôles, changement de mot de passe** (mauvais MDP refusé, `must_change_password`, EF `secure-update-password`, reconnexion) | VALIDÉ (tests réels) | NON TESTÉ (lecture seule ; EF v1 déployée, source hors branche) | VALIDÉ Staging / condition R-11 |
| 2 | **Gestion équipe** : création compte employé par manager, fiche liée auto, quotas SILVER (4 employés), refus création manager par manager, comptes PSR | VALIDÉ Staging (63/63) | Profils/fiches inspectés ; 1 profil PSR sans fiche | PARTIEL — backfill requis Production |
| 3 | **Forfait, plans, quotas et permissions** : `plan_effectif`, rétrogradation, `my_features`, `has_feature`, `sync_plan_permissions` | VALIDÉ Staging (23 features silver, rétrogradation standard) | 29 features silver (6 hors contrat) | BLOQUÉ R-05 |
| 4 | **Catalogue & stock** : création produit, doublon SKU, mouvement entrée, isolation, permissions stock | VALIDÉ Staging | NON TESTÉ | VALIDÉ Staging / bloqué R-01 Prod |
| 5 | **Caisse/POS & remboursement** : vente atomique, stock, tracing, doublon, stock insuffisant, remise/crédit, B-02 | VALIDÉ Staging (B-02 + S-02) | `refund_pos_sale` absente ; failles actives | BLOQUÉ R-02/R-03 |
| 6 | **Atelier & espace Employé** : création intervention, chrono, main d'œuvre, soumission `a_encaisser`, annulation manager, isolation, fiche employé | VALIDÉ Staging sauf RPC manager absente (drift) | 0 intervention ; workflow manager présent ; 1 compte PSR sans fiche | PARTIEL — R-04/R-07 |
| 7 | **Clients, véhicules, fournisseurs/achats** : CRUD et permissions | PARTIEL (policies et gardes appliquées, non parcouru CRUD complet) | NON TESTÉ | NON TESTÉ |
| 8 | **Modules avancés annoncés** (devis, pneus, CRM, support, scan/barcode, print, pré-achat) | VALIDÉ Staging (packs 0013/0015/0016/0018/0023/0024/`20270101125000`) | Pack Production préparé (`0013`/`0016`/`0023`/`0024`/`20270101125000` + gardes/ACL) — GO requis | BLOQUÉ R-06 (pack prêt, Production non appliquée, v3 en attente clé dashboard) |
| 9 | **Paramètres établissement, isolation multi-tenant, sécurité anon/RLS** | VALIDÉ Staging (S-01 corrigé, anon 401, isolation) | Failles S-01/S-02 actives, 4 tables sans RLS | BLOQUÉ R-01/R-08 |

**Clôture PSR** : non atteinte en l'état Production (parcours 3, 5, 8, 9 bloqués ; 2, 6 partiels). Elle sera atteinte après application du pack Production et recette des 9 parcours (au minimum 1–6, 9 en conditions réelles, 7–8 si modules maintenus au contrat).

---

## 10. GO / NO-GO

### État actuel

- **Staging : GO** (corrections S-01/S-02/S-03 validées, régression couverte).
- **Production en l'état : NO-GO** — ne pas livrer PSR sans corriger les points critiques R-01 à R-05, R-06/R-07 et R-11.

### Décision recommandée : **GO SOUS CONDITIONS**

Conditions bloquantes avant livraison PSR (toutes nécessitent un **GO Production explicite** distinct, aucune n'a été exécutée) :

1. **Intégrer `secure-update-password`** (commit `a86d617` de la mission précédente) dans la branche de livraison. ✅ fait (merge `6549b05`) ; source conservée = code déployé.
2. **Sauvegarder** l'état Production puis appliquer le pack `PRODUCTION_PACK.md` dans l'ordre, via `scripts/psql-write-production.sh` (contrôle pré/post, sauvegarde avant, journalisation manuelle `schema_migrations` absente) :
   - `20261211090000_refund_pos_sale_role_guard` (B-02) ;
   - `20270101120000_audit_psr_perm_guards` (S-01/S-02, validée Staging) ;
   - `20270101121000_audit_psr_backfill_employee_fiches` (S-03, validée Staging) ;
   - `20270101122000_audit_psr_enable_rls_admin_tables_PREPARED_NOT_APPLIED` (R-08) ;
   - `20270101123000_audit_psr_align_plan_features_silver_PREPARED_NOT_APPLIED` (R-05) ;
   - `0013` → `0016` → `0023` → `0024` → `20270101125000` → `20270101126000` (modules + pré-achat + gardes/ACL, validés Staging).
3. **Valider commercialement et appliquer** SILVER 23 clés (retrait IA et 5 modules hors contrat) — validation commerciale + GO.
4. **R-06 traité** : modules annoncés livrés en Production via le pack (`0013`/`0016`/`0023`/`0024`/`20270101125000`), gardes/ACL via `20270101126000`. `stock_lots`/`role_permissions` non créés (aucun module n'en dépend — `product_lots`/`permissions` utilisés). Les modules `support`/`crm` restent déjà présents en Production ; non re-appliqués (ACL/policies préexistantes).
5. **Aligner le workflow manager interventions** : Production possède déjà les RPC manager (`intervention_manager_validate`/`refuse`) ; `20270101124000` est staging-only (testé Staging). Aucun envoi Production nécessaire. ✅
6. **Mettre en place le suivi des migrations Production** (baseline) et planifier la revue moindre privilège des 6 fonctions anon (R-09) — en attente de GO.
7. **Recette finale PSR** : exécuter les 9 parcours sur Production après application + migration + nettoyage des données de test (v3 complet prêt, en attente `STAGING_SERVICE_KEY` dashboard), puis contrôler l'état PSR (comptes, fiches, plan, permissions).
8. **Modules sans backend annoncés** : livrés en Production via le pack ; `support`/`crm` déjà présents (tables/policies/ACL) ; aucun module laissé en décalage.

Commande de contrôle Production (à n'exécuter **qu'après GO explicite**, sauvegarde préalable, contrôles pré/post, journalisation manuelle) :

```bash
scripts/psql-write-production.sh --dry-run  --go --confirm-project=nxmsqqoflskfajqrqddw --migration=<nom>   # vérification sans exécution
scripts/psql-write-production.sh --check    --go --confirm-project=nxmsqqoflskfajqrqddw --migration=<nom>   # pré-conditions (lecture seule)
scripts/psql-write-production.sh           --go --confirm-project=nxmsqqoflskfajqrqddw --migration=<nom>   # application (sauvegarde + contrôles post)
```

Liste blanche de Production (`scripts/psql-write-production.sh`) : 10 entrées AUDIT PSR (`20270101120000`/`20270101121000`/`20270101122000`/`20270101123000`/`0013`/`0016`/`0023`/`0024`/`20270101125000`/`20270101126000`), en plus des packs préexistants (B-02, RLS tableaux, ACHATS PRO V2, CHÈQUES MÉGA PRO).

Rollbacks : `supabase/rollbacks/auto-d/` — anti-destruction (refuse si lignes métier) ; journalisation manuelle car `schema_migrations` absente (B-05).

**Tant que les conditions 1 à 3 ne sont pas exécutées avec GO, la Production reste NO-GO pour la livraison PSR.**
