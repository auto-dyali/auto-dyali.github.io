#!/bin/bash
# =============================================================================
# POSTCHECK STAGING — AUTO DYALI / ACHATS PRO
# Vérifie que les migrations 0059, 0060, 0063, 0071-0077, 0079-0082 ont été
# correctement appliquées sur le projet STAGING yocufscgninxiihwiepa.
# La référence PRODUCTION nxmsqqoflskfajqrqddw est refusée sans exception.
# NE JAMAIS afficher les secrets dans les logs (mot de passe masqué).
# S'arrête à la première erreur (set -euo pipefail).
# =============================================================================

set -euo pipefail

: "${SUPABASE_URL:?ERREUR: SUPABASE_URL non définie}"

PROJECT_REF_EXPECTED="yocufscgninxiihwiepa"
PROJECT_REF_FORBIDDEN="nxmsqqoflskfajqrqddw"

echo "=== POSTCHECK STAGING ACHATS PRO ==="
echo ""

# --- Contrôle bloquant : cible STAGING exclusive ------------------------------
if [[ "$SUPABASE_URL" == *"$PROJECT_REF_FORBIDDEN"* ]]; then
  echo "ERREUR BLOQUANTE: référence PRODUCTION $PROJECT_REF_FORBIDDEN détectée. Refus catégorique."
  exit 1
fi
if [[ "$SUPABASE_URL" != *"$PROJECT_REF_EXPECTED"* ]]; then
  echo "ERREUR BLOQUANTE: la cible n'est pas le projet STAGING $PROJECT_REF_EXPECTED."
  exit 1
fi
echo "Cible STAGING vérifiée : $PROJECT_REF_EXPECTED"

if ! command -v psql &>/dev/null; then
  echo "ERREUR: psql introuvable. Installez PostgreSQL client."
  exit 1
fi

# --- Connexion PostgreSQL (convention scripts/psql-write-staging.sh) ----------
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

psql_staging() {
  PGPASSWORD="$DB_PASSWORD" psql \
    --host="$POOLER_HOST" --port=5432 --dbname=postgres \
    --username="postgres.${PROJECT_REF_EXPECTED}" --no-password \
    -v ON_ERROR_STOP=1 "$@" 2>&1 | sed -e "s/${DB_PASSWORD}/***/g"
}
psql_q() { psql_staging -t -A -c "$1"; }

# --- Helper : exigence d'un objet ----------------------------------------------
exiger() {
  local label="$1" sql="$2" version="$3"
  local resultat
  resultat="$(psql_q "$sql")"
  if [ "$resultat" != "1" ]; then
    echo "ERREUR: $label introuvable ($version non appliquée ou incomplète)."
    exit 1
  fi
}

# --- 0059 : workflow BL / réceptions / avoirs ----------------------------------
echo ">>> Vérification 0059 (BL, réceptions, avoirs)..."
exiger "Table supplier_delivery_notes" \
  "select count(*) from pg_tables where schemaname='public' and tablename='supplier_delivery_notes';" "0059"
exiger "Table supplier_receptions" \
  "select count(*) from pg_tables where schemaname='public' and tablename='supplier_receptions';" "0059"
exiger "Table supplier_credit_notes" \
  "select count(*) from pg_tables where schemaname='public' and tablename='supplier_credit_notes';" "0059"
exiger "Table supplier_credit_note_usages" \
  "select count(*) from pg_tables where schemaname='public' and tablename='supplier_credit_note_usages';" "0059"
exiger "Trigger trg_supplier_returns_tenant" \
  "select count(*) from pg_trigger where tgname='trg_supplier_returns_tenant' and not tgisinternal;" "0059"
echo "  0059 : OK (tables BL/réceptions/avoirs + trigger tenant)"

# --- 0060 : documents + stockage + utilisation avoirs ---------------------------
echo ">>> Vérification 0060 (documents, stockage, avoirs)..."
exiger "Table supplier_documents" \
  "select count(*) from pg_tables where schemaname='public' and tablename='supplier_documents';" "0060"
