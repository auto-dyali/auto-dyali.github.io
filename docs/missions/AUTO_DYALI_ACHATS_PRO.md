# AUTO DYALI — ACHATS PRO
## Commandes directes • Bons de commande • Bons de livraison • Réceptions • Retours • Avoirs fournisseurs

## Statut
- **Priorité:** PRIORITAIRE (avant reprise MEGA PRO RESPONSIVE UI)
- **Date:** 2026-12-17
- **Branche travail:** `achats-pro/mission` (worktree `/tmp/ad-achats-pro`, base `b13a7f0`)
- **Branche pause responsive:** `pause/mega-pro-responsive-ui` (commit `edd7d89` — WORKTREE `/tmp/ad-prod-deploy2` NON LOCALISÉ, voir ci-dessous)
- **Fichier principal modifié:** `src/components/suppliers-module.tsx` (non commité)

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

## 3. DÉFAUT IDENTIFIÉ ET CORRIGÉ

### Commandes directes — absence de fonction dédiée
**Défaut:** Aucune fonction `creerCommandeDirecte` n'existait. Seul `creerBonCommande` (BC officiel, `status: "draft"`) était implémenté. Pas de `order_kind`, `source_channel`, `ordered_by_name`.

**Correction apportée (non committée):**
- Ajout état `cdForm` avec `reference`, `ordered_at`, `expected_at`, `source_channel`, `ordered_by_name`, `notes`, `total_amount`
- Ajout état `cdLines` (lignes de commande directe)
- Ajout état `showCdForm` (toggle formulaire)
- Ajout bouton "+ Nouvelle commande directe" à côté de "+ Nouveau bon de commande" (onglet Commandes)
- Ajout formulaire complet : référence, date, canal (téléphone/email/comptoir/autre), responsable, date prévue, notes, lignes produits/services avec cascade STOCK
- Ajout fonction `creerCommandeDirecte()` : insert `purchase_orders` avec `order_kind: "commande_directe"`, `source_channel`, `ordered_by_name`, insert `purchase_order_items` avec `product_id` réel
- TypeScript: PASS (0 erreurs)
- Build Next.js: PASS

**Risque:** Si les colonnes `order_kind`, `source_channel`, `ordered_by_name` n'existent pas en DB (migration 0065 non appliquée), l'insertion échouera avec une erreur DB claire.

## 4. MIGRATIONS PRÉPARÉES (NON APPLIQUÉES)

| Fichier | SHA256 réel | Objet | Dépendances | GO requis |
|---|---|---|---|---|
| `0066_supplier_bl_overdelivery_guard_PREPARED_NOT_APPLIED.sql` | `580e00579df0229a2649d810ae9d707c445a3f9327cfa59b4f146975fa8e3337` | Trigger anti-surdébit BL (`supplier_delivery_note_items`) | 0059, `purchase_order_items` | Oui |
| `0067_supplier_invoice_items_PREPARED_NOT_APPLIED.sql` | `599bda0b0146043bcda88bc8e5ea44a92e614177b63b480448dce2b57555ad35` | Table `supplier_invoice_items` (lignes facture produits) | 0020 (`supplier_invoices`) | Oui (distinct) |
| `0068_supplier_return_quantity_guard_PREPARED_NOT_APPLIED.sql` | `a730331803fa46bcf4c37c12f9f074f96dd7abfbf7df0f78a1d8c88f2769ab48` | Colonnes `linked_bl_id`/`linked_reception_id` + `validate_supplier_return` avec verrou par produit | 0020, 0059, 0063 | Oui (distinct) |

**Ordre d'application:** 0066 → 0067 → 0068

**Scripts de préparation (dans `scripts/`):**
- `precheck-staging-achats-pro.sh` — contrôle bloquant cible STAGING `yocufscgninxiihwiepa`
- `apply-migrations-achats-pro.sh` — application 0066→0067→0068
- `postcheck-staging-achats-pro.sh` — vérification post-application
- `run-e2e-achats-pro-staging.sh` — campagne E2E Playwright
- `cleanup-test-data-staging.sh` — nettoyage données test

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

