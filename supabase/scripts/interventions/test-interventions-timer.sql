-- Timer functional test (STAGING) - transaction ROLLBACK.
begin;
select set_config('request.jwt.claim.sub', '<PROFILE_UUID>', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
-- create intervention, then:
-- select public.intervention_timer_start('<INTERVENTION_UUID>');
-- select public.intervention_timer_pause('<INTERVENTION_UUID>');
-- select public.intervention_timer_resume('<INTERVENTION_UUID>');
-- select public.intervention_timer_finish('<INTERVENTION_UUID>');
-- select status,active_seconds,last_started_at from public.interventions where id='<INTERVENTION_UUID>';
rollback;
