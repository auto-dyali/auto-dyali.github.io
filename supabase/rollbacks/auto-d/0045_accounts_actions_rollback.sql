-- =====================================================================
-- AUTO DYALI — ROLLBACK 0045 (ÉCRITURE — GO EXPLICITE REQUIS)
-- Retire les fonctions/policy ajoutées et restaure l'ancien
-- get_my_security_state (sans état de suspension).
--
-- IMPORTANT : ce rollback ne restaure PAS l'ancienne surcharge
-- admin_purge_establishment(uuid), volontairement jugée dangereuse.
-- =====================================================================
begin;

drop function if exists public.admin_delete_member_account(uuid);
drop function if exists public.admin_update_member_account(uuid, text, text, uuid, boolean, text, text);
drop function if exists public.admin_archive_establishment(uuid, boolean);

drop policy if exists saas_admin_insert_profiles on public.profiles;

create or replace function public.get_my_security_state()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'user_id', p.id,
    'role', p.role,
    'full_name', p.full_name,
    'establishment_id', p.establishment_id,
    'login_id', p.login_id,
    'must_change_password', p.must_change_password,
    'temporary_password_expires_at', p.temporary_password_expires_at,
    'password_changed_at', p.password_changed_at
  )
  from public.profiles p
  where p.id = auth.uid();
$$;

revoke all on function public.get_my_security_state() from public;
grant execute on function public.get_my_security_state() to authenticated;

commit;
