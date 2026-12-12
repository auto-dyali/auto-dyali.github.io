-- =====================================================================
-- AUTO DYALI — 0045 : Actions réelles sur les comptes Super Admin
-- STATUT : APPLIQUÉE le 12/12/2026 — Staging (yocufscgninxiihwiepa) puis Production (nxmsqqoflskfajqrqddw), GO explicite du propriétaire.
--
-- Objet :
--   1. `get_my_security_state()` expose l'état réel du compte et de son
--      établissement : la connexion peut refuser un compte suspendu.
--   2. `admin_update_member_account()` : modification d'un profil employé
--      (nom, téléphone, établissement, état, code, poste) + répertoire.
--   3. `admin_delete_member_account()` : suppression définitive d'un compte
--      manager/employé (profil + identifiants Auth), avec conservation de
--      l'audit, de la fiche répertoire `employees` (historique de présence
--      et de paie) et refus de l'auto-suppression.
--   4. Retrait de l'ancienne surcharge `admin_purge_establishment(uuid)`
--      (variante simplifiée de 0043) lorsque la version contrôlée
--      `(p_establishment_id, p_confirm_name, p_dry_run, p_tables_comptables)`
--      est déjà présente sur l'environnement.
--
-- Dépendances : 0001 (profiles/employees/audit_log), 0028 (is_saas_admin),
--               0030 (durcissement), 20261125101000 (get_my_security_state).
--
-- Aucune donnée existante n'est supprimée par cette migration. La suppression
-- n'a lieu que sur appel explicite de `admin_delete_member_account`, par un
-- Super Admin authentifié, après confirmation du nom dans l'interface.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. État de sécurité exposé à la connexion (sans casser le type jsonb)
-- ---------------------------------------------------------------------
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
    'password_changed_at', p.password_changed_at,
    'is_active', coalesce(p.is_active, true),
    'establishment_is_active', e.is_active,
    'establishment_suspended_at', e.suspended_at
  )
  from public.profiles p
  left join public.establishments e on e.id = p.establishment_id
  where p.id = auth.uid();
$$;

revoke all on function public.get_my_security_state() from public;
grant execute on function public.get_my_security_state() to authenticated;

comment on function public.get_my_security_state() is
  'État de sécurité du compte connecté, y compris suspension du profil et de l''établissement.';

-- ---------------------------------------------------------------------
-- 1 bis. Création de profils par le Super Admin (policy INSERT)
--        Production possédait la policy UPDATE mais pas l'INSERT :
--        « Nouvel employé » échouait donc avec un refus RLS.
-- ---------------------------------------------------------------------
drop policy if exists saas_admin_insert_profiles on public.profiles;
create policy saas_admin_insert_profiles on public.profiles
  for insert
  with check (public.is_saas_admin());

comment on policy saas_admin_insert_profiles on public.profiles is
  'Autorise le Super Admin à créer un profil employé (la policy UPDATE existait déjà).';

