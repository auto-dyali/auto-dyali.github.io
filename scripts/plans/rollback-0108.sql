-- AUTO DYALI — Rollback de la migration 0108
-- ---------------------------------------------------------------------------
-- Restaure la policy d'écriture ouverte sur public.permissions (tout
-- utilisateur authentifié de l'établissement peut écrire). N'affecte pas les
-- autres tables.

begin;

drop policy if exists permissions_tenant_write on public.permissions;
create policy permissions_tenant_write on public.permissions for all
  using (establishment_id = public.current_establishment_id())
  with check (establishment_id = public.current_establishment_id());

drop policy if exists permissions_tenant_select on public.permissions;
create policy permissions_tenant_select on public.permissions for select
  using (establishment_id = public.current_establishment_id() or public.is_saas_admin());

commit;
