#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
cd "$ROOT"
REF="${1:-yocufscgninxiihwiepa}"

echo "== PRECHECK INTERVENTIONS =="
echo "repo: $(git rev-parse --show-toplevel)"
echo "branch: $(git branch --show-current)"
echo "head: $(git rev-parse --short HEAD)"
echo "origin/main: $(git rev-parse --short origin/main 2>/dev/null || echo 'n/a')"
echo "migration file: supabase/migrations/0061_intervention_auto_intelligente.sql"
test -f supabase/migrations/0061_intervention_auto_intelligente.sql || { echo "MISSING MIGRATION FILE"; exit 1; }
echo "sha256: $(shasum -a 256 supabase/migrations/0061_intervention_auto_intelligente.sql | awk '{print $1}')"
echo
echo "== DB objects check (read-only) =="
export PATH="/Library/PostgreSQL/18/bin:$PATH"
scripts/psql-readonly.sh --ref="$REF" --sql="
select 'table_exists:'||t as check, exists(select 1 from information_schema.tables where table_schema='public' and table_name=t) as ok
from (values ('intervention_daily_counters'),('interventions'),('intervention_items'),('intervention_time_events')) v(t);
select 'function_exists:create_pos_sale_v2' as check, exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='create_pos_sale_v2') as ok;
select 'enum_user_role' as check, string_agg(enumlabel,',' order by enumsortorder) from pg_enum e join pg_type t on t.oid=e.enumtypid where t.typname='user_role';
"
echo "== PRECHECK DONE =="
