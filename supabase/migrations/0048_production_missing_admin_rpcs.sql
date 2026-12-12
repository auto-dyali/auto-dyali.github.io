-- =====================================================================
-- AUTO DYALI — 0048 : RPC admin manquantes en PRODUCTION
-- STATUT : APPLIQUÉE le 12/12/2026 sur PRODUCTION (nxmsqqoflskfajqrqddw),
--          GO explicite du propriétaire. Staging les possède déjà via
--          remediation_075 (définitions identiques — rien à y appliquer).
--
-- Constat read-only du 12/12/2026 : Production n'a AUCUNE des trois
-- fonctions ci-dessous, alors que l'interface les appelle :
--   • admin_get_abonne_details  (fiche abonné — P2)
--   • admin_update_establishment(édition établissement — P2)
--   • admin_set_permissions     (modules & permissions — P2)
--
-- Les définitions sont celles de security/remediation_075 (001 et 002),
-- versions réellement déployées sur Staging, à deux adaptations près :
--   • admin_get_abonne_details trie sur created_at (portable — pas de
--     dépendance à updated_at) ;
--   • seules les fonctions manquantes sont portées : on ne ré-applique
--     NI admin_set_subscription (0040 UPSERT, déjà meilleure), NI
--     admin_renew_subscription (0046 jsonb, déjà meilleure), NI
--     admin_prepare_resend / admin_revoke_invitation (hors périmètre).
--
-- Dépendances vérifiées sur Production : type user_role, tables
-- establishments (16 colonnes fiche), permissions, plan_features,
-- invitations, subscriptions, audit_log, is_saas_admin.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0. Pré-contrôle
-- ---------------------------------------------------------------------
do $$
declare
  v_missing text[] := array[]::text[];
  v_tbl record;
begin
  if not exists (select 1 from pg_proc where pronamespace='public'::regnamespace and proname='is_saas_admin') then
    v_missing := array_append(v_missing, 'is_saas_admin');
  end if;
  if to_regtype('public.user_role') is null then v_missing := array_append(v_missing, 'type user_role'); end if;
  for v_tbl in select * from (values ('establishments'),('permissions'),('plan_features'),('invitations'),('subscriptions'),('audit_log')) as v(nom)
  loop
    if to_regclass('public.' || v_tbl.nom) is null then v_missing := array_append(v_missing, v_tbl.nom); end if;
  end loop;
  if not exists (
    select 1 from information_schema.columns
     where table_schema='public' and table_name='establishments' and column_name='complementary_contacts'
  ) then
    v_missing := array_append(v_missing, 'establishments.complementary_contacts');
  end if;
  if array_length(v_missing, 1) is not null then
    raise exception 'ARRÊT 0048 : dépendances manquantes : %', array_to_string(v_missing, ', ');
  end if;
  raise notice '0048 pré-contrôle OK.';
end $$;

