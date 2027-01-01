# PACK PRODUCTION — Audit PSR (S-01/S-02/S-03/B-02/RLS/SILVER/modules/pré-achat)

- **Date de préparation** : 2027-01-01
- **Cible** : Production Supabase `nxmsqqoflskfajqrqddw` (**aucune écriture en attente de GO explicite**)
- **Pré-requis** : tout doit être appliqué via `scripts/psql-write-production.sh` (contrôle pré/post, sauvegarde avant, journalisation manuelle `schema_migrations` absente) — script jamais exécuté sans `--go` + `--confirm-project=nxmsqqoflskfajqrqddw`.
- **Aucun secret** affiché ou versionné dans ce document.

## État Production relevé (lecture seule, 2027-01-01)

| Objet | Production | Action |
|---|---|---|
| `establishment_purge_requests`, `purge_approvals`, `quota_config`, `quota_reservations` | RLS **désactivé** | `20270101122000` |
| `plan_features` silver | 29 enabled dont 6 hors contrat (`advanced_suppliers`, `ai`, `analytics`, `automation`, `multisite`, `whatsapp`) | `20270101123000` |
| `audit_psr_has_permission` | absente | `20270101120000` (S-01/S-02) |
| policies `audit_psr_*_guard` | 0 | `20270101120000` + `20270101126000` |
| `refund_pos_sale` | absente | `20261211090000` (B-02, déjà encadré par le script existant) |
| profils `employee` sans fiche | 2 (`Hassan` sans fiche, `Concurrence Test 2`) | `20270101121000` |
| `quotes`, `quote_items`, `tire_specs` | absentes | `0013` |
| `vehicle_catalog`, `part_compatibilities` | absentes | `0016` |
| `product_barcodes` | absente | `0023` |
| `print_jobs`, `printer_configs` | absentes | `0024` |
| `pre_purchase_requests` / `pre_purchase_events` | absentes | `20270101125000` |
| `add_product_barcode` / `remove_product_barcode` / `count_print_jobs` / `resolve_product_by_barcode` / `submit_pre_purchase_request` / `admin_get_pre_purchase_history` / `admin_set_pre_purchase_status` | absentes | via `0016/0023/0024/` + `20270101125000` + `20270101126000` |
| `open_ticket_count` | **présente** (corps durci déjà appliqué) | alignée par `20270101126000` |
| `intervention_manager_validate` / `intervention_manager_refuse` | **présentes** | non re-appliquer |
| `decrement_product_stock` | **présente** (0044 durci) | non re-appliquer |
| `support_tickets` / `ticket_messages` / `crm_leads` / `crm_events` | **présentes** (policies + ACL préexistantes) | non re-appliquer `0015`/`0018`/`0029` |
| `stock_lots` / `role_permissions` | absentes | **aucun module n'en dépend** (`product_lots` / `permissions` utilisés) |
| table `supabase_migrations.schema_migrations` | absente | journalisation manuelle (non automatique) |

## Ordre d'application (strict)

Pré-requis : **aucun client en mouvement** (fenêtre de maintenance), sauvegarde préalable générée par le script, GO explicite.

| # | Identifiant | Contenu | Dépendances | Rollback |
|---|---|---|---|---|
| 1 | `20261211090000_refund_pos_sale_role_guard` | B-02 : garde `refund_pos_sale` + 6 policies `*_guard` | base | `supabase/rollbacks/auto-d/20261211090000_refund_pos_sale_role_guard.sql` |
| 2 | `20270101120000_audit_psr_perm_guards` | S-01/S-02 : helper `audit_psr_has_permission` + 29 policies `audit_psr_*_guard` + durcissement `create_pos_sale_v2` | produit existant | `supabase/rollbacks/auto-d/20270101120000_audit_psr_perm_guards.sql` |
| 3 | `20270101121000_audit_psr_backfill_employee_fiches` | S-03 : fiches minimales pour profils `employee` sans fiche (2 en Production) | 1 | `supabase/rollbacks/auto-d/20270101121000_audit_psr_backfill_employee_fiches.sql` |
| 4 | `20270101122000_audit_psr_enable_rls_admin_tables_PREPARED_NOT_APPLIED` | RLS activé sur 4 tables d'administration | base | `supabase/rollbacks/auto-d/20270101122000_audit_psr_enable_rls_admin_tables_PREPARED_NOT_APPLIED.sql` |
| 5 | `20270101123000_audit_psr_align_plan_features_silver_PREPARED_NOT_APPLIED` | Désactivation des 6 clés SILVER hors contrat | base | `supabase/rollbacks/auto-d/20270101123000_audit_psr_align_plan_features_silver_PREPARED_NOT_APPLIED.sql` |
| 6 | `0013_tires_and_quotes` | Tables `tire_specs`, `quotes`, `quote_items` + catalogue pneus (staging déjà appliqué) | 1 | `supabase/rollbacks/auto-d/0013_tires_and_quotes.sql` |
| 7 | `0016_vehicle_catalog_compat` | Table `vehicle_catalog` + `part_compatibilities` | 6 | `supabase/rollbacks/auto-d/0016_vehicle_catalog_compat.sql` |
| 8 | `0023_scan_pro_barcodes` | Table `product_barcodes` + RPC `add/remove_product_barcode` + `resolve_product_by_barcode` | 6 | `supabase/rollbacks/auto-d/0023_scan_pro_barcodes.sql` |
| 9 | `0024_print_pro` | Tables `print_jobs`, `printer_configs` + RPC `count_print_jobs` | 6 | `supabase/rollbacks/auto-d/0024_print_pro.sql` |
| 10 | `20270101125000_audit_psr_pre_purchase_backend` | Tables `pre_purchase_requests`/`events` + RPC pré-achat (idempotente, validée Staging) | base | `supabase/rollbacks/auto-d/20270101125000_audit_psr_pre_purchase_backend.sql` |
| 11 | `20270101126000_audit_psr_module_guards_hardening` | Gardes RLS + ACL + RPC sur tables modules, `password_rotation_required` sur 11 tables | 6-10 | `supabase/rollbacks/auto-d/20270101126000_audit_psr_module_guards_hardening.sql` |

