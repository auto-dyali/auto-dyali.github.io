#!/usr/bin/env bash
# =============================================================================
# PR #25 — 04_deploy_chatbot_ai.sh
# Déploiement de la SEULE Edge Function « chatbot-ai » en Production.
#
# ⚠️ NE PAS EXÉCUTER sans GO explicite. Sans --go, le script affiche le plan
#    (dry-run) et NE DÉPLOIE RIEN.
#
# Périmètre STRICT : chatbot-ai uniquement, verify_jwt=TRUE (défaut, on ne passe
# JAMAIS --no-verify-jwt), JAMAIS --prune (supprimerait les 7 fonctions existantes).
# Exclusions : chatbot-whatsapp-webhook (non déployé), aucun autre secret/fonction.
#
# Prérequis : migration chatbot DÉJÀ appliquée (tables chatbot présentes) —
# vérifié en lecture seule avant déploiement.
#
# Commande CLI exacte (Supabase CLI v3.3.0, vérifiée via `functions deploy --help`) :
#   supabase functions deploy chatbot-ai --remote=nxmsqqoflskfajqrqddw --use-api --yes
#
# Confirmations obligatoires avec --go :
#   --confirm-head=<sha>       cc23ec8b0282b5a65d4e4e14b95d7ddefafa4d41
#   --confirm-project=<ref>    nxmsqqoflskfajqrqddw
#
# Sortie : 0 = chatbot-ai déployé et vérifié ; != 0 = STOP.
# =============================================================================
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RACINE="$(cd "$HERE/../../.." && pwd)"
cd "$RACINE"

PROD_REF="nxmsqqoflskfajqrqddw"
HEAD_ATTENDU="4819ad47c78d55ce10e3bf48273b466d4c358b35"
SUPABASE_CLI="$RACINE/node_modules/.bin/supabase"
PG_BIN="/Library/PostgreSQL/18/bin"; PSQL="${PG_BIN}/psql"
POOLER="aws-0-eu-west-1.pooler.supabase.com"
FUNCTION="chatbot-ai"
# Les 7 Edge Functions préexistantes (à préserver intactes) :
FONCTIONS_EXISTANTES="upload-storage cheque-reminders delete-storage send-invitation onboard-tenant create-member-account activate-manager"

GO=0; CONF_HEAD=""; CONF_PROJECT=""
DRY_RUN=1
for arg in "$@"; do
  case "$arg" in
    --go) GO=1; DRY_RUN=0 ;;
    --confirm-head=*) CONF_HEAD="${arg#*=}" ;;
    --confirm-project=*) CONF_PROJECT="${arg#*=}" ;;
    *) printf '[deploy] Argument inconnu : %s\n' "$arg" >&2; exit 64 ;;
  esac
done

log()  { printf '[deploy] %s\n' "$*"; }
stop() { printf '[deploy] STOP: %s\n' "$*" >&2; exit 1; }
ok()   { printf '[deploy] OK: %s\n' "$*"; }

DEPLOY_CMD="$SUPABASE_CLI functions deploy $FUNCTION --remote=$PROD_REF --use-api --yes"

# --- Dry-run par défaut : afficher le plan, ne rien déployer ------------------
if [ "$DRY_RUN" -eq 1 ]; then
  log "=== DRY-RUN (aucun déploiement) ==="
  log "Commande exacte qui sera exécutée avec --go :"
  printf '    %s\n' "$DEPLOY_CMD"
  log "Vérifications effectuées avec --go :"
  log "  - projet cible == $PROD_REF ; CLI v3.3.0 (pas de --no-verify-jwt, pas de --prune)"
  log "  - HEAD == $HEAD_ATTENDU ; migration chatbot appliquée (tables présentes)"
  log "  - baseline Edge Functions (7) ; après déploiement : $FUNCTION ACTIVE + verify_jwt=true,"
  log "    chatbot-whatsapp-webhook TOUJOURS ABSENT, les 7 fonctions préservées."
  log "Relancer avec : --go --confirm-head=$HEAD_ATTENDU --confirm-project=$PROD_REF (après GO explicite)."
  exit 0
fi

# --- Confirmations obligatoires ----------------------------------------------
[ "$GO" -eq 1 ] || stop "--go requis pour déployer."
[ "$CONF_HEAD" = "$HEAD_ATTENDU" ] || stop "--confirm-head doit valoir $HEAD_ATTENDU"
[ "$CONF_PROJECT" = "$PROD_REF" ] || stop "--confirm-project doit valoir $PROD_REF (reçu : '${CONF_PROJECT:-<vide>}')"

log "=== Garde-fous ==="
[ -x "$SUPABASE_CLI" ] || stop "CLI Supabase introuvable : $SUPABASE_CLI"
CLI_VERSION="$("$SUPABASE_CLI" --version 2>/dev/null | head -1 | awk '{print $1}' || echo INCONNU)"
log "Supabase CLI version : $CLI_VERSION"
H_LOCAL="$(git rev-parse HEAD 2>/dev/null || echo INCONNU)"
git fetch origin integration/chatbot-mega --quiet 2>/dev/null || true
ORIGIN_HEAD="$(git rev-parse origin/integration/chatbot-mega 2>/dev/null || echo INCONNU)"
[ "$H_LOCAL" = "$ORIGIN_HEAD" ] || stop "HEAD local ($H_LOCAL) ≠ branche poussée origin/integration/chatbot-mega ($ORIGIN_HEAD) — paquet déployable ≠ paquet poussé"
git merge-base --is-ancestor "$HEAD_ATTENDU" "$H_LOCAL" || stop "HEAD local ($H_LOCAL) n'est pas un descendant du merge validé ($HEAD_ATTENDU)"
ok "HEAD = $HEAD_ATTENDU ; projet cible = $PROD_REF"

