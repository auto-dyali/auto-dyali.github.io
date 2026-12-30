#!/usr/bin/env bash
# =============================================================================
# PR #25 — 08_activate_ai_permissions.sh  (ÉTAPE 5 — activation CONTRÔLÉE + ROLLBACK EXACT)
#
# Accorde le droit IA (permissions role='manager', module='ai', can_view=true)
# À UN ÉTABLISSEMENT EXPLICITE et autorisé (décision du propriétaire).
#
# ROLLBACK EXACT (correction mission « finalisation ») — le simple DELETE ne suffit
# pas : il fallait sauvegarder l'état INITIAL et le restaurer précisément.
#   * AVANT activation : lit la ligne existante (id, can_view, can_create,
#     can_edit, can_delete) et l'enregistre dans un FICHIER D'ÉTAT hors Git ;
#     distingue « créée par l'opération » vs « déjà existante ».
#   * ROLLBACK :
#       - si la ligne a été CRÉÉE par l'opération  → DELETE de CETTE ligne (par id) ;
#       - si la ligne ÉTAIT existante              → UPDATE restaurant EXACTEMENT les
#         valeurs initiales (can_view/can_create/can_edit/can_delete) par id ;
#       - REFUS si modification concurrente incompatible (la ligne courante ne
#         correspond plus à l'état post-activation attendu, ou id différent).
#   Schéma réel lu (jamais supposé) : permissions(id uuid def uuid_generate_v4(),
#   establishment_id, role enum, module text, can_view/can_create/can_edit/can_delete
#   boolean def false) ; UNIQUE(establishment_id, role, module) ; FK establishments
#   ON DELETE CASCADE ; PK(id) ; AUCUN trigger ; AUCUNE colonne timestamp.
#
# Confirmations OBLIGATOIRES :
#   --go                    autorisation explicite (écriture Production)
#   --confirm-project=<ref> nxmsqqoflskfajqrqddw
#   --etab-id=<uuid>        établissement autorisé (un seul)
#   [--revert]              rollback exact (au lieu de l'activation)
#   [--state-file=<chemin>] fichier d'état (défaut : .backups/ai-perms/<etab>.state)
#
# Sortie : 0 = succès ; != 0 = STOP. Logs SANS secret.
# =============================================================================
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RACINE="$(cd "$HERE/../../.." && pwd)"
cd "$RACINE"

PROD_REF="nxmsqqoflskfajqrqddw"
PG_BIN="/Library/PostgreSQL/18/bin"; PSQL="${PG_BIN}/psql"
POOLER="aws-0-eu-west-1.pooler.supabase.com"
BACKUP_ROOT="/Users/hind/Documents/Default Project/auto-plus/.backups"

# Surcharges ENV pour TESTS sur base isolée uniquement (défauts = Production sûrs).
# En Production normal : ne pas définir ces variables.
AI_REF="${AI_PERMS_REF:-$PROD_REF}"
AI_HOST="${AI_PERMS_HOST:-$POOLER}"
AI_PORT="${AI_PERMS_PORT:-5432}"
AI_USER="${AI_PERMS_USER:-postgres.${AI_REF}}"
AI_PGSSLMODE="${AI_PERMS_PGSSLMODE:-require}"

GO=0; CONF_PROJECT=""; ETAB=""; REVERT=0; STATE_FILE=""
for arg in "$@"; do
  case "$arg" in
    --go) GO=1 ;;
    --confirm-project=*) CONF_PROJECT="${arg#*=}" ;;
    --etab-id=*) ETAB="${arg#*=}" ;;
    --revert) REVERT=1 ;;
    --state-file=*) STATE_FILE="${arg#*=}" ;;
    *) printf '[ai-perms] Argument inconnu : %s\n' "$arg" >&2; exit 64 ;;
  esac
done

log()  { printf '[ai-perms] %s\n' "$*"; }
stop() { printf '[ai-perms] STOP: %s\n' "$*" >&2; exit 1; }
ok()   { printf '[ai-perms] OK: %s\n' "$*"; }

[ "$GO" -eq 1 ] || stop "--go requis (écriture Production sur GO explicite uniquement)."
[ "$CONF_PROJECT" = "$AI_REF" ] || stop "--confirm-project doit valoir $AI_REF"
[ -n "$ETAB" ] || stop "--etab-id=<uuid> obligatoire."
printf '%s' "$ETAB" | grep -Eq '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' || stop "--etab-id doit être un UUID valide."

