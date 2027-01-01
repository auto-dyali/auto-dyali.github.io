-- AUTO DYALI — Rollback de 20270101122000_audit_psr_enable_rls_admin_tables_PREPARED_NOT_APPLIED.sql
-- Rétablit l'état initial Production (RLS désactivé). À n'utiliser qu'en cas
-- d'incident avéré lié à l'activation, avec GO explicite.
alter table public.establishment_purge_requests disable row level security;
alter table public.purge_approvals disable row level security;
alter table public.quota_config disable row level security;
alter table public.quota_reservations disable row level security;
