-- =====================================================================
-- AUTO DYALI — PRÉCHECK 0040 (LECTURE SEULE)
-- À exécuter avec scripts/psql-readonly.sh AVANT toute application.
-- Échoue si une dépendance manque ; ne modifie rien.
-- =====================================================================
do $$
declare
  v_missing text[] := array[]::text[];
begin
  if to_regclass('public.subscriptions') is null then
    v_missing := array_append(v_missing, 'table subscriptions');
  end if;
  if to_regclass('public.plans') is null then
    v_missing := array_append(v_missing, 'table plans');
  end if;
  if to_regclass('public.audit_log') is null then
    v_missing := array_append(v_missing, 'table audit_log');
  end if;
  if not exists (
    select 1 from pg_proc
     where pronamespace = 'public'::regnamespace and proname = 'is_saas_admin'
  ) then
    v_missing := array_append(v_missing, 'fonction is_saas_admin');
  end if;

  if not exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'subscriptions' and column_name = 'establishment_id'
  ) then
    v_missing := array_append(v_missing, 'subscriptions.establishment_id');
  end if;
  if not exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'subscriptions' and column_name = 'created_at'
  ) then
    v_missing := array_append(v_missing, 'subscriptions.created_at');
  end if;

  if array_length(v_missing, 1) is not null then
    raise exception 'PRÉCHECK 0040 ÉCHEC : %', array_to_string(v_missing, ', ');
  end if;
  raise notice 'PRÉCHECK 0040 OK.';
end $$;

-- Preuve : la fonction existe déjà (remediation_075) ou sera créée par 0040.
select p.proname,
       pg_get_function_identity_arguments(p.oid) as arguments,
       pg_get_function_result(p.oid) as retour
  from pg_proc p
 where p.pronamespace = 'public'::regnamespace
   and p.proname = 'admin_set_subscription';

-- Information : production n'a pas updated_at sur subscriptions.
select exists (
  select 1 from information_schema.columns
   where table_schema = 'public' and table_name = 'subscriptions' and column_name = 'updated_at'
) as subscriptions_updated_at_present;
