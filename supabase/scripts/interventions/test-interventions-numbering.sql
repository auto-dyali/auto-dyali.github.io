-- Numbering test (STAGING) - run inside transaction then ROLLBACK.
-- Replace placeholders before running.
begin;
select set_config('request.jwt.claim.sub', '<PROFILE_UUID>', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
-- assumes employee row exists for profile
select public.intervention_create(null,null,'Diagnostic','num 01');
select public.intervention_create(null,null,'Diagnostic','num 02');
select daily_number, reference_code from public.interventions
where establishment_id='<ESTAB_UUID>' order by daily_number desc limit 5;
-- force 50
update public.intervention_daily_counters set last_number=50
where establishment_id='<ESTAB_UUID>' and day_date=(now() at time zone 'Africa/Casablanca')::date;
do $$
begin
  perform public.intervention_create(null,null,'Diagnostic','num 51');
  raise exception 'EXPECTED_FAILURE';
exception when others then
  if position('daily_limit_reached' in sqlerrm)=0 then raise; end if;
  raise notice 'LIMIT_51_OK: %', sqlerrm;
end $$;
rollback;
