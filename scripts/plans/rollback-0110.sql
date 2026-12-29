-- AUTO DYALI — Rollback 0110 : retire le GRANT EXECUTE de is_saas_admin() vers anon.
-- Restaure l'état pré-0110 (anon sans EXECUTE → lecture anon de public.plans en
-- 401, pages publiques /offres/ et /pre-achat/ dégradées pour les visiteurs).
-- Aucune donnée métier supprimée. À exécuter dans sa propre transaction :
--   psql -X --no-password --single-transaction -v ON_ERROR_STOP=1 -f scripts/plans/rollback-0110.sql

revoke execute on function public.is_saas_admin() from anon;