-- =====================================================================
-- AUTO DYALI — POSTCHECK 0046 (LECTURE SEULE)
-- =====================================================================
do $$
begin
  if not exists (
    select 1 from information_schema.columns
     where table_schema='public' and table_name='subscriptions'
       and column_name='updated_at' and is_nullable='NO'
  ) then
    raise exception 'POSTCHECK 0046 ÉCHEC : subscriptions.updated_at absente ou nullable.';
  end if;

  if not exists (
    select 1 from pg_trigger
     where tgrelid='public.subscriptions'::regclass
       and tgname='subscriptions_touch_updated_at'
       and not tgisinternal
  ) then
    raise exception 'POSTCHECK 0046 ÉCHEC : déclencheur updated_at absent.';
  end if;

  if (select count(*) from pg_proc
       where pronamespace='public'::regnamespace
         and proname in ('admin_renew_subscription','admin_reactivate_subscription','admin_expire_subscription')
         and pg_get_function_result(oid)='jsonb') <> 3 then
    raise exception 'POSTCHECK 0046 ÉCHEC : les trois RPC lifecycle ne renvoient pas jsonb.';
  end if;

  if not has_function_privilege('authenticated','public.admin_expire_subscription(uuid)','execute')
     or not has_function_privilege('authenticated','public.admin_reactivate_subscription(uuid)','execute')
     or not has_function_privilege('authenticated','public.admin_renew_subscription(uuid,integer)','execute') then
    raise exception 'POSTCHECK 0046 ÉCHEC : privilèges authenticated manquants.';
  end if;

  raise notice 'POSTCHECK 0046 OK : colonne, déclencheur, trois RPC, privilèges.';
end $$;

select p.proname, pg_get_function_identity_arguments(p.oid) as arguments, pg_get_function_result(p.oid) as retour
  from pg_proc p
 where p.pronamespace='public'::regnamespace
   and p.proname in ('admin_renew_subscription','admin_reactivate_subscription','admin_expire_subscription')
 order by p.proname;