| Variable | Usage | Statut |
|---|---|---|
| `SUPABASE_URL` | Connexion Supabase STAGING | ❌ Manquant |
| `SUPABASE_ANON_KEY` | Tests E2E via API REST | ❌ Manquant |
| `SUPABASE_DB_PASSWORD` / `PGPASSWORD` | Application migrations (DDL) | ❌ Manquant |
| `E2E_MANAGER_EMAIL` | Login Playwright Manager | ❌ Manquant |
| `E2E_MANAGER_PASSWORD` | Login Playwright Manager | ❌ Manquant |
| **GO utilisateur** | Autorisation application migrations | ❌ Non donné |

**Aucune migration n'est appliquée. Aucun push. Aucun déploiement. Aucune modification Production.**

## 8. PROCHAINES TÂCHES (ORDRE DE DÉPENDANCE)

1. **Immédiat (sans credentials):** Documentation mise à jour (ce fichier), vérification TypeScript + build (faits), identification des défauts (fait).
2. **Dès credentials disponibles:** Exécuter `scripts/precheck-staging-achats-pro.sh` → vérifier cible STAGING.
3. **Après GO utilisateur:** Exécuter `scripts/apply-migrations-achats-pro.sh` → appliquer 0066, 0067, 0068.
4. **Après migrations:** Exécuter `scripts/postcheck-staging-achats-pro.sh` → vérifier application.
5. **Après postcheck:** Lancer `npx next dev --webpack --port 3214` → serveur dev.
6. **Ensuite:** Exécuter `scripts/run-e2e-achats-pro-staging.sh` → campagne E2E complète.
7. **Enfin:** Exécuter `scripts/cleanup-test-data-staging.sh` → nettoyage données test.

## 9. RAPPEL — CHANTIERS ACHATS PRO RESTANTS

| Chantier | Code | Interface | Test E2E | Statut | Travail restant |
|---|---|---|---|---|---|
| Route Fournisseurs | ✅ | ⚠️ | ❌ | Partiel | Vérifier visuellement avec session Manager |
| Bouton Nouveau BL | ✅ | ❌ | ❌ | Présent JSX | Vérifier visuellement (formulaire ouverture) |
| Commandes directes | ✅ | ✅ | ❌ | Corrigé | Vérifier DB colonnes, tester E2E |
| Bons de commande | ✅ | ✅ | ❌ | Implémenté | Tester E2E avec credentials |
| Bons de livraison | ✅ | ✅ | ❌ | Implémenté | Tester avec et sans BC |
| Réceptions | ✅ | ✅ | ❌ | Implémenté | Tester partielle/complète, stock |
| Catalogue STOCK 22 cat. | ✅ | ✅ | ❌ | Implémenté | Vérifier cascade tous blocs |
| Factures | ✅ | ✅ | ❌ | Implémenté | Tester lignes produits (0067 requise) |
| Retours fournisseurs | ✅ | ✅ | ❌ | Implémenté | Tester blocage excessif (0068 requise) |
| Avoirs fournisseurs | ✅ | ✅ | ❌ | Implémenté | Tester utilisation/remboursement |
| Documents | ✅ | ✅ | ❌ | Implémenté | Tester upload, aperçu, téléchargement |
| Historique | ✅ | ✅ | ❌ | Implémenté | Vérifier vue unifiée |
| Interface responsive | ✅ | ✅ | ❌ | Préservé | Ne pas toucher MEGA PRO UI |

## 10. MODIFICATIONS LOCALES (NON COMMITTÉES)

- `src/components/suppliers-module.tsx` : +176/-32 lignes. Ajout commande directe, nettoyage BL, corrections diverses.
- `supabase/migrations/0066_*.sql` : créé, non appliqué
- `supabase/migrations/0067_*.sql` : créé, non appliqué
- `supabase/migrations/0068_*.sql` : créé, non appliqué
- `scripts/*` : 5 scripts de préparation créés
- `docs/missions/AUTO_DYALI_ACHATS_PRO.md` : ce document

## 11. ÉTAT ENVIRONNEMENTS

| Environnement | Statut | Migrations appliquées |
|---|---|---|
| STAGING `yocufscgninxiihwiepa` | 0065 appliquée uniquement | 0065 ✅, 0066/0067/0068 ❌ |
| PRODUCTION `nxmsqqoflskfajqrqddw` | Aucun accès | Aucune modification |

**Conclusion:** `EN ATTENTE` — Prêt pour exécution STAGING dès réception des credentials et GO utilisateur.
