# PR — feat(super-admin): réinitialisation individuelle des comptes Pro (Reset compte PRO)

**Branche :** `feat/reset-compte-pro-super-admin` → base : `main` (ou branche cible autorisée)
**Commit :** `ed2cc32` (base `69e4160`) — **FUSIONNÉ** via PR #38, commit de merge `4ca209dcbf2a9e83ef50ce712fae8772f7724fc6` sur `main` (head `abf9063`).
**Périmètre :** 42 fichiers, mission exclusively Reset compte PRO. Aucun autre projet touché.

## Résumé
Super Admin → Entreprises → Actions → « Réinitialiser le compte » : réinitialisation **individuelle** des données opérationnelles d'un seul établissement Auto Dyali Pro, en 5 modes (ventes, stocks, documents commerciaux, chèques, compte complet), avec isolation absolue par établissement.

## Ce qui est livré
### Frontend
- `src/components/reset-compte-modal.tsx` : modal premium (choix mode, aperçu serveur, double confirmation nom exact + case, exécution, rapport avant/après).
- `src/components/super-admin-actions-menu.tsx` : action « Réinitialiser le compte » (icône + aria-label).
- `src/app/super-admin/entreprises/page.tsx` : intégration action + modal + toast succès.

### Base de données
- `supabase/migrations/20261231100000_reset_compte_pro.sql` :
  - Table `public.commercial_documents_archive` (archivage légal factures avant suppression) + RLS `is_saas_admin()` SELECT uniquement.
  - `admin_reset_establishment_preview(uuid, text)` : compteurs réels par mode.
  - `admin_reset_establishment(uuid, text, text, boolean)` : exécution contrôlée (nom exact + confirmation finale), verrou `pg_advisory_xact_lock` par établissement, filtrage strict `establishment_id`, refus relations inter-établissements, archivage avant suppression, remise à zéro stocks (quantités seules, catalogue conservé), transaction atomique + rollback intégral, journalisation `audit_log`.
  - Fonctions `SECURITY DEFINER`, `search_path = public, auth, pg_temp`, garde `is_saas_admin()`.
- `supabase/rollbacks/reset-compte-pro/20261231100000.sql` : rollback ciblé (archive non supprimée si non vide — sécurité légale).

### Conservations garantie (même en mode complet)
Comptes utilisateurs, rôles, permissions, abonnement/plan, catalogue produits (stock remis à zéro si mode le prévoit, références/codes-barres/catégories/prix conservés), clients, fournisseurs, paramètres, modèles de documents, journal d'audit.

### Tests & sécurité
- `scripts/test-reset-compte-pro-pglite.mjs` : SUCCES_GLOBAL (PGlite, migration réelle).
- `scripts/reset-compte-pro/test-concurrency-local.sh` : PASS (même établissement sérialisé, établissements différents isolés, erreur→rollback, archivage concurrent sans doublon, voisin intact, verrou libéré).
- `scripts/reset-compte-pro/run-staging-sql.mjs` + `test-staging-runner-safety.mjs` : runner staging sécurisé (refuse prod, allowlist, dry-run réel, exécution autorisée explicitement, identité connexion, secrets masqués) — 11/11.
- `scripts/reset-compte-pro/staging-fixtures.sql` : test 5 modes isolation A/B sur Staging réel (établissements jetables E2E-TEST-ISO / E2E-TEST-AUTO-DYALI), transaction ROLLBACK, B prouvé inchangé — EXECUTED_OK.
- Audits lecture seule : `reset-integrity-audit.sql`, `storage-integrity-check.sql`, `archive-integrity-check.sql` (0 orphelin/0 doublon/0 null sur staging).
- E2E local Chromium mocké : `tests/e2e/reset-compte-pro-local.spec.ts` — 14/14 (5 modes, payload, isolation voisin, refus nom/confirmation, double clic, erreur serveur, responsive 390/768/1280, scénario non-admin refusé, réseau localhost uniquement).
- Harnais local temporaire : `tests/fixtures/reset-compte-pro/e2e-reset-local-page.tsx` + `scripts/reset-compte-pro/run-local-e2e.mjs` (créé/supprimé à l'exécution, jamais livré dans `src/app`).
- Garde livraison : `check-no-e2e-route.mjs` (prebuild) + `test-reset-e2e-route-absence.mjs` — route E2E absente du build.
- Storage : preflight purge simulé 17/17 ; purge physique **désactivée** (facultative, procédure séparée).

## Validations déjà obtenues
- 354 tests applicatifs PASS ; tsc/lint/build PASS ; isolation Staging 5 modes + B intact (ROLLBACK) ; concurrence PASS ; PGlite PASS ; runner 11/11 ; storage 17/17 ; E2E local 14/14.

## Reste en attente (autorisations externes)
1. E2E UI Staging authentifié (compte SA test + OTP/MFA) — runbook prêt.
2. Avis juridique écrit Maroc (dossier `DOSSIER_JURIDIQUE_MA_A_SOUMETTRE.md`).
3. Autorisation push/merge + déploiement Production (plan `PLAN_MISE_EN_PRODUCTION_RESET_COMPTE_PRO.md`).

## Risques / notes
- Migration additive uniquement (aucune donnée existante modifiée à la création).
- Rollback disponible ; archive factures préservée comme source de restauration documentaire.
- Aucun secret versionné ; runner et specs masquent les secrets.
