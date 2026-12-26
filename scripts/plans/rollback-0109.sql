-- AUTO DYALI — Rollback de la migration 0109
-- ---------------------------------------------------------------------------
-- Restaure la policy `own_establishment` ouverte (ALL, with_check vide)
-- telle qu'avant 0109, et supprime le trigger de verrouillage du forfait.
-- N'affecte pas les autres tables.

begin;

drop trigger if exists trg_establissement_plan on public.establishments;
drop function if exists public.verrou_plan_establissement();

drop policy if exists own_establishment_update on public.establishments;
drop policy if exists own_establishment_insert on public.establishments;
drop policy if exists own_establishment_delete on public.establishments;
drop policy if exists tenant_isolation on public.establishments;
drop policy if exists saas_admin_full_access on public.establishments;

create policy own_establishment on public.establishments for all
  using (id = public.current_establishment_id() or public.is_saas_admin())
  with check (id = public.current_establishment_id() or public.is_saas_admin());

create policy tenant_isolation on public.establishments for select
  using (id = public.current_establishment_id());

create policy saas_admin_full_access on public.establishments for all
  using (public.is_saas_admin()) with check (public.is_saas_admin());

commit;
