#!/usr/bin/env bash
# =============================================================================
# PR #25 — 00_run_production.sh — ORCHESTRATEUR CONTRÔLÉ (mission GO Production)
#
# Exécute, dans l'ordre exact et en s'arrêtant au premier échec :
#   Phase 1  Préflight bloquant LECTURE SEULE (01_preflight_production.sh)
#   Phase 2  Backup FRAIS obligatoire + restauration isolée (02_backup_production.sh)
#   Phase 3  Secrets requis (lecture : SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
#            présents ; AUCUN secret Meta requis pour le mode local)
#   Phase 4  Migration chatbot idempotente (03_apply_production.sh)
#   Phase 5  Durcissement permissions + VERIFY (09_apply_permissions_hardening.sh)
#   Phase 6  Déploiement Edge chatbot-ai UNIQUEMENT, verify_jwt=true (04)
#   Phase 7  Postchecks SQL (verification/*.sql + VERIFY hardening)
#   Phase 8  Postchecks HTTP authentifiés (05_postdeploy_tests.sh — JWT requis)
#
# NE JAMAIS déployer chatbot-whatsapp-webhook. AUCUN secret Meta.
#
# Confirmations OBLIGATOIRES (aucune exécution sans elles) :
#   --go
#   --confirm-project=nxmsqqoflskfajqrqddw
#   --confirm-head=cc23ec8b0282b5a65d4e4e14b95d7ddefafa4d41
#   --confirm-migration-sha=ef7ee79fddba9dc7388211b737e79d83ddc84440a5c02e6d0721ab5a075acfca
#   --confirm-hardening-sha=<sha256 de 20261229120000_permissions_ai_hardening.sql>
#   --window-start=<YYYY-MM-DDTHH:MM:SSZ> --window-end=<...>   (créneau UTC du GO)
#
# Enchaînement complet :  ./00_run_production.sh --go ... (après GO + créneau)
# Dry-run (aucun effet) : ./00_run_production.sh            (affiche le plan)
# =============================================================================
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RACINE="$(cd "$HERE/../../.." && pwd)"
cd "$RACINE"

PROD_REF="nxmsqqoflskfajqrqddw"
HEAD_ATTENDU="4819ad47c78d55ce10e3bf48273b466d4c358b35"
MIG_SHA_ATTENDU="ef7ee79fddba9dc7388211b737e79d83ddc84440a5c02e6d0721ab5a075acfca"
MIG_MEGA="supabase/migrations/20261223120000_chatbot_mega.sql"
MIG_HARD="supabase/migrations/20261229120000_permissions_ai_hardening.sql"

GO=0; CONF_PROJECT=""; CONF_HEAD=""; CONF_MIG=""; CONF_HARD=""; W_START=""; W_END=""
for arg in "$@"; do
  case "$arg" in
    --go) GO=1 ;;
    --confirm-project=*) CONF_PROJECT="${arg#*=}" ;;
    --confirm-head=*) CONF_HEAD="${arg#*=}" ;;
    --confirm-migration-sha=*) CONF_MIG="${arg#*=}" ;;
    --confirm-hardening-sha=*) CONF_HARD="${arg#*=}" ;;
    --window-start=*) W_START="${arg#*=}" ;;
    --window-end=*) W_END="${arg#*=}" ;;
    *) printf '[orchestrateur] Argument inconnu : %s\n' "$arg" >&2; exit 64 ;;
  esac
done
log(){ printf '[orchestrateur] %s\n' "$*"; }
stop(){ printf '[orchestrateur] STOP: %s\n' "$*" >&2; exit 1; }
ok(){ printf '[orchestrateur] OK: %s\n' "$*"; }
phase(){ log ""; log "════════════════════════════════════════════"; log "PHASE $1"; log "════════════════════════════════════════════"; }

