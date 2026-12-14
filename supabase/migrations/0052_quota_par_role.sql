-- =====================================================================
-- AUTO DYALI — MIGRATION 0052 : Quotas de comptes par rôle (Manager / Employé)
-- Fichier : supabase/migrations/0052_quota_par_role.sql
--
-- Schéma :
--   • Table quota_config : quotas par établissement et par rôle
--   • Fonction reserve_member_quota_v2 : réservation atomique par rôle
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Table des quotas par établissement
-- ---------------------------------------------------------------------
create table if not exists public.quota_config (
  id              uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id) on delete cascade,
  plan_code        text not null,
  quota_manager    integer not null,
  quota_employee   integer not null,
  updated_at       timestamptz not null default now(),
  unique (establishment_id)
);

create index if not exists idx_quota_config_establishment
  on public.quota_config(establishment_id);

-- ---------------------------------------------------------------------
-- 2. Fonction RPC : get_quota_config
-- -- Retourne la configuration de quota d'un établissement.
-- -- ---------------------------------------------------------------------
create or replace function public.get_quota_config(
  p_establishment_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_plan_code   text;
  v_quota_mgr   integer;
  v_quota_emp   integer;
begin
  -- 1. Récupérer le forfait de l'établissement
  select e.plan
  into v_plan_code
  from public.establishments e
  where e.id = p_establishment_id;

  if v_plan_code is null then
    select s.plan_code
    into v_plan_code
    from public.subscriptions s
    where s.establishment_id = p_establishment_id
      and s.status = 'active'
    order by s.started_at desc
    limit 1;
  end if;

  -- 2. Déterminer les quotas selon le forfait
  case v_plan_code
    when 'standard' then
      v_quota_mgr := 1;
      v_quota_emp := 2;
    when 'silver' then
      v_quota_mgr := 3;
      v_quota_emp := 4;
    when 'gold' then
      v_quota_mgr := 5;
      v_quota_emp := 25;
    else
      v_quota_mgr := 1;
      v_quota_emp := 2;
  end case;

  return jsonb_build_object(
    'quota_manager', v_quota_mgr,
    'quota_employee', v_quota_emp,
    'quota_global', v_quota_mgr + v_quota_emp,
    'plan_code', v_plan_code
  );
end;
$$;

-- ---------------------------------------------------------------------
-- 3. Fonction RPC : reserve_member_quota_v2
-- -- Réserve une place de quota avec contrôle séparé par rôle.
-- -- Toute l'opération se fait dans une seule transaction PostgreSQL.
-- -- ---------------------------------------------------------------------
create or replace function public.reserve_member_quota_v2(
  p_full_name      text,
  p_login_id       text,
  p_role           user_role,
  p_fonction       text default null,
  p_phone          text default null,
  p_establishment_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_id         uuid := auth.uid();
  v_actor_role       user_role;
  v_actor_estab_id   uuid;
  v_target_estab_id  uuid := coalesce(p_establishment_id, null);
  v_plan_code        text;
  v_quota_mgr        integer;
  v_quota_emp        integer;
  v_mgr_used         integer;
  v_emp_used         integer;
  v_mgr_res          integer;
  v_emp_res          integer;
  v_role_authorized  boolean := false;
  v_fonction_effective text;
  v_reservation_id   uuid;
  v_available       integer;
begin
  -- 1. Vérifier que l'acteur est connecté
  if v_actor_id is null then
    return jsonb_build_object(
      'ok', false,
      'error', 'Non authentifié : veuillez vous reconnecter.'
    );
  end if;

  -- 2. Rôle et établissement de l'acteur
  select p.role, p.establishment_id
  into v_actor_role, v_actor_estab_id
  from public.profiles p
  where p.id = v_actor_id;

  if v_actor_role is null then
    return jsonb_build_object(
      'ok', false,
      'error', 'Profil introuvable pour l''utilisateur connecté.'
    );
  end if;

  if v_actor_role not in ('saas_admin', 'manager') then
    return jsonb_build_object(
      'ok', false,
      'error', 'Accès refusé : seuls un Super Admin ou un Manager peuvent créer un compte.'
    );
  end if;

  -- 3. Déterminer l'établissement cible
  if v_actor_role = 'saas_admin' then
    if v_target_estab_id is null then
      return jsonb_build_object(
        'ok', false,
        'error', 'L''établissement cible est obligatoire pour un Super Admin.'
      );
    end if;
    if not exists (
      select 1 from public.establishments e where e.id = v_target_estab_id and e.is_active = true
    ) then
      return jsonb_build_object(
        'ok', false,
        'error', 'Établissement cible introuvable ou inactif.'
      );
    end if;
  else
    -- Le Manager crée dans son établissement
    v_target_estab_id := v_actor_estab_id;
    if v_target_estab_id is null then
      return jsonb_build_object(
        'ok', false,
        'error', 'Votre compte n''est rattaché à aucun établissement.'
      );
    end if;
  end if;

  -- 4. Récupérer le forfait de l'établissement cible
  select e.plan
  into v_plan_code
  from public.establishments e
  where e.id = v_target_estab_id;

  if v_plan_code is null then
    select s.plan_code
    into v_plan_code
    from public.subscriptions s
    where s.establishment_id = v_target_estab_id
      and s.status = 'active'
    order by s.started_at desc
    limit 1;
  end if;

  if v_plan_code is null then
    v_plan_code := 'standard';
  end if;

  -- 5. Déterminer les quotas selon le forfait
  case v_plan_code
    when 'standard' then
      v_quota_mgr := 1;
      v_quota_emp := 2;
    when 'silver' then
      v_quota_mgr := 3;
      v_quota_emp := 4;
    when 'gold' then
      v_quota_mgr := 5;
      v_quota_emp := 25;
    else
      v_quota_mgr := 1;
      v_quota_emp := 2;
  end case;

  -- 6. Déterminer la fonction effective
  v_fonction_effective := coalesce(nullif(trim(p_fonction), ''),
    case p_role
      when 'manager' then 'manager'
      when 'employee' then 'employe'
      else 'employe'
    end);

  -- 7. Vérifier que le rôle est autorisé pour le forfait
  case v_plan_code
    when 'standard' then
      v_role_authorized := v_fonction_effective in ('manager', 'employe', 'caissier');
    when 'silver' then
      v_role_authorized := v_fonction_effective in ('manager', 'employe', 'caissier', 'gestionnaire_stock');
    when 'gold' then
      v_role_authorized := v_fonction_effective in ('manager', 'employe', 'caissier', 'gestionnaire_stock', 'comptable', 'finance');
    else
      v_role_authorized := v_fonction_effective in ('manager', 'employe', 'caissier');
  end case;

  if not v_role_authorized then
    return jsonb_build_object(
      'ok', false,
      'error', 'La fonction "' || v_fonction_effective || '" n''est pas autorisée pour le forfait ' || upper(v_plan_code) || '.'
    );
  end if;

  -- 8. Vérifier l'unicité de l'identifiant de connexion
  if p_login_id is null or trim(p_login_id) = '' then
    return jsonb_build_object(
      'ok', false,
      'error', 'L''identifiant de connexion est obligatoire.'
    );
  end if;

  if exists (
    select 1 from public.profiles p
    where lower(p.login_id) = lower(trim(p_login_id))
  ) then
    return jsonb_build_object(
      'ok', false,
      'error', 'Identifiant de connexion déjà utilisé : "' || trim(p_login_id) || '".'
    );
  end if;

  if exists (
    select 1 from public.quota_reservations qr
    where qr.establishment_id = v_target_estab_id
      and qr.status = 'pending'
      and qr.expires_at > now()
      and lower(qr.login_id) = lower(trim(p_login_id))
  ) then
    return jsonb_build_object(
      'ok', false,
      'error', 'Identifiant de connexion déjà réservé : "' || trim(p_login_id) || '".'
    );
  end if;

  -- 9. Verrouillage transactionnel par établissement
  perform pg_advisory_xact_lock(hashtext(v_target_estab_id::text));

  -- 10. Compter les comptes actifs et les réservations pending SOUS LE VERROU
  -- Comptes actifs par rôle
  select count(*)
  into v_mgr_used
  from public.profiles p
  where p.establishment_id = v_target_estab_id
    and p.is_active = true
    and p.role = 'manager';

  select count(*)
  into v_emp_used
  from public.profiles p
  where p.establishment_id = v_target_estab_id
    and p.is_active = true
    and p.role = 'employee';

  select count(*)
  into v_mgr_res
  from public.quota_reservations qr
  where qr.establishment_id = v_target_estab_id
    and qr.status = 'pending'
    and qr.expires_at > now()
    and qr.role = 'manager';

  select count(*)
  into v_emp_res
  from public.quota_reservations qr
  where qr.establishment_id = v_target_estab_id
    and qr.status = 'pending'
    and qr.expires_at > now()
    and qr.role = 'employee';

  -- 11. Vérifier le quota selon le rôle demandé
  if p_role = 'manager' then
    v_available := v_quota_mgr - v_mgr_used - v_mgr_res;
    if v_available <= 0 then
      return jsonb_build_object(
        'ok', false,
        'error', 'Quota Manager atteint (' || v_quota_mgr || ' places pour le forfait ' || upper(v_plan_code) || '). Aucune place supplémentaire n''est disponible.',
        'quota_global', v_quota_mgr,
        'places_utilisees', v_mgr_used + v_mgr_res,
        'places_restantes', 0
      );
    end if;
  else
    -- employe ou tout autre rôle employé
    v_available := v_quota_emp - v_emp_used - v_emp_res;
    if v_available <= 0 then
      return jsonb_build_object(
        'ok', false,
        'error', 'Quota employé atteint (' || v_quota_emp || ' places pour le forfait ' || upper(v_plan_code) || '). Aucune place supplémentaire n''est disponible.',
        'quota_global', v_quota_emp,
        'places_utilisees', v_emp_used + v_emp_res,
        'places_restantes', 0
      );
    end if;
  end if;

  -- 12. Insérer la réservation
  insert into public.quota_reservations (
    establishment_id, login_id, role, fonction, status, expires_at
  ) values (
    v_target_estab_id,
    lower(trim(p_login_id)),
    p_role,
    v_fonction_effective,
    'pending',
    now() + interval '10 minutes'
  )
  returning id into v_reservation_id;

  return jsonb_build_object(
    'ok', true,
    'message', 'Réservation de quota créée.',
    'reservation_id', v_reservation_id,
    'establishment_id', v_target_estab_id,
    'quota_manager', v_quota_mgr,
    'quota_employee', v_quota_emp,
    'places_utilisees_manager', v_mgr_used + v_mgr_res + case when p_role = 'manager' then 1 else 0 end,
    'places_utilisees_employe', v_emp_used + v_emp_res + case when p_role = 'employee' then 1 else 0 end,
    'places_restantes_manager', v_quota_mgr - (v_mgr_used + v_mgr_res + case when p_role = 'manager' then 1 else 0 end),
    'places_restantes_employee', v_quota_emp - (v_emp_used + v_emp_res + case when p_role = 'employee' then 1 else 0 end),
    'role_base', p_role,
    'fonction', v_fonction_effective,
    'login_id', lower(trim(p_login_id))
  );
end;
$$;

-- ---------------------------------------------------------------------
-- 4. Privilèges d'exécution
-- ---------------------------------------------------------------------
revoke all on function public.reserve_member_quota_v2(text, text, user_role, text, text, uuid) from public;
revoke all on function public.reserve_member_quota_v2(text, text, user_role, text, text, uuid) from anon;
grant execute on function public.reserve_member_quota_v2(text, text, user_role, text, text, uuid) to authenticated;
grant execute on function public.reserve_member_quota_v2(text, text, user_role, text, text, uuid) to service_role;

-- ---------------------------------------------------------------------
-- 5. Commentaires
-- ---------------------------------------------------------------------
comment on function public.reserve_member_quota_v2(text, text, user_role, text, text, uuid) is
  'Réserve atomiquement une place de quota par rôle (manager ou employé) dans une seule transaction PostgreSQL.';
comment on table public.quota_config is
  'Configuration des quotas par établissement et par forfait (manager vs employé).';
comment on table public.quota_reservations is
  'Réservations de quota par rôle, avec expiration automatique après 10 minutes.';
