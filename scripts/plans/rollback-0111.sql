-- Rollback 0111 (additif) : retire la fonction de sync et restaure admin_change_plan
-- sans l'appel de sync, et restaure admin_set_permissions (validation sur e.plan).
-- Ne supprime PAS les lignes permissions ajoutées (données utiles) ; si un retour
-- strict est requis, restaurer depuis le backup ciblé pris avant application
-- (permissions_backup_*.sql).
BEGIN;
DROP FUNCTION IF EXISTS public.sync_plan_permissions(uuid);

CREATE OR REPLACE FUNCTION public.admin_change_plan(p_establishment_id uuid, p_plan text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
declare
  v_ancien text;
begin
  if not public.is_saas_admin() then
    raise exception 'Accès refusé : réservé au Super Admin.';
  end if;
  if p_plan not in ('standard','silver','gold') then
    raise exception 'Forfait inconnu : %', p_plan;
  end if;
  select plan into v_ancien from public.establishments where id = p_establishment_id;
  if v_ancien is null then
    raise exception 'Établissement introuvable.';
  end if;
  update public.establishments set plan = p_plan, updated_at = now() where id = p_establishment_id;
  update public.subscriptions set plan_code = p_plan, status = 'active'
   where establishment_id = p_establishment_id and status in ('active','trial','past_due');
  if not exists (
    select 1 from public.subscriptions where establishment_id = p_establishment_id and status in ('active','trial','past_due')
  ) then
    insert into public.subscriptions (establishment_id, plan_code, status, current_period_end)
    values (p_establishment_id, p_plan, 'active', now() + interval '1 year');
  end if;
  insert into public.audit_log (actor_id, action, entity, entity_id, payload_json)
  values (auth.uid(), 'change_plan', 'establishment', p_establishment_id,
          jsonb_build_object('ancien', v_ancien, 'nouveau', p_plan));
end;
$function$;

-- Restaure admin_set_permissions (pré-0111 : validation sur establishments.plan)
CREATE OR REPLACE FUNCTION public.admin_set_permissions(
  p_establishment_id uuid,
  p_role user_role,
  p_permissions jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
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
end;
$$;
COMMIT;
