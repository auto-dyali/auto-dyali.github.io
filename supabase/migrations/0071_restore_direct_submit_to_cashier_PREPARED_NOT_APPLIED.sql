-- 0071_restore_direct_submit_to_cashier_PREPARED_NOT_APPLIED.sql
-- PREPARED ONLY — NE PAS APPLIQUER EN PRODUCTION SANS SHA256 EXACT + GO EXPLICITE.
-- Cible : PRODUCTION nxmsqqoflskfajqrqddw (où 0065 a été appliquée par le passé).
-- Objet : rétablir le flux direct Employé → Caisse validé en Staging
--         (terminee → a_encaisser), sans validation manager préalable.
--
-- Contexte : 0065 (soumise_manager + RPC manager) est déjà présente en
-- Production alors que le parcours retenu est le flux direct validé par les
-- tests réels Staging. Cette migration remplace UNIQUEMENT la fonction
-- intervention_submit_to_cashier par la version validée Staging (corps
-- identique, md5 prosrc c75bf921b26acae9d76b063f680b3ed8).
--
-- Non destructif : aucune suppression de statut, de contrainte, de RPC ni de
-- donnée. Les statuts 'soumise_manager'/'validee' et les RPC manager restent
-- en place (inutilisés par le flux direct). La migration refuse de s'appliquer
-- si des fiches existent encore en 'soumise_manager' ou 'validee' afin de ne
-- jamais laisser une fiche bloquée.
--
-- Rollback : réappliquer le corps précédent (0065) uniquement si décision
-- explicite ; voir PLAN-ROLLBACK.md. Ne jamais exécuter 0054.
begin;

-- Garde : aucune fiche ne doit rester dans un statut du workflow 0065.
do $$
begin
  if exists (
    select 1 from public.interventions
    where status in ('soumise_manager','validee')
  ) then
    raise exception 'direct_submit_restore_blocked_pending_manager_rows';
  end if;
end $$;

-- Flux direct validé Staging : terminee -> a_encaisser (corps identique).
create or replace function public.intervention_submit_to_cashier(p_intervention_id uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_actor uuid; v_role public.user_role; v_estab uuid; v_employee_id uuid;
  v_i public.interventions%rowtype; v_now timestamptz := clock_timestamp(); v_items_count integer;
begin
  select actor_profile_id, actor_role, establishment_id, employee_id into v_actor,v_role,v_estab,v_employee_id from public._intervention_actor_context();
  select * into v_i from public.interventions where id=p_intervention_id for update;
  if not found then raise exception 'intervention_not_found'; end if;
  if v_i.establishment_id <> v_estab then raise exception 'forbidden_establishment'; end if;
  if v_role='employee' and v_i.employee_id <> v_employee_id then raise exception 'forbidden_owner'; end if;
  if v_i.status='a_encaisser' then return jsonb_build_object('ok',true,'id',v_i.id,'status','a_encaisser','idempotent',true); end if;
  if v_i.status <> 'terminee' then raise exception 'invalid_status_for_submit'; end if;
  select count(*) into v_items_count from public.intervention_items where intervention_id=v_i.id;
  if v_items_count = 0 then raise exception 'intervention_empty'; end if;
  perform public._intervention_recalc(v_i.id);
  update public.interventions set status='a_encaisser', submitted_at=v_now, updated_at=v_now where id=v_i.id;
  insert into public.intervention_time_events(intervention_id,establishment_id,employee_id,actor_profile_id,event_type,occurred_at,meta)
  values (v_i.id,v_i.establishment_id,v_i.employee_id,v_actor,'submit',v_now,'{}'::jsonb);
  return jsonb_build_object('ok',true,'id',v_i.id,'status','a_encaisser');
end; $$;

revoke all on function public.intervention_submit_to_cashier(uuid) from public, anon;
grant execute on function public.intervention_submit_to_cashier(uuid) to authenticated;

commit;
