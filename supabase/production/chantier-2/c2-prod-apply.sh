#!/usr/bin/env bash
# =============================================================================
# CHANTIER 2 AUTO DYALI — APPLICATION PRODUCTION (ÉCRITURE ENCADRÉE)
#
# État : PRÉPARÉ — CE SCRIPT N'A PAS ÉTÉ EXÉCUTÉ EN PRODUCTION.
#
# ⚠ SÉCURITÉ :
#   • cible PRODUCTION codée en dur (nxmsqqoflskfajqrqddw) — non modifiable ;
#   • DOUBLE confirmation obligatoire :
#       --go
#       --confirm-project=nxmsqqoflskfajqrqddw
#     Sans ces deux arguments, rien n'est lu ni écrit ;
#   • exécute d'abord c2-prod-precheck.sh (LECTURE SEULE) et refuse si le
#     pré-contrôle n'est pas OK ;
#   • vérifie le SHA256 du manifeste et de CHACUN des 7 fichiers, juste avant
#     application, dans l'ordre imposé (jamais de glob) :
#       0070 → 0071 → 0066 → 0067 → 0068_fiche → 0068_data → 0069 ;
#   • capture une empreinte locale (fichier temporaire mode 600) de l'état
#     métier AVANT écriture, puis la compare en post-contrôle (LECTURE SEULE) ;
#   • une transaction par fichier (les 7 migrations contiennent déjà
#     BEGIN/COMMIT et sont exécutées via psql --set=ON_ERROR_STOP=1) : au
#     premier échec, aucune migration suivante n'est appliquée ;
#   • mot de passe lu dans ~/.pgpass, jamais affiché ni journalisé ;
#   • n'applique JAMAIS 0054 ni 0065 (hors manifeste) ; 0071 rétablit le flux
#     direct Employé → Caisse validé en Staging.
#
# ⚠ PRÉREQUIS HUMAINS (voir PLAN-DEPLOIEMENT.md) :
#   • sauvegarde/PITR vérifiée et horodatée avant le GO final ;
#   • fenêtre de maintenance sans écriture applicative concurrente ;
#   • décision sur les permissions caissier (addendum séparé, hors paquet).
#
# Usage :
#   supabase/production/chantier-2/c2-prod-apply.sh --go \
#       --confirm-project=nxmsqqoflskfajqrqddw
#   (option : --baseline-out=/chemin/vers/baseline.txt)
# =============================================================================
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
cd "$ROOT"

PROD_REF="nxmsqqoflskfajqrqddw"   # PRODUCTION — non modifiable
PACKAGE_DIR="supabase/production/chantier-2"
SHA_FILE="$PACKAGE_DIR/SHA256SUMS.txt"
# SHA256 du fichier SHA256SUMS.txt lui-même (protège la liste des hashes).
EXPECTED_PACKAGE_SHA256="a0f9849fa4337091fd0bd9aa16bde2357703d0e22ff40d9abc9b8ef622e9c3bf"

declare -a PAQUET=(
  "0070_add_caissier_to_user_role.sql"
  "0071_restore_direct_submit_to_cashier_PREPARED_NOT_APPLIED.sql"
  "0066_intervention_stock_checks_PREPARED_NOT_APPLIED.sql"
  "0067_permissions_select_grant_fix_PREPARED_NOT_APPLIED.sql"
  "0068_intervention_fiche_structured_PREPARED_NOT_APPLIED.sql"
  "0068_data_migrate_notes_to_columns_PREPARED_NOT_APPLIED.sql"
  "0069_intervention_multi_timer_PREPARED_NOT_APPLIED.sql"
)
declare -a EXPECTED_FILES=(
  "supabase/migrations/0070_add_caissier_to_user_role.sql"
  "supabase/migrations/0071_restore_direct_submit_to_cashier_PREPARED_NOT_APPLIED.sql"
  "supabase/migrations/0066_intervention_stock_checks_PREPARED_NOT_APPLIED.sql"
  "supabase/migrations/0067_permissions_select_grant_fix_PREPARED_NOT_APPLIED.sql"
  "supabase/migrations/0068_intervention_fiche_structured_PREPARED_NOT_APPLIED.sql"
  "supabase/migrations/0068_data_migrate_notes_to_columns_PREPARED_NOT_APPLIED.sql"
  "supabase/migrations/0069_intervention_multi_timer_PREPARED_NOT_APPLIED.sql"
)

