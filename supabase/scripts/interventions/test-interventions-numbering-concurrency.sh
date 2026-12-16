#!/usr/bin/env bash
set -euo pipefail
# Concurrency test: two parallel creations for same establishment/day must get different numbers.
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
cd "$ROOT"
REF="${1:-yocufscgninxiihwiepa}"
export PATH="/Library/PostgreSQL/18/bin:$PATH"
export PGPASSFILE="${PGPASSFILE:-$HOME/.pgpass}"
LIGNE_PGPASS="$(grep -E "^[^:]*:[^:]*:[^:]*:postgres\.${REF}:" "$PGPASSFILE" | head -1)"
PASSWORD="$(printf '%s' "$LIGNE_PGPASS" | sed -E 's/^[^:]*:[^:]*:[^:]*:[^:]*://')"
PSQL=(psql --host=aws-0-eu-west-1.pooler.supabase.com --port=5432 --username="postgres.${REF}" --dbname=postgres -v ON_ERROR_STOP=1 -t -A)

# Pick a real manager profile with employee record in staging
read -r PROFILE_ID EMPLOYEE_ID ESTAB_ID < <(PGPASSWORD="$PASSWORD" "${PSQL[@]}" -c "
select p.id, e.id, p.establishment_id
from public.profiles p
join public.employees e on e.profile_id=p.id and e.establishment_id=p.establishment_id
where p.is_active=true and p.role='manager' and p.establishment_id is not null
limit 1;")

echo "profile=$PROFILE_ID employee=$EMPLOYEE_ID estab=$ESTAB_ID"

TMPDIR=$(mktemp -d)
cleanup(){ rm -rf "$TMPDIR"; }
trap cleanup EXIT

cat > "$TMPDIR/a.sql" <<SQL
begin;
select set_config('request.jwt.claim.sub', '$PROFILE_ID', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
select pg_sleep(0.2);
select (public.intervention_create(null,null,'Test Concurrency A','session A')::jsonb)->>'daily_number';
commit;
SQL
cat > "$TMPDIR/b.sql" <<SQL
begin;
select set_config('request.jwt.claim.sub', '$PROFILE_ID', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
select pg_sleep(0.2);
select (public.intervention_create(null,null,'Test Concurrency B','session B')::jsonb)->>'daily_number';
commit;
SQL

(PGPASSWORD="$PASSWORD" "${PSQL[@]}" -f "$TMPDIR/a.sql" > "$TMPDIR/a.out" 2>"$TMPDIR/a.err") &
PA=$!
(PGPASSWORD="$PASSWORD" "${PSQL[@]}" -f "$TMPDIR/b.sql" > "$TMPDIR/b.out" 2>"$TMPDIR/b.err") &
PB=$!
wait $PA || true
wait $PB || true

echo "== A.out =="; cat "$TMPDIR/a.out" || true
echo "== A.err =="; cat "$TMPDIR/a.err" || true
echo "== B.out =="; cat "$TMPDIR/b.out" || true
echo "== B.err =="; cat "$TMPDIR/b.err" || true

# Show created rows and cleanup those test rows
PGPASSWORD="$PASSWORD" "${PSQL[@]}" -c "
select id, daily_number, reference_code, description from public.interventions
where establishment_id='$ESTAB_ID' and description in ('session A','session B')
order by daily_number;" 

# cleanup test data created by this test (only these rows)
PGPASSWORD="$PASSWORD" psql --host=aws-0-eu-west-1.pooler.supabase.com --port=5432 --username="postgres.${REF}" --dbname=postgres -v ON_ERROR_STOP=1 -c "
delete from public.intervention_time_events where intervention_id in (select id from public.interventions where establishment_id='$ESTAB_ID' and description in ('session A','session B'));
delete from public.intervention_items where intervention_id in (select id from public.interventions where establishment_id='$ESTAB_ID' and description in ('session A','session B'));
delete from public.interventions where establishment_id='$ESTAB_ID' and description in ('session A','session B');
" >/dev/null
echo "cleanup done"
