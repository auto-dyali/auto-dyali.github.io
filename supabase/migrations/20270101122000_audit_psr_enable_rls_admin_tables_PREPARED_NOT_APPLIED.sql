-- AUTO DYALI — Audit PSR — RLS tables d'administration système (Production)
-- ===========================================================================
-- Constat (lecture seule Production) : 4 tables ont RLS désactivé :
--   establishment_purge_requests, purge_approvals, quota_config, quota_reservations
-- En Staging, ces 4 tables ont RLS activé sans policy (accès réservé à
-- service_role / postgres). Les rôles anon/authenticated n'ont aucun grant
-- table sur ces tables en Production (vérifié), donc pas d'exposition REST
-- directe, mais RLS doit être activé par défaut (défense en profondeur).
--
-- PRÉPARÉE — NON APPLIQUÉE en Production (GO explicite requis).
-- Idempotente ; sans effet si RLS déjà actif (Staging).
-- ===========================================================================
alter table public.establishment_purge_requests enable row level security;
alter table public.purge_approvals enable row level security;
alter table public.quota_config enable row level security;
alter table public.quota_reservations enable row level security;
