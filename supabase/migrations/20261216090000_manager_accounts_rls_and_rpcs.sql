-- AUTO DYALI — Chantier 1: Comptes & utilisateurs
-- RLS profils (visibilité même établissement) + RPC manager sécurisées (Option A)
-- + durcissement reactivate_member_account.
-- A appliquer STAGING d'abord, puis PROD après validation.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1) RLS SELECT profiles : self OU même établissement (isolation préservée)
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS profiles_self_or_same_establishment ON public.profiles;
CREATE POLICY profiles_self_or_same_establishment
ON public.profiles
FOR SELECT
USING (
  id = auth.uid()
  OR (
    establishment_id IS NOT NULL
    AND establishment_id = public.current_establishment_id()
  )
);
-- NOTE: password_rotation_required (RESTRICTIVE) et policies SA restent en place.

-- ---------------------------------------------------------------------------
-- 2) manager_update_member_account
--    Manager actif -> peut modifier uniquement un compte EMPLOYEE de son établissement.
--    Option A: aucun compte manager/saas_admin gérable; pas d'auto-admin.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.manager_update_member_account(
  p_profile_id uuid,
  p_full_name text,
  p_phone text,
  p_code text,
  p_job_title text,
  p_is_active boolean DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_actor_id uuid := auth.uid();
  v_actor public.profiles%rowtype;
  v_target public.profiles%rowtype;
  v_before jsonb;
BEGIN
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'ACCES_REFUSE : authentification requise.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_actor FROM public.profiles WHERE id = v_actor_id FOR SHARE;
  IF NOT FOUND OR v_actor.role <> 'manager' OR v_actor.is_active IS NOT TRUE THEN
    RAISE EXCEPTION 'ACCES_REFUSE : réservé au Manager actif.' USING ERRCODE = '42501';
  END IF;
  IF v_actor.establishment_id IS NULL THEN
    RAISE EXCEPTION 'ACCES_REFUSE : établissement manager introuvable.' USING ERRCODE = '42501';
  END IF;

  IF p_profile_id IS NULL THEN
    RAISE EXCEPTION 'IDENTIFIANT_REQUIS : profil obligatoire.';
  END IF;
  IF nullif(btrim(coalesce(p_full_name, '')), '') IS NULL THEN
    RAISE EXCEPTION 'NOM_REQUIS : le nom complet est obligatoire.';
  END IF;
  IF p_profile_id = v_actor_id THEN
    RAISE EXCEPTION 'ACCES_REFUSE : modification administrative de son propre compte interdite (mot de passe uniquement).' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_target FROM public.profiles WHERE id = p_profile_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PROFIL_INTROUVABLE : compte introuvable.';
  END IF;

  -- Option A : seuls les comptes non-manager/non-saas_admin du même établissement sont gérables.
  IF v_target.role IN ('manager', 'saas_admin') THEN
    RAISE EXCEPTION 'ACCES_REFUSE : les comptes Manager sont réservés au Super Admin.' USING ERRCODE = '42501';
  END IF;
  IF v_target.establishment_id IS DISTINCT FROM v_actor.establishment_id THEN
    RAISE EXCEPTION 'ACCES_REFUSE : établissement différent.' USING ERRCODE = '42501';
  END IF;

  v_before := to_jsonb(v_target);

  UPDATE public.profiles
     SET full_name = btrim(p_full_name),
         phone = nullif(btrim(coalesce(p_phone, '')), ''),
         is_active = coalesce(p_is_active, is_active)
   WHERE id = p_profile_id;

  -- Fiche employees : mise à jour si existe, sinon création (employee only, même établissement).
  UPDATE public.employees
     SET establishment_id = v_actor.establishment_id,
         full_name = btrim(p_full_name),
         code = coalesce(nullif(btrim(coalesce(p_code, '')), ''), code),
         job_title = coalesce(nullif(btrim(coalesce(p_job_title, '')), ''), job_title),
         active_permanent = coalesce(p_is_active, active_permanent)
   WHERE id = (
     SELECT id FROM public.employees
      WHERE profile_id = p_profile_id
      ORDER BY created_at DESC
      LIMIT 1
   );

  IF NOT FOUND THEN
    INSERT INTO public.employees (
      profile_id, establishment_id, full_name, code, job_title,
      weekly_hours, active_permanent, hired_at
    ) VALUES (
      p_profile_id,
      v_actor.establishment_id,
      btrim(p_full_name),
      coalesce(nullif(btrim(coalesce(p_code, '')), ''), 'EMP-' || left(p_profile_id::text, 6)),
      coalesce(nullif(btrim(coalesce(p_job_title, '')), ''), 'Employé'),
      40,
      coalesce(p_is_active, true),
      current_date
    );
  END IF;

  INSERT INTO public.audit_log (establishment_id, actor_id, action, entity, entity_id, payload_json)
  VALUES (
    v_actor.establishment_id,
    v_actor_id,
    'manager_update_member_account',
    'profile',
    p_profile_id,
    jsonb_build_object(
      'before', v_before,
      'after', jsonb_build_object(
        'full_name', btrim(p_full_name),
        'phone', nullif(btrim(coalesce(p_phone, '')), ''),
        'is_active', coalesce(p_is_active, v_target.is_active),
        'code', nullif(btrim(coalesce(p_code, '')), ''),
        'job_title', nullif(btrim(coalesce(p_job_title, '')), '')
      )
    )
  );

  RETURN jsonb_build_object('ok', true, 'id', p_profile_id);