exiger "Fonction apply_supplier_credit_note_usage" \
  "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='apply_supplier_credit_note_usage';" "0060"
exiger "Bucket storage supplier-docs" \
  "select count(*) from storage.buckets where id='supplier-docs';" "0060"
echo "  0060 : OK (table documents + fonction + bucket)"

# --- 0063 : réceptions partielles multiples --------------------------------------
echo ">>> Vérification 0063 (réceptions partielles multiples)..."
exiger "Marqueur v_dni_already_handled dans receive_purchase_order_v2" \
  "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='receive_purchase_order_v2' and p.prosrc like '%v_dni_already_handled%';" "0063"
echo "  0063 : OK (receive_purchase_order_v2 version multi-réceptions)"

# --- 0071 : garde-fou anti-surdébit BL -------------------------------------------
echo ">>> Vérification 0071 (garde-fou surdébit BL)..."
exiger "Fonction guard_supplier_bl_item_overdelivery" \
  "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='guard_supplier_bl_item_overdelivery';" "0071"
exiger "Trigger trg_guard_supplier_bl_item_overdelivery" \
  "select count(*) from pg_trigger where tgname='trg_guard_supplier_bl_item_overdelivery' and not tgisinternal;" "0071"
echo "  0071 : OK (fonction + trigger présents)"

# --- 0072 : lignes produits des factures ------------------------------------------
echo ">>> Vérification 0072 (lignes facture fournisseur)..."
exiger "Table supplier_invoice_items" \
  "select count(*) from pg_tables where schemaname='public' and tablename='supplier_invoice_items';" "0072"
exiger "Colonne supplier_invoice_items.product_id" \
  "select count(*) from information_schema.columns where table_name='supplier_invoice_items' and column_name='product_id';" "0072"
exiger "Politique RLS supplier_invoice_items_tenant" \
  "select count(*) from pg_policies where schemaname='public' and tablename='supplier_invoice_items' and policyname='supplier_invoice_items_tenant';" "0072"
echo "  0072 : OK (table + colonnes + RLS)"

# --- 0073 : garde-fou quantité retour ----------------------------------------------
echo ">>> Vérification 0073 (garde-fou quantité retour)..."
for col in linked_bl_id linked_reception_id; do
  exiger "Colonne supplier_returns.$col" \
    "select count(*) from information_schema.columns where table_name='supplier_returns' and column_name='$col';" "0073"
done
exiger "Marqueur pg_advisory_xact_lock dans validate_supplier_return" \
  "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='validate_supplier_return' and p.prosrc like '%pg_advisory_xact_lock%';" "0073"
echo "  0073 : OK (colonnes + fonction verrouillée)"

# --- 0074 : TVA des lignes BL -----------------------------------------------------
echo ">>> Vérification 0074 (TVA lignes BL)..."
exiger "Colonne supplier_delivery_note_items.tva_pct" \
  "select count(*) from information_schema.columns where table_name='supplier_delivery_note_items' and column_name='tva_pct';" "0074"
echo "  0074 : OK (colonne tva_pct présente)"

# --- 0075 : liens BL/réception des factures ------------------------------------------
echo ">>> Vérification 0075 (liens facture ↔ BL/réception)..."
exiger "Colonne supplier_invoices.delivery_note_id" \
  "select count(*) from information_schema.columns where table_name='supplier_invoices' and column_name='delivery_note_id';" "0075"
exiger "Colonne supplier_invoices.reception_id" \
  "select count(*) from information_schema.columns where table_name='supplier_invoices' and column_name='reception_id';" "0075"
echo "  0075 : OK (liens BL/réception présents)"

# --- 0076 : paiements fournisseurs + solde ---------------------------------------
echo ">>> Vérification 0076 (paiements fournisseurs, solde)..."
exiger "Table supplier_payments" \
  "select count(*) from pg_tables where schemaname='public' and tablename='supplier_payments';" "0076"
exiger "RPC enregistrer_paiement_facture" \
  "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='enregistrer_paiement_facture';" "0076"
exiger "RPC get_supplier_balance" \
  "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='get_supplier_balance';" "0076"