-- ---------------------------------------------------------------------
-- 1. Mise à jour journalisée d'un établissement (version 002, 18 params)
-- ---------------------------------------------------------------------
create or replace function public.admin_update_establishment(
  p_id uuid,
  p_name text,
  p_legal_name text,
  p_slug text,
  p_activity_type text,
  p_address text,
  p_city text,
  p_region text,
  p_phone text,
  p_email text,
  p_notes text,
  p_professional_id text,
  p_country text default null,
  p_legal_info text default null,
  p_fiscal_info text default null,
  p_admin_info text default null,
  p_dossier_state text default null,
  p_complementary_contacts text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_avant jsonb;
  v_conflit uuid;
begin
  if not public.is_saas_admin() then raise exception 'Accès refusé.'; end if;
  if nullif(btrim(coalesce(p_name, '')), '') is null then raise exception 'Le nom commercial est obligatoire.'; end if;
  if nullif(btrim(coalesce(p_slug, '')), '') is null then raise exception 'Le slug est obligatoire.'; end if;
  if p_email is not null and btrim(p_email) <> '' and btrim(p_email) !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'Adresse e-mail invalide.';
  end if;

  select to_jsonb(e) into v_avant from public.establishments e where e.id = p_id;
  if v_avant is null then raise exception 'Établissement introuvable.'; end if;

  select e.id into v_conflit from public.establishments e where e.slug = btrim(p_slug) and e.id <> p_id limit 1;
  if v_conflit is not null then raise exception 'Ce slug est déjà utilisé par un autre établissement.'; end if;
  if nullif(btrim(coalesce(p_professional_id, '')), '') is not null then
    select e.id into v_conflit from public.establishments e
      where e.professional_id = btrim(p_professional_id) and e.id <> p_id limit 1;
    if v_conflit is not null then raise exception 'Cet identifiant professionnel est déjà utilisé.'; end if;
  end if;

  update public.establishments set
    name = btrim(p_name),
    legal_name = nullif(btrim(coalesce(p_legal_name, '')), ''),
    slug = btrim(p_slug),
    activity_type = nullif(btrim(coalesce(p_activity_type, '')), ''),
    address = nullif(btrim(coalesce(p_address, '')), ''),
    city = nullif(btrim(coalesce(p_city, '')), ''),
    region = nullif(btrim(coalesce(p_region, '')), ''),
    phone = nullif(btrim(coalesce(p_phone, '')), ''),
    email = nullif(btrim(coalesce(p_email, '')), ''),
    notes = nullif(btrim(coalesce(p_notes, '')), ''),
    professional_id = nullif(btrim(coalesce(p_professional_id, '')), ''),
    country = nullif(btrim(coalesce(p_country, '')), ''),
    legal_info = nullif(btrim(coalesce(p_legal_info, '')), ''),
    fiscal_info = nullif(btrim(coalesce(p_fiscal_info, '')), ''),
    admin_info = nullif(btrim(coalesce(p_admin_info, '')), ''),
    dossier_state = nullif(btrim(coalesce(p_dossier_state, '')), ''),
    complementary_contacts = nullif(btrim(coalesce(p_complementary_contacts, '')), ''),
    updated_at = now()
  where id = p_id;

  insert into public.audit_log (establishment_id, actor_id, action, entity, entity_id, payload_json)
  values (p_id, auth.uid(), 'update_establishment', 'establishment', p_id,
          jsonb_build_object('avant', v_avant - 'updated_at', 'champs',
            jsonb_build_object('name', btrim(p_name), 'slug', btrim(p_slug), 'country', nullif(btrim(coalesce(p_country, '')), ''))));

  return jsonb_build_object('ok', true, 'id', p_id);
end; $$;

revoke all on function public.admin_update_establishment(uuid,text,text,text,text,text,text,text,text,text,text,text,text,text,text,text,text,text) from public;
grant execute on function public.admin_update_establishment(uuid,text,text,text,text,text,text,text,text,text,text,text,text,text,text,text,text,text) to authenticated;

comment on function public.admin_update_establishment(uuid,text,text,text,text,text,text,text,text,text,text,text,text,text,text,text,text,text) is
  'Édition journalisée d''un établissement par le Super Admin (slug et identifiant professionnel uniques).';

-- ---------------------------------------------------------------------
-- 2. Permissions module × CRUD, vérifiées contre la formule
-- ---------------------------------------------------------------------
create or replace function public.admin_set_permissions(
  p_establishment_id uuid,
  p_role user_role,
  p_permissions jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_plan text;
  v_perm jsonb;
  v_module text;
  v_nb integer := 0;
  v_autorise boolean;
begin
  if not public.is_saas_admin() then raise exception 'Accès refusé.'; end if;
  if p_role <> 'manager' then raise exception 'Seules les permissions du Manager sont gérables ici.'; end if;
  select plan into v_plan from public.establishments where id = p_establishment_id;
  if v_plan is null then raise exception 'Établissement introuvable.'; end if;
  if jsonb_typeof(p_permissions) <> 'array' then raise exception 'Format des permissions invalide.'; end if;

  for v_perm in select value from jsonb_array_elements(p_permissions)
  loop
    v_module := trim(coalesce(v_perm->>'module', ''));
    if v_module = '' then raise exception 'Module invalide.'; end if;
    select exists(select 1 from public.plan_features pf
                  where pf.plan_code = v_plan and pf.feature_key = v_module and pf.enabled) into v_autorise;
    if not v_autorise then
      raise exception 'Le module « % » n''est pas compris dans la formule %.', v_module, v_plan;
    end if;
  end loop;

  delete from public.permissions where establishment_id = p_establishment_id and role = p_role;

  for v_perm in select value from jsonb_array_elements(p_permissions)
  loop
    insert into public.permissions (establishment_id, role, module, can_view, can_create, can_edit, can_delete)
    values (p_establishment_id, p_role, trim(v_perm->>'module'),
            coalesce((v_perm->>'can_view')::boolean, false),
            coalesce((v_perm->>'can_create')::boolean, false),
            coalesce((v_perm->>'can_edit')::boolean, false),
            coalesce((v_perm->>'can_delete')::boolean, false));
    v_nb := v_nb + 1;
  end loop;

  insert into public.audit_log (establishment_id, actor_id, action, entity, entity_id, payload_json)
  values (p_establishment_id, auth.uid(), 'set_permissions', 'permissions', p_establishment_id,
          jsonb_build_object('role', p_role, 'count', v_nb, 'permissions', p_permissions));

  return jsonb_build_object('ok', true, 'count', v_nb);
end; $$;

revoke all on function public.admin_set_permissions(uuid, user_role, jsonb) from public;
grant execute on function public.admin_set_permissions(uuid, user_role, jsonb) to authenticated;

comment on function public.admin_set_permissions(uuid, user_role, jsonb) is
  'Définit les permissions du Manager, contrôlées contre les modules de la formule. Journalisé.';

-- ---------------------------------------------------------------------
-- 3. Lecture groupée de la fiche (une requête, données cohérentes)
-- ---------------------------------------------------------------------
create or replace function public.admin_get_abonne_details(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare v_resultat jsonb;
begin
  if not public.is_saas_admin() then raise exception 'Accès refusé.'; end if;

  select jsonb_build_object(
    'establishment', (select to_jsonb(e) from public.establishments e where e.id = p_id),
    'subscription', (select to_jsonb(s) from public.subscriptions s where s.establishment_id = p_id order by s.created_at desc limit 1),
    'manager', (
      select jsonb_build_object(
        'id', p.id, 'full_name', p.full_name, 'login_id', p.login_id, 'phone', p.phone,
        'is_active', p.is_active, 'created_at', p.created_at,
        'email', u.email, 'must_change_password', p.must_change_password,
        'password_changed_at', p.password_changed_at,
        'last_activity', (select max(a.created_at) from public.audit_log a where a.actor_id = p.id)
      )
      from public.profiles p left join auth.users u on u.id = p.id
      where p.establishment_id = p_id and p.role = 'manager' order by p.created_at limit 1
    ),
    'permissions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'module', pm.module, 'can_view', pm.can_view, 'can_create', pm.can_create,
        'can_edit', pm.can_edit, 'can_delete', pm.can_delete) order by pm.module)
        from public.permissions pm
       where pm.establishment_id = p_id and pm.role = 'manager'
    ), '[]'::jsonb),
    'plan_features', coalesce((
      select jsonb_agg(jsonb_build_object(
        'feature_key', pf.feature_key, 'enabled', pf.enabled) order by pf.feature_key)
        from public.plan_features pf
       where pf.plan_code = (select plan from public.establishments where id = p_id)
    ), '[]'::jsonb),
    'invitations', coalesce((
      select jsonb_agg(to_jsonb(i) order by i.created_at desc)
        from public.invitations i
       where i.establishment_id = p_id
    ), '[]'::jsonb),
    'audit', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id, 'action', a.action, 'entity', a.entity, 'created_at', a.created_at) order by a.created_at desc)
        from (select * from public.audit_log where establishment_id = p_id order by created_at desc limit 30) a
    ), '[]'::jsonb)
  ) into v_resultat;

  return v_resultat;
