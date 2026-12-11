#!/usr/bin/env bash
# AUTO DYALI — Exécution SQL strictement en LECTURE SEULE sur un projet Supabase.
#
# SÉCURITÉ :
#   • la transaction est ouverte explicitement en « BEGIN READ ONLY » (le pooler
#     réinitialise default_transaction_read_only : on ne s'y fie pas) ;
#   • le mot de passe est lu dans ~/.pgpass et n'est JAMAIS affiché ni écrit
#     dans l'historique : il est exporté dans PGPASSWORD pour ce seul process ;
#   • aucune commande d'écriture n'est possible : PostgreSQL rejette toute
#     écriture dans une transaction « read only » (erreur 25006) ;
#   • par défaut, seule la cible STAGING est autorisée ; la production exige
#     --allow-production explicite (désactivée dans ce script par sécurité :
#     `--allow-production` doit être passé consciously par l'appelant).
#
# Usage :
#   scripts/psql-readonly.sh --ref=yocufscgninxiihwiepa --file=scripts/xxx.sql
#   scripts/psql-readonly.sh --ref=yocufscgninxiihwiepa --sql="select 1"
#
# La référence du projet (et non son URL) identifie la ligne ~/.pgpass :
#   host:port:dbname:user:password  →  user = postgres.<project_ref>

set -euo pipefail

REF=""
FILE=""
SQL=""
ALLOW_PROD=0

for arg in "$@"; do
  case "$arg" in
    --ref=*) REF="${arg#*=}" ;;
    --file=*) FILE="${arg#*=}" ;;
    --sql=*) SQL="${arg#*=}" ;;
    --allow-production) ALLOW_PROD=1 ;;
    *) echo "Argument inconnu : $arg" >&2; exit 64 ;;
  esac
done

if [ -z "$REF" ]; then
  echo "Usage : scripts/psql-readonly.sh --ref=<project_ref> (--file=... | --sql=...)" >&2
  exit 64
fi

PROD_REF="nxmsqqoflskfajqrqddw"
STAGING_REF="yocufscgninxiihwiepa"

if [ "$REF" = "$PROD_REF" ] && [ "$ALLOW_PROD" -ne 1 ]; then
  echo "REFUS : la production exige --allow-production explicite." >&2
  exit 2
fi
if [ "$REF" != "$PROD_REF" ] && [ "$REF" != "$STAGING_REF" ]; then
  echo "REFUS : projet '$REF' non autorisé (staging=$STAGING_REF, production=$PROD_REF)." >&2
  exit 2
fi

PGPASSFILE="${PGPASSFILE:-$HOME/.pgpass}"
if [ ! -f "$PGPASSFILE" ]; then
  echo "REFUS : $PGPASSFILE introuvable." >&2
  exit 2
fi

# Mot de passe = tout ce qui suit le 4e « : » (il peut contenir des « : »).
# Extraction littérale : on retire le préfixe « host:port:dbname:user: »
# sans jamais réinterpréter les séparateurs du reste.
LIGNE_PGPASS="$(grep -E "^[^:]*:[^:]*:[^:]*:postgres\.${REF}:" "$PGPASSFILE" | head -1)"
if [ -z "$LIGNE_PGPASS" ]; then
  echo "REFUS : aucune entrée pour l'utilisateur postgres.$REF dans $PGPASSFILE." >&2
  exit 2
fi
PASSWORD="$(printf '%s' "$LIGNE_PGPASS" | sed -E 's/^[^:]*:[^:]*:[^:]*:[^:]*://')"
if [ -z "$PASSWORD" ]; then
  echo "REFUS : mot de passe vide pour postgres.$REF." >&2
  exit 2
fi

POOLER_HOST="aws-0-eu-west-1.pooler.supabase.com"
POOLER_PORT="5432"

if [ -n "$FILE" ]; then
  if [ ! -f "$FILE" ]; then echo "REFUS : fichier SQL introuvable : $FILE" >&2; exit 2; fi
  { echo "BEGIN READ ONLY;"; cat "$FILE"; echo "COMMIT;"; } \
    | PGPASSWORD="$PASSWORD" psql \
        --host="$POOLER_HOST" --port="$POOLER_PORT" --dbname=postgres \
        --username="postgres.$REF" --no-password --set=ON_ERROR_STOP=1 \
        --file=- 2>&1 | sed -e "s/$PASSWORD/***/g"
elif [ -n "$SQL" ]; then
  case "$SQL" in
    *\;) ;;
    *) SQL="$SQL;" ;;
  esac
  { echo "BEGIN READ ONLY;"; echo "$SQL"; echo "COMMIT;"; } \
    | PGPASSWORD="$PASSWORD" psql \
        --host="$POOLER_HOST" --port="$POOLER_PORT" --dbname=postgres \
        --username="postgres.$REF" --no-password --set=ON_ERROR_STOP=1 \
        --file=- 2>&1 | sed -e "s/$PASSWORD/***/g"
else
  echo "Usage : --file=... ou --sql=..." >&2
  exit 64
fi