END;
$function$;

-- ---------------------------------------------------------------------------
-- 3) manager_delete_member_account
--    Reprend INTEGRALEMENT le mécanisme d'anonymisation/suppression de la RPC SA.
--    Cible autorisée: employee du même établissement uniquement.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.manager_delete_member_account(p_profile_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_actor_id uuid := auth.uid();
  v_actor public.profiles%rowtype;
  v_target public.profiles%rowtype;
  v_snapshot jsonb;
  v_employees integer := 0;
  v_traces integer := 0;
  v_n integer := 0;
  v_cible record;
BEGIN
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'ACCES_REFUSE : authentification requise.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_actor FROM public.profiles WHERE id = v_actor_id FOR SHARE;
  IF NOT FOUND OR v_actor.role <> 'manager' OR v_actor.is_active IS NOT TRUE THEN
    RAISE EXCEPTION 'ACCES_REFUSE : réservé au Manager actif.' USING ERRCODE = '42501';
  END IF;
  IF v_actor.establishment_id IS NULL THEN
    RAISE EXCEPTION 'ACCES_REFUSE : établissement manager introuvable.' USING ERRCODE = '42501';
  END IF;
  IF p_profile_id IS NULL THEN
    RAISE EXCEPTION 'IDENTIFIANT_REQUIS : profil obligatoire.';
  END IF;
  IF p_profile_id = v_actor_id THEN
    RAISE EXCEPTION 'ACCES_REFUSE : un Manager ne peut pas supprimer son propre compte.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_target
    FROM public.profiles
   WHERE id = p_profile_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PROFIL_INTROUVABLE : compte introuvable.';
  END IF;

  -- Option A : manager ne peut supprimer que des comptes non-manager/non-saas_admin de son établissement.
  IF v_target.role IN ('manager', 'saas_admin') THEN
    RAISE EXCEPTION 'ACCES_REFUSE : les comptes Manager sont réservés au Super Admin.' USING ERRCODE = '42501';
  END IF;
  IF v_target.establishment_id IS DISTINCT FROM v_actor.establishment_id THEN
    RAISE EXCEPTION 'ACCES_REFUSE : établissement différent.' USING ERRCODE = '42501';
  END IF;

  v_snapshot := to_jsonb(v_target);

  -- Audit AVANT disparition du profil.
  INSERT INTO public.audit_log (establishment_id, actor_id, action, entity, entity_id, payload_json)
  VALUES (
    v_target.establishment_id,
    v_actor_id,
    'manager_delete_member_account',
    'profile',
    p_profile_id,
    jsonb_build_object('snapshot', v_snapshot, 'raison', 'suppression manager établissement')
  );

  -- Conservation des dépendances métier :
  --   • `employees` est détaché (profile_id = NULL) au lieu d'être supprimé :
  --     la contrainte `employees_profile_id_fkey` est ON DELETE SET NULL et
  --     `attendance` est ON DELETE CASCADE. Supprimer la fiche effacerait donc
  --     l'historique de présence/paie. On conserve la fiche comme archive.
  UPDATE public.employees
     SET profile_id = null
   WHERE profile_id = p_profile_id;
  GET DIAGNOSTICS v_employees = ROW_COUNT;

  -- Toutes les références applicatives à `auth.users` sont en `NO ACTION`
  -- (audit_log, stock_movements, payments, cash_sessions, expenses,
  -- invitations, support, CRM, subscriptions_audit…). Sans anonymisation,
  -- `delete from auth.users` échoue avec une violation de clé étrangère et
  -- la suppression « de bout en bout » ne se fait pas. Les colonnes sont
  -- nullables : on conserve chaque ligne (paiement, mouvement, audit) et on
  -- remplace uniquement l'auteur par NULL. Aucune ligne métier n'est perdue.
  FOR v_cible IN
    SELECT * FROM (VALUES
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
    ) AS t(tbl, col)
  LOOP
    -- Garde table ET colonne : certaines tables optionnelles n'existent pas
    -- (ou pas avec cette colonne) sur tous les environnements — on saute
    -- silencieusement au lieu de casser la suppression.
    IF to_regclass('public.' || v_cible.tbl) IS NOT NULL
       AND EXISTS (
         SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name = v_cible.tbl
            AND column_name = v_cible.col
       ) THEN
      EXECUTE format(
        'update public.%I set %I = null where %I = $1',
        v_cible.tbl, v_cible.col, v_cible.col
      ) USING p_profile_id;
      GET DIAGNOSTICS v_n = ROW_COUNT;
      v_traces := v_traces + v_n;
    END IF;
  END LOOP;

  DELETE FROM public.profiles WHERE id = p_profile_id;

  -- Dernière référence `NO ACTION` possible vers auth.users : la table
  -- interne SCIM (généralement vide). On la nettoie si elle existe pour que
  -- la suppression ne soit jamais bloquée par une contrainte interne.
  IF to_regclass('auth.scim_users') IS NOT NULL THEN
    EXECUTE 'delete from auth.scim_users where user_id = $1' USING p_profile_id;
  END IF;

  -- Identifiants Auth : la session ne peut plus être rafraîchie et
  -- `current_establishment_id()` ne renvoie plus rien (profil absent).
  -- Toutes les références applicatives ont été anonymisées ci-dessus ;
  -- l'audit et les pièces comptables restent conservés, sans auteur.
  DELETE FROM auth.users WHERE id = p_profile_id;

  RETURN jsonb_build_object(
    'ok', true,
    'profil_supprime', p_profile_id,
    'fiches_employees_conservees', v_employees,
    'traces_anonymisees', v_traces,
    'audit_conserve', true
  );
END;
$function$;

-- ---------------------------------------------------------------------------
-- 4) Durcissement reactivate_member_account (Option A)
--    Manager ne peut PAS réactiver un compte manager/saas_admin.
--    Logique quota globale existante conservée.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reactivate_member_account(p_profile_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
declare
  v_profile_id       uuid := p_profile_id;
  v_actor_id         uuid := auth.uid();
  v_profile_role     user_role;
  v_profile_estab_id uuid;
  v_profile_is_active boolean;
  v_actor_role       user_role;
  v_actor_estab_id   uuid;
  v_target_estab_id  uuid;
  v_plan_code        text;
  v_quota_global     integer;
  v_used_count       integer;
  v_res_count        integer;
  v_total_used       integer;
  v_available        integer;
begin
  -- -----------------------------------------------------------------
  -- 9.1 Vérifier l'acteur
  -- -----------------------------------------------------------------
  if v_actor_id is null then
    return jsonb_build_object(
      'ok', false,
      'error', 'Non authentifié : veuillez vous reconnecter.'
    );
  end if;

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
      'error', 'Accès refusé : seuls un Super Admin ou un Manager peuvent réactiver un compte.'
    );
  end if;

  -- -----------------------------------------------------------------
  -- 9.2 Vérifier le profil à réactiver
  -- -----------------------------------------------------------------
  select p.role, p.establishment_id, p.is_active
  into v_profile_role, v_profile_estab_id, v_profile_is_active
  from public.profiles p
  where p.id = v_profile_id;

  if not found then
    return jsonb_build_object(
      'ok', false,
      'error', 'Profil introuvable.'
    );
  end if;

  if v_profile_is_active then
    return jsonb_build_object(
      'ok', false,
      'error', 'Le profil est déjà actif.'
    );
  end if;

  -- Option A : un manager ne peut pas réactiver un compte manager/saas_admin
  if v_actor_role = 'manager' and v_profile_role in ('manager', 'saas_admin') then
    return jsonb_build_object(
      'ok', false,
      'error', 'Accès refusé : les comptes Manager sont réservés au Super Admin.'
    );
  end if;

  -- -----------------------------------------------------------------
  -- 9.3 Déterminer l'établissement cible
  -- -----------------------------------------------------------------
  if v_actor_role = 'saas_admin' then
    v_target_estab_id := v_profile_estab_id;
  else
    -- Le Manager ne peut réactiver que dans son établissement
    v_target_estab_id := v_actor_estab_id;
    if v_profile_estab_id is distinct from v_actor_estab_id then
      return jsonb_build_object(
        'ok', false,
        'error', 'Vous ne pouvez réactiver un compte que dans votre établissement.'
      );
    end if;
  end if;

  -- -----------------------------------------------------------------
  -- 9.4 Verrouillage transactionnel
  -- -----------------------------------------------------------------
  perform pg_advisory_xact_lock(hashtext(v_target_estab_id::text));

  -- -----------------------------------------------------------------
  -- 9.5 Recalcul du quota sous verrou
  -- -----------------------------------------------------------------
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

  case v_plan_code
    when 'standard' then v_quota_global := 3;
    when 'silver'   then v_quota_global := 7;
    when 'gold'     then v_quota_global := 30;
    else                 v_quota_global := 3;
  end case;

  select count(*)
  into v_used_count
  from public.profiles p
  where p.establishment_id = v_target_estab_id
    and p.is_active = true
    and p.role in ('manager', 'employee');

  select count(*)
  into v_res_count
  from public.quota_reservations qr
  where qr.establishment_id = v_target_estab_id
    and qr.status = 'pending'
    and qr.expires_at > now();

  v_total_used := v_used_count + v_res_count;
  v_available := v_quota_global - v_total_used;

  if v_available <= 0 then
    return jsonb_build_object(
      'ok', false,
      'error', 'Quota global atteint (' || v_quota_global || ' places). Réactivation impossible.',
      'quota_global', v_quota_global,
      'places_utilisees', v_total_used,
      'places_restantes', 0
    );
  end if;

  update public.profiles
  set is_active = true
  where id = v_profile_id
    and is_active = false;

  insert into public.audit_log (establishment_id, actor_id, action, entity, entity_id, payload_json)
  values (v_target_estab_id, v_actor_id, 'reactivate_member_account', 'profile', v_profile_id,
          jsonb_build_object('role', v_profile_role, 'establishment_id', v_target_estab_id, 'quota_global', v_quota_global, 'places_utilisees_apres', v_total_used + 1, 'places_restantes_apres', v_available - 1));

  return jsonb_build_object(
    'ok', true,
    'message', 'Compte réactivé.',
    'quota_global', v_quota_global,
    'places_utilisees', v_total_used + 1,
    'places_restantes', v_available - 1
  );
end;
$function$;

-- ---------------------------------------------------------------------------
-- 5) Grants
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.manager_update_member_account(uuid, text, text, text, text, boolean) FROM public;
GRANT EXECUTE ON FUNCTION public.manager_update_member_account(uuid, text, text, text, text, boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.manager_delete_member_account(uuid) FROM public;
GRANT EXECUTE ON FUNCTION public.manager_delete_member_account(uuid) TO authenticated;

-- reactivate_member_account: garder grant existant (authenticated) mais fonction durcie.
REVOKE ALL ON FUNCTION public.reactivate_member_account(uuid) FROM public;
REVOKE ALL ON FUNCTION public.reactivate_member_account(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.reactivate_member_account(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reactivate_member_account(uuid) TO service_role;

COMMIT;
