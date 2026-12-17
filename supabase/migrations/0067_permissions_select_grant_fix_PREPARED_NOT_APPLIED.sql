-- 0067_permissions_select_grant_fix_PREPARED_NOT_APPLIED.sql
-- PREPARED ONLY — DO NOT APPLY IN PRODUCTION WITHOUT EXACT SHA256 + EXPLICIT GO.
-- Purpose: restore minimal SELECT privilege on public.permissions for authenticated.
-- Cause: PROD missing GRANT SELECT on public.permissions for authenticated role,
-- while interventions RLS policies (0061) reference public.permissions, causing
-- "permission denied for table permissions" on intervention list/detail/checkout flows.
-- Scope: minimal privilege only (SELECT). No GRANT ALL. No RLS disable. No anon grant.
-- Safety: permissions table keeps RLS enabled (tenant_select/saas_admin policies).

begin;

grant select on table public.permissions to authenticated;

commit;
