#!/bin/bash
# =============================================================================
# APPLICATION CONTRÔLÉE DES MIGRATIONS — AUTO DYALI / ACHATS PRO / STAGING
# Applique dans l'ordre : 0059 → 0060 → 0063 → 0071 → 0072 → 0073 → 0074 →
#   0075 → 0076 → 0077 → 0079 → 0080 → 0081 → 0082
#   (0059/0060/0063 sont les dépendances structurelles ; 0078 n'existe pas —
#    l'unicité des références BC/CD est déjà garantie par 0001)
#
# CONTRÔLES BLOQUANTS AVANT TOUTE APPLICATION :
#   - cible exclusive STAGING yocufscgninxiihwiepa (Production refusée) ;
#   - présence des 6 fichiers de migration ;
#   - SHA256 de chaque fichier conforme ;
#   - aucune collision de numérotation 0071-0073 (fichiers non-supplier) ;
#   - aucune ancienne version supplier 0066-0068 subsistante (risque double
#     application) ;
#   - sonde d'état DB par migration : si les objets clés existent déjà, la
#     migration est considérée appliquée et sautée ; si l'état est incohérent
#     (appliquée avec un contenu différent), le script s'ARRÊTE.
#
# NE JAMAIS afficher les secrets dans les logs (mot de passe masqué).
# S'arrête à la première erreur (set -euo pipefail).
# =============================================================================

set -euo pipefail

: "${SUPABASE_URL:?ERREUR: SUPABASE_URL non définie}"

PROJECT_REF_EXPECTED="yocufscgninxiihwiepa"
PROJECT_REF_FORBIDDEN="nxmsqqoflskfajqrqddw"
MIGRATIONS_DIR="supabase/migrations"

echo "=== APPLICATION MIGRATIONS ACHATS PRO — STAGING ==="
echo "Project ref cible : $PROJECT_REF_EXPECTED"
echo "Ordre : 0059 → 0060 → 0063 → 0071 → 0072 → 0073 → 0074 → 0075 → 0076 → 0077 → 0079 → 0080 → 0081 → 0082"
echo ""

# --- Contrôle bloquant 1 : cible STAGING exclusive ---------------------------
if [[ "$SUPABASE_URL" == *"$PROJECT_REF_FORBIDDEN"* ]]; then
  echo "ERREUR BLOQUANTE: référence PRODUCTION $PROJECT_REF_FORBIDDEN détectée dans SUPABASE_URL. Refus catégorique."
  exit 1
fi
if [[ "$SUPABASE_URL" != *"$PROJECT_REF_EXPECTED"* ]]; then
  echo "ERREUR BLOQUANTE: la cible n'est pas le projet STAGING $PROJECT_REF_EXPECTED."
  exit 1
fi
echo "Cible STAGING vérifiée : $PROJECT_REF_EXPECTED (Production $PROJECT_REF_FORBIDDEN refusée)"

