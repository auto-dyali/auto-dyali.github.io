#!/bin/bash
# =============================================================================
# PRECHECK STAGING — AUTO DYALI / ACHATS PRO
# Vérifie que la cible est exclusivement le projet STAGING yocufscgninxiihwiepa
# avant toute application de migration.
# NE JAMAIS afficher les secrets dans les logs.
# S'arrête à la première erreur (set -euo pipefail).
# =============================================================================

set -euo pipefail

# --- Variables d'environnement requises (jamais affichées) ---
: "${SUPABASE_URL:?ERREUR: SUPABASE_URL non définie}"
: "${SUPABASE_ACCESS_TOKEN:?ERREUR: SUPABASE_ACCESS_TOKEN non définie (token CLI Supabase)}"

PROJECT_REF_EXPECTED="yocufscgninxiihwiepa"
PROJECT_REF_FORBIDDEN="nxmsqqoflskfajqrqddw"
MIGRATIONS_DIR="supabase/migrations"

echo "=== PRECHECK STAGING ACHATS PRO ==="
echo "Project ref attendu : $PROJECT_REF_EXPECTED"
echo "Project ref INTERDIT : $PROJECT_REF_FORBIDDEN (Production)"
echo ""

# --- Contrôle bloquant 0 : Production refusée ----------------------------------
if [[ "$SUPABASE_URL" == *"$PROJECT_REF_FORBIDDEN"* ]]; then
  echo "ERREUR BLOQUANTE: référence PRODUCTION $PROJECT_REF_FORBIDDEN détectée dans SUPABASE_URL. Refus catégorique."
  exit 1
fi
if [[ "$SUPABASE_URL" != *"$PROJECT_REF_EXPECTED"* ]]; then
  echo "ERREUR BLOQUANTE: SUPABASE_URL ne cible pas le projet STAGING $PROJECT_REF_EXPECTED."
  exit 1
fi
echo "Cible STAGING vérifiée : $PROJECT_REF_EXPECTED"

# --- Vérification de la présence du binaire Supabase CLI ---
if ! command -v supabase &>/dev/null && [ ! -x "./node_modules/.bin/supabase" ]; then
  echo "ERREUR: Supabase CLI introuvable (ni dans PATH, ni en local)."
  echo "Installez le CLI: npm install -g supabase  ou  utilisez ./node_modules/.bin/supabase"
  exit 1
fi

SUPABASE_BIN="supabase"
if [ -x "./node_modules/.bin/supabase" ]; then
  SUPABASE_BIN="./node_modules/.bin/supabase"
fi

echo "Binaire Supabase CLI : $SUPABASE_BIN"

# --- Vérification de l'authentification CLI ---
echo "Vérification de l'authentification Supabase CLI..."
if ! $SUPABASE_BIN projects list >/dev/null 2>&1; then
  echo "ERREUR: Impossible de lister les projets Supabase. Vérifiez SUPABASE_ACCESS_TOKEN."
  exit 1
fi
echo "Authentification CLI : OK"

