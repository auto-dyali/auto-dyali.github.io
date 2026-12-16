#!/usr/bin/env bash
set -euo pipefail
# Proves only one timer can be active per employee under concurrency.
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
cd "$ROOT"
REF="${1:-yocufscgninxiihwiepa}"
export PATH="/Library/PostgreSQL/18/bin:$PATH"
export PGPASSFILE="${PGPASSFILE:-$HOME/.pgpass}"
LIGNE_PGPASS="$(grep -E "^[^:]*:[^:]*:[^:]*:postgres\.${REF}:" "$PGPASSFILE" | head -1)"
PASSWORD="$(printf '%s' "$LIGNE_PGPASS" | sed -E 's/^[^:]*:[^:]*:[^:]*:[^:]*://')"
PSQL=(psql --host=aws-0-eu-west-1.pooler.supabase.com --port=5432 --username="postgres.${REF}" --dbname=postgres -v ON_ERROR_STOP=1)

read -r PROFILE_ID EMPLOYEE_ID ESTAB_ID < <(PGPASSWORD="$PASSWORD" psql --host=aws-0-eu-west-1.pooler.supabase.com --port=5432 --username="postgres.${REF}" --dbname=postgres -t -A -c "
select p.id, e.id, p.establishment_id
from public.profiles p
join public.employees e on e.profile_id=p.id and e.establishment_id=p.establishment_id
where p.is_active=true and p.role='manager' and p.establishment_id is not null limit 1;")
echo "profile=$PROFILE_ID employee=$EMPLOYEE_ID estab=$ESTAB_ID"

# Create 2 interventions (committed)
INT_A=$(PGPASSWORD="$PASSWORD" psql --host=aws-0-eu-west-1.pooler.supabase.com --port=5432 --username="postgres.${REF}" --dbname=postgres -t -A -c "
select set_config('request.jwt.claim.sub','$PROFILE_ID',true);
select set_config('request.jwt.claim.role','authenticated',true);
select (public.intervention_create(null,null,'Diagnostic','timer A')::jsonb)->>'id';" | tail -1)
INT_B=$(PGPASSWORD="$PASSWORD" psql --host=aws-0-eu-west-1.pooler.supabase.com --port=5432 --username="postgres.${REF}" --dbname=postgres -t -A -c "
select set_config('request.jwt.claim.sub','$PROFILE_ID',true);
select set_config('request.jwt.claim.role','authenticated',true);
select (public.intervention_create(null,null,'Diagnostic','timer B')::jsonb)->>'id';" | tail -1)
echo "A=$INT_A B=$INT_B"

TMPDIR=$(mktemp -d); trap 'rm -rf "$TMPDIR"' EXIT
cat > "$TMPDIR/a.sql" <<SQL
begin;
select set_config('request.jwt.claim.sub','$PROFILE_ID',true);
select set_config('request.jwt.claim.role','authenticated',true);
select public.intervention_timer_start('$INT_A'::uuid);
select pg_sleep(1);
commit;
SQL
cat > "$TMPDIR/b.sql" <<SQL
select set_config('request.jwt.claim.sub','$PROFILE_ID',true);
select set_config('request.jwt.claim.role','authenticated',true);
select public.intervention_timer_start('$INT_B'::uuid);
SQL

(PGPASSWORD="$PASSWORD" "${PSQL[@]}" -f "$TMPDIR/a.sql" > "$TMPDIR/a.out" 2>"$TMPDIR/a.err") & PA=$!
sleep 0.2
(PGPASSWORD="$PASSWORD" "${PSQL[@]}" -f "$TMPDIR/b.sql" > "$TMPDIR/b.out" 2>"$TMPDIR/b.err") & PB=$!
wait $PA || true
wait $PB || true

echo "== A =="; cat "$TMPDIR/a.out"; echo "== A ERR =="; cat "$TMPDIR/a.err" || true
echo "== B =="; cat "$TMPDIR/b.out"; echo "== B ERR =="; cat "$TMPDIR/b.err" || true

PGPASSWORD="$PASSWORD" psql --host=aws-0-eu-west-1.pooler.supabase.com --port=5432 --username="postgres.${REF}" --dbname=postgres -v ON_ERROR_STOP=1 -c "
select id,status from public.interventions where id in ('$INT_A','$INT_B') order by created_at;
select intervention_id,event_type,meta from public.intervention_time_events where intervention_id in ('$INT_A','$INT_B') order by occurred_at;
-- cleanup
delete from public.intervention_time_events where intervention_id in ('$INT_A','$INT_B');
delete from public.intervention_items where intervention_id in ('$INT_A','$INT_B');
delete from public.interventions where id in ('$INT_A','$INT_B');"