prod_password() {
  local pgpass="${PGPASSFILE:-$HOME/.pgpass}" ligne
  [ -f "$pgpass" ] || return 1
  ligne="$(grep -E "^[^:]*:[^:]*:[^:]*:postgres\.${PROD_REF}:" "$pgpass" | head -1)" || true
  [ -n "$ligne" ] || return 1
  printf '%s' "$ligne" | sed -E 's/^[^:]*:[^:]*:[^:]*:[^:]*://'
}
# Mot de passe : Production via ~/.pgpass ; TEST isolé via AI_PERMS_PASSWORD ou trust (aucun).
if [ -n "${AI_PERMS_PASSWORD:-}" ]; then
  export PGPASSWORD="$AI_PERMS_PASSWORD"
elif [ -n "${AI_PERMS_HOST:-}" ]; then
  unset PGPASSWORD  # base isolée en trust : aucun mot de passe
else
  PROD_PW="$(prod_password)" || stop "aucune entrée ~/.pgpass pour postgres.${PROD_REF}"
  export PGPASSWORD="$PROD_PW"
fi
export PGSSLMODE="$AI_PGSSLMODE"
trap 'unset PGPASSWORD' EXIT 2>/dev/null || true

stg() { "$PSQL" --host="$AI_HOST" --port="$AI_PORT" --username="$AI_USER" --dbname=postgres \
  --no-password -X -q -At -F '|' -v ON_ERROR_STOP=1 "$@"; }
# Lecture d'une colonne via SELECT (retourne la valeur ou chaîne vide si 0 ligne).
q() { stg -c "$1" 2>/dev/null || true; }

[ "$STATE_FILE" != "" ] || STATE_FILE="$BACKUP_ROOT/ai-perms/${ETAB}.state"
mkdir -p "$(dirname "$STATE_FILE")" 2>/dev/null || true
chmod 700 "$(dirname "$STATE_FILE")" 2>/dev/null || true

