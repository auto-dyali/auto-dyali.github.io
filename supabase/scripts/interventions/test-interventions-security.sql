-- Security checks (STAGING) - ROLLBACK.
begin;
-- employee A context
select set_config('request.jwt.claim.sub', '<EMPLOYEE_A_PROFILE>', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
-- should see only own interventions
select count(*) from public.interventions where establishment_id='<ESTAB_UUID>';
-- manager-only cancel should fail
do $$ begin
  perform public.intervention_cancel('<INTERVENTION_UUID>','test');
  raise exception 'EXPECTED_MANAGER_ONLY';
exception when others then
  if position('manager_only' in sqlerrm)=0 and position('forbidden' in sqlerrm)=0 then raise; end if;
  raise notice 'SECURITY_OK: %', sqlerrm;
end $$;
rollback;
