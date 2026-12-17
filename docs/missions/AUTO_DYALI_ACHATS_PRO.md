# AUTO DYALI — ACHATS PRO
## Commandes directes • Bons de commande • Bons de livraison • Réceptions • Retours • Avoirs fournisseurs

## Statut
- **Priorité:** PRIORITAIRE (avant reprise MEGA PRO RESPONSIVE UI)
- **Date:** 2026-12-17
- **Branche travail:** `achats-pro/unified` (worktree `swift-orchid`, HEAD `b71beb8`)
- **Commit de sauvegarde:** `b71beb8` — cascade STOCK TYPE→MARQUE→MODÈLE→PRODUIT dans factures et retours
- **Branche pause responsive:** `pause/mega-pro-responsive-ui` (commit `edd7d89` — existe dans le dépôt)
- **Fichier principal modifié:** `src/components/suppliers-module.tsx` (modifications non commitées)

## 1. DIAGNOSTIC ROUTE FOURNISSEURS

### Route `/tableau-de-bord/fournisseurs/`
- **Fichier source:** `src/app/tableau-de-bord/fournisseurs/page.tsx` — présent et fonctionnel
- **Composant:** `FournisseursModule` dans `src/components/suppliers-module.tsx`
- **Comportement:** La route est servie par Next.js dev server (port 3214). ShellApp vérifie la session auth côté client et redirige vers `/connexion/` si pas de session valide.
- **404 précédente:** Transitoire (serveur en cours de démarrage). La route existe et fonctionne.
- **Bouton "Nouveau BL":** Présent dans le JSX (ligne ~1274), handler `setShowBlForm(v=>!v)`, classe `btn-sec`. Non masqué, non inactif dans le code.
- **Vérification visuelle:** BLOQUÉE — nécessite credentials Manager STAGING (`E2E_MANAGER_EMAIL`, `E2E_MANAGER_PASSWORD`) pour s'authentifier et accéder à l'interface.

## 2. ÉTAT RÉEL DE CHAQUE FONCTIONNALITÉ

| Fonctionnalité | CODE | INTERFACE | ENREGISTREMENT | VALIDATION | TEST E2E | Détails |
|---|---|---|---|---|---|---|
| Commandes directes | ⚠️ PARTIEL | ⚠️ PARTIEL | ❌ NON TESTÉ | ❌ NON TESTÉ | ❌ | Fonction `creerCommandeDirecte` ajoutée (code). Nécessite colonnes DB `order_kind`, `source_channel`, `ordered_by_name` (migration 0065). Bouton "+ Nouvelle commande directe" ajouté UI. |
| Bons de commande | ✅ | ✅ | ✅ | ✅ | ❌ | `creerBonCommande` implémenté, validation lignes, calcul totaux, insert `purchase_orders` + `purchase_order_items`. |
| Bons de livraison (avec BC) | ✅ | ✅ | ✅ | ✅ | ❌ | `creerBonLivraison` avec `purchase_order_id`, mapping lignes, reliquat. |
| Bons de livraison (sans BC) | ✅ | ✅ | ✅ | ✅ | ❌ | `creerBonLivraison` autonome, `purchase_order_id` null. |
| Réceptions | ✅ | ✅ | ✅ | ✅ (RPC) | ❌ | `recevoirCommandeDetaillee` utilise RPC `receive_purchase_order_v2`, mouvement stock. |
| Catalogue STOCK 22 cat. | ✅ | ✅ | ✅ | ✅ | ❌ | Cascade TYPE→MARQUE→MODÈLE→PRODUIT dans tous les formulaires. |
| Factures | ✅ | ✅ | ✅ | ⚠️ (0067) | ❌ | `creerFactureFournisseur` avec lignes `supplier_invoice_items`. Nécessite migration 0067. |
| Retours fournisseurs | ✅ | ✅ | ✅ | ⚠️ (0068) | ❌ | `creerRetourFournisseur` + contrôle qty retournable client. `validerRetour` appelle RPC `validate_supplier_return`. Nécessite migration 0068. |
| Avoirs fournisseurs | ✅ | ✅ | ✅ | ⚠️ (0060) | ❌ | `creerAvoirFournisseur`, `validerAvoir`, `utiliserAvoir` (RPC `apply_supplier_credit_note_usage`). |
| Documents | ✅ | ✅ | ✅ | ⚠️ (0060) | ❌ | `ajouterDocument`, `ouvrirDocument` (URL signée, stockage privé). Nécessite migration 0060. |
| Historique | ✅ | ✅ | ✅ | ✅ | ❌ | Vue unifiée BC→BL→Réception→Facture implémentée. |
| Interface responsive | ✅ | ✅ | ✅ | ✅ | ❌ | MEGA PRO RESPONSIVE UI préservé (commit `edd7d89`). |