# --- Inventaire des migrations (ordre + SHA256 attendus) ---------------------
MIGRATIONS=(
  "0059|0059_supplier_receiving_bl_workflow_PREPARED_NOT_APPLIED.sql|30ac4096e100ea104848788a451036ea1da44f808e98c4fad5cb2937d870ea6d"
  "0060|0060_supplier_docs_storage_credit_usage_PREPARED_NOT_APPLIED.sql|b83c1ac32f232cd2659102cc3da7cfcff945e468d22f70094a8cc31a14e89376"
  "0063|0063_supplier_reception_partial_multi.sql|fe50010d34e97b7418a007ca025ea319d420599bf68cdeaaa112ca3a5e1b1464"
  "0071|0071_supplier_bl_overdelivery_guard_PREPARED_NOT_APPLIED.sql|a6fdcd611ff5b062f8c2f123a34b755626481f1b48423428f1999988f8906a41"
  "0072|0072_supplier_invoice_items_PREPARED_NOT_APPLIED.sql|16376454d009a8ba6a54141d616a8f6fdc85aea3ef684e708b44c8179d2564e1"
  "0073|0073_supplier_return_quantity_guard_PREPARED_NOT_APPLIED.sql|154f59b5347e1b6847250e114e0ab77ac3df03dd6add11ce218ed22ba1d295d6"
  "0074|0074_supplier_bl_items_tva_PREPARED_NOT_APPLIED.sql|62756f90b017956679c4f7c98b208eb48710e0ae3fef26ddb0d241aaa4204cd0"
  "0075|0075_supplier_invoices_bl_reception_links_PREPARED_NOT_APPLIED.sql|5af9c25b00ace2c7dee9cb07e22122d41743f437675d6e7ef09c2c9ff8f91e82"
  "0076|0076_supplier_payments_balance_PREPARED_NOT_APPLIED.sql|af0c4249bce8754029d02d72b5909ad8bdee25209b08e325d28a572a46fde6fa"
  "0077|0077_supplier_invoice_receptions_PREPARED_NOT_APPLIED.sql|52131bad1a29a4c3bbe71de2a9ee26ffd003ebb1312103e8c9c617352db90b35"
  "0079|0079_supplier_documentary_creation_rpcs_PREPARED_NOT_APPLIED.sql|b61092608b698e994e8645c6de91bd94f20de3f885edde7885ce3a445692b7f9"
  "0080|0080_reception_validation_manager_only_PREPARED_NOT_APPLIED.sql|41035700b84b1c1eadb0593d50e94f6c3051462bf25ec499f4e1ccb88d630e8f"
  "0081|0081_supplier_reception_cancellation_PREPARED_NOT_APPLIED.sql|4252463096be2b201c13fc9b28b6a03c53b5938b79c26998c40a8c481d9d4ee1"
  "0082|0082_supplier_documents_archivage_PREPARED_NOT_APPLIED.sql|8e21add8bbef7e68e12b4e66ffe478852cd8cbc14347e272cf1a5eb99975ca3d"
)

# --- Contrôle bloquant 2 : présence des fichiers ------------------------------
for entree in "${MIGRATIONS[@]}"; do
  fichier="${entree#*|}"; fichier="${fichier%%|*}"
  if [ ! -f "$MIGRATIONS_DIR/$fichier" ]; then
    echo "ERREUR BLOQUANTE: fichier de migration introuvable : $MIGRATIONS_DIR/$fichier"
    exit 1
  fi
done
echo "Fichiers de migration : OK (0059, 0060, 0063, 0071-0077, 0079-0082 présents)"

# --- Contrôle bloquant 3 : SHA256 ---------------------------------------------
verify_sha256() {
  local file="$1" expected="$2" actual
  if command -v sha256sum &>/dev/null; then
    actual=$(sha256sum "$MIGRATIONS_DIR/$file" | cut -d' ' -f1)
  elif command -v shasum &>/dev/null; then
    actual=$(shasum -a 256 "$MIGRATIONS_DIR/$file" | cut -d' ' -f1)
  else
    echo "ERREUR BLOQUANTE: sha256sum/shasum indisponible — vérification SHA256 impossible."
    exit 1
  fi
  if [ "$actual" != "$expected" ]; then
    echo "ERREUR BLOQUANTE: SHA256 ne correspond pas pour $file"
    echo "  Attendu: $expected"
    echo "  Obtenu:  $actual"
    exit 1
  fi
  echo "  SHA256 $file : OK"
}
echo "Vérification SHA256..."
for entree in "${MIGRATIONS[@]}"; do
  version="${entree%%|*}"; reste="${entree#*|}"
  fichier="${reste%%|*}"; sha="${reste#*|}"
  verify_sha256 "$fichier" "$sha"
done

# --- Contrôle bloquant 4 : collisions de numérotation --------------------------
COLLISION=$(ls "$MIGRATIONS_DIR"/007[1-9]_*.sql "$MIGRATIONS_DIR"/008[0-9]_*.sql 2>/dev/null | grep -vc "supplier\|reception_validation_manager_only" || true)
if [ "${COLLISION:-0}" -gt 0 ]; then
  echo "ERREUR BLOQUANTE: collision de numérotation — fichiers 0071-0082 non-authorisés présents."
  exit 1
