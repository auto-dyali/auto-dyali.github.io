-- AUTO DYALI — 0108 : RLS écriture des permissions réservée aux Manager/SA
-- ---------------------------------------------------------------------------
-- Contexte : la policy `permissions_tenant_write` (0039/identity_v2) autorise
-- tout utilisateur authentifié de l'établissement à écrire dans
-- `public.permissions` (with check establishment_id = current_establishment_id()).
-- Un Employé peut donc s'accorder ou modifier des permissions (can_view /
-- can_create / can_edit / can_delete) sur les modules de son établissement.
-- Bien que les actions sensibles restent protégées par is_saas_admin() /
-- is_manager() et les modules par has_feature() (matrice plan_features), cette
-- écriture ouverte est une faiblesse : un Employé pourrait se donner des droits
-- d'écriture/suppression sur des données de son établissement.
--
-- Correction : la policy d'écriture sur public.permissions est désormais
-- réservée aux Managers de l'établissement (et aux Super Admin). Un Employé ne
-- peut plus créer ni modifier de permissions.
--
-- Additive / réversible : rollback-0108.sql restaure la policy ouverte.
-- N'affecte pas la lecture (permissions_tenant_select inchangée) ni les autres tables.

-- Suppression de l'ancienne policy d'écriture (ouverte à tout authentifié du tenant)
drop policy if exists permissions_tenant_write on public.permissions;

-- Nouvelle policy : seuls is_saas_admin ou is_manager (de l'établissement
-- courant) peuvent écrire les permissions.
create policy permissions_tenant_write on public.permissions for all
  using (
    public.is_saas_admin()
    or (
      public.is_manager()
      and establishment_id = public.current_establishment_id()
    )
  )
  with check (
    public.is_saas_admin()
    or (
      public.is_manager()
      and establishment_id = public.current_establishment_id()
    )
  );

-- Lecture inchangee : tenant (son etablissement) ou saas_admin.
-- (permissions_tenant_select existe deja, recreee pour coherence.)
drop policy if exists permissions_tenant_select on public.permissions;
create policy permissions_tenant_select on public.permissions for select
  using (establishment_id = public.current_establishment_id() or public.is_saas_admin());

-- Droits (inchanges)
grant select on public.permissions to authenticated;

comment on policy permissions_tenant_write on public.permissions is
  'Ecriture des permissions reservee aux Managers de l etablissement et aux Super Admin.';

-- Fin de la migration 0108.
