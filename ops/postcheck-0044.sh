#!/usr/bin/env bash
# =====================================================================
# AUTO DYALI — MIGRATION 0044 — POSTCONTRÔLES SUPABASE
#
#   ops/postcheck-0044.sh --env=prod --allow-production
#   ops/postcheck-0044.sh --env=prod --allow-production --behaviour
#
# Garanties :
#   * partie STRUCTURE : strictement en lecture seule (BEGIN READ ONLY) ;
#   * partie --behaviour : écrit dans une transaction ANNULÉE (ROLLBACK)
#     → aucun effet persistant ; sert à vérifier les refus, la cohérence
#     stock/journal, la synchronisation des métadonnées et l'idempotence
#     de la migration (re-application dans la transaction annulée) ;
#   * aucun secret affiché : mot de passe lu par psql via ~/.pgpass ;
#   * arrête au premier SQL en erreur (ON_ERROR_STOP=1) ;
#   * résultat global PASS ou FAIL (0 = PASS, 1 = FAIL, 2 = erreur) ;
#   * n'exécute JAMAIS le rollback.
# =====================================================================
set -euo pipefail

RACINE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$RACINE"

ENV_CIBLE="prod"
ALLOW_PROD=0
SQL_FILE="ops/postcheck-0044.sql"
BEHAVIOUR_FILE="ops/postcheck-0044-behaviour.sql"
MIG_FILE="supabase/migrations/0044_contacts_et_stock_atomique.sql"
LANCE_BEHAVIOUR=0

REF_PROD="nxmsqqoflskfajqrqddw"
REF_STAGING="yocufscgninxiihwiepa"

for arg in "$@"; do
  case "$arg" in
    --env=prod) ENV_CIBLE="prod" ;;
    --env=staging) ENV_CIBLE="staging" ;;
    --allow-production) ALLOW_PROD=1 ;;
    --behaviour) LANCE_BEHAVIOUR=1 ;;
    --file=*) SQL_FILE="${arg#*=}" ;;
    --behaviour-file=*) BEHAVIOUR_FILE="${arg#*=}" ;;
    --migration-file=*) MIG_FILE="${arg#*=}" ;;
    -h|--help) sed -n '2,20p' "$0"; exit 0 ;;
    *) echo "Argument inconnu : $arg" >&2; exit 64 ;;
  esac
done

case "$ENV_CIBLE" in
  prod) REF="$REF_PROD" ;;
  staging) REF="$REF_STAGING" ;;
  *) echo "REFUS : --env doit valoir prod ou staging." >&2; exit 64 ;;
esac

if [ "$ENV_CIBLE" = "prod" ] && [ "$ALLOW_PROD" -ne 1 ]; then
  echo "REFUS : la Production exige --allow-production explicite." >&2
  exit 2
fi

if command -v psql >/dev/null 2>&1; then
  PSQL="$(command -v psql)"
elif [ -x /Library/PostgreSQL/18/bin/psql ]; then
  PSQL="/Library/PostgreSQL/18/bin/psql"
else
  echo "REFUS : psql introuvable." >&2; exit 2
fi

[ -f "$SQL_FILE" ] || { echo "REFUS : fichier SQL introuvable : $SQL_FILE" >&2; exit 2; }
[ -f "$MIG_FILE" ] || { echo "REFUS : migration introuvable : $MIG_FILE" >&2; exit 2; }

export PGPASSFILE="${PGPASSFILE:-$HOME/.pgpass}"
if [ ! -f "$PGPASSFILE" ]; then
  echo "REFUS : $PGPASSFILE introuvable (connexion Supabase non configurée)." >&2; exit 2
fi
LIGNE="$(awk -F: -v ref="postgres.${REF}" '$4==ref {print $1" "$2; exit}' "$PGPASSFILE")"
if [ -z "$LIGNE" ]; then
  echo "REFUS : aucune entrée pour l'utilisateur postgres.${REF} dans $PGPASSFILE." >&2; exit 2
fi
HOST="$(printf '%s' "$LIGNE" | awk '{print $1}')"
PORT="$(printf '%s' "$LIGNE" | awk '{print $2}')"

PSQL_BASE=("$PSQL" --host="$HOST" --port="$PORT" --dbname=postgres
           --username="postgres.$REF" --no-password --set=ON_ERROR_STOP=1)

echo "═══════════════════════════════════════════════════════════════════"
echo " AUTO DYALI — 0044 — POSTCONTRÔLES"
echo "═══════════════════════════════════════════════════════════════════"
echo " Environnement     : $( [ "$ENV_CIBLE" = prod ] && echo 'PRODUCTION' || echo 'STAGING' )"
echo " Projet Supabase   : $REF"
echo " Point d'entrée    : $HOST:$PORT (pooler Supabase)"
echo " Rôle de connexion : postgres.$REF"
echo " Script de contrôle: $SQL_FILE"
echo " Horodatage (UTC)  : $(date -u +%Y-%m-%dT%H:%M:%SZ)"
if [ -f "$MIG_FILE" ]; then
  echo " Migration contrôlée : $MIG_FILE"
  echo " SHA-256 migration    : $(shasum -a 256 "$MIG_FILE" | awk '{print $1}')"
