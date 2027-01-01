# Demande humaine unique — Reset compte PRO (autorisations manquantes)

**Statut mission :** fonctionnalité **FUSIONNÉE dans `main`** via PR #38 — commit de merge `4ca209dcbf2a9e83ef50ce712fae8772f7724fc6` (branche source `feat/reset-compte-pro-super-admin`, head `abf9063`). CI du merge verte (`build` + `deploy` success). Production `nxmsqqoflskfajqrqddw` **intacte** — **déploiement Production NON effectué** (autorisation distincte requise).

**Ne pas redemander (déjà disponible/validé) :** worktree/branche, accès SQL Staging lecture/exécution via runner sécurisé, établissements jetables A/B Staging (E2E-TEST-ISO / E2E-TEST-AUTO-DYALI), test 5 modes Staging (EXECUTED_OK, ROLLBACK), 354 tests, 14 E2E locaux, 11 runner, 17 storage preflight, PGlite, concurrence, builds/lint/tsc, rollback SQL, dossier juridique, plan prod.

## 1. E2E UI Staging authentifié
- **Fournir :** compte Super Admin **Staging de test** (email + méthode OTP/MFA ou mot de passe temporaire) — jamais en clair dans le chat/logs ; utiliser un canal sécurisé.
- **Fournir :** confirmation écrite : « établissements E2E-TEST-ISO (A) et E2E-TEST-AUTO-DYALI (B) = jetables, données artificielles, reset autorisé sur A uniquement, 5 modes ».
- **Action ensuite :** exécuter `RUNBOOK_E2E_STAGING_PRET.md` (Playwright réel, storageState, preuve B intact).

## 2. Validation juridique Maroc
- **Fournir :** avis **écrit** d'un professionnel compétent sur `DOSSIER_JURIDIQUE_MA_A_SOUMETTRE.md` (durées de conservation, format opposable, inaltérabilité, purge storage après archivage, etc.).
- Aucune conformité juridique ne sera déclarée sans cet avis.

## 3. Push / Merge
- **Fournir :** autorisation explicite de `git push` de la branche et de la fusion (merge) selon le processus du projet.
- **Action ensuite :** push branche → créer/finir PR (`PR_DESCRIPTION.md` prêt) → merge après review/CI.

## 4. Déploiement Production
- **Fournir :**
  - autorisation explicite de déploiement Production ;
  - confirmation sauvegarde/PITR effectuée (+ identifiant) ;
  - fenêtre de déploiement + responsable désignés.
- **Action ensuite :** migrer `20261231100000_reset_compte_pro.sql` (ciblé, pas de db push global) → déployer frontend → contrôles post-déploiement non destructifs → preuves. Rollback prêt (`supabase/rollbacks/reset-compte-pro/20261231100000.sql`).

## Facultatif (ne bloque pas)
- **Purge Storage physique :** reste **désactivée**. Si demandée un jour : autorisation écrite distincte + 2 objets artificiels A/B + dry-run validé + confirmation GO purge + secret hors chat. Aucun fichier réel supprimé à ce jour.
