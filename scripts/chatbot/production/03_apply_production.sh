#!/usr/bin/env bash
# =============================================================================
# PR #25 — 03_apply_production.sh
# Application de la SEULE migration chatbot en Production. STRICTEMENT protégé.
#
# ⚠️ NE PAS EXÉCUTER sans GO EXPLICITE du propriétaire. Ce script refuse toute
#    exécution en l'absence des confirmations obligatoires ci-dessous.
#
# Confirmations OBLIGATOIRES (paramètres) :
#   --go                              autorisation explicite d'intervention
#   --confirm-head=<sha>              doit valoir 4819ad47c78d55ce10e3bf48273b466d4c358b35 (merge PR #25)
#   --confirm-migration-sha=<sha>     doit valoir ef7ee79fddba9dc7388211b737e79d83ddc84440a5c02e6d0721ab5a075acfca
#   --window-start=<YYYY-MM-DDTHH:MM:SSZ>  début du créneau UTC autorisé
#   --window-end=<YYYY-MM-DDTHH:MM:SSZ>    fin du créneau UTC autorisé
#   --backup-dir=<chemin>             répertoire d'un backup vérifié (production.dump non vide)
#
# Garde-fous AVANT toute écriture :
#   1. HEAD local + origin == HEAD attendu ; SHA256 migration == attendu ; SHA256SUMS OK.
#   2. now() UTC dans [window-start, window-end].
#   3. Backup : production.dump présent et non vide.
#   4. Préflight SQL Production (LECTURE SEULE) == READY (0 objet chatbot, 0 concurrence).
#   5. Application UNIQUEMENT de la migration chatbot, ON_ERROR_STOP=1, transaction unique.
#   6. Logs SANS secret (mot de passe jamais affiché). ARRÊT immédiat en cas d'erreur.
#      AUCUNE correction automatique improvisée.
#
# Sortie : 0 = migration appliquée (COMMIT) ; != 0 = STOP (rien appliqué ou transaction annulée).
# =============================================================================
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RACINE="$(cd "$HERE/../../.." && pwd)"
cd "$RACINE"

PROD_REF="nxmsqqoflskfajqrqddw"
BRANCHE="integration/chatbot-mega"
HEAD_ATTENDU="4819ad47c78d55ce10e3bf48273b466d4c358b35"
MIGRATION_SHA_ATTENDU="ef7ee79fddba9dc7388211b737e79d83ddc84440a5c02e6d0721ab5a075acfca"
MIGRATION="supabase/production/chatbot/migration/20261223120000_chatbot_mega.sql"
SHA256SUMS="supabase/production/chatbot/SHA256SUMS.txt"
PREFLIGHT_SQL="scripts/chatbot/production/01_preflight_production.sql"
PG_BIN="/Library/PostgreSQL/18/bin"; PSQL="${PG_BIN}/psql"
POOLER="aws-0-eu-west-1.pooler.supabase.com"

GO=0; CONF_HEAD=""; CONF_MIG=""; WIN_START=""; WIN_END=""; BACKUP_DIR=""
for arg in "$@"; do
  case "$arg" in
    --go) GO=1 ;;
    --confirm-head=*) CONF_HEAD="${arg#*=}" ;;
    --confirm-migration-sha=*) CONF_MIG="${arg#*=}" ;;
    --window-start=*) WIN_START="${arg#*=}" ;;
    --window-end=*) WIN_END="${arg#*=}" ;;
    --backup-dir=*) BACKUP_DIR="${arg#*=}" ;;
    *) printf '[apply] Argument inconnu : %s\n' "$arg" >&2; exit 64 ;;
  esac
done

log()  { printf '[apply] %s\n' "$*"; }
stop() { printf '[apply] STOP: %s\n' "$*" >&2; exit 1; }
ok()   { printf '[apply] OK: %s\n' "$*"; }

