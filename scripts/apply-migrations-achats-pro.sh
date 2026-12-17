#!/bin/bash
# =============================================================================
# APPLICATION CONTRÔLÉE DES MIGRATIONS — AUTO DYALI / ACHATS PRO / STAGING
# Applique uniquement les migrations 0066, 0067, 0068 dans l'ordre.
# NE JAMAIS afficher les secrets dans les logs.
# S'arrête à la première erreur (set -euo pipefail).
# CIBLE EXCLUSIVE: projet STAGING yocufscgninxiihwiepa
# =============================================================================

set -euo pipefail

# --- Variables d'environnement requises ---
: "${SUPABASE_URL:?ERREUR: SUPABASE_URL non définie}"
: "${SUPABASE_DB_PASSWORD:?ERREUR: SUPABASE_DB_PASSWORD non définie (mot de passe PostgreSQL/service role)}"
: "${PGPASSWORD:?ERREUR: PGPASSWORD non définie (mot de passe PostgreSQL)}"

PROJECT_REF_EXPECTED="yocufscgninxiihwiepa"
MIGRATIONS_DIR="supabase/migrations"

# --- Ordre d'application (dépendances respectées) ---
MIGRATION_0066="0066_supplier_bl_overdelivery_guard_PREPARED_NOT_APPLIED.sql"
MIGRATION_0067="0067_supplier_invoice_items_PREPARED_NOT_APPLIED.sql"
MIGRATION_0068="0068_supplier_return_quantity_guard_PREPARED_NOT_APPLIED.sql"

echo "=== APPLICATION MIGRATIONS ACHATS PRO — STAGING ==="
echo "Project ref cible : $PROJECT_REF_EXPECTED"
echo "Ordre : 0066 → 0067 → 0068"
echo ""

# --- Vérification des fichiers de migration ---
for f in "$MIGRATION_0066" "$MIGRATION_0067" "$MIGRATION_0068"; do
  if [ ! -f "$MIGRATIONS_DIR/$f" ]; then
    echo "ERREUR: Fichier de migration introuvable : $MIGRATIONS_DIR/$f"
    exit 1
  fi
done
echo "Fichiers de migration : OK (0066, 0067, 0068 présents)"

# --- Vérification de l'outil d'exécution SQL ---
if command -v psql &>/dev/null; then
  SQL_TOOL="psql"
elif [ -x "./node_modules/.bin/supabase" ]; then
  SQL_TOOL="supabase"
else
  echo "ERREUR: Aucun outil SQL disponible (ni psql, ni Supabase CLI)."
  echo "Installez PostgreSQL client (psql) ou Supabase CLI."
  exit 1
fi
echo "Outil SQL : $SQL_TOOL"

# --- Fonction d'application d'une migration via psql ---
apply_migration_psql() {
  local migration_file="$1"
  local migration_name="$2"
  echo ""
  echo ">>> Application de $migration_name ($migration_file)"
  PGPASSWORD="$PGPASSWORD" psql "$SUPABASE_URL" -v ON_ERROR_STOP=1 -f "$MIGRATIONS_DIR/$migration_file"
  echo ">>> $migration_name appliquée avec succès."
}

# --- Fonction d'application d'une migration via Supabase CLI ---
apply_migration_supabase() {
  local migration_file="$1"
  local migration_name="$2"
  echo ""
  echo ">>> Application de $migration_name ($migration_file)"
  ./node_modules/.bin/supabase db push --linked --file "$MIGRATIONS_DIR/$migration_file"
  echo ">>> $migration_name appliquée avec succès."
}

# --- Application dans l'ordre ---
if [ "$SQL_TOOL" = "psql" ]; then
  apply_migration_psql "$MIGRATION_0066" "0066 (garde-fou surdébit BL)"
  apply_migration_psql "$MIGRATION_0067" "0067 (lignes facture fournisseur)"
  apply_migration_psql "$MIGRATION_0068" "0068 (garde-fou quantité retour)"
else
  apply_migration_supabase "$MIGRATION_0066" "0066 (garde-fou surdébit BL)"
  apply_migration_supabase "$MIGRATION_0067" "0067 (lignes facture fournisseur)"
  apply_migration_supabase "$MIGRATION_0068" "0068 (garde-fou quantité retour)"
fi

echo ""
echo "=== MIGRATIONS 0066, 0067, 0068 APPLIQUÉES AVEC SUCCÈS ==="
echo "Exécutez maintenant le postcheck pour vérifier."