GO=0
CONFIRM=""
BASELINE_OUT=""
for arg in "$@"; do
  case "$arg" in
    --go) GO=1 ;;
    --confirm-project=*) CONFIRM="${arg#*=}" ;;
    --baseline-out=*) BASELINE_OUT="${arg#*=}" ;;
    *) echo "Argument inconnu : $arg" >&2; exit 64 ;;
  esac
done

if [ "$GO" -ne 1 ]; then
  echo "REFUS : l'application Production exige --go (autorisation explicite du propriétaire)." >&2
  exit 2
fi
if [ "$CONFIRM" != "$PROD_REF" ]; then
  echo "REFUS : --confirm-project doit valoir exactement '$PROD_REF' (reçu : '${CONFIRM:-<vide>}')." >&2
  exit 2
fi

if [ -d "/Library/PostgreSQL/18/bin" ]; then
  export PATH="/Library/PostgreSQL/18/bin:$PATH"
fi

echo "== APPLICATION CHANTIER 2 → PRODUCTION ($PROD_REF) =="
echo "HEAD : $(git rev-parse HEAD 2>/dev/null || echo '?')"
echo "date : $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo

# ── 1) Intégrité du manifeste et des 7 fichiers (avant toute connexion) ───────
echo "-- 1) Intégrité du paquet (manifeste + 7 fichiers, ordre imposé)"
if [ ! -f "$SHA_FILE" ]; then
  echo "REFUS : manifeste SHA256 introuvable : $SHA_FILE" >&2
  exit 2
fi
ACTUAL_PACKAGE_SHA256="$(shasum -a 256 "$SHA_FILE" | awk '{print $1}')"
if [ "$ACTUAL_PACKAGE_SHA256" != "$EXPECTED_PACKAGE_SHA256" ]; then
  echo "REFUS : SHA256 du manifeste non conforme." >&2
  echo "  attendu : $EXPECTED_PACKAGE_SHA256" >&2
  echo "  obtenu  : $ACTUAL_PACKAGE_SHA256" >&2
  exit 2
fi
echo "  OK SHA256SUMS.txt ($ACTUAL_PACKAGE_SHA256)"

INDEX=0
while IFS= read -r line || [ -n "$line" ]; do
  case "$line" in ''|'#'*) continue ;; esac
  EXPECTED="${line%%  *}"
  FILE="${line##*  }"
  if [ "$INDEX" -ge "${#EXPECTED_FILES[@]}" ]; then
    echo "REFUS : entrée inattendue dans le manifeste : $FILE" >&2
    exit 2
  fi
  if [ "$FILE" != "${EXPECTED_FILES[$INDEX]}" ]; then
    echo "REFUS : ordre/fichier inattendu : $FILE (attendu ${EXPECTED_FILES[$INDEX]})" >&2
    exit 2
  fi
  if [ ! -f "$FILE" ]; then
    echo "REFUS : fichier manquant : $FILE" >&2
    exit 2
  fi
  if ! grep -qiE '^[[:space:]]*begin;' "$FILE" || ! grep -qiE '^[[:space:]]*commit;' "$FILE"; then
    echo "REFUS : transaction BEGIN/COMMIT explicite absente de $FILE" >&2
    exit 2
  fi
  ACTUAL="$(shasum -a 256 "$FILE" | awk '{print $1}')"
  if [ "$ACTUAL" != "$EXPECTED" ]; then
    echo "REFUS : SHA256 non conforme pour $FILE" >&2
    echo "  attendu : $EXPECTED" >&2
    echo "  obtenu  : $ACTUAL" >&2
    exit 2
  fi
  echo "  OK $FILE (${ACTUAL:0:16}…)"
  INDEX=$((INDEX + 1))