# =============================================================================
# ROLLBACK EXACT
# =============================================================================
if [ "$REVERT" -eq 1 ]; then
  log "=== ROLLBACK EXACT du droit IA (établissement ${ETAB}) ==="
  [ -f "$STATE_FILE" ] || stop "fichier d'état introuvable ($STATE_FILE) — impossible de savoir si la ligne était créée ou existante ; rollback refusé par sécurité."
  # Lecture du fichier d'état (clé=valeur).
  smode="$(grep -E '^mode=' "$STATE_FILE" | cut -d= -f2)"
  sid="$(grep -E '^id=' "$STATE_FILE" | cut -d= -f2)"
  sview="$(grep -E '^can_view=' "$STATE_FILE" | cut -d= -f2)"
  screate="$(grep -E '^can_create=' "$STATE_FILE" | cut -d= -f2)"
  sedit="$(grep -E '^can_edit=' "$STATE_FILE" | cut -d= -f2)"
  sdelete="$(grep -E '^can_delete=' "$STATE_FILE" | cut -d= -f2)"
  [ -n "$smode" ] && [ -n "$sid" ] || stop "fichier d'état invalide (mode/id manquants)."

  # État courant de la ligne (établissement+manager+ai).
  cur_id="$(q "BEGIN READ ONLY; SELECT coalesce(id::text,'') FROM public.permissions WHERE establishment_id='${ETAB}' AND role='manager' AND module='ai'; ROLLBACK;")"
  cur_view="$(q "BEGIN READ ONLY; SELECT coalesce(can_view::text,'') FROM public.permissions WHERE establishment_id='${ETAB}' AND role='manager' AND module='ai'; ROLLBACK;")"
  cur_create="$(q "BEGIN READ ONLY; SELECT coalesce(can_create::text,'') FROM public.permissions WHERE establishment_id='${ETAB}' AND role='manager' AND module='ai'; ROLLBACK;")"
  cur_edit="$(q "BEGIN READ ONLY; SELECT coalesce(can_edit::text,'') FROM public.permissions WHERE establishment_id='${ETAB}' AND role='manager' AND module='ai'; ROLLBACK;")"
  cur_delete="$(q "BEGIN READ ONLY; SELECT coalesce(can_delete::text,'') FROM public.permissions WHERE establishment_id='${ETAB}' AND role='manager' AND module='ai'; ROLLBACK;")"

  # Contrôle de NON-CONCURRENCE : la ligne courante doit correspondre à l'état
  # POST-activation attendu (can_view=t, can_create=f, can_edit=f, can_delete=f, même id).
  if [ "$smode" = "created" ]; then
    if [ -z "$cur_id" ]; then
      ok "ligne déjà absente (créée puis supprimée) — rien à faire (rollback idempotent)."
      exit 0
    fi
    [ "$cur_id" = "$sid" ] || stop "CONCURRENCE REFUSÉE : id courant ($cur_id) ≠ id créé par l'opération ($sid) — la ligne a été modifiée/remplacée par un autre."
    [ "$cur_view" = "true" ] && [ "$cur_create" = "false" ] && [ "$cur_edit" = "false" ] && [ "$cur_delete" = "false" ] \
      || stop "CONCURRENCE REFUSÉE : valeurs courantes (view=$cur_view create=$cur_create edit=$cur_edit delete=$cur_delete) ≠ état post-activation attendu (true/false/false/false)."
    stg -c "BEGIN; DELETE FROM public.permissions WHERE id='${sid}' AND establishment_id='${ETAB}' AND role='manager' AND module='ai'; COMMIT;" >/dev/null 2>&1
    chk="$(q "BEGIN READ ONLY; SELECT count(*) FROM public.permissions WHERE id='${sid}'; ROLLBACK;")"
    [ "$chk" = "0" ] || stop "rollback échoué (ligne $sid toujours présente)."
    ok "ROLLBACK EXACT : ligne CRÉÉE par l'opération supprimée (id $sid)."
  else
    # mode=existing : restaurer exactement les valeurs initiales.
    [ "$cur_id" = "$sid" ] || stop "CONCURRENCE REFUSÉE : id courant ($cur_id) ≠ id initial sauvegardé ($sid)."
    [ "$cur_view" = "true" ] && [ "$cur_create" = "false" ] && [ "$cur_edit" = "false" ] && [ "$cur_delete" = "false" ] \
      || stop "CONCURRENCE REFUSÉE : valeurs courantes (view=$cur_view create=$cur_create edit=$cur_edit delete=$cur_delete) ≠ état post-activation attendu (true/false/false/false) — modification concurrente."
    stg -c "BEGIN; UPDATE public.permissions SET can_view=${sview}, can_create=${screate}, can_edit=${sedit}, can_delete=${sdelete} WHERE id='${sid}' AND establishment_id='${ETAB}' AND role='manager' AND module='ai'; COMMIT;" >/dev/null 2>&1
    nv="$(q "BEGIN READ ONLY; SELECT can_view::text||'/'||can_create::text||'/'||can_edit::text||'/'||can_delete::text FROM public.permissions WHERE id='${sid}'; ROLLBACK;")"
    [ "$nv" = "${sview}/${screate}/${sedit}/${sdelete}" ] || stop "restauration échouée (obtenu $nv, attendu ${sview}/${screate}/${sedit}/${sdelete})."
    ok "ROLLBACK EXACT : ligne EXISTANTE restaurée à ses valeurs initiales (view/create/edit/delete=${sview}/${screate}/${sedit}/${sdelete}, id $sid)."
  fi
  rm -f "$STATE_FILE" 2>/dev/null || true
  exit 0
fi

# =============================================================================
# ACTIVATION (avec sauvegarde de l'état initial)
# =============================================================================
log "=== Activation du droit IA (établissement ${ETAB}) ==="
EXISTE="$(q "BEGIN READ ONLY; SELECT (to_regclass('public.establishments') IS NOT NULL AND EXISTS(SELECT 1 FROM public.establishments WHERE id='${ETAB}'))::text; ROLLBACK;")"
[ "$EXISTE" = "true" ] || stop "établissement ${ETAB} introuvable en Production."

