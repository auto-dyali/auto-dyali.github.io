-- ===========================================================================
-- AUTO DYALI — Rollback des fixtures E2E STAGING (aucune fixture créée)
-- scripts/plans/rollback-e2e-staging.sql
-- ===========================================================================
-- Aucun compte, établissement ou donnée E2E n’a été créé :
-- aucun mécanisme officiel de provisionnement n’existe dans le dépôt.
-- Ce script reste un no-op de rollback : aucune donnée de test à supprimer.
-- Il ne modifie aucun schéma, aucune table Auth et aucune donnée métier.
SELECT 'Aucune fixture E2E à supprimer (aucune fixture créée).' AS message;