fi
echo "Collision de numérotation 0071-0082 : aucune"

# --- Contrôle bloquant 5 : anciennes versions supplier 0066-0068 ---------------
for old in 0066_supplier 0067_supplier 0068_supplier; do
  if ls "$MIGRATIONS_DIR/${old}"* &>/dev/null; then
    echo "ERREUR BLOQUANTE: ancienne migration supplier $old* subsistante (risque de double application). Renommage en 0071-0073 requis."
    exit 1
  fi
done
echo "Anciennes versions supplier 0066-0068 : absentes (OK)"

# --- Connexion PostgreSQL (convention scripts/psql-write-staging.sh) ---------
# Mot de passe lu dans ~/.pgpass (entrée postgres.<ref>) sinon PGPASSWORD.
# Jamais affiché : toute sortie psql est filtrée par sed pour masquer.
POOLER_HOST="${SUPABASE_DB_HOST:-aws-0-eu-west-1.pooler.supabase.com}"
DB_PASSWORD=""
PGPASSFILE="${PGPASSFILE:-$HOME/.pgpass}"
if [ -f "$PGPASSFILE" ]; then
  DB_PASSWORD="$(grep -E "^[^:]*:[^:]*:[^:]*:postgres\.${PROJECT_REF_EXPECTED}:" "$PGPASSFILE" | head -1 | sed -E 's/^[^:]*:[^:]*:[^:]*:[^:]*://')" || true
fi
if [ -z "$DB_PASSWORD" ]; then
  DB_PASSWORD="${PGPASSWORD:-}"
fi
if [ -z "$DB_PASSWORD" ]; then
  echo "ERREUR: aucun mot de passe DB (ni entrée postgres.${PROJECT_REF_EXPECTED} dans $PGPASSFILE, ni PGPASSWORD)."
  exit 1
fi
if ! command -v psql &>/dev/null; then
  echo "ERREUR: psql introuvable. Installez PostgreSQL client."
  exit 1
fi

psql_staging() {
  PGPASSWORD="$DB_PASSWORD" psql \
    --host="$POOLER_HOST" --port=5432 --dbname=postgres \
    --username="postgres.${PROJECT_REF_EXPECTED}" --no-password \
    -v ON_ERROR_STOP=1 "$@" 2>&1 | sed -e "s/${DB_PASSWORD}/***/g"
}
psql_q() { psql_staging -t -A -c "$1"; }

echo "Connexion DB : pooler STAGING (mot de passe masqué)"

# --- Sondes d'état DB (déjà appliquée ? contenu identique ?) --------------------
# Chaque sonde renvoie "present:marker" (1/0). Décision :
#   "1:1" → déjà appliquée avec marqueur conforme → SAUTER ;
#   "0:0" → absente → APPLIQUER ;
#   autre → état incohérent (appliquée avec contenu différent / partiel) → ARRÊT.
probe_0059() {
  psql_q "select (select count(*) from pg_tables where schemaname='public' and tablename='supplier_credit_note_usages')
        || ':' ||
        (select count(*) from pg_trigger where tgname='trg_supplier_returns_tenant' and not tgisinternal);"
}
probe_0060() {
  psql_q "select (select count(*) from pg_tables where schemaname='public' and tablename='supplier_documents')
        || ':' ||
        (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
          where n.nspname='public' and p.proname='apply_supplier_credit_note_usage');"
}
probe_0063() {
  psql_q "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
          where n.nspname='public' and p.proname='receive_purchase_order_v2'
            and p.prosrc like '%v_dni_already_handled%';"
}
probe_0071() {
  psql_q "select count(*) from pg_trigger where tgname='trg_guard_supplier_bl_item_overdelivery' and not tgisinternal;"
}
probe_0072() {
  psql_q "select count(*) from pg_tables where schemaname='public' and tablename='supplier_invoice_items';"
}
probe_0073() {
  psql_q "select (select count(*) from information_schema.columns
                  where table_name='supplier_returns' and column_name='linked_bl_id')
        || ':' ||
        (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
          where n.nspname='public' and p.proname='validate_supplier_return'
            and p.prosrc like '%pg_advisory_xact_lock%');"
}
probe_0074() {
  psql_q "select count(*) from information_schema.columns
          where table_name='supplier_delivery_note_items' and column_name='tva_pct';"
}
probe_0075() {
  psql_q "select count(*) from information_schema.columns
          where table_name='supplier_invoices' and column_name='delivery_note_id';"
}
probe_0076() {
  psql_q "select count(*) from pg_tables where schemaname='public' and tablename='supplier_payments';"
}
probe_0077() {
  psql_q "select count(*) from pg_tables where schemaname='public' and tablename='supplier_invoice_receptions';"
}
probe_0079() {
  psql_q "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
          where n.nspname='public' and p.proname='creer_commande_directe_depuis_bl';"
}
probe_0080() {
  psql_q "select count(*) from pg_tables where schemaname='public' and tablename='supplier_audit_events';"
}
probe_0081() {
  psql_q "select count(*) from information_schema.columns
          where table_name='stock_movements' and column_name='reception_item_id';"
}
probe_0082() {
  psql_q "select count(*) from information_schema.columns
          where table_name='supplier_documents' and column_name='archive_le';"
}

