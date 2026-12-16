-- Functional tests (transactional, ROLLBACK). Requires placeholders replaced by runner.
\set ON_ERROR_STOP on
begin;

-- Use real IDs injected by runner via psql -v
select set_config('request.jwt.claim.sub', :'profile_id', true);
select set_config('request.jwt.claim.role', 'authenticated', true);

-- 1) Create
select public.intervention_create(null,null,'Diagnostic','test functional') as created \gset
select :'created'::jsonb->>'id' as intervention_id \gset

-- 2) Add labor
select public.intervention_set_labor(:'intervention_id'::uuid, $$Main-d'œuvre$$, 150.00, 0) as labor;

-- 3) Start timer
select public.intervention_timer_start(:'intervention_id'::uuid) as started;

-- 4) Pause
select public.intervention_timer_pause(:'intervention_id'::uuid) as paused;

-- 5) Resume
select public.intervention_timer_resume(:'intervention_id'::uuid) as resumed;

-- 6) Finish
select public.intervention_timer_finish(:'intervention_id'::uuid) as finished;

-- 7) Submit
select public.intervention_submit_to_cashier(:'intervention_id'::uuid) as submitted;

-- 8) Verify status
select id, status, sale_id is null as no_sale, active_seconds >= 0 as seconds_ok
from public.interventions where id=:'intervention_id'::uuid;

-- 9) Duplicate submit idempotent
select public.intervention_submit_to_cashier(:'intervention_id'::uuid) as submitted_again;

-- 10) 51 limit (manipulate counter in tx)
insert into public.intervention_daily_counters(establishment_id, day_date, last_number)
values (:'estab_id'::uuid, (now() at time zone 'Africa/Casablanca')::date, 50)
on conflict (establishment_id, day_date) do update set last_number=50;

do $$
begin
  perform public.intervention_create(null,null,'Diagnostic','should fail 51');
  raise exception 'EXPECTED_LIMIT_FAILURE';
exception when others then
  if position('daily_limit_reached' in sqlerrm) = 0 then
    raise;
  end if;
  raise notice 'LIMIT_51_OK: %', sqlerrm;
end $$;

rollback;