# --- Vérification du project ref cible ---
echo "Vérification du project ref cible..."
CURRENT_REF=$($SUPABASE_BIN projects list --output json 2>/dev/null | \
  python3 -c "
import sys, json
try:
    data = json.load(sys.stdin)
except Exception:
    sys.exit(2)
# Chercher le projet par ref ou par nom
for p in data:
    ref = p.get('ref') or p.get('id') or p.get('project_ref')
    if ref == '$PROJECT_REF_EXPECTED':
        print(ref)
        sys.exit(0)
sys.exit(1)
" 2>/dev/null) || true

if [ -z "$CURRENT_REF" ] || [ "$CURRENT_REF" != "$PROJECT_REF_EXPECTED" ]; then
  echo "ERREUR BLOQUANTE: Le project ref cible n'est pas '$PROJECT_REF_EXPECTED'."
  echo "Ref trouvé : ${CURRENT_REF:-'(aucun)'}"
  echo "Arrêt pour éviter toute modification sur un environnement incorrect."
  exit 1
fi

echo "Project ref confirmé : $CURRENT_REF (STAGING yocufscgninxiihwiepa)"
echo ""

# --- Vérification des migrations déjà appliquées ---
echo "Vérification des migrations déjà appliquées sur STAGING..."
$SUPABASE_BIN migration list --linked 2>/dev/null || true

# --- Vérification des fichiers de migration + SHA256 ----------------------------
echo ""
echo "Vérification des fichiers de migration (ordre : 0059 → 0060 → 0063 → 0071 → 0072 → 0073 → 0074 → 0075 → 0076 → 0077 → 0079 → 0080 → 0081 → 0082)..."

MIGRATIONS=(
  "0059_supplier_receiving_bl_workflow_PREPARED_NOT_APPLIED.sql|30ac4096e100ea104848788a451036ea1da44f808e98c4fad5cb2937d870ea6d"
  "0060_supplier_docs_storage_credit_usage_PREPARED_NOT_APPLIED.sql|b83c1ac32f232cd2659102cc3da7cfcff945e468d22f70094a8cc31a14e89376"
  "0063_supplier_reception_partial_multi.sql|fe50010d34e97b7418a007ca025ea319d420599bf68cdeaaa112ca3a5e1b1464"
  "0071_supplier_bl_overdelivery_guard_PREPARED_NOT_APPLIED.sql|a6fdcd611ff5b062f8c2f123a34b755626481f1b48423428f1999988f8906a41"
  "0072_supplier_invoice_items_PREPARED_NOT_APPLIED.sql|16376454d009a8ba6a54141d616a8f6fdc85aea3ef684e708b44c8179d2564e1"
  "0073_supplier_return_quantity_guard_PREPARED_NOT_APPLIED.sql|154f59b5347e1b6847250e114e0ab77ac3df03dd6add11ce218ed22ba1d295d6"
  "0074_supplier_bl_items_tva_PREPARED_NOT_APPLIED.sql|62756f90b017956679c4f7c98b208eb48710e0ae3fef26ddb0d241aaa4204cd0"
  "0075_supplier_invoices_bl_reception_links_PREPARED_NOT_APPLIED.sql|5af9c25b00ace2c7dee9cb07e22122d41743f437675d6e7ef09c2c9ff8f91e82"
  "0076_supplier_payments_balance_PREPARED_NOT_APPLIED.sql|af0c4249bce8754029d02d72b5909ad8bdee25209b08e325d28a572a46fde6fa"
  "0077_supplier_invoice_receptions_PREPARED_NOT_APPLIED.sql|52131bad1a29a4c3bbe71de2a9ee26ffd003ebb1312103e8c9c617352db90b35"
  "0079_supplier_documentary_creation_rpcs_PREPARED_NOT_APPLIED.sql|b61092608b698e994e8645c6de91bd94f20de3f885edde7885ce3a445692b7f9"
  "0080_reception_validation_manager_only_PREPARED_NOT_APPLIED.sql|41035700b84b1c1eadb0593d50e94f6c3051462bf25ec499f4e1ccb88d630e8f"
  "0081_supplier_reception_cancellation_PREPARED_NOT_APPLIED.sql|4252463096be2b201c13fc9b28b6a03c53b5938b79c26998c40a8c481d9d4ee1"
  "0082_supplier_documents_archivage_PREPARED_NOT_APPLIED.sql|8e21add8bbef7e68e12b4e66ffe478852cd8cbc14347e272cf1a5eb99975ca3d"
)

for entree in "${MIGRATIONS[@]}"; do
  fichier="${entree%%|*}"; sha_attendu="${entree#*|}"
  chemin="$MIGRATIONS_DIR/$fichier"
  if [ ! -f "$chemin" ]; then
    echo "ERREUR BLOQUANTE: fichier de migration introuvable : $chemin"
    exit 1
  fi
  if command -v sha256sum &>/dev/null; then
    sha_reel=$(sha256sum "$chemin" | cut -d' ' -f1)
  else
    sha_reel=$(shasum -a 256 "$chemin" | cut -d' ' -f1)
  fi
  if [ "$sha_reel" != "$sha_attendu" ]; then
    echo "ERREUR BLOQUANTE: SHA256 ne correspond pas pour $fichier"
    echo "  Attendu: $sha_attendu"
    echo "  Obtenu:  $sha_reel"
    exit 1
  fi
  echo "  $fichier : présent, SHA256 OK"
done

# --- Vérification collision de numérotation 0071-0082 ----------------------------
COLLISION=$(ls "$MIGRATIONS_DIR"/007[1-9]_*.sql "$MIGRATIONS_DIR"/008[0-9]_*.sql 2>/dev/null | grep -vc "supplier\|reception_validation_manager_only" || true)
if [ "${COLLISION:-0}" -gt 0 ]; then
  echo "ERREUR BLOQUANTE: collision de numérotation — fichiers 0071-0082 non-authorisés présents."
  exit 1
fi
echo "Collision de numérotation 0071-0082 : aucune"

# --- Vérification anciennes versions supplier 0066-0068 ---------------------------
for old in 0066_supplier 0067_supplier 0068_supplier; do
  if ls "$MIGRATIONS_DIR/${old}"* &>/dev/null; then
    echo "ERREUR BLOQUANTE: ancienne migration supplier $old* subsistante (risque de double application)."
    exit 1
  fi
done
echo "Anciennes versions supplier 0066-0068 : absentes (OK)"

echo ""
echo "=== PRECHECK TERMINÉ — Cible STAGING validée ==="
echo "Vous pouvez maintenant appliquer les migrations 0059 → 0060 → 0063 → 0071 → 0072 → 0073 → 0074 → 0075 → 0076 → 0077 → 0079 → 0080 → 0081 → 0082 avec GO utilisateur."
echo "Commande : scripts/apply-migrations-achats-pro.sh"