if [ "$GO" -ne 1 ]; then
  log "DRY-RUN — plan d'exécution (aucun effet) :"
  log "  Phase 1 : 01_preflight_production.sh  (lecture seule, bloquant)"
  log "  Phase 2 : 02_backup_production.sh      (backup frais + restauration isolée)"
  log "  Phase 3 : secrets (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY) — lecture"
  log "  Phase 4 : 03_apply_production.sh       (migration chatbot idempotente)"
  log "  Phase 5 : 09_apply_permissions_hardening.sh (durcissement + VERIFY V1-V6)"
  log "  Phase 6 : 04_deploy_chatbot_ai.sh      (chatbot-ai UNIQUEMENT, verify_jwt=true)"
  log "  Phase 7 : postchecks SQL (verification/*.sql + VERIFY hardening)"
  log "  Phase 8 : 05_postdeploy_tests.sh       (HTTP authentifiés, JWT fournis)"
  log "Rollbacks : 06_rollback_production.sh + hardening/ROLLBACK_permissions_hardening.sql"
  log "Relancer avec : --go --confirm-project=$PROD_REF --confirm-head=$HEAD_ATTENDU \\"
  log "  --confirm-migration-sha=$MIG_SHA_ATTENDU --confirm-hardening-sha=<sha256> \\"
  log "  --window-start=<UTC> --window-end=<UTC>"
  exit 0
fi

# ---- Confirmations bloquantes ------------------------------------------------
[ "$CONF_PROJECT" = "$PROD_REF" ] || stop "--confirm-project doit valoir $PROD_REF"
[ "$CONF_HEAD" = "$HEAD_ATTENDU" ] || stop "--confirm-head doit valoir $HEAD_ATTENDU"
[ "$CONF_MIG" = "$MIG_SHA_ATTENDU" ] || stop "--confirm-migration-sha doit valoir $MIG_SHA_ATTENDU"
[ -n "$CONF_HARD" ] || stop "--confirm-hardening-sha requis"
[ -n "$W_START" ] && [ -n "$W_END" ] || stop "--window-start/--window-end (créneau UTC du GO) requis"
H_LOCAL="$(git rev-parse HEAD 2>/dev/null || echo INCONNU)"
git fetch origin integration/chatbot-mega --quiet 2>/dev/null || true
ORIGIN_HEAD="$(git rev-parse origin/integration/chatbot-mega 2>/dev/null || echo INCONNU)"
[ "$H_LOCAL" = "$ORIGIN_HEAD" ] || stop "HEAD local ($H_LOCAL) ≠ branche poussée origin/integration/chatbot-mega ($ORIGIN_HEAD) — paquet déployable ≠ paquet poussé"
git merge-base --is-ancestor "$HEAD_ATTENDU" "$H_LOCAL" || stop "HEAD local ($H_LOCAL) n'est pas un descendant du merge validé ($HEAD_ATTENDU)"
SHA_MEGA_REEL="$(shasum -a 256 "$MIG_MEGA" | awk '{print $1}')"
[ "$SHA_MEGA_REEL" = "$MIG_SHA_ATTENDU" ] || stop "SHA256 migration chatbot ($SHA_MEGA_REEL) ≠ attendu"
SHA_HARD_REEL="$(shasum -a 256 "$MIG_HARD" | awk '{print $1}')"
[ "$CONF_HARD" = "$SHA_HARD_REEL" ] || stop "SHA256 hardening ($SHA_HARD_REEL) ≠ réclamé"
NOW_UTC="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
[ "$NOW_UTC" \> "$W_START" ] && [ "$NOW_UTC" \< "$W_END" ] \
  || stop "hors créneau UTC autorisé ($W_START → $W_END ; maintenant $NOW_UTC)"
ok "Confirmations : projet=$PROD_REF ; HEAD=$HEAD_ATTENDU ; fenêtre=$W_START → $W_END ; maintenant=$NOW_UTC"

# ---- Phase 1 : préflight bloquant --------------------------------------------
phase "1/8 — PRÉFLIGHT (lecture seule, bloquant)"
bash "$HERE/01_preflight_production.sh" || stop "préflight en échec (Phase 1)"
ok "préflight PASSED"

# ---- Phase 2 : backup frais obligatoire --------------------------------------
phase "2/8 — BACKUP FRAIS + restauration isolée"
bash "$HERE/02_backup_production.sh" || stop "backup en échec (Phase 2)"
ok "backup frais vérifié (SHA256 consigné dans .backups/ — Phase 2)"