fi
[ "$LANCE_BEHAVIOUR" -eq 1 ] && echo " Test comportemental   : OUI (transaction annulée — aucun effet persistant)"
echo "═══════════════════════════════════════════════════════════════════"
echo

SORTIE="$(mktemp "${TMPDIR:-/tmp}/postcheck-0044.XXXXXX")"
trap 'rm -f "$SORTIE"' EXIT

# --- 1) STRUCTURE (lecture seule stricte) ------------------------------
{
  echo "BEGIN READ ONLY;"
  cat "$SQL_FILE"
  echo "COMMIT;"
} | PGOPTIONS="-c default_transaction_read_only=on -c statement_timeout=120000" \
  "${PSQL_BASE[@]}" --no-align --tuples-only --field-separator='|' --file=- > "$SORTIE" 2>&1 || {
    echo "ERREUR : le postcontrôle de structure a échoué." >&2
    cat "$SORTIE" >&2
    exit 2
  }

NB_PASS=0; NB_FAIL=0; NB_INFO=0
while IFS='|' read -r section point statut detail; do
  case "$statut" in
    PASS) NB_PASS=$((NB_PASS+1)); marque="OK  " ;;
    FAIL) NB_FAIL=$((NB_FAIL+1)); marque="ECHEC" ;;
    INFO) NB_INFO=$((NB_INFO+1)); marque="INFO" ;;
    *) continue ;;
  esac
  printf '[%s] %-20s %-56s %s\n' "$marque" "$section" "$point" "$detail"
done < "$SORTIE"

# --- 2) COMPORTEMENT (transaction annulée) + IDEMPOTENCE ----------------
NB_BPASS=0; NB_BFAIL=0
if [ "$LANCE_BEHAVIOUR" -eq 1 ]; then
  echo
  echo "── Test comportemental (écrit puis ROLLBACK : aucun effet persistant) ──"
  SORTIE_B="$(mktemp "${TMPDIR:-/tmp}/postcheck-0044-b.XXXXXX")"
  {
    echo "BEGIN;"
    cat "$BEHAVIOUR_FILE"
    echo ""
    echo "-- Idempotence : ré-application du fichier de migration dans la transaction annulée"
    cat "$MIG_FILE"
    echo "ROLLBACK;"
  } | PGOPTIONS="-c statement_timeout=180000" \
    "${PSQL_BASE[@]}" --file=- > "$SORTIE_B" 2>&1 || {
      echo "ERREUR : le test comportemental a échoué (sortie brute ci-dessous)." >&2
      cat "$SORTIE_B" >&2
      rm -f "$SORTIE_B"
      exit 2
    }
  if grep -qiE '^ERROR|invalid|does not exist' "$SORTIE_B"; then
    NB_BFAIL=$((NB_BFAIL+1))
    echo "[ECHEC] idempotence / ré-application de la migration : une erreur est survenue"
    grep -iE '^ERROR|invalid|does not exist' "$SORTIE_B" | head -5
  else
    NB_BPASS=$((NB_BPASS+1))
    echo "[OK  ] idempotence : ré-application de 0044 sans erreur (dans la transaction annulée)"
  fi
  while IFS= read -r ligne; do
    case "$ligne" in
      *"[PASS]"*) NB_BPASS=$((NB_BPASS+1)); marque="OK  " ;;
      *"[FAIL]"*) NB_BFAIL=$((NB_BFAIL+1)); marque="ECHEC" ;;
      *) continue ;;
    esac
    printf '[%s] %s\n' "$marque" "${ligne#NOTICE:  }"
  done < <(grep -E '\[(PASS|FAIL)\]' "$SORTIE_B" || true)
  grep -E 'BILAN COMPORTEMENTAL' "$SORTIE_B" | sed 's/^NOTICE:  /     /' || true
  rm -f "$SORTIE_B"
fi

echo
echo "───────────────────────────────────────────────────────────────"
echo " Bilan structure : PASS=$NB_PASS  INFO=$NB_INFO  FAIL=$NB_FAIL"
if [ "$LANCE_BEHAVIOUR" -eq 1 ]; then
  echo " Bilan comportement : PASS=$NB_BPASS  FAIL=$NB_BFAIL"
fi
if [ "$NB_FAIL" -gt 0 ] || { [ "$LANCE_BEHAVIOUR" -eq 1 ] && [ "$NB_BFAIL" -gt 0 ]; }; then
  echo " RÉSULTAT GLOBAL : FAIL"
  echo "───────────────────────────────────────────────────────────────"
  exit 1
fi
echo " RÉSULTAT GLOBAL : PASS"
echo "───────────────────────────────────────────────────────────────"
exit 0