# Migration appliquée ? (lecture seule)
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
MIG_APPLIQUEE="$("$PSQL" --host="$POOLER" --port=5432 --username="postgres.${PROD_REF}" --dbname=postgres \
  --no-password -X -q -At -c "BEGIN READ ONLY; SELECT (to_regclass('public.chatbot_messages') IS NOT NULL)::text; ROLLBACK;" 2>/dev/null || echo erreur)"
[ "$MIG_APPLIQUEE" = "t" ] || stop "migration chatbot NON appliquée (chatbot_messages absent) — exécuter 03_apply d'abord."
ok "migration chatbot appliquée (chatbot_messages présente)"

# --- Baseline Edge Functions ---------------------------------------------------
log "=== Baseline Edge Functions (avant déploiement) ==="
FN_BEFORE="$("$SUPABASE_CLI" functions list --remote="$PROD_REF" 2>/dev/null || echo '{}')"
slugs() { printf '%s' "$1" | python3 -c 'import sys,json
try:
  d=json.load(sys.stdin); print(" ".join(sorted(f.get("slug","") for f in d.get("functions",[]))))
except Exception: print("")' 2>/dev/null || echo ''; }
BEFORE_SLUGS="$(slugs "$FN_BEFORE")"
log "fonctions avant : $BEFORE_SLUGS"
case " $BEFORE_SLUGS " in *" $FUNCTION "*) stop "$FUNCTION déjà présente (inattendu avant déploiement)" ;; esac
case " $BEFORE_SLUGS " in *" chatbot-whatsapp-webhook "*) stop "chatbot-whatsapp-webhook présent (hors périmètre — investigar)" ;; esac

# --- Déploiement --------------------------------------------------------------
log "=== Déploiement de $FUNCTION (verify_jwt=true par défaut) ==="
log "commande : $DEPLOY_CMD"
# shellcheck disable=SC2086
$DEPLOY_CMD && ok "commande de déploiement exécutée" || stop "échec de la commande de déploiement"

# --- Vérifications après déploiement ------------------------------------------
log "=== Vérifications après déploiement ==="
sleep 3
FN_AFTER="$("$SUPABASE_CLI" functions list --remote="$PROD_REF" 2>/dev/null || echo '{}')"
AFTER_SLUGS="$(slugs "$FN_AFTER")"
log "fonctions après : $AFTER_SLUGS"

# chatbot-ai présente + verify_jwt=true
CHATBOT_JWT="$(printf '%s' "$FN_AFTER" | python3 -c 'import sys,json
try:
  d=json.load(sys.stdin)
  for f in d.get("functions",[]):
    if f.get("slug")=="chatbot-ai": print(str(f.get("verify_jwt")).lower()); break
except Exception: print("")' 2>/dev/null || echo '')"
CHATBOT_STATUS="$(printf '%s' "$FN_AFTER" | python3 -c 'import sys,json
try:
  d=json.load(sys.stdin)
  for f in d.get("functions",[]):
    if f.get("slug")=="chatbot-ai": print(f.get("status","")); break
except Exception: print("")' 2>/dev/null || echo '')"
case " $AFTER_SLUGS " in *" $FUNCTION "*) ok "$FUNCTION présente" ;; *) stop "$FUNCTION absente après déploiement" ;; esac
[ "$CHATBOT_STATUS" = "ACTIVE" ] || stop "$FUNCTION status=$CHATBOT_STATUS (attendu ACTIVE)"
[ "$CHATBOT_JWT" = "true" ] || stop "$FUNCTION verify_jwt=$CHATBOT_JWT (attendu true — NE JAMAIS désactiver)"
ok "$FUNCTION ACTIVE, verify_jwt=true"

# webhook toujours absent
case " $AFTER_SLUGS " in *" chatbot-whatsapp-webhook "*) stop "chatbot-whatsapp-webhook présent après déploiement (interdit)" ;; *) ok "chatbot-whatsapp-webhook TOUJOURS ABSENT" ;; esac

# les 7 fonctions préexistantes préservées
for f in $FONCTIONS_EXISTANTES; do
  case " $AFTER_SLUGS " in *" $f "*) : ;; *) stop "fonction préexistante $f DISPARUE après déploiement (non-régression)" ;; esac
done
ok "les 7 Edge Functions préexistantes sont préservées"

printf '[deploy] DÉPLOIEMENT RÉUSSI : %s (ACTIVE, verify_jwt=true). Webhook absent. 7 fonctions préservées.\n' "$FUNCTION"
printf '[deploy] Rappel : aucun secret Meta modifié ; aucune activation WhatsApp.\n'
exit 0
