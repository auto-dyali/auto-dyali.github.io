-- AUTO DYALI — 0111 : Synchronisation permissions manager <-> forfait effectif
-- ---------------------------------------------------------------------------
-- Cause racine (incident PSR / systémique) : lors d'un changement de forfait
-- (upgrade/downgrade) les lignes public.permissions du rôle manager n'étaient
-- pas synchronisées avec les modules activés par le nouveau forfait. Résultat :
-- un établissement Silver conservait uniquement les 10 lignes "Standard" ->
-- le frontend (can() = false quand la ligne manque) bloquait les modules
-- Silver, donnant l'impression d'un forfait Standard. admin_change_plan ne
-- resynchronisait pas les permissions.
--
-- Correction structurelle :
--   1. sync_plan_permissions(etablissement) : ajoute UNIQUEMENT les lignes
--      manager manquantes pour les features enabled du plan_effectif.
--      N'écrase JAMAIS les permissions existantes (choix explicites préservés).
--   2. admin_change_plan() appelle sync_plan_permissions() après changement.
--   3. admin_set_permissions() valide contre plan_effectif() (source unique)
--      au lieu de establishments.plan.
--   4. Rattrapage données one-shot : sync tous les établissements existants.
--
-- Données commerciales NON modifiées (prix/quotas/plan_features inchangés).
-- Ajout additif de lignes permissions manquantes uniquement.
-- Rollback : scripts/plans/rollback-0111.sql
-- ---------------------------------------------------------------------------

create or replace function public.sync_plan_permissions(p_establishment_id uuid)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
declare
  v_plan text;
  v_inserted integer := 0;
begin
  v_plan := public.plan_effectif(p_establishment_id);
  if v_plan is null then
    return 0;
  end if;

  insert into public.permissions (establishment_id, role, module, can_view, can_create, can_edit, can_delete)
  select p_establishment_id, 'manager'::public.user_role, pf.feature_key, true, true, true, false
    from public.plan_features pf
   where pf.plan_code = v_plan
     and pf.enabled = true
     and not exists (
       select 1 from public.permissions px
        where px.establishment_id = p_establishment_id
          and px.role = 'manager'
          and px.module = pf.feature_key
     )
  on conflict (establishment_id, role, module) do nothing;

  get diagnostics v_inserted = row_count;
  return v_inserted;
end;
$function$;

comment on function public.sync_plan_permissions(uuid) is
  'Ajoute les lignes permissions manager manquantes pour les modules actives du forfait effectif. N ecrase jamais les permissions existantes.';

revoke all on function public.sync_plan_permissions(uuid) from public;
grant execute on function public.sync_plan_permissions(uuid) to authenticated;

create or replace function public.admin_change_plan(p_establishment_id uuid, p_plan text)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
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

  update public.establishments
     set plan = p_plan, updated_at = now()
   where id = p_establishment_id;

  update public.subscriptions
     set plan_code = p_plan, status = 'active'
   where establishment_id = p_establishment_id
     and status in ('active','trial','past_due');

  if not exists (
    select 1 from public.subscriptions
     where establishment_id = p_establishment_id and status in ('active','trial','past_due')
  ) then
    insert into public.subscriptions (establishment_id, plan_code, status, current_period_end)
    values (p_establishment_id, p_plan, 'active', now() + interval '1 year');
  end if;

  -- Synchroniser les permissions manager manquantes pour le forfait effectif.
  perform public.sync_plan_permissions(p_establishment_id);

  insert into public.audit_log (actor_id, action, entity, entity_id, payload_json)
  values (auth.uid(), 'change_plan', 'establishment', p_establishment_id,
          jsonb_build_object('ancien', v_ancien, 'nouveau', p_plan));
end;
$function$;

create or replace function public.admin_set_permissions(
  p_establishment_id uuid,
  p_role user_role,
  p_permissions jsonb
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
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
  v_plan := public.plan_effectif(p_establishment_id);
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

  -- Sécurité : ne jamais laisser un module du forfait effectif sans ligne
  -- (une soumission partielle ne doit pas recréer le bug PSR). N'écrase pas
  -- les lignes explicitement soumises.
  perform public.sync_plan_permissions(p_establishment_id);

  insert into public.audit_log (establishment_id, actor_id, action, entity, entity_id, payload_json)
  values (p_establishment_id, auth.uid(), 'set_permissions', 'permissions', p_establishment_id,
          jsonb_build_object('role', p_role, 'count', v_nb, 'permissions', p_permissions));

  return jsonb_build_object('ok', true, 'count', v_nb);
end;
$$;

revoke all on function public.admin_set_permissions(uuid, user_role, jsonb) from public;
grant execute on function public.admin_set_permissions(uuid, user_role, jsonb) to authenticated;

-- Rattrapage one-shot (idempotent) : tous les établissements existants.
select e.name, public.sync_plan_permissions(e.id) as permissions_ajoutees
from public.establishments e
order by e.name;