# --- Garde-fou 0 : GO explicite + confirmations obligatoires -----------------
[ "$GO" -eq 1 ] || stop "GO explicite requis (--go). Aucune intervention sans autorisation du propriétaire."
[ "$CONF_HEAD" = "$HEAD_ATTENDU" ] || stop "--confirm-head doit valoir $HEAD_ATTENDU (reçu : '${CONF_HEAD:-<vide>}')"
[ "$CONF_MIG" = "$MIGRATION_SHA_ATTENDU" ] || stop "--confirm-migration-sha doit valoir $MIGRATION_SHA_ATTENDU (reçu : '${CONF_MIG:-<vide>}')"
[ -n "$WIN_START" ] && [ -n "$WIN_END" ] || stop "--window-start et --window-end (UTC) obligatoires (créneau autorisé)."
[ -n "$BACKUP_DIR" ] || stop "--backup-dir obligatoire (backup vérifié avant intervention)."

# --- Garde-fou 1 : HEAD + SHA256 ---------------------------------------------
log "=== Garde-fou 1 : HEAD + SHA256 ==="
git fetch origin --prune >/dev/null 2>&1 || true
H_LOCAL="$(git rev-parse HEAD 2>/dev/null || echo INCONNU)"
H_REMOTE="$(git rev-parse "origin/$BRANCHE" 2>/dev/null || echo INCONNU)"
[ "$H_LOCAL" = "$H_REMOTE" ] || stop "HEAD local ($H_LOCAL) ≠ branche poussée origin/$BRANCHE ($H_REMOTE)"
git merge-base --is-ancestor "$HEAD_ATTENDU" "$H_LOCAL" || stop "HEAD local ($H_LOCAL) n'est pas un descendant du merge validé ($HEAD_ATTENDU)"
[ "$H_REMOTE" = "$HEAD_ATTENDU" ] || stop "origin/$BRANCHE $H_REMOTE != $HEAD_ATTENDU"
MIG_SHA="$(sha256sum "$MIGRATION" | awk '{print $1}')"
[ "$MIG_SHA" = "$MIGRATION_SHA_ATTENDU" ] || stop "SHA256 migration $MIG_SHA != $MIGRATION_SHA_ATTENDU"
NB_KO="$(sha256sum -c "$SHA256SUMS" 2>/dev/null | grep -cE ': (FAILED|WARNING)' || true)"
[ "$NB_KO" -eq 0 ] || stop "SHA256SUMS : $NB_KO échec(s)"
ok "HEAD=$HEAD_ATTENDU, migration SHA256=$MIGRATION_SHA_ATTENDU, SHA256SUMS OK"

# --- Garde-fou 2 : créneau UTC ------------------------------------------------
log "=== Garde-fou 2 : créneau UTC autorisé ==="
NOW_E="$(python3 -c 'import time;print(int(time.time()))')"
S_E="$(python3 -c "import datetime,sys;print(int(datetime.datetime.strptime('$WIN_START','%Y-%m-%dT%H:%M:%SZ').replace(tzinfo=datetime.timezone.utc).timestamp()))")"
E_E="$(python3 -c "import datetime,sys;print(int(datetime.datetime.strptime('$WIN_END','%Y-%m-%dT%H:%M:%SZ').replace(tzinfo=datetime.timezone.utc).timestamp()))")"
NOW_H="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
[ "$NOW_E" -ge "$S_E" ] && [ "$NOW_E" -le "$E_E" ] || stop "now=$NOW_H hors créneau autorisé [$WIN_START .. $WIN_END]"
ok "now=$NOW_H dans le créneau [$WIN_START .. $WIN_END]"

# --- Garde-fou 3 : backup vérifié ---------------------------------------------
log "=== Garde-fou 3 : backup ==="
DUMP="$BACKUP_DIR/production.dump"
[ -f "$DUMP" ] || stop "backup introuvable : $DUMP"
DSIZE="$(wc -c < "$DUMP" | tr -d ' ')"
[ "$DSIZE" -gt 100000 ] || stop "dump vide/anormal ($DSIZE octets) : $DUMP"
ok "backup présent : $DUMP ($DSIZE octets)"

