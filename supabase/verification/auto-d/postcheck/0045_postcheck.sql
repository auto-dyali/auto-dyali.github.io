-- =====================================================================
-- AUTO DYALI — POSTCHECK 0045 (LECTURE SEULE)
-- =====================================================================
do $$
declare
  v_def text;
  v_table record;
begin
  if not exists (select 1 from pg_proc where pronamespace='public'::regnamespace and proname='admin_update_member_account') then
    raise exception 'POSTCHECK 0045 ÉCHEC : admin_update_member_account absente.';
  end if;
  if not exists (select 1 from pg_proc where pronamespace='public'::regnamespace and proname='admin_delete_member_account') then
    raise exception 'POSTCHECK 0045 ÉCHEC : admin_delete_member_account absente.';
  end if;
  if not exists (select 1 from pg_proc where pronamespace='public'::regnamespace and proname='admin_archive_establishment') then
    raise exception 'POSTCHECK 0045 ÉCHEC : admin_archive_establishment absente.';
  end if;
  if not exists (
    select 1 from pg_policies
     where schemaname='public' and tablename='profiles' and policyname='saas_admin_insert_profiles'
  ) then
    raise exception 'POSTCHECK 0045 ÉCHEC : policy INSERT profils absente.';
  end if;

  select pg_get_functiondef(oid) into v_def
    from pg_proc where pronamespace='public'::regnamespace and proname='get_my_security_state';
  if v_def not like '%is_active%' or v_def not like '%establishment_is_active%' or v_def not like '%establishment_suspended_at%' then
    raise exception 'POSTCHECK 0045 ÉCHEC : get_my_security_state ne renvoie pas l''état de suspension.';
  end if;

  select pg_get_functiondef(oid) into v_def
    from pg_proc where pronamespace='public'::regnamespace and proname='admin_delete_member_account';
  if v_def not like '%AUTO_SUPPRESSION%' then
    raise exception 'POSTCHECK 0045 ÉCHEC : garde anti auto-suppression absente.';
  end if;
  if v_def not like '%set profile_id = null%' then
    raise exception 'POSTCHECK 0045 ÉCHEC : la fiche employees n''est pas conservée détachée.';
  end if;
  if v_def like '%delete from public.employees%' then
    raise exception 'POSTCHECK 0045 ÉCHEC : suppression destructive de la fiche employees détectée.';
  end if;
  if v_def not like '%subscriptions_audit%' then
    raise exception 'POSTCHECK 0045 ÉCHEC : anonymisation subscriptions_audit absente.';
  end if;
  if v_def not like '%delete from auth.users%' then
    raise exception 'POSTCHECK 0045 ÉCHEC : suppression auth.users absente.';
  end if;
  for v_table in
    select * from (values
      ('audit_log'), ('stock_movements'), ('inventory_counts'), ('payments'),
      ('cash_sessions'), ('expenses'), ('onboarding_requests'), ('support_tickets'),
      ('ticket_messages'), ('crm_leads'), ('invitations')
    ) as t(tbl)
  loop
    if v_def not like '%' || v_table.tbl || '%' then
      raise exception 'POSTCHECK 0045 ÉCHEC : anonymisation % absente.', v_table.tbl;
    end if;
  end loop;

  raise notice 'POSTCHECK 0045 OK : fonctions, policy, suspension, conservation.';
end $$;

select p.proname, pg_get_function_identity_arguments(p.oid) as arguments,
       has_function_privilege('authenticated', p.oid, 'execute') as authenticated_execute
  from pg_proc p
 where p.pronamespace='public'::regnamespace
   and p.proname in ('admin_update_member_account','admin_delete_member_account','admin_archive_establishment','get_my_security_state')
 order by p.proname;

-- La surcharge simplifiée de purge ne doit plus coexister avec le workflow contrôlé.
select pg_get_function_identity_arguments(oid) as arguments
  from pg_proc
 where pronamespace='public'::regnamespace and proname='admin_purge_establishment'
 order by 1;