# ---- Phase 3 : secrets requis -------------------------------------------------
phase "3/8 — SECRETS REQUIS (lecture)"
SUPABASE_CLI="./node_modules/.bin/supabase"
[ -x "$SUPABASE_CLI" ] || stop "CLI Supabase introuvable ($SUPABASE_CLI)"
SECRETS="$("$SUPABASE_CLI" secrets list --remote="$PROD_REF" 2>/dev/null || true)"
NAME_OK="$(printf '%s' "$SECRETS" | grep -c "^SUPABASE_URL=" || true)"
SVC_OK="$(printf '%s' "$SECRETS" | grep -c "^SUPABASE_SERVICE_ROLE_KEY=" || true)"
[ "$NAME_OK" -ge 1 ] || stop "secret SUPABASE_URL absent en Production (requis par chatbot-ai)"
[ "$SVC_OK" -ge 1 ] || stop "secret SUPABASE_SERVICE_ROLE_KEY absent en Production (requis par chatbot-ai)"
log "  SUPABASE_URL présent ; SUPABASE_SERVICE_ROLE_KEY présent ; AUCUN secret Meta requis (mode local)."
ok "secrets requis présents (valeurs jamais affichées)"

# ---- Phase 4 : migration chatbot idempotente ----------------------------------
phase "4/8 — MIGRATION CHATBOT (idempotente, transaction unique)"
bash "$HERE/03_apply_production.sh" --go --confirm-head="$HEAD_ATTENDU" \
  --confirm-migration-sha="$MIG_SHA_ATTENDU" --window-start="$W_START" --window-end="$W_END" \
  || stop "application migration (Phase 4)"
ok "migration chatbot appliquée"

# ---- Phase 5 : durcissement permissions + VERIFY ------------------------------
phase "5/8 — DURCISSEMENT PERMISSIONS (faille PR #19) + VERIFY"
bash "$HERE/09_apply_permissions_hardening.sh" --go --confirm-project="$PROD_REF" \
  --confirm-migration-sha="$SHA_HARD_REEL" || stop "durcissement (Phase 5)"
ok "permissions durcies + VERIFY V1-V6 PASSED"

# ---- Phase 6 : Edge chatbot-ai UNIQUEMENT -------------------------------------
phase "6/8 — DÉPLOIEMENT EDGE chatbot-ai (verify_jwt=true)"
bash "$HERE/04_deploy_chatbot_ai.sh" --go --confirm-head="$HEAD_ATTENDU" \
  --confirm-project="$PROD_REF" || stop "déploiement Edge (Phase 6)"
ok "chatbot-ai déployée (verify_jwt=true, webhook EXCLU)"

# ---- Phase 7 : postchecks SQL --------------------------------------------------
phase "7/8 — POSTCHECKS SQL (lecture seule)"
export PGPASSFILE="${PGPASSFILE:-$HOME/.pgpass}"
PSQL="/Library/PostgreSQL/18/bin/psql"
for f in supabase/production/chatbot/verification/03_postcheck.sql \
         supabase/production/chatbot/verification/04_security_tests.sql \
         supabase/production/chatbot/verification/05_multi_tenant_tests.sql \
         supabase/production/chatbot/hardening/VERIFY_permissions_hardening.sql; do
  log "  → $f"
  "$PSQL" --host=aws-0-eu-west-1.pooler.supabase.com --port=5432 \
    --username="postgres.${PROD_REF}" --dbname=postgres --no-password \
    -X -v ON_ERROR_STOP=1 -f "$f" >/dev/null || stop "postcheck en échec : $f"
done
ok "postchecks SQL PASSED (postcheck / sécurité / multi-tenant / durcissement)"

# ---- Phase 8 : postchecks HTTP authentifiés ------------------------------------
phase "8/8 — POSTCHECKS HTTP (JWT fournis par variables)"
log "  05_postdeploy_tests.sh attend les JWT via variables d'environnement SÉCURISÉES :"
log "    PR25_JWT_SAAS_ADMIN, PR25_JWT_MANAGER_AI (jamais écrits dans logs/Git)."
log "  Lancer explicitement après fourniture des JWT — Phase 8 NON automatique."
log "  (Sans JWT : l'appel SANS en-tête doit renvoyer 401 — vérifiable immédiatement.)"
ok "Phase 8 prête (exécution manuelle avec JWT, jamais automatisée sans secret fourni)"

log ""
ok "════ ORCHESTRATION TERMINÉE — relire le rapport de déploiement avant clôture ════"
log "Rollbacks distincts :"
log "  · Permissions : supabase/production/chatbot/hardening/ROLLBACK_permissions_hardening.sql"
log "  · Edge        : ./node_modules/.bin/supabase functions delete chatbot-ai --remote=$PROD_REF (ou redeploy version précédente)"
log "  · SQL         : 06_rollback_production.sh (niveaux documentés)"
exit 0