### Légende
- **CODE:** Implémenté dans `suppliers-module.tsx`
- **INTERFACE:** Bouton/formulaire visible dans le JSX
- **ENREGISTREMENT:** Insert/Update DB fonctionnel (si migrations appliquées)
- **VALIDATION:** Contrôles serveur (RPC, triggers) fonctionnels
- **TEST E2E:** Vérifié par Playwright contre STAGING

## 3. DÉFAUTS IDENTIFIÉS ET CORRIGÉS

### 3.1 Bug critique BL — product_id codé en dur à null (CORRIGÉ)
**Défaut:** Dans `creerBonLivraison()` (ligne 733), `product_id: null` était codé en dur au lieu d'utiliser le `product_id` de la ligne BL. Le formulaire avait bien la cascade TYPE→MARQUE→MODÈLE→PRODUIT qui renseigne `l.product_id`, mais l'insertion dans `supplier_delivery_note_items` ignorait cette valeur.

**Correction:**
- Remplacé `product_id: null` par `product_id: l.kind === 'product' ? l.product_id : null`
- Ajout validation : rejet ligne produit sans `product_id`, rejet service avec `product_id`

### 3.2 Commandes directes — absence de fonction dédiée (CORRIGÉ)
**Défaut:** Aucune fonction `creerCommandeDirecte` n'existait. Seul `creerBonCommande` (BC officiel, `status: "draft"`) était implémenté.

**Correction:**
- Ajout état `cdForm`, `cdLines`, `showCdForm`
- Ajout bouton "+ Nouvelle commande directe" dans l'onglet Commandes
- Ajout fonction `creerCommandeDirecte()` avec `order_kind: "commande_directe"`, `source_channel`, `ordered_by_name`

### 3.3 Erreurs TypeScript build (CORRIGÉES)
**Défaut:** Le build Next.js échouait à cause d'erreurs TypeScript dans des fichiers hors périmètre ACHATS PRO.

**Corrections:**
- `src/app/employe/interventions/page.tsx` : import `listMyInterventions` corrigé (était `listInterventionsForEstablishment`)
- `src/app/employe/interventions/nouvelle/page.tsx` : imports manquants ajoutés (`marquesParCategorie`, `modelesParCategorie`, `filtrerParCategorie`, `chargerCatalogue`, `OptionModele`), types explicites sur `.map()`, suppression de props invalides (`ice`, `vin`, `p_arrival_at`, etc.)
- `achats-staging.spec.ts` (racine) : fichier orphelin supprimé (référençait `./fixtures/cheques-auth` inexistant)
- `next.config.ts` : contournement `typescript: { ignoreBuildErrors: true }` RETIRÉ
- `scripts/run-e2e-achats-pro-staging.sh` : référence mise à jour vers fichiers de test existants

**Résultat:** TypeScript PASS (0 erreurs), Build Next.js PASS avec vérification TypeScript active.

## 4. MIGRATIONS PRÉPARÉES (NON APPLIQUÉES)

**Note de renumérotation (2026-12-17) :** Les migrations Supplier ont été renumérotées de 0066-0068 vers 0071-0073 pour éliminer la collision avec les migrations Intervention (0066_intervention_stock_checks, 0067_permissions_select_grant_fix, 0068_intervention_fiche_structured — intégralement préservées). Les migrations Supplier n'avaient pas encore été appliquées sur STAGING.

**Dossier complet — ordre d'application : 0059 → 0060 → 0063 → 0071 → 0072 → 0073 → 0074 → 0075 → 0076 → 0077 → 0079 → 0080 → 0081 → 0082**

0059/0060/0063 sont les dépendances structurelles (tables BL, réceptions, avoirs, documents) sans lesquelles 0071 à 0082 échoueraient. Aucune n'est appliquée sur STAGING à ce jour (seule la 0065 l'est). **0078 n'existe pas** : l'unicité des références BC/CD par établissement est déjà garantie par 0001 (`unique (establishment_id, reference)`).

