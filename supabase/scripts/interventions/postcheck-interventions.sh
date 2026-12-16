#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
cd "$ROOT"
REF="${1:-yocufscgninxiihwiepa}"
export PATH="/Library/PostgreSQL/18/bin:$PATH"

echo "== POSTCHECK INTERVENTIONS =="
scripts/psql-readonly.sh --ref="$REF" --sql="
select table_name from information_schema.tables where table_schema='public' and table_name in ('intervention_daily_counters','interventions','intervention_items','intervention_time_events') order by 1;
select indexname from pg_indexes where schemaname='public' and tablename like 'intervention%' order by 1;
select c.relname, c.relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname like 'intervention%' order by 1;
select polname, c.relname as table_name from pg_policy pol join pg_class c on c.oid=pol.polrelid where c.relname like 'intervention%' order by 2,1;
select p.proname, pg_get_function_identity_arguments(p.oid) as args
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and (p.proname like 'intervention%' or p.proname='pos_checkout_intervention' or p.proname like '_intervention%')
order by 1,2;
select table_name, privilege_type, grantee
from information_schema.role_table_grants
where table_schema='public' and table_name like 'intervention%'
order by 1,3,2;
select routine_name, grantee, privilege_type
from information_schema.role_routine_grants
where routine_schema='public' and (routine_name like 'intervention%' or routine_name='pos_checkout_intervention' or routine_name like '_intervention%')
order by 1,2;
"
echo "== POSTCHECK DONE =="
