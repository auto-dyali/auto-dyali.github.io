#!/usr/bin/env bash
# AUTO_D — Instance PostgreSQL LOCALE pour les tests d'intégration POS.
#
# Pourquoi : ni Docker ni la CLI Supabase ne sont disponibles sur ce poste.
# On démarre donc un vrai PostgreSQL (18) et on y applique les MIGRATIONS DU
# DÉPÔT, afin d'exécuter le vrai code de service `retournerVente` contre une
# vraie base (RLS + RPC + contraintes réels). Aucune donnée distante n'est
# touchée : la base vit dans le répertoire temporaire approuvé.
#
# Commandes :
#   scripts/pos-local-pg.sh init      # initdb + démarrage + socle auth
#   scripts/pos-local-pg.sh reset     # recrée le schéma public et rejoue les migrations
#   scripts/pos-local-pg.sh psql ...  # psql sur l'instance locale
#   scripts/pos-local-pg.sh stop      # arrêt
#   scripts/pos-local-pg.sh status    # état
#
# Variables :
#   AUTO_D_PG_DIR  (défaut : $TMPDIR/opencode/auto_d_pg)
#   AUTO_D_PG_PORT (défaut : 55432)

set -euo pipefail

RACINE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PG_DIR="${AUTO_D_PG_DIR:-${TMPDIR:-/tmp}/opencode/auto_d_pg}"
PG_PORT="${AUTO_D_PG_PORT:-55432}"
PGDATA="$PG_DIR/data"
PGLOG="$PG_DIR/postgres.log"
PGBIN="/Library/PostgreSQL/18/bin"

export PGHOST=127.0.0.1
export PGPORT="$PG_PORT"
export PGUSER=postgres
export PGDATABASE=postgres

die() { echo "ERREUR : $*" >&2; exit 1; }

etat() {
  if "$PGBIN/pg_isready" -h 127.0.0.1 -p "$PG_PORT" >/dev/null 2>&1; then
    echo "en marche (127.0.0.1:$PG_PORT, data=$PGDATA)"
  else
    echo "arrêtée"
  fi
}

demarrer() {
  "$PGBIN/pg_ctl" -D "$PGDATA" -l "$PGLOG" \
    -o "-p $PG_PORT -k $PG_DIR -c listen_addresses=127.0.0.1 -c fsync=off -c synchronous_commit=off -c full_page_writes=off" \
    start >/dev/null
  for _ in $(seq 1 40); do
    "$PGBIN/pg_isready" -h 127.0.0.1 -p "$PG_PORT" >/dev/null 2>&1 && return 0
    sleep 0.25
  done
  die "le serveur local ne démarre pas (voir $PGLOG)"
}

case "${1:-}" in
  init)
    [ -d "$PGDATA" ] || { mkdir -p "$PG_DIR"; "$PGBIN/initdb" -D "$PGDATA" -U postgres -A trust --encoding=UTF8 --locale=C >/dev/null; }
    demarrer
    "$PGBIN/psql" -v ON_ERROR_STOP=1 -q -f "$RACINE/scripts/pos-local-pg-bootstrap.sql"
    echo "Instance locale prête : $(etat)"
    ;;
  reset)
    etat | grep -q "en marche" || die "instance arrêtée (lancez : scripts/pos-local-pg.sh init)"
    "$PGBIN/psql" -v ON_ERROR_STOP=1 -q -c "drop schema if exists public cascade; create schema public; grant all on schema public to public;" \
      -f "$RACINE/scripts/pos-local-pg-bootstrap.sql" >/dev/null
    "$RACINE/scripts/pos-local-pg-apply-migrations.sh"
    ;;
  psql)
    shift
    exec "$PGBIN/psql" "$@"
    ;;
  stop)
    "$PGBIN/pg_ctl" -D "$PGDATA" stop -m fast >/dev/null 2>&1 || true
    echo "arrêtée"
    ;;
  status)
    etat
    ;;
  *)
    echo "Usage : scripts/pos-local-pg.sh {init|reset|psql|stop|status}" >&2
    exit 64
    ;;
esac