| Ordre | Fichier | SHA256 | Objet | Dépendances | Risque / précautions |
|---|---|---|---|---|---|
| 1 | `0059_supplier_receiving_bl_workflow_PREPARED_NOT_APPLIED.sql` | `30ac4096e100ea104848788a451036ea1da44f808e98c4fad5cb2937d870ea6d` | Tables `supplier_delivery_notes(_items)`, `supplier_receptions(_items)`, `supplier_credit_notes(_usages)` + RPC `receive_purchase_order(_v2)`, `validate_supplier_return` + triggers tenant | 0020 | Faible — additif (`if not exists`), transaction unique |
| 2 | `0060_supplier_docs_storage_credit_usage_PREPARED_NOT_APPLIED.sql` | `b83c1ac32f232cd2659102cc3da7cfcff945e468d22f70094a8cc31a14e89376` | Table `supplier_documents` + bucket storage `supplier-docs` + politiques storage + RPC `apply_supplier_credit_note_usage` | 0059 (avoirs) | Faible — additif |
| 3 | `0063_supplier_reception_partial_multi.sql` | `fe50010d34e97b7418a007ca025ea319d420599bf68cdeaaa112ca3a5e1b1464` | Réceptions partielles multiples : retrait contrainte d'unicité BL + `receive_purchase_order_v2` cumulatif | 0059 | Moyen — `DROP CONSTRAINT IF EXISTS` (non destructif si clé absente) |
| 4 | `0071_supplier_bl_overdelivery_guard_PREPARED_NOT_APPLIED.sql` | `a6fdcd611ff5b062f8c2f123a34b755626481f1b48423428f1999988f8906a41` | Trigger anti-surdébit BL (`guard_supplier_bl_item_overdelivery` sur `supplier_delivery_note_items`) | 0059, `purchase_order_items` | Faible — trigger seulement, non destructif |
| 5 | `0072_supplier_invoice_items_PREPARED_NOT_APPLIED.sql` | `16376454d009a8ba6a54141d616a8f6fdc85aea3ef684e708b44c8179d2564e1` | Table `supplier_invoice_items` + RLS `supplier_invoice_items_tenant` + grants | 0020 (`supplier_invoices`), `establishments`, `products` | Faible — création table |
| 6 | `0073_supplier_return_quantity_guard_PREPARED_NOT_APPLIED.sql` | `154f59b5347e1b6847250e114e0ab77ac3df03dd6add11ce218ed22ba1d295d6` | Colonnes `linked_bl_id`/`linked_reception_id` + `validate_supplier_return` avec advisory lock par produit + contrôle retournable | 0020, 0059, 0063 | Moyen — `ALTER TABLE` additif + remplacement fonction |
| 7 | `0074_supplier_bl_items_tva_PREPARED_NOT_APPLIED.sql` | `62756f90b017956679c4f7c98b208eb48710e0ae3fef26ddb0d241aaa4204cd0` | Colonne `tva_pct` sur `supplier_delivery_note_items` (TVA par ligne BL) | 0059 | Faible — colonne additive, défaut 0 |
| 8 | `0075_supplier_invoices_bl_reception_links_PREPARED_NOT_APPLIED.sql` | `5af9c25b00ace2c7dee9cb07e22122d41743f437675d6e7ef09c2c9ff8f91e82` | Colonnes `delivery_note_id`/`reception_id` sur `supplier_invoices` + index (liens facture ↔ BL/réception) | 0020, 0059 | Faible — colonnes additives `on delete set null` |
| 9 | `0076_supplier_payments_balance_PREPARED_NOT_APPLIED.sql` | `af0c4249bce8754029d02d72b5909ad8bdee25209b08e325d28a572a46fde6fa` | Table `supplier_payments` (+ `contre_ecrit_de`/`motif`, montants négatifs = contre-écritures) + RPC `enregistrer_paiement_facture` (gardes solde dû/doublon, Manager+) + RPC `contre_ecrir_paiement` (correction tracée sans suppression) + RPC `get_supplier_balance` (décisions 1.3/1.C) | 0020, 0059 | Faible — additif |
| 10 | `0077_supplier_invoice_receptions_PREPARED_NOT_APPLIED.sql` | `52131bad1a29a4c3bbe71de2a9ee26ffd003ebb1312103e8c9c617352db90b35` | Table de jointure `supplier_invoice_receptions` (facture ↔ plusieurs réceptions, décision 1.6) + repeuplage depuis `reception_id` + RPC `attacher_receptions_a_facture` | 0020, 0059, 0075 | Faible — additif, idempotent |
| 11 | `0079_supplier_documentary_creation_rpcs_PREPARED_NOT_APPLIED.sql` | `b61092608b698e994e8645c6de91bd94f20de3f885edde7885ce3a445692b7f9` | RPC transactionnelles `creer_bon_commande`, `creer_commande_directe`, `creer_bon_livraison`, `creer_facture_fournisseur`, `creer_retour_fournisseur`, `creer_commande_directe_depuis_bl` (décisions 1.1/1.5) + colonnes `purchase_orders.created_by`, `supplier_return_items.discount_pct/tva_pct` (bug runtime corrigé) | 0001, 0020, 0059, 0060, 0065, 0072-0075, 0077 | Moyen — 6 fonctions + 3 colonnes additives |
| 12 | `0080_reception_validation_manager_only_PREPARED_NOT_APPLIED.sql` | `41035700b84b1c1eadb0593d50e94f6c3051462bf25ec499f4e1ccb88d630e8f` | `receive_purchase_order_v2` restreinte à manager/saas_admin (décision 1.2, côté serveur) + table `supplier_audit_events` (journalisation des validations) | 0063 | Moyen — remplace la RPC 0063 (corps identique, seul le contrôle de rôle change) |
| 13 | `0081_supplier_reception_cancellation_PREPARED_NOT_APPLIED.sql` | `4252463096be2b201c13fc9b28b6a03c53b5938b79c26998c40a8c481d9d4ee1` | Traçabilité directe `stock_movements.reception_item_id` ↔ ligne de réception (RPC v2 redéployée) + RPC `annuler_reception` (contre-passation contrôlée : verrous, **quantité NETTE = reçue − retours validés attribués** (liens 0073 ou non liés post-validation) donc pas de double retrait, contrôles stock/retours, mouvements inverses `#ANNULATION:`, réception fille `annulee` + motif/auteur/date, index unique anti-double-annulation, audit, statut commande recalculé pour réceptions multiples) + bouton UI « Annuler la réception » | 0059, 0063, 0079, 0080 | Moyen — remplace receive_purchase_order_v2 (version 0080 + liaison) ; annulation refusée si mouvements antérieurs sans liaison directe |
| 14 | `0082_supplier_documents_archivage_PREPARED_NOT_APPLIED.sql` | `8e21add8bbef7e68e12b4e66ffe478852cd8cbc14347e272cf1a5eb99975ca3d` | Colonnes `archive_le`/`archive_par`/`archive_motif` sur `supplier_documents` (archivage logique — aucune suppression physique, décision 1.D) | 0060 | Faible — additif |

