-- Schema postcheck (read-only)
select table_name
from information_schema.tables
where table_schema='public' and table_name in ('intervention_daily_counters','interventions','intervention_items','intervention_time_events')
order by 1;

select conname, conrelid::regclass::text as table_name
from pg_constraint
where conrelid in ('public.intervention_daily_counters'::regclass,'public.interventions'::regclass,'public.intervention_items'::regclass,'public.intervention_time_events'::regclass)
order by 2,1;

select indexname, tablename from pg_indexes where schemaname='public' and tablename like 'intervention%' order by 2,1;
select relname, relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and relname like 'intervention%' order by 1;
select polname, c.relname as table_name from pg_policy pol join pg_class c on c.oid=pol.polrelid where c.relname like 'intervention%' order by 2,1;
