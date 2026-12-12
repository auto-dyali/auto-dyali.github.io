#!/usr/bin/env bash
# =====================================================================
# AUTO DYALI — MIGRATION 0044 — PRÉCONTRÔLES SUPABASE (LECTURE SEULE)
#
#   ops/precheck-0044.sh --env=prod --allow-production
#   ops/precheck-0044.sh --env=staging
#
# Garanties :
#   * STRICTEMENT en lecture seule : la transaction est ouverte en
#     « BEGIN READ ONLY » (PostgreSQL refuse alors toute écriture, erro
#     25006) et default_transaction_read_only=on est posé par session ;
#   * aucun secret affiché : le mot de passe est lu par psql depuis
#     ~/.pgpass (PGPASSFILE), il n'est jamais extrait ni exporté ;
#   * aucun mot de passe / token / clé ne passe en ligne de commande ;
#   * arrête immédiatement au premier SQL en erreur (ON_ERROR_STOP=1) ;
#   * résultat global PASS ou FAIL (code de sortie 0 = PASS, 1 = FAIL) ;
#   * n'exécute JAMAIS la migration, ni le rollback.
#
# Codes de sortie : 0 = PASS, 1 = FAIL (au moins un contrôle bloquant),
#                   2 = erreur de configuration / prérequis.
# =====================================================================
set -euo pipefail

RACINE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$RACINE"

ENV_CIBLE="prod"
ALLOW_PROD=0
SQL_FILE="ops/precheck-0044.sql"
MIG_FILE="supabase/migrations/0044_contacts_et_stock_atomique.sql"

REF_PROD="nxmsqqoflskfajqrqddw"
REF_STAGING="yocufscgninxiihwiepa"

for arg in "$@"; do
  case "$arg" in
    --env=prod) ENV_CIBLE="prod" ;;
    --env=staging) ENV_CIBLE="staging" ;;
    --allow-production) ALLOW_PROD=1 ;;
    --file=*) SQL_FILE="${arg#*=}" ;;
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
  echo "        (commande : ops/precheck-0044.sh --env=prod --allow-production)" >&2
  exit 2
fi

# --- outils -------------------------------------------------------------
if command -v psql >/dev/null 2>&1; then
  PSQL="$(command -v psql)"
elif [ -x /Library/PostgreSQL/18/bin/psql ]; then
  PSQL="/Library/PostgreSQL/18/bin/psql"
else
  echo "REFUS : psql introuvable (chemin : /Library/PostgreSQL/<version>/bin/psql)." >&2
  exit 2
fi

[ -f "$SQL_FILE" ] || { echo "REFUS : fichier SQL introuvable : $SQL_FILE" >&2; exit 2; }
[ -f "$MIG_FILE" ] || { echo "REFUS : migration introuvable : $MIG_FILE" >&2; exit 2; }

# --- connexion (hôte/port lus dans ~/.pgpass, aucun secret lu ici) ------
export PGPASSFILE="${PGPASSFILE:-$HOME/.pgpass}"
if [ ! -f "$PGPASSFILE" ]; then
  echo "REFUS : $PGPASSFILE introuvable (connexion Supabase non configurée)." >&2
  exit 2
fi
LIGNE="$(awk -F: -v ref="postgres.${REF}" '$4==ref {print $1" "$2; exit}' "$PGPASSFILE")"
if [ -z "$LIGNE" ]; then
  echo "REFUS : aucune entrée pour l'utilisateur postgres.${REF} dans $PGPASSFILE." >&2
  exit 2
fi
HOST="$(printf '%s' "$LIGNE" | awk '{print $1}')"
PORT="$(printf '%s' "$LIGNE" | awk '{print $2}')"
[ -n "$HOST" ] && [ -n "$PORT" ] || { echo "REFUS : hôte/port illisibles dans $PGPASSFILE." >&2; exit 2; }

# --- contexte affiché --------------------------------------------------
echo "═══════════════════════════════════════════════════════════════════"
echo " AUTO DYALI — 0044 — PRÉCONTRÔLES (LECTURE SEULE)"
echo "═══════════════════════════════════════════════════════════════════"
echo " Environnement     : $( [ "$ENV_CIBLE" = prod ] && echo 'PRODUCTION' || echo 'STAGING' )"
echo " Projet Supabase   : $REF"
echo " Point d'entrée    : $HOST:$PORT (pooler Supabase)"
echo " Rôle de connexion : postgres.$REF"
echo " Script de contrôle: $SQL_FILE"
echo " Horodatage (UTC)  : $(date -u +%Y-%m-%dT%H:%M:%SZ)"
if [ -f "$MIG_FILE" ]; then
  echo " Migration visée   : $MIG_FILE"
  echo " SHA-256 migration : $(shasum -a 256 "$MIG_FILE" | awk '{print $1}')"
fi
echo "═══════════════════════════════════════════════════════════════════"
echo

SORTIE="$(mktemp "${TMPDIR:-/tmp}/precheck-0044.XXXXXX")"
trap 'rm -f "$SORTIE"' EXIT

# --- exécution (BEGIN READ ONLY : toute écriture serait rejetée) -------
{
  echo "BEGIN READ ONLY;"
  cat "$SQL_FILE"
  echo "COMMIT;"
} | PGOPTIONS="-c default_transaction_read_only=on -c statement_timeout=120000" \
  "$PSQL" --host="$HOST" --port="$PORT" --dbname=postgres \
          --username="postgres.$REF" --no-password \
          --set=ON_ERROR_STOP=1 --no-align --tuples-only --field-separator='|' \
          --file=- > "$SORTIE" 2>&1 || {
    echo "ERREUR : le précontrôle a échoué (sortie brute ci-dessous)." >&2
    cat "$SORTIE" >&2
    exit 2
  }

# --- restitution --------------------------------------------------------
NB_PASS=0; NB_FAIL=0; NB_INFO=0
while IFS='|' read -r section point statut detail; do
  case "$statut" in
    PASS) NB_PASS=$((NB_PASS+1)); marque="OK  " ;;
    FAIL) NB_FAIL=$((NB_FAIL+1)); marque="ECHEC" ;;
    INFO) NB_INFO=$((NB_INFO+1)); marque="INFO" ;;
    *) continue ;;
  esac
  printf '[%s] %-18s %-58s %s\n' "$marque" "$section" "$point" "$detail"
done < "$SORTIE"

echo
echo "───────────────────────────────────────────────────────────────"
echo " Bilan : PASS=$NB_PASS  INFO=$NB_INFO  FAIL=$NB_FAIL"
if [ "$NB_FAIL" -gt 0 ]; then
  echo " RÉSULTAT GLOBAL : FAIL — la migration 0044 ne doit PAS être appliquée."
  echo "───────────────────────────────────────────────────────────────"
  exit 1
fi
echo " RÉSULTAT GLOBAL : PASS — aucun contrôle bloquant."
echo " Rappel : ce script n'exécute aucune écriture ; l'application de 0044"
echo "          exige un GO explicite mentionnant l'environnement, le"
echo "          fichier et son SHA-256 exact."
echo "───────────────────────────────────────────────────────────────"
exit 0