# --- SAUVEGARDE de l'état initial (avant toute modification) ---
INIT_ID="$(q "BEGIN READ ONLY; SELECT coalesce(id::text,'') FROM public.permissions WHERE establishment_id='${ETAB}' AND role='manager' AND module='ai'; ROLLBACK;")"
if [ -n "$INIT_ID" ]; then
  MODE="existing"
  INIT_VIEW="$(q "BEGIN READ ONLY; SELECT can_view::text FROM public.permissions WHERE id='${INIT_ID}'; ROLLBACK;")"
  INIT_CREATE="$(q "BEGIN READ ONLY; SELECT can_create::text FROM public.permissions WHERE id='${INIT_ID}'; ROLLBACK;")"
  INIT_EDIT="$(q "BEGIN READ ONLY; SELECT can_edit::text FROM public.permissions WHERE id='${INIT_ID}'; ROLLBACK;")"
  INIT_DELETE="$(q "BEGIN READ ONLY; SELECT can_delete::text FROM public.permissions WHERE id='${INIT_ID}'; ROLLBACK;")"
  log "état initial : ligne EXISTANTE (id $INIT_ID, view=$INIT_VIEW create=$INIT_CREATE edit=$INIT_EDIT delete=$INIT_DELETE) — sera restaurée à l'exact au rollback."
else
  MODE="created"
  INIT_VIEW=""; INIT_CREATE=""; INIT_EDIT=""; INIT_DELETE=""
  log "état initial : ligne ABSENTE — sera CRÉÉE par l'opération, et SUPPRIMÉE au rollback."
fi

# Plan / visibilité (information, sans inventer de règle commerciale).
PLAN="$(q "BEGIN READ ONLY; SELECT plan::text FROM public.establishments WHERE id='${ETAB}'; ROLLBACK;")"
PLAN_AI="$(q "BEGIN READ ONLY; SELECT coalesce((SELECT enabled::text FROM public.plan_features WHERE plan_code='${PLAN}' AND feature_key='ai'),'absent'); ROLLBACK;")"
NB_MGR="$(q "BEGIN READ ONLY; SELECT count(*) FROM public.profiles WHERE establishment_id='${ETAB}' AND role='manager' AND is_active; ROLLBACK;")"
log "plan=${PLAN} plan_features.ai=${PLAN_AI} managers_actifs=${NB_MGR}"
if [ "$PLAN_AI" != "true" ]; then
  log "⚠️ plan '${PLAN}' sans fonctionnalité 'ai' : le droit sera accordé mais le chatbot RESTERA MASQUÉ (has_feature('ai')=false). Activation visible uniquement sur forfait gold."
fi

# --- ACCORD (INSERT ... ON CONFLICT DO UPDATE) ---
stg -c "BEGIN;
INSERT INTO public.permissions (establishment_id, role, module, can_view, can_create, can_edit, can_delete)
VALUES ('${ETAB}', 'manager', 'ai', true, false, false, false)
ON CONFLICT (establishment_id, role, module)
DO UPDATE SET can_view = true, can_create = false, can_edit = false, can_delete = false;
COMMIT;" >/dev/null 2>&1

# --- Vérification + enregistrement du fichier d'état (pour rollback exact) ---
NEW_ID="$(q "BEGIN READ ONLY; SELECT id::text FROM public.permissions WHERE establishment_id='${ETAB}' AND role='manager' AND module='ai'; ROLLBACK;")"
[ -n "$NEW_ID" ] || stop "accord échoué (ligne absente après INSERT)."
nv="$(q "BEGIN READ ONLY; SELECT can_view::text||'/'||can_create::text||'/'||can_edit::text||'/'||can_delete::text FROM public.permissions WHERE id='${NEW_ID}'; ROLLBACK;")"
[ "$nv" = "true/false/false/false" ] || stop "vérification échouée (post-accord $nv, attendu true/false/false/false)."

{
  printf 'mode=%s\n' "$MODE"
  printf 'id=%s\n' "$NEW_ID"
  printf 'establishment_id=%s\n' "$ETAB"
  printf 'can_view=%s\n' "$INIT_VIEW"
  printf 'can_create=%s\n' "$INIT_CREATE"
  printf 'can_edit=%s\n' "$INIT_EDIT"
  printf 'can_delete=%s\n' "$INIT_DELETE"
  printf 'activated_utc=%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
} > "$STATE_FILE"
chmod 600 "$STATE_FILE" 2>/dev/null || true

ok "droit IA accordé (id $NEW_ID, can_view=true). État initial sauvegardé : $STATE_FILE (mode=$MODE)."
log "Rollback exact : 08_activate_ai_permissions.sh --go --confirm-project=${PROD_REF} --etab-id=${ETAB} --revert"