# --- Application d'une migration + enregistrement --------------------------------
apply_one() {
  local version="$1" fichier="$2"
  echo ""
  echo ">>> Application de $fichier"
  psql_staging -f "$MIGRATIONS_DIR/$fichier" >/dev/null
  # Enregistrement traçable (convention scripts/psql-write-staging.sh)
  psql_staging -c "insert into supabase_migrations.schema_migrations (version, name, statements)
                   values ('$version', '$fichier', array[]::text[])
                   on conflict (version) do nothing;" >/dev/null
  echo ">>> $fichier appliquée et enregistrée dans supabase_migrations.schema_migrations."
}

echo ""
echo "=== SONDES D'ÉTAT DB ==="

probe_for() {
  case "$1" in
    0059) probe_0059 ;;
    0060) probe_0060 ;;
    0063) probe_0063 ;;
    0071) probe_0071 ;;
    0072) probe_0072 ;;
    0073) probe_0073 ;;
    0074) probe_0074 ;;
    0075) probe_0075 ;;
    0076) probe_0076 ;;
    0077) probe_0077 ;;
    0079) probe_0079 ;;
    0080) probe_0080 ;;
    0081) probe_0081 ;;
    0082) probe_0082 ;;
    *) echo "ERREUR: version inconnue $1" >&2; exit 1 ;;
  esac
}

for entree in "${MIGRATIONS[@]}"; do
  version="${entree%%|*}"; reste="${entree#*|}"
  fichier="${reste%%|*}"
  etat="$(probe_for "$version")"
  case "$version" in
    0063|0071|0072|0074|0075|0076|0077|0079|0080|0081|0082)
      # sonde simple : 1 = marqueur/objet présent, 0 = absent
      if [ "$etat" = "1" ]; then
        echo "$version : déjà appliquée (marqueur conforme) — SAUTÉE"
        continue
      fi
      if [ "$etat" = "0" ]; then
        apply_one "$version" "$fichier"
        continue
      fi
      echo "ERREUR BLOQUANTE: $version état incohérent (sortie sonde: '$etat'). Intervention manuelle requise."
      exit 1
      ;;
    *)
      # sonde double : "present:marker"
      if [ "$etat" = "1:1" ]; then
        echo "$version : déjà appliquée (objets + marqueurs conformes) — SAUTÉE"
        continue
      fi
      if [ "$etat" = "0:0" ]; then
        apply_one "$version" "$fichier"
        continue
      fi
      echo "ERREUR BLOQUANTE: $version état incohérent (sortie sonde: '$etat') — déjà présente avec un contenu différent ou application partielle. Intervention manuelle requise."
      exit 1
      ;;
  esac
done

echo ""
echo "=== MIGRATIONS ACHATS PRO TRAITÉES (0059, 0060, 0063, 0071-0077, 0079-0082) ==="
echo "Exécutez maintenant scripts/postcheck-staging-achats-pro.sh pour vérification."
