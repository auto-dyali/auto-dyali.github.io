#!/bin/bash
# =============================================================================
# NETTOYAGE DONNÉES DE TEST — AUTO DYALI / ACHATS PRO / STAGING
# Supprime les données de test créées lors de la campagne E2E.
# NE JAMAIS afficher les secrets dans les logs.
# S'arrête à la première erreur (set -euo pipefail).
# =============================================================================

set -euo pipefail

: "${SUPABASE_URL:?ERREUR: SUPABASE_URL non définie}"
: "${PGPASSWORD:?ERREUR: PGPASSWORD non définie}"

RUN_PREFIX="${RUN_PREFIX:-T_}"

echo "=== NETTOYAGE DONNÉES DE TEST — STAGING ==="
echo ""

if ! command -v psql &>/dev/null; then
  echo "ERREUR: psql introuvable. Installez PostgreSQL client."
  exit 1
fi

echo "Suppression des données de test (préfixe : $RUN_PREFIX)..."

# Supprimer dans l'ordre inverse des dépendances FK
PGPASSWORD="$PGPASSWORD" psql "$SUPABASE_URL" -v ON_ERROR_STOP=1 <<'SQL'
-- Documents liés aux fournisseurs de test
DELETE FROM public.supplier_documents 
WHERE supplier_id IN (
  SELECT id FROM public.suppliers WHERE name LIKE 'T_%_FOURN' 
     OR name LIKE 'T_%_F'
);

-- Utilisations d'avoir
DELETE FROM public.supplier_credit_note_usages 
WHERE credit_note_id IN (
  SELECT id FROM public.supplier_credit_notes cn
  JOIN public.suppliers s ON s.id = cn.supplier_id
  WHERE s.name LIKE 'T_%_FOURN' OR s.name LIKE 'T_%_F'
);

-- Avoirs
DELETE FROM public.supplier_credit_notes 
WHERE supplier_id IN (
  SELECT id FROM public.suppliers WHERE name LIKE 'T_%_FOURN' 
     OR name LIKE 'T_%_F'
);

-- Items de retour
DELETE FROM public.supplier_return_items 
WHERE return_id IN (
  SELECT id FROM public.supplier_returns r
  JOIN public.suppliers s ON s.id = r.supplier_id
  WHERE s.name LIKE 'T_%_FOURN' OR s.name LIKE 'T_%_F'
);

-- Retours
DELETE FROM public.supplier_returns 
WHERE supplier_id IN (
  SELECT id FROM public.suppliers WHERE name LIKE 'T_%_FOURN' 
     OR name LIKE 'T_%_F'
);

-- Factures
DELETE FROM public.supplier_invoices 
WHERE supplier_id IN (
  SELECT id FROM public.suppliers WHERE name LIKE 'T_%_FOURN' 
     OR name LIKE 'T_%_F'
);

-- Items de réception
DELETE FROM public.supplier_reception_items 
WHERE reception_id IN (
  SELECT id FROM public.supplier_receptions r
  JOIN public.supplier_delivery_notes dn ON dn.id = r.delivery_note_id
  JOIN public.suppliers s ON s.id = dn.supplier_id
  WHERE s.name LIKE 'T_%_FOURN' OR s.name LIKE 'T_%_F'
);

-- Réceptions
DELETE FROM public.supplier_receptions 
WHERE delivery_note_id IN (
  SELECT id FROM public.supplier_delivery_notes dn
  JOIN public.suppliers s ON s.id = dn.supplier_id
  WHERE s.name LIKE 'T_%_FOURN' OR s.name LIKE 'T_%_F'
);

-- Items de BL
DELETE FROM public.supplier_delivery_note_items 
WHERE delivery_note_id IN (
  SELECT id FROM public.supplier_delivery_notes dn
  JOIN public.suppliers s ON s.id = dn.supplier_id
  WHERE s.name LIKE 'T_%_FOURN' OR s.name LIKE 'T_%_F'
);

-- BL
DELETE FROM public.supplier_delivery_notes 
WHERE supplier_id IN (
  SELECT id FROM public.suppliers WHERE name LIKE 'T_%_FOURN' 
     OR name LIKE 'T_%_F'
);

-- Items de commande
DELETE FROM public.purchase_order_items 
WHERE purchase_order_id IN (
  SELECT id FROM public.purchase_orders 
  WHERE supplier_id IN (
    SELECT id FROM public.suppliers WHERE name LIKE 'T_%_FOURN' 
       OR name LIKE 'T_%_F'
  )
);

-- Commandes (BC et CD)
DELETE FROM public.purchase_orders 
WHERE supplier_id IN (
  SELECT id FROM public.suppliers WHERE name LIKE 'T_%_FOURN' 
     OR name LIKE 'T_%_F'
);

-- Fournisseurs de test
DELETE FROM public.suppliers 
WHERE name LIKE 'T_%_FOURN' OR name LIKE 'T_%_F';

-- Mouvements de stock liés aux produits de test
DELETE FROM public.stock_movements 
WHERE product_id IN (
  SELECT id FROM public.products WHERE name LIKE 'T_%_A' 
     OR name LIKE 'T_%_B' OR name LIKE 'T_%_P'
);

-- Produits de test
DELETE FROM public.products 
WHERE name LIKE 'T_%_A' OR name LIKE 'T_%_B' OR name LIKE 'T_%_P';
SQL

echo ""
echo "=== NETTOYAGE TERMINÉ ==="
