#!/bin/bash
# =============================================================================
# POSTCHECK STAGING — AUTO DYALI / ACHATS PRO
# Vérifie que les migrations 0066, 0067, 0068 ont été correctement appliquées.
# NE JAMAIS afficher les secrets dans les logs.
# S'arrête à la première erreur (set -euo pipefail).
# =============================================================================

set -euo pipefail

: "${SUPABASE_URL:?ERREUR: SUPABASE_URL non définie}"
: "${PGPASSWORD:?ERREUR: PGPASSWORD non définie}"

PROJECT_REF_EXPECTED="yocufscgninxiihwiepa"

echo "=== POSTCHECK STAGING ACHATS PRO ==="
echo ""

if ! command -v psql &>/dev/null; then
  echo "ERREUR: psql introuvable. Installez PostgreSQL client."
  exit 1
fi

# --- Vérification 0066: trigger et fonction de garde-fou BL ---
echo ">>> Vérification 0066 (garde-fou surdébit BL)..."
PGPASSWORD="$PGPASSWORD" psql "$SUPABASE_URL" -t -A -c "
SELECT proname FROM pg_proc 
WHERE proname = 'guard_supplier_bl_item_overdelivery';
" | grep -q 'guard_supplier_bl_item_overdelivery' || {
  echo "ERREUR: Fonction guard_supplier_bl_item_overdelivery introuvable (0066 non appliquée)."
  exit 1
}
PGPASSWORD="$PGPASSWORD" psql "$SUPABASE_URL" -t -A -c "
SELECT tgname FROM pg_trigger 
WHERE tgname = 'trg_guard_supplier_bl_item_overdelivery';
" | grep -q 'trg_guard_supplier_bl_item_overdelivery' || {
  echo "ERREUR: Trigger trg_guard_supplier_bl_item_overdelivery introuvable (0066 non appliquée)."
  exit 1
}
echo "  0066 : OK (fonction + trigger présents)"

# --- Vérification 0067: table supplier_invoice_items ---
echo ">>> Vérification 0067 (lignes facture fournisseur)..."
PGPASSWORD="$PGPASSWORD" psql "$SUPABASE_URL" -t -A -c "
SELECT tablename FROM pg_tables WHERE tablename = 'supplier_invoice_items';
" | grep -q 'supplier_invoice_items' || {
  echo "ERREUR: Table supplier_invoice_items introuvable (0067 non appliquée)."
  exit 1
}
PGPASSWORD="$PGPASSWORD" psql "$SUPABASE_URL" -t -A -c "
SELECT column_name FROM information_schema.columns 
WHERE table_name = 'supplier_invoice_items' AND column_name = 'product_id';
" | grep -q 'product_id' || {
  echo "ERREUR: Colonne product_id manquante sur supplier_invoice_items (0067 incomplète)."
  exit 1
}
echo "  0067 : OK (table + colonnes présentes)"

# --- Vérification 0068: colonnes et fonction validate_supplier_return ---
echo ">>> Vérification 0068 (garde-fou quantité retour)..."
for col in linked_bl_id linked_reception_id; do
  PGPASSWORD="$PGPASSWORD" psql "$SUPABASE_URL" -t -A -c "
    SELECT column_name FROM information_schema.columns 
    WHERE table_name = 'supplier_returns' AND column_name = '$col';
  " | grep -q "$col" || {
    echo "ERREUR: Colonne $col manquante sur supplier_returns (0068 non appliquée)."
    exit 1
  }
done
PGPASSWORD="$PGPASSWORD" psql "$SUPABASE_URL" -t -A -c "
SELECT proname FROM pg_proc WHERE proname = 'validate_supplier_return';
" | grep -q 'validate_supplier_return' || {
  echo "ERREUR: Fonction validate_supplier_return introuvable (0068 non appliquée)."
  exit 1
}
echo "  0068 : OK (colonnes + fonction présentes)"

echo ""
echo "=== POSTCHECK TERMINÉ — Toutes les migrations 0066, 0067, 0068 sont appliquées ==="
