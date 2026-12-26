#!/usr/bin/env bash
# AUTO DYALI — Application du socle chatbot sur STAGING uniquement.
#
# Cible unique et non modifiable : STAGING yocufscgninxiihwiepa.
# Production (nxmsqqoflskfajqrqddw) : REFUSÉE sans exception.
# Le mot de passe est lu dans ~/.pgpass, jamais affiché.
#
# Usage :
#   scripts/chatbot/02_apply_staging.sh --go          # applique + vérifie
#   scripts/chatbot/02_apply_staging.sh --dry-run     # précheck + affichage, 0 écriture
set -euo pipefail

STAGING_REF="yocufscgninxiihwiepa"
PRODUCTION_REF="nxmsqqoflskfajqrqddw"
PG_BIN="/Library/PostgreSQL/18/bin"
PSQL="${PG_BIN}/psql"
HOST="aws-0-eu-west-1.pooler.supabase.com"
PORT="5432"
USER="postgres.${STAGING_REF}"
MIGRATION="supabase/migrations/20261223120000_chatbot_mega.sql"

GO=0
DRY_RUN=0
for arg in "$@"; do
  case "$arg" in
    --go) GO=1 ;;
    --dry-run) DRY_RUN=1 ;;
    *) echo "Argument inconnu : $arg" >&2; exit 64 ;;
  esac
done

if [ "${STAGING_REF}" = "${PRODUCTION_REF}" ]; then
  echo "REFUS : cible Production interdite." >&2; exit 2
fi
if [ "$DRY_RUN" -ne 1 ] && [ "$GO" -ne 1 ]; then
  echo "REFUS : exige --go (écriture Staging) ou --dry-run (lecture seule)." >&2; exit 2
fi
[ -x "$PSQL" ] || { echo "psql introuvable : $PSQL" >&2; exit 2; }
[ -f "$MIGRATION" ] || { echo "Migration introuvable : $MIGRATION" >&2; exit 2; }
PGPASSFILE="${PGPASSFILE:-$HOME/.pgpass}"
if ! grep -qE "^[^:]*:[^:]*:[^:]*:postgres\.${STAGING_REF}:" "$PGPASSFILE"; then
  echo "REFUS : aucune entrée ~/.pgpass pour postgres.${STAGING_REF}." >&2; exit 2
fi

run_sql_file() {
  PGPASSFILE="$PGPASSFILE" "$PSQL" \
    --host="$HOST" --port="$PORT" --username="$USER" --dbname=postgres \
    --no-password --set=ON_ERROR_STOP=1 --file="$1" 2>&1 \
    | sed -E 's/(password|postgresql:\/\/)[^ ]*/\1***/g'
}

run_sql_stdin() {
  PGPASSFILE="$PGPASSFILE" "$PSQL" \
    --host="$HOST" --port="$PORT" --username="$USER" --dbname=postgres \
    --no-password --set=ON_ERROR_STOP=1 --file=- 2>&1 \
    | sed -E 's/(password|postgresql:\/\/)[^ ]*/\1***/g'
}

echo "▸ Cible : STAGING (${STAGING_REF}) — migration : 20261223120000_chatbot_mega"
echo "▸ Étape 1/6 : précheck (lecture seule)"
run_sql_file scripts/chatbot/01_precheck.sql | tail -8

if [ "$DRY_RUN" -eq 1 ]; then
  echo "▸ DRY-RUN terminé — aucune écriture effectuée."
  exit 0
fi

echo "▸ Étape 2/6 : application de la migration"
run_sql_file "$MIGRATION" | tail -5

echo "▸ Étape 3/6 : enregistrement dans supabase_migrations.schema_migrations"
run_sql_stdin <<'SQL' | tail -3
begin;
do $$
begin
  if to_regclass('supabase_migrations.schema_migrations') is not null then
    insert into supabase_migrations.schema_migrations (version, name, statements)
    values ('20261223120000', '20261223120000_chatbot_mega', array[]::text[])
    on conflict (version) do nothing;
  end if;
end $$;
commit;
SQL

echo "▸ Étape 4/6 : postcheck"
run_sql_file scripts/chatbot/03_postcheck.sql | grep -E "NOTICE|ERROR|POSTCHECK" | tail -5

echo "▸ Étape 5/6 : tests de sécurité (transaction annulée)"
run_sql_file scripts/chatbot/04_security_tests.sql | grep -E "NOTICE|ERROR|SÉCURITÉ" | tail -5

echo "▸ Étape 6/6 : tests multi-tenant (transaction annulée)"
run_sql_file scripts/chatbot/05_multi_tenant_tests.sql | grep -E "NOTICE|ERROR|MULTI-TENANT" | tail -5

echo "▸ STAGING : migration chatbot appliquée et vérifiée."
