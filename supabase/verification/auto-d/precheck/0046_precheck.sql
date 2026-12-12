-- =====================================================================
-- AUTO DYALI — PRÉCHECK 0046 (LECTURE SEULE)
-- =====================================================================
do $$
declare
  v_missing text[] := array[]::text[];
begin
  if to_regclass('public.subscriptions') is null then v_missing := array_append(v_missing, 'subscriptions'); end if;
  -- NB : subscriptions_audit n'est PAS exigée ici — absente de Staging,
  -- elle est créée par la migration elle-même (section 1bis, à l'identique
  -- de Production). audit_log reste exigée (présente partout).
  if to_regclass('public.audit_log') is null then v_missing := array_append(v_missing, 'audit_log'); end if;
  if not exists (select 1 from pg_proc where pronamespace='public'::regnamespace and proname='is_saas_admin') then
    v_missing := array_append(v_missing, 'is_saas_admin');
  end if;
  if array_length(v_missing, 1) is not null then
    raise exception 'PRÉCHECK 0046 ÉCHEC : %', array_to_string(v_missing, ', ');
  end if;
  raise notice 'PRÉCHECK 0046 OK.';
end $$;

select exists (
  select 1 from information_schema.columns
   where table_schema='public' and table_name='subscriptions' and column_name='updated_at'
) as updated_at_present;

select p.proname, pg_get_function_identity_arguments(p.oid) as arguments, pg_get_function_result(p.oid) as retour
  from pg_proc p
 where p.pronamespace='public'::regnamespace
   and p.proname in ('admin_renew_subscription','admin_reactivate_subscription','admin_expire_subscription')
 order by p.proname;