-- ---------------------------------------------------------------------
-- 2. Archivage logique (indispensable avant toute purge contrôlée)
--    Production ne possédait pas cette fonction : « Archiver » échouait.
-- ---------------------------------------------------------------------
create or replace function public.admin_archive_establishment(
  p_id uuid,
  p_archive boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_saas_admin() then
    raise exception 'ACCES_REFUSE : réservé au Super Admin.' using errcode = '42501';
  end if;

  update public.establishments
     set archived_at = case when p_archive then now() else null end,
         is_active = case when p_archive then false else true end,
         updated_at = now()
   where id = p_id;

  if not found then
    raise exception 'INTROUVABLE : établissement introuvable.';
  end if;

  insert into public.audit_log (establishment_id, actor_id, action, entity, entity_id, payload_json)
  values (
    p_id, auth.uid(),
    case when p_archive then 'archive' else 'restore' end,
    'establishment', p_id,
    jsonb_build_object('archived', p_archive)
  );
end;
$$;

revoke all on function public.admin_archive_establishment(uuid, boolean) from public;
grant execute on function public.admin_archive_establishment(uuid, boolean) to authenticated;

comment on function public.admin_archive_establishment(uuid, boolean) is
  'Archive ou restaure un établissement (logique réversible). Super Admin uniquement.';

-- ---------------------------------------------------------------------
-- 3. Modification d'un compte employé (RPC serveur, journalisée)
-- ---------------------------------------------------------------------
create or replace function public.admin_update_member_account(
  p_profile_id uuid,
  p_full_name text,
  p_phone text,
  p_establishment_id uuid,
  p_is_active boolean,
  p_code text,
  p_job_title text
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_profil public.profiles%rowtype;
  v_avant jsonb;
begin
  if not public.is_saas_admin() then
    raise exception 'ACCES_REFUSE : réservé au Super Admin.' using errcode = '42501';
  end if;

  if p_profile_id is null then
    raise exception 'IDENTIFIANT_REQUIS : profil obligatoire.';
  end if;

  if nullif(btrim(coalesce(p_full_name, '')), '') is null then
    raise exception 'NOM_REQUIS : le nom complet est obligatoire.';
  end if;

  select * into v_profil
    from public.profiles
   where id = p_profile_id and role in ('manager', 'employee')
   for update;

  if not found then
    raise exception 'PROFIL_INTROUVABLE : compte manager/employé introuvable.';
  end if;

  select to_jsonb(v_profil) into v_avant;

  update public.profiles
     set full_name = btrim(p_full_name),
         phone = nullif(btrim(coalesce(p_phone, '')), ''),
         establishment_id = coalesce(p_establishment_id, establishment_id),
         is_active = coalesce(p_is_active, is_active)
   where id = p_profile_id;

  -- Répertoire employés : une seule fiche par profil (pas de contrainte
  -- d'unicité en base, donc on met à jour la plus récente si elle existe).
  if v_profil.role = 'employee' and coalesce(p_establishment_id, v_profil.establishment_id) is not null then
    update public.employees
       set establishment_id = coalesce(p_establishment_id, v_profil.establishment_id),
           full_name = btrim(p_full_name),
           code = coalesce(nullif(btrim(coalesce(p_code, '')), ''), code),
           job_title = coalesce(nullif(btrim(coalesce(p_job_title, '')), ''), job_title)
     where id = (
       select id from public.employees
        where profile_id = p_profile_id
        order by created_at desc
        limit 1
     );

    if not found then
      insert into public.employees (
        profile_id, establishment_id, full_name, code, job_title,
        weekly_hours, active_permanent, hired_at
      ) values (
        p_profile_id,
        coalesce(p_establishment_id, v_profil.establishment_id),
        btrim(p_full_name),
        coalesce(nullif(btrim(coalesce(p_code, '')), ''), 'EMP-' || left(p_profile_id::text, 6)),
        coalesce(nullif(btrim(coalesce(p_job_title, '')), ''), 'Employé'),
        40, true, current_date
      );
    end if;
  end if;

  insert into public.audit_log (establishment_id, actor_id, action, entity, entity_id, payload_json)
  values (
    coalesce(p_establishment_id, v_profil.establishment_id),
    auth.uid(),
    'update_member_account',
    'profile',
    p_profile_id,
    jsonb_build_object(
      'avant', v_avant,
      'apres', jsonb_build_object(
        'full_name', btrim(p_full_name),
        'phone', nullif(btrim(coalesce(p_phone, '')), ''),
        'is_active', coalesce(p_is_active, v_profil.is_active),
        'code', nullif(btrim(coalesce(p_code, '')), ''),
        'job_title', nullif(btrim(coalesce(p_job_title, '')), '')
      )
    )
  );

  return jsonb_build_object('ok', true, 'id', p_profile_id);
end;
$$;

revoke all on function public.admin_update_member_account(uuid, text, text, uuid, boolean, text, text) from public;
grant execute on function public.admin_update_member_account(uuid, text, text, uuid, boolean, text, text) to authenticated;

comment on function public.admin_update_member_account(uuid, text, text, uuid, boolean, text, text) is
  'Modifie un profil manager/employé et sa fiche répertoire. Super Admin uniquement, journalisé.';

-- ---------------------------------------------------------------------
-- 4. Suppression définitive d'un compte manager/employé (RPC serveur)
-- ---------------------------------------------------------------------
create or replace function public.admin_delete_member_account(p_profile_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_profil public.profiles%rowtype;
  v_snapshot jsonb;
  v_employees integer := 0;
  v_traces integer := 0;
  v_n integer := 0;
  v_cible record;
begin
  if auth.uid() is null then
    raise exception 'ACCES_REFUSE : authentification requise.' using errcode = '42501';
  end if;

  if not public.is_saas_admin() then
    raise exception 'ACCES_REFUSE : réservé au Super Admin.' using errcode = '42501';
  end if;

  if p_profile_id is null then
    raise exception 'IDENTIFIANT_REQUIS : profil obligatoire.';
  end if;

  if p_profile_id = auth.uid() then
    raise exception 'AUTO_SUPPRESSION : un Super Admin ne peut pas supprimer son propre compte.';
  end if;

  select * into v_profil
    from public.profiles
   where id = p_profile_id and role in ('manager', 'employee')
   for update;

  if not found then
    raise exception 'PROFIL_INTROUVABLE : compte manager/employé introuvable.';
  end if;

  v_snapshot := to_jsonb(v_profil);

  -- L'audit de suppression conserve une trace AVANT la disparition du profil.
  insert into public.audit_log (establishment_id, actor_id, action, entity, entity_id, payload_json)
  values (
    v_profil.establishment_id,
    auth.uid(),
    'delete_member_account',
    'profile',
    p_profile_id,
    jsonb_build_object('snapshot', v_snapshot, 'raison', 'suppression définitive Super Admin')
  );

  -- Conservation des dépendances métier :
  --   • `employees` est détaché (profile_id = NULL) au lieu d'être supprimé :
  --     la contrainte `employees_profile_id_fkey` est ON DELETE SET NULL et
  --     `attendance` est ON DELETE CASCADE. Supprimer la fiche effacerait donc
  --     l'historique de présence/paie. On conserve la fiche comme archive.
  update public.employees
     set profile_id = null
   where profile_id = p_profile_id;
  get diagnostics v_employees = row_count;

  -- Toutes les références applicatives à `auth.users` sont en `NO ACTION`
  -- (audit_log, stock_movements, payments, cash_sessions, expenses,
  -- invitations, support, CRM, subscriptions_audit…). Sans anonymisation,
  -- `delete from auth.users` échoue avec une violation de clé étrangère et
  -- la suppression « de bout en bout » ne se fait pas. Les colonnes sont
  -- nullables : on conserve chaque ligne (paiement, mouvement, audit) et on
  -- remplace uniquement l'auteur par NULL. Aucune ligne métier n'est perdue.
  for v_cible in
    select * from (values
      ('subscriptions_audit', 'actor_id'),
      ('audit_log', 'actor_id'),
      ('stock_movements', 'actor_id'),
      ('inventory_counts', 'counted_by'),
      ('payments', 'received_by'),
      ('cash_sessions', 'opened_by'),
      ('cash_sessions', 'closed_by'),
      ('expenses', 'created_by'),
      ('onboarding_requests', 'manager_user_id'),
      ('support_tickets', 'requester_id'),
      ('ticket_messages', 'author_id'),
      ('crm_leads', 'owner_id'),
      ('invitations', 'created_by'),
      ('invitations', 'manager_user_id')
    ) as t(tbl, col)
  loop
    -- Garde table ET colonne : certaines tables optionnelles n'existent pas
    -- (ou pas avec cette colonne) sur tous les environnements — on saute
    -- silencieusement au lieu de casser la suppression.
    if to_regclass('public.' || v_cible.tbl) is not null
       and exists (
         select 1 from information_schema.columns
          where table_schema = 'public'
            and table_name = v_cible.tbl
            and column_name = v_cible.col
       ) then
      execute format(
        'update public.%I set %I = null where %I = $1',
        v_cible.tbl, v_cible.col, v_cible.col
      ) using p_profile_id;
      get diagnostics v_n = row_count;
      v_traces := v_traces + v_n;
    end if;
  end loop;

  delete from public.profiles where id = p_profile_id;

  -- Dernière référence `NO ACTION` possible vers auth.users : la table
  -- interne SCIM (généralement vide). On la nettoie si elle existe pour que
  -- la suppression ne soit jamais bloquée par une contrainte interne.
  if to_regclass('auth.scim_users') is not null then
    execute 'delete from auth.scim_users where user_id = $1' using p_profile_id;
  end if;

  -- Identifiants Auth : la session ne peut plus être rafraîchie et
  -- `current_establishment_id()` ne renvoie plus rien (profil absent).
  -- Toutes les références applicatives ont été anonymisées ci-dessus ;
  -- l'audit et les pièces comptables restent conservés, sans auteur.
  delete from auth.users where id = p_profile_id;

  return jsonb_build_object(
    'ok', true,
    'profil_supprime', p_profile_id,
    'fiches_employees_conservees', v_employees,
    'traces_anonymisees', v_traces,
    'audit_conserve', true
  );
end;
$$;

revoke all on function public.admin_delete_member_account(uuid) from public;
grant execute on function public.admin_delete_member_account(uuid) to authenticated;

comment on function public.admin_delete_member_account(uuid) is
  'Supprime définitivement un compte manager/employé (profil + Auth). Super Admin uniquement, audit conservé, auto-suppression refusée.';

-- ---------------------------------------------------------------------
-- 5. Surcharge historique de purge : ne jamais réactiver la variante
--    simplifiée lorsque le workflow contrôlé (2 approbations) existe.
-- ---------------------------------------------------------------------
do $$
begin
  if exists (
    select 1 from pg_proc
     where pronamespace = 'public'::regnamespace
       and proname = 'admin_purge_establishment'
       and pg_get_function_identity_arguments(oid) like '%p_confirm_name%'
  ) then
    drop function if exists public.admin_purge_establishment(uuid);
    raise notice '0045 : surcharge historique admin_purge_establishment(uuid) retirée ; le workflow contrôlé reste seul.';
  else
    raise notice '0045 : workflow contrôlé de purge absent — aucune surcharge retirée.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 6. Vérification
-- ---------------------------------------------------------------------
do $$
declare
  v_update boolean;
  v_delete boolean;
begin
  select exists (
    select 1 from pg_proc
     where pronamespace = 'public'::regnamespace
       and proname = 'admin_update_member_account'
       and pg_get_function_identity_arguments(oid) like '%p_code%'
  ) into v_update;

  select exists (
    select 1 from pg_proc
     where pronamespace = 'public'::regnamespace
       and proname = 'admin_delete_member_account'
  ) into v_delete;

  if not v_update or not v_delete then
    raise exception '0045 : fonctions attendues absentes (update=%, delete=%).', v_update, v_delete;
  end if;

  raise notice '0045 OK : actions comptes installées.';
end $$;

-- FIN 0045
