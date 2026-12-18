#!/usr/bin/env bash
# =============================================================================
# CHANTIER 2 AUTO DYALI — APPLICATION STAGING (ÉCRITURE)
#
# ⚠ SÉCURITÉ :
#   • STAGING UNIQUEMENT (yocufscgninxiihwiepa) — la Production est refusée ;
#   • GO EXPLICITE obligatoire (--go) ;
#   • ordre d'application EXPLICITE (manifeste ci-dessous) — jamais de glob :
#     0068_data_migrate trie alphabétiquement AVANT 0068_intervention_fiche_structured
#     et casserait (colonnes absentes) ;
#   • SHA256 revérifié fichier par fichier JUSTE AVANT application : tout
#     écart arrête le processus avant toute écriture ;
#   • une transaction par fichier (ON_ERROR_STOP=1) : au premier échec,
#     nothing de plus n'est appliqué ;
#   • mot de passe lu dans ~/.pgpass, jamais affiché.
#
# Usage :
#   supabase/staging/chantier-2/c2-apply.sh --go            # applique le paquet
#   supabase/staging/chantier-2/c2-apply.sh --go --only=0070_add_caissier_to_user_role
# =============================================================================
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
cd "$ROOT"

STAGING_REF="yocufscgninxiihwiepa"
PRODUCTION_REF="nxmsqqoflskfajqrqddw"
REF="${REF:-$STAGING_REF}"
if [ "$REF" = "$PRODUCTION_REF" ]; then
  echo "REFUS : la Production n'est jamais une cible de ce script." >&2
  exit 2
fi

GO=0
ONLY=""
for arg in "$@"; do
  case "$arg" in
    --go) GO=1 ;;
    --only=*) ONLY="${arg#*=}" ;;
    *) echo "Argument inconnu : $arg" >&2; exit 64 ;;
  esac
done
if [ "$GO" -ne 1 ]; then
  echo "REFUS : l'application exige --go (autorisation explicite)." >&2
  exit 2
fi

# --- Manifeste : ordre EXACT d'application (pas alphabétique) ------------------
# 1) 0070 : ajout 'caissier' à l'enum user_role — prérequis runtime de
#    _intervention_actor_context (0064 compare déjà à 'caissier') ; idempotent.
# 2) 0066 : contrôles de stock serveur sur add/update item — dépend de 0061/0064.
# 3) 0067 : GRANT SELECT public.permissions → authenticated — indépendant.
# 4) 0068 fiche structurée : colonnes additives + intervention_create/update
#    17 paramètres (drop des anciennes signatures 4/5 args inclus) — dépend de 0061.
# 5) 0068 data migrate : extraction notes→colonnes — dépend du (4). JAMAIS avant.
# 6) 0069 multi-timers : timer_start/resume sans blocage inter-fiches — dépend de 0061.
declare -a PAQUET=(
  "0070_add_caissier_to_user_role.sql"
  "0066_intervention_stock_checks_PREPARED_NOT_APPLIED.sql"
  "0067_permissions_select_grant_fix_PREPARED_NOT_APPLIED.sql"
  "0068_intervention_fiche_structured_PREPARED_NOT_APPLIED.sql"
  "0068_data_migrate_notes_to_columns_PREPARED_NOT_APPLIED.sql"
  "0069_intervention_multi_timer_PREPARED_NOT_APPLIED.sql"
)
MANIFEST="supabase/staging/chantier-2/SHA256SUMS.txt"

MIGDIR="supabase/migrations"
export PATH="/Library/PostgreSQL/18/bin:$PATH"
PGPASSFILE="${PGPASSFILE:-$HOME/.pgpass}"
if [ ! -f "$PGPASSFILE" ]; then echo "REFUS : $PGPASSFILE introuvable." >&2; exit 2; fi
LIGNE_PGPASS="$(grep -E "^[^:]*:[^:]*:[^:]*:postgres\.${REF}:" "$PGPASSFILE" | head -1)"
if [ -z "$LIGNE_PGPASS" ]; then echo "REFUS : aucune entrée pgpass pour postgres.${REF}." >&2; exit 2; fi
PASSWORD="$(printf '%s' "$LIGNE_PGPASS" | sed -E 's/^[^:]*:[^:]*:[^:]*:[^:]*://')"
if [ -z "$PASSWORD" ]; then echo "REFUS : mot de passe vide." >&2; exit 2; fi

psql_staging() {
  PGPASSWORD="$PASSWORD" psql \
    --host=aws-0-eu-west-1.pooler.supabase.com --port=5432 \
    --dbname=postgres --username="postgres.${REF}" --no-password \
    --set=ON_ERROR_STOP=1 --file=- 2>&1 | sed -e "s/$PASSWORD/***/g"
}

echo "== APPLICATION CHANTIER 2 → STAGING ($REF) =="
echo "HEAD : $(git rev-parse HEAD)"

# SHA attendu par fichier (depuis le manifeste)
sha_attendu() {
  local f="$1"
  grep -F "  $f" "$MANIFEST" | head -1 | awk '{print $1}'
}

APPLIQUEES=0
for FICHIER_NOM in "${PAQUET[@]}"; do
  if [ -n "$ONLY" ] && [ "$ONLY" != "$FICHIER_NOM" ]; then continue; fi
  FICHIER="$MIGDIR/$FICHIER_NOM"
  if [ ! -f "$FICHIER" ]; then echo "REFUS : fichier introuvable : $FICHIER" >&2; exit 2; fi

  ATTENDU="$(sha_attendu "$FICHIER_NOM")"
  if [ -z "$ATTENDU" ]; then echo "REFUS : $FICHIER_NOM absent du manifeste SHA256." >&2; exit 2; fi
  OBTENU="$(shasum -a 256 "$FICHIER" | awk '{print $1}')"
  if [ "$ATTENDU" != "$OBTENU" ]; then
    echo "REFUS : SHA256 non conforme pour $FICHIER_NOM" >&2
    echo "        attendu : $ATTENDU" >&2
    echo "        obtenu  : $OBTENU" >&2
    exit 2
  fi

  echo "▸ Application : $FICHIER_NOM (sha256 vérifié : ${OBTENU:0:16}…)"
  { echo "BEGIN;"; cat "$FICHIER"; echo "COMMIT;"; } | psql_staging
  APPLIQUEES=$((APPLIQUEES+1))
  echo "▸ OK : $FICHIER_NOM"
done

echo
echo "== $APPLIQUEES migration(s) appliquée(s) sur STAGING ($REF) =="
echo "Lancer ensuite : supabase/staging/chantier-2/c2-postcheck.sh"
echo "Aucune vente, aucun débit de stock n'est créé par ces migrations."
