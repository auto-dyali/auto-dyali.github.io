#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
cd "$ROOT"
REF="yocufscgninxiihwiepa"
MIG="supabase/migrations/0061_intervention_auto_intelligente.sql"
if [ "${1:-}" != "--go" ]; then
  echo "REFUS: --go requis" >&2
  exit 2
fi
test -f "$MIG"
echo "== APPLY INTERVENTIONS STAGING =="
echo "ref=$REF"
echo "sha256=$(shasum -a 256 "$MIG" | awk '{print $1}')"
export PATH="/Library/PostgreSQL/18/bin:$PATH"
export PGPASSFILE="${PGPASSFILE:-$HOME/.pgpass}"
LIGNE_PGPASS="$(grep -E "^[^:]*:[^:]*:[^:]*:postgres\.${REF}:" "$PGPASSFILE" | head -1)"
PASSWORD="$(printf '%s' "$LIGNE_PGPASS" | sed -E 's/^[^:]*:[^:]*:[^:]*:[^:]*://')"
PGPASSWORD="$PASSWORD" psql \
  --host=aws-0-eu-west-1.pooler.supabase.com --port=5432 \
  --username="postgres.${REF}" --dbname=postgres \
  -v ON_ERROR_STOP=1 -f "$MIG"
echo "== APPLY DONE =="