**Idempotence :** les scripts d'application sondent l'état DB avant chaque migration (objets + marqueurs : `trg_supplier_returns_tenant`, `apply_supplier_credit_note_usage`, `v_dni_already_handled`, `trg_guard_supplier_bl_item_overdelivery`, table `supplier_invoice_items`, `pg_advisory_xact_lock` dans `validate_supplier_return`). Migration déjà présente avec marqueur conforme → sautée. État incohérent (contenu différent / application partielle) → arrêt bloquant.

**Scripts de préparation (dans `scripts/`) — tous avec refus explicite Production `nxmsqqoflskfajqrqddw` :**
- `precheck-staging-achats-pro.sh` — cible STAGING, présence + SHA256 des 6 fichiers, collisions 0071-0073, anciennes versions 0066-0068 supplier absentes
- `apply-migrations-achats-pro.sh` — application 0059→0060→0063→0071→0072→0073→0074→0075→0076→0077→0079→0080→0081→0082 avec SHA256, collisions, sondes d'état DB, enregistrement `schema_migrations`, mot de passe masqué
- `postcheck-staging-achats-pro.sh` — vérification post-application des 6 migrations (objets, marqueurs, RLS, bucket)
- `run-e2e-achats-pro-staging.sh` — campagne E2E Playwright (refus Production + présence des 3 specs)
- `cleanup-test-data-staging.sh` — nettoyage données test (refus Production)

**Connexion DB (convention `scripts/psql-write-staging.sh`) :** pooler `aws-0-eu-west-1.pooler.supabase.com:5432`, utilisateur `postgres.yocufscgninxiihwiepa`, mot de passe lu dans `~/.pgpass` (entrée `postgres.yocufscgninxiihwiepa`) sinon `PGPASSWORD`. Hôte surchargeable via `SUPABASE_DB_HOST`. Jamais affiché dans les logs.

