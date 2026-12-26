-- AUTO DYALI — 0109 : RLS establishments — modification du plan réservée au SA
-- ---------------------------------------------------------------------------
-- Contexte : la policy `own_establishment` (0001, ALL sur establishments,
-- with_check vide) permettait a tout utilisateur de l'établissement de
-- modifier n'importe quelle colonne, y compris `plan`. Un Employé pouvait donc
-- passer son etablissement en GOLD et acceder aux fonctionnalités premium —
-- une elevation de privilège directe.
--
-- Correction :
--   * L'UPDATE de `establishments` reste ouverte au proprietaires de
--     l'etablissement pour les colonnes autres que le forfait.
--   * Un trigger BEFORE UPDATE OF plan bloque toute modification du forfait
--     sauf si l'utilisateur est Super Admin (is_saas_admin()).
--   * L'INSERT et le DELETE restent ouverts au proprietaire (comportement
--     avant 0109 inchange).
--
-- Additive / réversible : rollback-0109.sql restaure la policy ouverte et
-- supprime le trigger.
-- N'affecte pas les abonnements, les profils, ni les permissions.

-- Remplacement de la policy ALL `own_establishment` par des policies cibles.
drop policy if exists own_establishment on public.establishments;

-- INSERT : proprietaire de l'etablissement ou saas_admin (inchangé).
create policy own_establishment_insert on public.establishments
  for insert
  with check (id = public.current_establishment_id() or public.is_saas_admin());

-- DELETE : proprietaire de l'etablissement ou saas_admin (inchangé).
create policy own_establishment_delete on public.establishments
  for delete
  using (id = public.current_establishment_id() or public.is_saas_admin());

-- UPDATE : proprietaire de l'etablissement ou saas_admin peut modifier
-- les colonnes autres que le forfait (le forfait est protege par le trigger
-- ci-dessous).
create policy own_establishment_update on public.establishments for update
  using (id = public.current_establishment_id() or public.is_saas_admin())
  with check (public.is_saas_admin() or id = public.current_establishment_id());

-- Lecture : tenant isolation (inchangee).
drop policy if exists tenant_isolation on public.establishments;
create policy tenant_isolation on public.establishments for select
  using (id = public.current_establishment_id() or public.is_saas_admin());

-- Accès complet Super Admin (inchangé).
drop policy if exists saas_admin_full_access on public.establishments;
create policy saas_admin_full_access on public.establishments for all
  using (public.is_saas_admin()) with check (public.is_saas_admin());

-- Trigger : blocage de la modification du forfait (plan) sauf Super Admin.
create or replace function public.verrou_plan_establissement()
returns trigger
language plpgsql
as $$
begin
  if NEW.plan is distinct from OLD.plan and not public.is_saas_admin() then
    raise exception 'Modification du forfait (establishments.plan) reservee au Super Admin.';
  end if;
  return NEW;
end;
$$;

create trigger trg_establissement_plan
  before update of plan on public.establishments
  for each row
  execute function public.verrou_plan_establissement();

-- Droits (inchanges)
grant select on public.establishments to authenticated;

comment on trigger trg_establissement_plan on public.establishments is
  'Bloque la modification de establishments.plan sauf par un Super Admin.';

-- Fin de la migration 0109.
