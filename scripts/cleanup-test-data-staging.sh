#!/bin/bash
# =============================================================================
# NETTOYAGE DONNÉES DE TEST — AUTO DYALI / ACHATS PRO / STAGING
# Supprime les données de test créées lors de la campagne E2E.
# NE JAMAIS afficher les secrets dans les logs.
# S'arrête à la première erreur (set -euo pipefail).
# =============================================================================

set -euo pipefail

: "${SUPABASE_URL:?ERREUR: SUPABASE_URL non définie}"

PROJECT_REF_EXPECTED="yocufscgninxiihwiepa"
PROJECT_REF_FORBIDDEN="nxmsqqoflskfajqrqddw"

RUN_PREFIX="${RUN_PREFIX:-T_}"

echo "=== NETTOYAGE DONNÉES DE TEST — STAGING ==="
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

psql_staging() {
  PGPASSWORD="$DB_PASSWORD" psql \
    --host="$POOLER_HOST" --port=5432 --dbname=postgres \
    --username="postgres.${PROJECT_REF_EXPECTED}" --no-password \
    -v ON_ERROR_STOP=1 "$@" 2>&1 | sed -e "s/${DB_PASSWORD}/***/g"
}

echo "Suppression des données de test (préfixe : $RUN_PREFIX)..."

# Supprimer dans l'ordre inverse des dépendances FK
psql_staging <<'SQL'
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