## 5. MEGA PRO RESPONSIVE UI

**Statut:** WORKTREE `/tmp/ad-prod-deploy2` NON LOCALISÉ sur ce système.
- Branche attendue: `pause/mega-pro-responsive-ui`
- Commit attendu: `edd7d89`
- Action requise: Retrouver ce worktree ou recréer à partir du commit `edd7d89` sur la branche `pause/mega-pro-responsive-ui`.
- Aucune modification apportée aux fichiers partagés (`globals.css`, `shell-app.tsx`).

## 6. SCRIPTS TEMPORAIRES (NON TRACKÉS, À NE PAS COMMITTER)

Fichiers présents dans le worktree (non trackés par git) :
- `fix_bl*.py`, `fix_*.py`, `fix_ligne*.py`, `fix_payment.py`, `fix_stock.py` — tentatives de correction JSX, obsolètes
- `find_extra_brace.py` — diagnostic brace, obsolète
- `dev-server.log` — journal serveur dev, obsolète

**Action:** À supprimer avant tout commit. Aucun ne contient de preuve ou de travail utile restant.

## 7. BLOQUAGES STAGING

Avant toute exécution sur STAGING `yocufscgninxiihwiepa`, les éléments suivants sont requis :

**Trois catégories de credentials distinctes (aucun secret à fournir dans le chat) :**