> **Non inclus (déjà présents en Production)** : `20270101124000` (interventions manager — RPC présentes), `20270101124500` (decrement stock — RPC présente), `0015` / `0018` / `0029` (support/CRM — tables + ACL préexistantes), `20270101122000`'s RLS sur `establishment_purge_requests` etc. (RLS **à activer**, pas à reposer), `20270101123000`'s hors-contrat clés (uniquement SILVER).

## Contrôles pré/post par migration (`psql-write-production.sh`)

Les contrôles sont définis dans `scripts/psql-write-production.sh` (`controles_prealables` / `controles_posterieurs`). Principes croisés :

- **Contrôles préalables (lecture seule)** : état attendu **absent/désactivé** avant migration (pas de double application) ; dépendances présentes (`audit_psr_has_permission` avant les gardes 126000 ; tables modules avant 126000).
- **Sauvegarde préalable** : le script génère `supabase/verification/auto-d/production/<horodatage>_avant_<migration>.txt` (empreinte du stock + état structurel) avant chaque application.
- **Contrôles postérieurs** : état attendu **présent/activé** après migration + empreinte du stock inchangée (formule invariante) + empreinte storage inchangée (B-02 n'y touche pas ; 126000 n'y touche pas non plus).
- **Journalisation** : `supabase_migrations.schema_migrations` absente en Production → le script émet une notice explicite ; l'opérateur constate manuellement dans le registre du projet.

## Sauvegardes / Rollbacks

- **Sauvegarde automatique** (par migration, avant application) : script Production — état structurel + empreinte du stock, aucune valeur métier individuelle, aucun secret.
- **Rollbacks** : fichiers `supabase/rollbacks/auto-d/*.sql` — la plupart refusent de s'exécuter si des données métier existent (anti-destruction). `20270101121000` rollback = suppression des fiches de `EMP-<12 caractères>` uniquement (jamais les fiches `EMP-<8 caractères>` de l'Edge Function).
- **Cas où le rollback est limité / à ne pas utiliser** : `20270101125000` rollback supprimera les tables préexistantes en Staging ; **en Production** les tables sont absentes avant application, donc suppression propre. `20270101122000` rollback réactive RLS désactivé — à n'utiliser qu'en cas d'incident avéré.

## Contrôle d'exécution après GO

1. `--dry-run` (aucune connexion) → `--check` (pré-requis vérifiés en lecture seule, aucune écriture) → application (avec sauvegarde + post-contrôle).
2. Après chaque migration : vérifier les contrôles postérieurs verts + empreintes inchangées + **surveillance d'un incident** (rollback documenté).
3. Après le pack : re-tester en lecture seule l'état Production (rôle/permissions/modules/pré-achat) + re-déployer le frontend (déjà en main) et faire un smoke test sur la fiche PSR.
4. Émettre le GO/NO-GO final en mission (aucun déploiement Production n'est automatique).

## Journalisation manuelle (B-05)

`supabase_migrations.schema_migrations` est absente en Production. Le script n'écrit rien de chiffré ; la trace de migration est maintenue dans ce document et dans `supabase/verification/auto-d/production/*.txt`. **Opérateur** : conserver la trace de chaque migration appliquée avec horodatage réel, fichier hashé, empreinte du stock avant/après.

## Ce que ce pack n'inclut PAS

- `20270101124000` (interventions manager) — RPC présentes en Production, Staging seule.
- `20270101124500` (decrement stock) — RPC présente en Production.
- `0015` / `0018` / `0029` — tables, policies et ACL préexistantes en Production (0015 n'apportera rien d'utile ; 0018 idempotent mais ne doit pas rejouer les grants ; 0029 désactivé).
- `20270101125000` en Staging — validé, non re-appliquer (idempotente ; dans Production elle est bien nécessaire).
- `0046` / `0047` / `0045` / `0040` / `0052-0055` — packs Atelier / Cheques séparés (déjà autorisés dans le script) ; ne jamais mélanger.

## Vérifications manuelles après application (obligatoires)

- [ ] `audit_psr_has_permission` présent + `create_pos_sale_v2` durci.
- [ ] `refund_pos_sale` présent + 6 policies `*_guard`.
- [ ] 2 profils employee sans fiche → 0.
- [ ] 4 tables RLS activé.
- [ ] 0 clé SILVER hors contrat enabled.
- [ ] `quotes` / `quote_items` / `tire_specs` / `vehicle_catalog` / `part_compatibilities` / `product_barcodes` / `print_jobs` / `printer_configs` présentes.
- [ ] `pre_purchase_requests` / `pre_purchase_events` + 3 RPC présentes.
- [ ] `audit_psr_*_guard` count = 29 (120000) + 23 (126000) = 52 ; `password_rotation_required` sur 11 tables modules.
- [ ] `open_ticket_count` corps durci (Production a déjà le corps durci).
- [ ] Empreinte du stock inchangée avant/après (indiquée par le script).
- [ ] Aucune donnée PSR modifiée/supprimée ; fiche `EMP-HASSAN`, profil `hassan b`, Hassan + Concurrence Test 2 intacts (fiche créée pour Hassan seul si backfill prévu).
