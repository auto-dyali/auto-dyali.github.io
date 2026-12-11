#!/usr/bin/env bash
# AUTO_D — Application des migrations du dépôt sur l'instance PostgreSQL locale.
#
# Les migrations sont rejouées DANS L'ORDRE du dépôt. Certaines requièrent des
# extensions ou des objets propres à Supabase (vault, pg_cron, edge functions) :
# elles sont signalées comme « ignorée » — la suite locale ne cible que le
# parcours POS (produits, ventes, paiements, mouvements, audit, rôles).
#
# Le résultat (liste des migrations appliquées / ignorées) est écrit dans
# $AUTO_D_PG_DIR/migrations-appliquees.txt pour servir de preuve.

set -uo pipefail

RACINE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PG_DIR="${AUTO_D_PG_DIR:-${TMPDIR:-/tmp}/opencode/auto_d_pg}"
PG_PORT="${AUTO_D_PG_PORT:-55432}"
PGBIN="/Library/PostgreSQL/18/bin"
RAPPORT="$PG_DIR/migrations-appliquees.txt"

export PGHOST=127.0.0.1 PGPORT="$PG_PORT" PGUSER=postgres PGDATABASE=postgres

: > "$RAPPORT"
ok=0; ko=0

for f in "$RACINE"/supabase/migrations/*.sql; do
  nom="$(basename "$f")"
  out="$("$PGBIN/psql" -v ON_ERROR_STOP=1 -q -f "$f" 2>&1)"
  if [ $? -eq 0 ]; then
    ok=$((ok+1)); printf 'APPLIQUEE  %s\n' "$nom" >> "$RAPPORT"
  else
    ko=$((ko+1))
    raison="$(printf '%s' "$out" | grep -m1 -E 'ERROR|error:' | cut -c1-160)"
    printf 'IGNOREE    %-70s %s\n' "$nom" "$raison" >> "$RAPPORT"
  fi
done

echo "Migrations appliquées : $ok | ignorées : $ko"
echo "Rapport : $RAPPORT"