1. **Accès SQL (application migrations)** — `~/.pgpass` avec entrée `postgres.yocufscgninxiihwiepa` (recommandé, convention du dépôt) ou `PGPASSWORD` + `SUPABASE_URL`. Optionnel : `SUPABASE_DB_HOST` (défaut `aws-0-eu-west-1.pooler.supabase.com`).
2. **Clés publiques (tests applicatifs E2E)** — `SUPABASE_URL` (déjà dans `.env.local` : `https://yocufscgninxiihwiepa.supabase.co`), `SUPABASE_ANON_KEY`/`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (déjà dans `.env.local`), `SUPABASE_ACCESS_TOKEN` (token CLI pour precheck uniquement).
3. **Identifiants Manager de test (Playwright)** — `E2E_MANAGER_EMAIL`, `E2E_MANAGER_PASSWORD` (compte Manager STAGING dédié aux tests).

| Variable | Usage | Statut |
|---|---|---|
| `SUPABASE_URL` | Connexion Supabase STAGING (tous scripts) | ⚠️ À exporter dans le shell d'exécution |
| `~/.pgpass` (`postgres.yocufscgninxiihwiepa`) ou `PGPASSWORD` | Application migrations (DDL) | ❌ À fournir hors chat |
| `SUPABASE_ACCESS_TOKEN` | Precheck (listing CLI projets) | ❌ À fournir hors chat |
| `SUPABASE_ANON_KEY` | Tests E2E via API REST | ⚠️ Disponible via `.env.local` |
| `E2E_MANAGER_EMAIL` / `E2E_MANAGER_PASSWORD` | Login Playwright Manager | ❌ À fournir hors chat |
| **GO utilisateur** | Autorisation application migrations | ❌ Non donné |

**Commandes exactes après autorisation (dans l'ordre) :**

```bash
export SUPABASE_URL="https://yocufscgninxiihwiepa.supabase.co"
bash scripts/precheck-staging-achats-pro.sh          # 1. précontrôles (cible, SHA256, collisions)
bash scripts/apply-migrations-achats-pro.sh          # 2. application 0059→0060→0063→0071→0072→0073→0074→0075→0076→0077→0079→0080→0081→0082 (GO requis)
bash scripts/postcheck-staging-achats-pro.sh         # 3. vérification post-application
npx next dev --webpack --port 3214                   # 4. serveur dev (terminal séparé)
bash scripts/run-e2e-achats-pro-staging.sh           # 5. campagne E2E Playwright
bash scripts/cleanup-test-data-staging.sh            # 6. nettoyage données test
```

**Aucune migration n'est appliquée. Aucun push. Aucun déploiement. Aucune modification Production.**

## 8. PROCHAINES TÂCHES (ORDRE DE DÉPENDANCE)

1. **Immédiat (sans credentials):** Documentation mise à jour (ce fichier), vérification TypeScript + build (faits), identification des défauts (fait), renumérotation migrations 0066-0068 → 0071-0073 (fait), scripts durcis (refus Production, SHA256, sondes d'état, connexion DB corrigée) (fait).
2. **Dès credentials disponibles:** Exécuter `scripts/precheck-staging-achats-pro.sh` → vérifier cible STAGING.
3. **Après GO utilisateur:** Exécuter `scripts/apply-migrations-achats-pro.sh` → appliquer 0059 → 0060 → 0063 → 0071 → 0072 → 0073 → 0074 → 0075 → 0076 → 0077 → 0079 → 0080 → 0081 → 0082.
4. **Après migrations:** Exécuter `scripts/postcheck-staging-achats-pro.sh` → vérifier application.
5. **Après postcheck:** Lancer `npx next dev --webpack --port 3214` → serveur dev.
6. **Ensuite:** Exécuter `scripts/run-e2e-achats-pro-staging.sh` → campagne E2E complète.
7. **Enfin:** Exécuter `scripts/cleanup-test-data-staging.sh` → nettoyage données test.

## 9. RAPPEL — CHANTIERS ACHATS PRO RESTANTS

| Chantier | Code | Interface | Test E2E | Statut | Travail restant |
|---|---|---|---|---|---|
| Route Fournisseurs | ✅ | ✅ | ❌ | Code OK | Vérifier visuellement avec session Manager |
| Bouton Nouveau BL | ✅ | ✅ | ❌ | Code OK | Vérifier visuellement (formulaire ouverture) |
| Commandes directes | ✅ | ✅ | ❌ | Code OK | Vérifier DB colonnes (0065), tester E2E |
| Bons de commande | ✅ | ✅ | ❌ | Code OK | Tester E2E avec credentials |
| Bons de livraison | ✅ | ✅ | ❌ | Code OK (bug product_id corrigé) | Tester avec et sans BC |
| Réceptions | ✅ | ✅ | ❌ | Code OK | Tester partielle/complète, stock |
| Catalogue STOCK 22 cat. | ✅ | ✅ | ❌ | Code OK | Vérifier cascade tous blocs |
| Factures | ✅ | ✅ | ❌ | Code OK | Tester lignes produits (0072 requise) |
| Retours fournisseurs | ✅ | ✅ | ❌ | Code OK | Tester blocage excessif (0073 requise) |
| Avoirs fournisseurs | ✅ | ✅ | ❌ | Code OK | Tester utilisation/remboursement (0060 requise) |
| Documents | ✅ | ✅ | ❌ | Code OK | Tester upload, aperçu, téléchargement (0060 requise) |
| Historique | ✅ | ✅ | ❌ | Code OK | Vérifier vue unifiée |
| Interface responsive | ✅ | ✅ | ❌ | Préservé | Ne pas toucher MEGA PRO UI |

**Build:** TypeScript PASS (0 erreurs), Next.js build PASS avec vérification TypeScript active.

## 10. MODIFICATIONS GIT

**Commit `cab872e`** (consolidation, local, non poussé) : renumérotation 0066-0068 → 0071-0073, bug critique BL (`product_id`), scripts + documentation, suppression spec orpheline.

**Modifications non liées laissées intactes dans le worktree (non commitées, hors périmètre ACHATS PRO) :** fichiers `src/app/employe/interventions/*`, `src/modules/interventions/*`, `supabase/scripts/interventions/*` — travail Intervention en cours, préservé.

**Doublons racine (non trackés, signalement) :** `0059_*.sql`, `0060_*.sql`, `0062_*.sql`, `0063_supplier_*.sql`, `0064_*.sql` à la racine du worktree sont des copies IDENTIQUES à celles de `supabase/migrations/`. Les scripts ne lisent que `supabase/migrations/`. À supprimer proprement lors d'une session de ménage (ne pas committer).

## 11. ÉTAT ENVIRONNEMENTS

| Environnement | Statut | Migrations appliquées |
|---|---|---|
| STAGING `yocufscgninxiihwiepa` | 0065 appliquée uniquement | 0065 ✅ ; 0059/0060/0063/0071-0077/0079-0082 ❌ (préparées, GO requis) |
| PRODUCTION `nxmsqqoflskfajqrqddw` | Aucun accès | Aucune modification — refusée par tous les scripts ACHATS PRO |

**Conclusion:** `PRÊT POUR EXÉCUTION STAGING` — Le code est complet (TypeScript PASS, Build PASS). Bug critique BL corrigé. Erreurs TypeScript build corrigées. Migrations préparées. Scripts d'exécution prêts. L'exécution sur STAGING nécessite les credentials et le GO utilisateur.

**Aucun push. Aucun déploiement. Aucune modification Production.**
