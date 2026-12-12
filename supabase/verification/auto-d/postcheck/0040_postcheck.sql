-- =====================================================================
-- AUTO DYALI — POSTCHECK 0040 (LECTURE SEULE)
-- À exécuter APRÈS application. Échoue si la correction n'est pas réelle.
-- =====================================================================
do $$
declare
  v_def text;
begin
  if not exists (
    select 1 from pg_proc
     where pronamespace = 'public'::regnamespace
       and proname = 'admin_set_subscription'
       and pg_get_function_identity_arguments(oid) = 'p_establishment_id uuid, p_plan text, p_paid_months integer, p_trial_days integer, p_start_date date'
  ) then
    raise exception 'POSTCHECK 0040 ÉCHEC : signature admin_set_subscription attendue absente.';
  end if;

  select pg_get_functiondef(p.oid) into v_def
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.proname = 'admin_set_subscription'
     and pg_get_function_identity_arguments(p.oid) = 'p_establishment_id uuid, p_plan text, p_paid_months integer, p_trial_days integer, p_start_date date';

  if v_def not like '%insert into public.subscriptions%' then
    raise exception 'POSTCHECK 0040 ÉCHEC : la branche INSERT (UPSERT) est absente.';
  end if;
  if v_def not like '%created_at desc%' then
    raise exception 'POSTCHECK 0040 ÉCHEC : le tri portable created_at est absent.';
  end if;
  if v_def like '%order by updated_at%' then
    raise exception 'POSTCHECK 0040 ÉCHEC : référence updated_at encore présente.';
  end if;
  if v_def not like '%is_saas_admin%' then
    raise exception 'POSTCHECK 0040 ÉCHEC : garde Super Admin absente.';
  end if;

  raise notice 'POSTCHECK 0040 OK : UPSERT portables, garde Super Admin.';
end $$;

select p.proname,
       pg_get_function_identity_arguments(p.oid) as arguments,
       has_function_privilege('authenticated', p.oid, 'execute') as authenticated_execute
  from pg_proc p
 where p.pronamespace = 'public'::regnamespace
   and p.proname = 'admin_set_subscription';
