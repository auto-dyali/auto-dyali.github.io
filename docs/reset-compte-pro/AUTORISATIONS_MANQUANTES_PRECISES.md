# Demande humaine unique — Reset compte PRO (autorisations manquantes)

**Statut mission :** fonctionnalité **LIVRÉE EN PRODUCTION** (2027-01-01). PR #38 fusionnée dans `main` (merge `4ca209dcbf2a9e83ef50ce712fae8772f7724fc6`, head `abf9063`, CI verte). Migration `20261231100000_reset_compte_pro.sql` **appliquée** sur Production `nxmsqqoflskfajqrqddw` (vérifiée). Frontend **déployé** sur GitHub Pages (`ed34d02`, déploiement `success`, site HTTP 200). Backend Production joignable (REST 200). Aucun reset de compte client réel, aucune purge Storage. Détails : `CLOTURE_PREUVES.md` § « LIVRAISON EFFECTIVE — Production ».

**Ne pas redemander (déjà disponible/validé) :** worktree/branche, accès SQL Staging lecture/exécution via runner sécurisé, établissements jetables A/B Staging (E2E-TEST-ISO / E2E-TEST-AUTO-DYALI), test 5 modes Staging (EXECUTED_OK, ROLLBACK), 354 tests, 14 E2E locaux, 11 runner, 17 storage preflight, PGlite, concurrence, builds/lint/tsc, rollback SQL, dossier juridique, plan prod.

## 1. E2E UI Staging authentifié
- **Fournir :** compte Super Admin **Staging de test** (email + méthode OTP/MFA ou mot de passe temporaire) — jamais en clair dans le chat/logs ; utiliser un canal sécurisé.
- **Fournir :** confirmation écrite : « établissements E2E-TEST-ISO (A) et E2E-TEST-AUTO-DYALI (B) = jetables, données artificielles, reset autorisé sur A uniquement, 5 modes ».
- **Action ensuite :** exécuter `RUNBOOK_E2E_STAGING_PRET.md` (Playwright réel, storageState, preuve B intact).

## 2. Validation juridique Maroc
- **Fournir :** avis **écrit** d'un professionnel compétent sur `DOSSIER_JURIDIQUE_MA_A_SOUMETTRE.md` (durées de conservation, format opposable, inaltérabilité, purge storage après archivage, etc.).
- Aucune conformité juridique ne sera déclarée sans cet avis.

## 3. Push / Merge — ✅ TERMINÉ
- Push branche + PR #38 + merge dans `main` effectués (autorisation accordée). CI verte.

## 4. Déploiement Production — ✅ TERMINÉ (2027-01-01)
- Migration `20261231100000_reset_compte_pro.sql` appliquée sur Production `nxmsqqoflskfajqrqddw` (ciblée, `--single-transaction`, `ON_ERROR_STOP=1`, mot de passe via pgpass jamais affiché). Vérifiée en lecture seule.
- Frontend déployé sur GitHub Pages (`ed34d02`, déploiement `success`, site HTTP 200).
- Contrôles post-déploiement non destructifs effectués (backend REST 200). Rollback prêt (`supabase/rollbacks/reset-compte-pro/20261231100000.sql`).
- **Aucun** reset de compte client réel, **aucune** purge Storage physique.

## Facultatif (ne bloque pas)
- **Purge Storage physique :** reste **désactivée**. Si demandée un jour : autorisation écrite distincte + 2 objets artificiels A/B + dry-run validé + confirmation GO purge + secret hors chat. Aucun fichier réel supprimé à ce jour.