done < "$SHA_FILE"
if [ "$INDEX" -ne "${#EXPECTED_FILES[@]}" ]; then
  echo "REFUS : manifeste incomplet ($INDEX/${#EXPECTED_FILES[@]} fichiers)." >&2
  exit 2
fi
echo

# ── 2) Pré-contrôle lecture seule obligatoire ─────────────────────────────────
echo "-- 2) Pré-contrôle Production (LECTURE SEULE)"
if [ ! -x "$PACKAGE_DIR/c2-prod-precheck.sh" ]; then
  echo "REFUS : $PACKAGE_DIR/c2-prod-precheck.sh introuvable ou non exécutable." >&2
  exit 2
fi
if ! "$PACKAGE_DIR/c2-prod-precheck.sh"; then
  echo "REFUS : pré-contrôle non OK — AUCUNE écriture effectuée." >&2
  exit 3
fi
echo

# ── 3) Accès SQL Production + capture d'empreinte avant écriture ─────────────
PGHOST="aws-0-eu-west-1.pooler.supabase.com"
PGPORT="5432"
PGPASSFILE="${PGPASSFILE:-$HOME/.pgpass}"
if [ ! -f "$PGPASSFILE" ]; then echo "REFUS : $PGPASSFILE introuvable." >&2; exit 2; fi
LIGNE_PGPASS="$(grep -E "^[^:]*:[^:]*:[^:]*:postgres\.${PROD_REF}:" "$PGPASSFILE" | head -1)"
if [ -z "$LIGNE_PGPASS" ]; then
  echo "REFUS : aucune entrée pgpass pour postgres.${PROD_REF}." >&2
  exit 2
fi
PASSWORD="$(printf '%s' "$LIGNE_PGPASS" | sed -E 's/^[^:]*:[^:]*:[^:]*:[^:]*://')"
if [ -z "$PASSWORD" ]; then echo "REFUS : mot de passe vide." >&2; exit 2; fi
# Filet de sécurité : toute occurrence du secret dans une sortie devient ***.
export AUTO_D_REDACT="$PASSWORD"

psql_prod_ro() {
  { echo "BEGIN READ ONLY;"; cat; echo "COMMIT;"; } \
    | PGPASSWORD="$PASSWORD" psql \
        --host="$PGHOST" --port="$PGPORT" --dbname=postgres \
        --username="postgres.${PROD_REF}" --no-password \
        --set=ON_ERROR_STOP=1 --no-align --tuples-only --quiet \
        --field-separator='|' --file=- 2>&1 \
    | perl -pe 's/\Q$ENV{AUTO_D_REDACT}\E/***/g'
}

psql_prod_fichier() {
  local fichier="$1"
  PGPASSWORD="$PASSWORD" psql \
    --host="$PGHOST" --port="$PGPORT" --dbname=postgres \
    --username="postgres.${PROD_REF}" --no-password \
    --set=ON_ERROR_STOP=1 --file="$fichier" 2>&1 \
    | perl -pe 's/\Q$ENV{AUTO_D_REDACT}\E/***/g'
}

if [ -n "$BASELINE_OUT" ]; then
  BASELINE_FILE="$BASELINE_OUT"
  if [ -e "$BASELINE_FILE" ]; then
    echo "REFUS : --baseline-out existe déjà : $BASELINE_FILE" >&2
    exit 2
  fi
  ( umask 077; : > "$BASELINE_FILE" )
else
  BASELINE_FILE="$(mktemp "${TMPDIR:-/tmp}/chantier2-prod-baseline-$(date -u +%Y%m%dT%H%M%SZ)-XXXXXX.txt")"
fi

