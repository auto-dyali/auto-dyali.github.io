#!/usr/bin/env bash
# =====================================================================
# AUTO DYALI — Postcheck du parcours de login manager (a.naji)
#
#   ops/postcheck-manager-login.sh --env=prod --allow-production
#   ops/postcheck-manager-login.sh --env=staging
#
# Exécute en lecture seule (BEGIN READ ONLY) :
#   ops/diagnose-manager-login.sql
#   ops/test-manager-login.sql
#   ops/verify-connexion-functionalite.sql
# Les fichiers émettent des lignes « section|point|statut|detail ».
# Bilan : PASS / INFO / FAIL (aucun FAIL attendu pour le postcheck).
# =====================================================================
set -euo pipefail

RACINE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$RACINE"

ENV_CIBLE="prod"
ALLOW_PROD=0
SQL_DIAG="ops/diagnose-manager-login.sql"
SQL_TEST="ops/test-manager-login.sql"

for arg in "$@"; do
  case "$arg" in
    --env=prod) ENV_CIBLE="prod" ;;
    --env=staging) ENV_CIBLE="staging" ;;
    --allow-production) ALLOW_PROD=1 ;;
    --file=*) SQL_DIAG="${arg#*=}" ;;
    --test-file=*) SQL_TEST="${arg#*=}" ;;
    -h|--help) sed -n '2,16p' "$0"; exit 0 ;;
    *) echo "Argument inconnu : $arg"; exit 64 ;;
  esac
done

case "$ENV_CIBLE" in
  prod) REF="nxmsqqoflskfajqrqddw" ;;
  staging) REF="yocufscgninxiihwiepa" ;;
esac

if [ "$ENV_CIBLE" = "prod" ] && [ "$ALLOW_PROD" -ne 1 ]; then
  echo "REFUS : la Production exige --allow-production explicite."
  exit 2
fi

# --- connexion (hôte/port lus dans ~/.pgpass, aucun secret lu ici) ------
export PGPASSFILE="${PGPASSFILE:-$HOME/.pgpass}"
if [ ! -f "$PGPASSFILE" ]; then
  echo "REFUS : $PGPASSFILE introuvable (connexion Supabase non configurée)."
  exit 2
fi
LIGNE="$(awk -F: -v ref="postgres.${REF}" '$4==ref {print $1" "$2; exit}' "$PGPASSFILE")"
if [ -z "$LIGNE" ]; then
  echo "REFUS : aucune entrée pour l'utilisateur postgres.${REF} dans $PGPASSFILE"
  exit 2
fi
HOST="$(printf '%s' "$LIGNE" | awk '{print $1}')"
PORT="$(printf '%s' "$LIGNE" | awk '{print $2}')"
[ -n "$HOST" ] && [ -n "$PORT" ] || { echo "REFUS : hôte/port illisibles dans $PGPASSFILE"; exit 2; }

# --- utilitaire psql ------------------------------------------------------
if command -v psql >/dev/null 2>&1; then
  PSQL="$(command -v psql)"
else
  echo "REFUS : psql introuvable."
  exit 2
fi

[ -f "$SQL_DIAG" ] || { echo "REFUS : fichier diagnostic introuvable : $SQL_DIAG"; exit 2; }
[ -f "$SQL_TEST" ] || { echo "REFUS : fichier test introuvable : $SQL_TEST"; exit 2; }

NB_PASS=0; NB_FAIL=0; NB_INFO=0
ERREUR=0

run_sql() {
  local file="$1"
  {
    echo "BEGIN READ ONLY;"
    cat "$file"
    echo "COMMIT;"
  } | PGOPTIONS="-c default_transaction_read_only=on -c statement_timeout=120000" \
    "$PSQL" --host="$HOST" --port="$PORT" --dbname=postgres \
    --username="postgres.$REF" --no-password \
    --set=ON_ERROR_STOP=1 --no-align --tuples-only --field-separator='|' \
    --file=- 2>&1 || return 2
}

echo "═══════════════════════════════════════════════════════════════════"
echo " AUTO DYALI — Postcheck login manager (a.naji)"
echo "═══════════════════════════════════════════════════════════════════"
echo " Environnement     : $ENV_CIBLE"
echo " Projet Supabase   : $REF"
echo " Scripts          : $SQL_DIAG, $SQL_TEST"
echo "═══════════════════════════════════════════════════════════════════"
echo

for f in "$SQL_DIAG" "$SQL_TEST" "ops/verify-connexion-functionalite.sql"; do
  echo "--- $f ---"
  SORTIE="$(run_sql "$f")" || { echo "ERREUR SQL dans $f"; ERREUR=1; continue; }
  while IFS='|' read -r section point statut detail; do
    [ -z "$section" ] && continue
    case "$statut" in
      PASS) NB_PASS=$((NB_PASS+1)); marque="OK  " ;;
      FAIL) NB_FAIL=$((NB_FAIL+1)); marque="ECHEC" ;;
      INFO) NB_INFO=$((NB_INFO+1)); marque="INFO" ;;
      *) continue ;;
    esac
    printf '[%s] %-14s %-52s %s\n' "$marque" "$section" "$point" "$detail"
  done <<EOF
$SORTIE
EOF
done

echo
echo "───────────────────────────────────────────────────────────────"
echo " Bilan : PASS=$NB_PASS  INFO=$NB_INFO  FAIL=$NB_FAIL"
if [ "$ERREUR" -ne 0 ] || [ "$NB_FAIL" -gt 0 ]; then
  echo " RÉSULTAT GLOBAL : FAIL"
  exit 1
fi
echo " RÉSULTAT GLOBAL : PASS — aucun contrôle bloquant."
echo " Rappel : l'application de ops/fix-manager-login-rls.sql exige un GO"
echo "          explicite mentionnant l'environnement et son SHA-256."
echo "───────────────────────────────────────────────────────────────"
