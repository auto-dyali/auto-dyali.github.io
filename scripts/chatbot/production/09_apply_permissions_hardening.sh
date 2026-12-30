#!/usr/bin/env bash
# =============================================================================
# PR #25 — 09_apply_permissions_hardening.sh
# Application du durcissement des permissions (faille PR #19) en Production.
#
# ⚠️ NE PAS EXÉCUTER sans GO EXPLICITE du propriétaire.
#
# Étapes (avec --go + confirmations) :
#   1. Vérifier HEAD, SHA256 de la migration de durcissement ;
#   2. SAUVEGARDE de l'état EXACT : définitions pg_policies + triggers de
#      public.permissions → fichier hors Git (restauration exacte au rollback) ;
#   3. Appliquer supabase/migrations/20261229120000_permissions_ai_hardening.sql
#      (idempotente, transaction unique, ON_ERROR_STOP=1) ;
#   4. Exécuter VERIFY_permissions_hardening.sql (V1-V6, zéro résidu).
#
# Rollback : supabase/production/chatbot/hardening/ROLLBACK_permissions_hardening.sql
# Confirmations OBLIGATOIRES :
#   --go ; --confirm-project=nxmsqqoflskfajqrqddw ;
#   --confirm-migration-sha=<sha256>  (fichier migrations/20261229120000_...)
# Sortie : 0 = durcissement appliqué + vérifié ; != 0 = STOP.
# =============================================================================
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RACINE="$(cd "$HERE/../../.." && pwd)"
cd "$RACINE"

PROD_REF="nxmsqqoflskfajqrqddw"
PG_BIN="/Library/PostgreSQL/18/bin"; PSQL="${PG_BIN}/psql"
POOLER="aws-0-eu-west-1.pooler.supabase.com"
MIGRATION="supabase/migrations/20261229120000_permissions_ai_hardening.sql"
VERIFY_SQL="supabase/production/chatbot/hardening/VERIFY_permissions_hardening.sql"
STATE_DIR="/Users/hind/Documents/Default Project/auto-plus/.backups/permissions-hardening"

GO=0; CONF_PROJECT=""; CONF_SHA=""
for arg in "$@"; do
  case "$arg" in
    --go) GO=1 ;;
    --confirm-project=*) CONF_PROJECT="${arg#*=}" ;;
    --confirm-migration-sha=*) CONF_SHA="${arg#*=}" ;;
    *) printf '[hardening] Argument inconnu : %s\n' "$arg" >&2; exit 64 ;;
  esac
done
log(){ printf '[hardening] %s\n' "$*"; }
stop(){ printf '[hardening] STOP: %s\n' "$*" >&2; exit 1; }
ok(){ printf '[hardening] OK: %s\n' "$*"; }

[ "$GO" -eq 1 ] || { log "DRY-RUN — plan (rien ne sera appliqué) :"; log "  psql -f $MIGRATION (transaction unique, idempotente)"; log "  psql -f $VERIFY_SQL (V1-V6)"; log "Relancer avec : --go --confirm-project=$PROD_REF --confirm-migration-sha=<sha256>"; exit 0; }
[ "$CONF_PROJECT" = "$PROD_REF" ] || stop "--confirm-project doit valoir $PROD_REF"
[ -f "$MIGRATION" ] || stop "fichier migration introuvable"
SHA_REEL="$(shasum -a 256 "$MIGRATION" | awk '{print $1}')"
[ "$CONF_SHA" = "$SHA_REEL" ] || stop "SHA256 migration réclamé ($CONF_SHA) ≠ réel ($SHA_REEL)"
HEAD="$(git rev-parse HEAD 2>/dev/null || echo INCONNU)"
log "HEAD = $HEAD ; migration = $MIGRATION ; SHA256 = $SHA_REEL"

prod_password(){ local pgpass="${PGPASSFILE:-$HOME/.pgpass}" ligne; [ -f "$pgpass" ] || return 1; ligne="$(grep -E "^[^:]*:[^:]*:[^:]*:postgres\.${PROD_REF}:" "$pgpass" | head -1)" || true; [ -n "$ligne" ] || return 1; printf '%s' "$ligne" | sed -E 's/^[^:]*:[^:]*:[^:]*:[^:]*://'; }
PROD_PW="$(prod_password)" || stop "aucune entrée ~/.pgpass pour postgres.${PROD_REF}"
export PGPASSWORD="$PROD_PW" PGSSLMODE=require
trap 'unset PGPASSWORD' EXIT
prod(){ "$PSQL" --host="$POOLER" --port=5432 --username="postgres.${PROD_REF}" --dbname=postgres --no-password -X -v ON_ERROR_STOP=1 "$@"; }

# 1) État EXACT AVANT (policies + triggers) → fichier hors Git (restauration exacte)
TS="$(date -u +%Y%m%dT%H%M%SZ)"
STDIR="$STATE_DIR/$TS"; mkdir -p "$STDIR"
prod -At -F '|' -c "BEGIN READ ONLY;
SELECT '-- policy '||policyname||E'\n'||format('drop policy if exists %I on public.permissions;', policyname)||E'\n'||format('create policy %I on public.permissions for %s %s using %s with check %s;', policyname, cmd, 'to '||array_to_string(roles,','), qual, coalesce(with_check,'null'))
FROM pg_policies WHERE schemaname='public' AND tablename='permissions';
SELECT '-- trigger '||tgname||E'\n'||pg_get_triggerdef(oid)||';' FROM pg_trigger WHERE tgrelid='public.permissions'::regclass AND NOT tgisinternal;
ROLLBACK;" > "$STDIR/permissions_etat_avant.sql" 2>&1
grep -q "policy permissions_tenant_write" "$STDIR/permissions_etat_avant.sql" || stop "sauvegarde d'état incomplète (policy non capturée)"
ok "état exact sauvegardé : $STDIR/permissions_etat_avant.sql"

# 2) Application (idempotente)
log "=== Application de la migration de durcissement ==="
prod -f "$MIGRATION" >/dev/null 2>&1 || stop "application échouée (voir logs psql)"
ok "migration appliquée (idempotente, transaction unique)"

# 3) Vérification V1-V6 (zéro résidu)
log "=== VERIFY (V1-V6) ==="
prod -f "$VERIFY_SQL" 2>&1 | grep -E "V[0-9]+ (OK|ECHEC|SKIPPED)" | tee "$STDIR/verify.log"
grep -q "V6 OK" "$STDIR/verify.log" || stop "VERIFY incomplet (voir $STDIR/verify.log)"
ok "durcissement appliqué ET vérifié — journal : $STDIR/verify.log"
log "Rollback (si décision) : psql -f supabase/production/chatbot/hardening/ROLLBACK_permissions_hardening.sql"
exit 0