exiger "RPC contre_ecrir_paiement" \
  "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='contre_ecrir_paiement';" "0076"
exiger "Colonne supplier_payments.contre_ecrit_de" \
  "select count(*) from information_schema.columns where table_name='supplier_payments' and column_name='contre_ecrit_de';" "0076"
echo "  0076 : OK (table paiements + contre-écriture + RPC)"

# --- 0077 : facture ↔ plusieurs réceptions ------------------------------------------
echo ">>> Vérification 0077 (facture ↔ réceptions multiples)..."
exiger "Table supplier_invoice_receptions" \
  "select count(*) from pg_tables where schemaname='public' and tablename='supplier_invoice_receptions';" "0077"
exiger "RPC attacher_receptions_a_facture" \
  "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='attacher_receptions_a_facture';" "0077"
echo "  0077 : OK (table de jointure + RPC)"

# --- 0079 : RPC de création transactionnelles ------------------------------------------
echo ">>> Vérification 0079 (RPC création transactionnelles)..."
for fn in creer_bon_commande creer_commande_directe creer_bon_livraison creer_facture_fournisseur creer_retour_fournisseur creer_commande_directe_depuis_bl; do
  exiger "RPC $fn" \
    "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='$fn';" "0079"
done
exiger "Colonne purchase_orders.created_by" \
  "select count(*) from information_schema.columns where table_name='purchase_orders' and column_name='created_by';" "0079"
exiger "Colonne supplier_return_items.discount_pct" \
  "select count(*) from information_schema.columns where table_name='supplier_return_items' and column_name='discount_pct';" "0079"
exiger "Colonne supplier_return_items.tva_pct" \
  "select count(*) from information_schema.columns where table_name='supplier_return_items' and column_name='tva_pct';" "0079"
echo "  0079 : OK (6 RPC + colonnes de traçabilité)"

# --- 0080 : réception Manager uniquement + audit --------------------------------------
echo ">>> Vérification 0080 (réception Manager uniquement, audit)..."
exiger "Table supplier_audit_events" \
  "select count(*) from pg_tables where schemaname='public' and tablename='supplier_audit_events';" "0080"
exiger "Marqueur 'réservée au Manager' dans receive_purchase_order_v2" \
  "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='receive_purchase_order_v2' and p.prosrc like '%réservée au Manager%';" "0080"
echo "  0080 : OK (audit + restriction rôle serveur)"

# --- 0081 : annulation réception + traçabilité directe -----------------------------
echo ">>> Vérification 0081 (annulation réception, contre-passation)..."
exiger "Colonne stock_movements.reception_item_id" \
  "select count(*) from information_schema.columns where table_name='stock_movements' and column_name='reception_item_id';" "0081"
exiger "Colonne supplier_receptions.annulation_de_reception_id" \
  "select count(*) from information_schema.columns where table_name='supplier_receptions' and column_name='annulation_de_reception_id';" "0081"
exiger "RPC annuler_reception" \
  "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='annuler_reception';" "0081"
exiger "Marqueur reception_item_id dans receive_purchase_order_v2 (version 0081)" \
  "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='receive_purchase_order_v2' and p.prosrc like '%reception_item_id%';" "0081"
echo "  0081 : OK (liaison directe + annulation contrôlée)"

# --- 0082 : archivage logique des documents ------------------------------------------
echo ">>> Vérification 0082 (archivage documents)..."
for col in archive_le archive_par archive_motif; do
  exiger "Colonne supplier_documents.$col" \
    "select count(*) from information_schema.columns where table_name='supplier_documents' and column_name='$col';" "0082"
done
echo "  0082 : OK (colonnes d'archivage présentes)"

# --- Traçabilité schema_migrations (informatif) -----------------------------------
echo ""
echo ">>> Entrées supabase_migrations.schema_migrations (informatif) :"
psql_staging -c "select version, name from supabase_migrations.schema_migrations
                 where name like '%supplier%' order by version;" || true

echo ""
echo "=== POSTCHECK TERMINÉ — Migrations 0059, 0060, 0063, 0071-0077, 0079-0082 appliquées ==="
