# Plan mise en production — Reset compte PRO (préparation)

## Statut
- Production `nxmsqqoflskfajqrqddw` : **NON TOUCHÉE**.
- Déploiement : **NON AUTORISÉ** (autorisation explicite requise).
- GO prod conditionnel: uniquement après validations externes + autorisation.

## Pré-déploiement (obligatoire)
1. **Geler périmètre**: confirmer commit/artefacts mission uniquement; pas d’autres changements.
2. **Sauvegarde DB prod** (avant migration): snapshot/backup PITR confirmé + identifiant de sauvegarde noté.
3. **Sauvegarde config**: exporter variables/env concernées (sans secrets dans rapport).
4. **Revue migration**: appliquer uniquement `supabase/migrations/20261231100000_reset_compte_pro.sql` si non présente; ne pas lancer `db push` global.
5. **Plan rollback**: `supabase/rollbacks/reset-compte-pro/20261231100000.sql` testé sur base jetable; procédure de restauration DB prête.
6. **Fenêtre**: créneau validé, responsable présent, communication interne.

## Contrôles sécurité avant prod
- RLS/GRANT archive: SELECT SA uniquement.
- Fonctions `SECURITY DEFINER` + `search_path` limité.
- `is_saas_admin()` requis côté serveur.
- Aucune route E2E locale en build (`npm run build` + check route).
- Runner staging/prod guards actifs.

## Déploiement contrôlé (après autorisation explicite uniquement)
1. Appliquer migration ciblée sur prod (transaction/outil contrôlé).
2. Déployer frontend compatible (même release).
3. Smoke test non destructif: ouverture page Entreprises, menu Actions, ouverture modal reset, aperçu sur établissement jetable de test uniquement (si autorisé) — **aucun reset sur établissement client**.
4. Vérifier logs/audit.

## Contrôles post-déploiement
- Page Super Admin Entreprises charge.
- Action « Réinitialiser le compte » visible SA uniquement.
- Aperçu fonctionne (lecture).
- Aucune erreur console/API critique.
- Aucune modification données établissements réels.

## Rollback
- Si anomalie migration/app: rollback applicatif + SQL rollback ciblé selon procédure.
- Si incident données: restauration sauvegarde/PITR selon gravité.

## Interdits
- Pas de reset réel client.
- Pas de purge storage physique sans autorisation distincte.
- Pas de push/merge/deploy sans autorisation explicite.

## État préparation (2027-01-01) — commit prêt, déploiement NON AUTORISÉ
- Commit de merge sur `main` : `4ca209dcbf2a9e83ef50ce712fae8772f7724fc6` (PR #38, branche source `feat/reset-compte-pro-super-admin`, head `abf9063`, base initiale `69e4160`). **POUSSÉ / FUSIONNÉ dans `main`. CI du merge verte.**
- **DÉPLOIEMENT PRODUCTION EFFECTUÉ (2027-01-01) :** migration `20261231100000_reset_compte_pro.sql` appliquée sur `nxmsqqoflskfajqrqddw` (vérifiée) ; frontend GitHub Pages déployé (`ed34d02`, `success`, HTTP 200) ; backend Production joignable (REST 200). Aucun reset client réel, aucune purge Storage. Preuves : `CLOTURE_PREUVES.md` § « LIVRAISON EFFECTIVE — Production ».
- Arbre de travail propre après commit ; aucune route E2E/temporaire/fixture livrée dans `src/app`.
- Migration à appliquer en Production : `supabase/migrations/20261231100000_reset_compte_pro.sql` (additive ; order après `20261229120000_permissions_ai_hardening.sql`).
- Rollback SQL : `supabase/rollbacks/reset-compte-pro/20261231100000.sql`.

### Commandes exactes préparées (à exécuter UNIQUEMENT après autorisation explicite + sauvegarde vérifiée)
1. Sauvegarde/PITR Production (confirmée + identifiant noté) — prérequis bloquant.
2. Migration ciblée (pas de db push global) :
   `psql "$PROD_DB_URL" -v ON_ERROR_STOP=1 --single-transaction -f supabase/migrations/20261231100000_reset_compte_pro.sql`
   (où `$PROD_DB_URL` = connexion Production `nxmsqqoflskfajqrqddw`, fournie de manière sécurisée hors chat).
3. Déploiement frontend de la release incluant la branche mergée (processus CI/CD existant du projet).
4. Contrôles post-déploiement non destructifs (voir plus haut) : page Entreprises charge, action visible SA, aperçu OK, aucune erreur, **aucun reset sur établissement client**.
5. En cas d'incident : rollback applicatif + `supabase/rollbacks/reset-compte-pro/20261231100000.sql` (uniquement sur autorisation) ; restauration PITR selon gravité.

### Fenêtre / responsable
- Fenêtre : À DESIGNER (humain).
- Responsable déploiement : À DESIGNER (humain).
- Autorisation explicite de push/merge + déploiement : À FOURNIR (humain).