# --- Garde-fou 4 : préflight SQL Production (LECTURE SEULE) ===================
log "=== Garde-fou 4 : préflight SQL Production (lecture seule) ==="
prod_password() {
  local pgpass="${PGPASSFILE:-$HOME/.pgpass}" ligne
  [ -f "$pgpass" ] || return 1
  ligne="$(grep -E "^[^:]*:[^:]*:[^:]*:postgres\.${PROD_REF}:" "$pgpass" | head -1)" || true
  [ -n "$ligne" ] || return 1
  printf '%s' "$ligne" | sed -E 's/^[^:]*:[^:]*:[^:]*:[^:]*://'
}
PROD_PW="$(prod_password)" || stop "aucune entrée ~/.pgpass pour postgres.${PROD_REF}"
export PGPASSWORD="$PROD_PW" PGSSLMODE=require
trap 'unset PGPASSWORD' EXIT

PREF_OUT="$("$PSQL" --host="$POOLER" --port=5432 --username="postgres.${PROD_REF}" \
  --dbname=postgres --no-password -X -v ON_ERROR_STOP=1 -f "$PREFLIGHT_SQL" 2>&1)" || {
    printf '%s\n' "$PREF_OUT" >&2; stop "préflight SQL en échec — RIEN n'est appliqué."
  }
printf '%s\n' "$PREF_OUT" | grep -q 'VERDICT: READY' || { printf '%s\n' "$PREF_OUT" >&2; stop "préflight : VERDICT READY absent — RIEN n'est appliqué."; }
ok "préflight READY (0 objet chatbot, 0 opération concurrente)"

# --- Application de la migration (TRANSACTION UNIQUE) -------------------------
log "=== Application de la migration chatbot (ON_ERROR_STOP=1) ==="
APPLY_START_EPOCH="$NOW_E"
LOG_FILE="$RACINE/supabase/production/chatbot/evidence/prod-apply-$(date -u +%Y%m%dT%H%M%SZ).log"
mkdir -p "$(dirname "$LOG_FILE")"
{
  printf '# PR #25 — application migration Production\n'
  printf 'apply_start_utc=%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  printf 'apply_start_epoch=%s\n' "$APPLY_START_EPOCH"
  printf 'head=%s\n' "$H_LOCAL"
  printf 'migration_sha256=%s\n' "$MIG_SHA"
  printf 'window=%s..%s\n' "$WIN_START" "$WIN_END"
  printf 'backup_dir=%s\n' "$BACKUP_DIR"
} > "$LOG_FILE"

# stderr pgpass/jamais dans le log : le mot de passe n'est jamais dans la commande.
if "$PSQL" --host="$POOLER" --port=5432 --username="postgres.${PROD_REF}" \
     --dbname=postgres --no-password -X -v ON_ERROR_STOP=1 \
     --file="$MIGRATION" >>"$LOG_FILE" 2>&1; then
  printf 'apply_end_utc=%s\napply_result=COMMIT\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >> "$LOG_FILE"
  ok "migration appliquée (COMMIT). Log : $LOG_FILE"
  printf '[apply] Rappel postchecks : 03_postcheck_production.sql, 04_security_production.sql, 05_multitenant_production.sql.\n'
  printf '[apply] Rappel : rollback fonctionnel/structurel selon PLAN-ROLLBACK.md (autorisation séparée pour le structurel).\n'
  exit 0
else
  printf 'apply_end_utc=%s\napply_result=ERREUR (transaction annulée)\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >> "$LOG_FILE"
  printf '[apply] ERREUR SQL — la transaction unique est ANNULÉE (aucun objet partiel).\n' >&2
  printf '[apply] AUCUNE correction automatique. Log : %s\n' "$LOG_FILE" >&2
  printf '[apply] ARRÊT IMMÉDIAT. Relire erreur, ne pas enchaîner le déploiement Edge.\n' >&2
  exit 1
fi