end; $$;

revoke all on function public.admin_get_abonne_details(uuid) from public;
grant execute on function public.admin_get_abonne_details(uuid) to authenticated;

comment on function public.admin_get_abonne_details(uuid) is
  'Fiche abonné groupée : établissement, abonnement, manager, permissions, modules, invitations, audit.';

-- ---------------------------------------------------------------------
-- 4. Vérification
-- ---------------------------------------------------------------------
do $$
declare
  v_cible record;
  v_nom text;
begin
  for v_cible in
    select * from (values
      ('admin_update_establishment', 'uuid,text,text,text,text,text,text,text,text,text,text,text,text,text,text,text,text,text', 'jsonb'),
      ('admin_set_permissions', 'uuid,user_role,jsonb', 'jsonb'),
      ('admin_get_abonne_details', 'uuid', 'jsonb')
    ) as t(nom, args, retour)
  loop
    if to_regprocedure(format('public.%s(%s)', v_cible.nom, v_cible.args)) is null then
      v_nom := v_cible.nom;
      raise exception 'ARRÊT 0048 : % absente ou signature inattendue.', v_nom;
    end if;
    if not has_function_privilege('authenticated',
         format('public.%s(%s)', v_cible.nom, v_cible.args), 'execute') then
      raise exception 'ARRÊT 0048 : authenticated ne peut pas exécuter %.', v_cible.nom;
    end if;
  end loop;
  raise notice '0048 OK : les trois RPC admin sont installées et exécutables.';
end $$;

-- FIN 0048