BASELINE_SQL="
select 'DATA|interventions|' || count(*)::text from public.interventions
union all select 'DATA|intervention_items|' || count(*)::text from public.intervention_items
union all select 'DATA|intervention_time_events|' || count(*)::text from public.intervention_time_events
union all select 'DATA|clients|' || count(*)::text from public.clients
union all select 'DATA|vehicles|' || count(*)::text from public.vehicles
union all select 'DATA|products|' || count(*)::text from public.products
union all select 'DATA|stock_total|' || coalesce(sum(stock),0)::text from public.products
union all select 'DATA|stock_fingerprint|' || coalesce(md5(string_agg(id::text || ':' || trim_scale(stock::numeric)::text, ',' order by id)), 'VIDE') from public.products
union all select 'DATA|sales|' || count(*)::text from public.sales
union all select 'DATA|sale_items|' || count(*)::text from public.sale_items
union all select 'DATA|payments|' || count(*)::text from public.payments
union all select 'DATA|stock_movements|' || count(*)::text from public.stock_movements
union all select 'DATA|permissions|' || count(*)::text from public.permissions
union all select 'DATA|profiles|' || count(*)::text from public.profiles
union all select 'DATA|employees|' || count(*)::text from public.employees
union all select 'DATA|establishments|' || count(*)::text from public.establishments
order by 1;
"

if ! psql_prod_ro <<< "$BASELINE_SQL" > "$BASELINE_FILE"; then
  echo "REFUS : capture de l'empreinte avant écriture impossible — AUCUNE écriture effectuée." >&2
  exit 3
fi
chmod 600 "$BASELINE_FILE" 2>/dev/null || true
echo "-- 3) Empreinte AVANT écriture enregistrée : $BASELINE_FILE"
cat "$BASELINE_FILE"
echo

# ── 4) Application séquentielle, SHA256 revérifié juste avant chaque fichier ──
echo "-- 4) Application du paquet (ordre imposé, 1 transaction par fichier)"
APPLIQUEES=0
for i in "${!PAQUET[@]}"; do
  NOM="${PAQUET[$i]}"
  FICHIER="${EXPECTED_FILES[$i]}"
  if [ ! -f "$FICHIER" ]; then
    echo "REFUS : fichier introuvable avant application : $FICHIER" >&2
    exit 2
  fi
  ATTENDU="$(grep -F "  $FICHIER" "$SHA_FILE" | head -1 | awk '{print $1}')"
  OBTENU="$(shasum -a 256 "$FICHIER" | awk '{print $1}')"
  if [ -z "$ATTENDU" ] || [ "$ATTENDU" != "$OBTENU" ]; then
    echo "REFUS : SHA256 non conforme juste avant application de $FICHIER" >&2
    exit 2
  fi
  echo "▸ [$((i+1))/${#PAQUET[@]}] $NOM (sha256 ${OBTENU:0:16}…)"
  if ! psql_prod_fichier "$FICHIER"; then
    echo >&2
    echo "ECHEC : $NOM — transaction annulée, migration suivante NON appliquée." >&2
    echo "Migrations réussies avant échec : $APPLIQUEES / ${#PAQUET[@]}" >&2
    echo "Empreinte AVANT écriture conservée : $BASELINE_FILE" >&2
    echo "Consulter PLAN-ROLLBACK.md — ne pas relancer aveuglément." >&2
    exit 4
  fi
  APPLIQUEES=$((APPLIQUEES + 1))
  echo "  OK $NOM"
done
echo "  $APPLIQUEES/${#PAQUET[@]} migration(s) appliquée(s)."
echo

# ── 5) Post-contrôle lecture seule + comparaison d'empreinte ─────────────────
echo "-- 5) Post-contrôle Production (LECTURE SEULE)"
if [ ! -x "$PACKAGE_DIR/c2-prod-postcheck.sh" ]; then
  echo "ERREUR : $PACKAGE_DIR/c2-prod-postcheck.sh introuvable ou non exécutable." >&2
  echo "Le paquet est appliqué ; exécuter le post-contrôle manuellement." >&2
  exit 5
fi
if ! "$PACKAGE_DIR/c2-prod-postcheck.sh" --baseline="$BASELINE_FILE"; then
  echo "ECHEC : post-contrôle non OK — NE PAS DÉPLOYER, consulter PLAN-ROLLBACK.md." >&2
  exit 5
fi
echo
echo "== PAQUET APPLIQUÉ ET POST-CONTRÔLE OK — PRODUCTION ($PROD_REF) =="
echo "Empreinte avant/après conservée : $BASELINE_FILE"
echo "Prochaines étapes : exécuter les vérifications RLS/RPC/tests de fumée de PLAN-DEPLOIEMENT.md."
