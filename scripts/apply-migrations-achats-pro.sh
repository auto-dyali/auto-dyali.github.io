#!/bin/bash
# =============================================================================
# APPLICATION CONTRÔLÉE DES MIGRATIONS — AUTO DYALI / ACHATS PRO / STAGING
# Applique uniquement les migrations 0071, 0072, 0073 dans l'ordre.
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
MIGRATION_0071="0071_supplier_bl_overdelivery_guard_PREPARED_NOT_APPLIED.sql"
MIGRATION_0072="0072_supplier_invoice_items_PREPARED_NOT_APPLIED.sql"
MIGRATION_0073="0073_supplier_return_quantity_guard_PREPARED_NOT_APPLIED.sql"

# --- SHA256 attendus (après renumérotation 0066-0068 → 0071-0073, commentaires mis à jour) ---
SHA256_0071="a6fdcd611ff5b062f8c2f123a34b755626481f1b48423428f1999988f8906a41"
SHA256_0072="16376454d009a8ba6a54141d616a8f6fdc85aea3ef684e708b44c8179d2564e1"
SHA256_0073="154f59b5347e1b6847250e114e0ab77ac3df03dd6add11ce218ed22ba1d295d6"

echo "=== APPLICATION MIGRATIONS ACHATS PRO — STAGING ==="
echo "Project ref cible : $PROJECT_REF_EXPECTED"
echo "Ordre : 0071 → 0072 → 0073"
echo ""

# --- Vérification de la cible STAGING ---
if [[ "$SUPABASE_URL" != *"yocufscgninxiihwiepa"* ]]; then
  echo "ERREUR BLOQUANTE: La cible n'est pas le projet STAGING yocufscgninxiihwiepa."
  echo "SUPABASE_URL actuel: $SUPABASE_URL"
  exit 1
fi
echo "Cible STAGING vérifiée : yocufscgninxiihwiepa"

# --- Vérification des fichiers de migration ---
for f in "$MIGRATION_0071" "$MIGRATION_0072" "$MIGRATION_0073"; do
  if [ ! -f "$MIGRATIONS_DIR/$f" ]; then
    echo "ERREUR: Fichier de migration introuvable : $MIGRATIONS_DIR/$f"
    exit 1
  fi
done
echo "Fichiers de migration : OK (0071, 0072, 0073 présents)"

# --- Vérification SHA256 ---
verify_sha256() {
  local file="$1"
  local expected="$2"
  local actual
  if command -v sha256sum &>/dev/null; then
    actual=$(sha256sum "$MIGRATIONS_DIR/$file" | cut -d' ' -f1)
  elif command -v shasum &>/dev/null; then
    actual=$(shasum -a 256 "$MIGRATIONS_DIR/$file" | cut -d' ' -f1)
  else
    echo "AVERTISSEMENT: sha256sum/shasum non disponible, vérification SHA256 ignorée."
    return 0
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
verify_sha256 "$MIGRATION_0071" "$SHA256_0071"
verify_sha256 "$MIGRATION_0072" "$SHA256_0072"
verify_sha256 "$MIGRATION_0073" "$SHA256_0073"

# --- Vérification de collision de numérotation ---
COLLISION=$(ls "$MIGRATIONS_DIR"/007[1-3]_*.sql 2>/dev/null | grep -v "supplier" | wc -l)
if [ "$COLLISION" -gt 0 ]; then
  echo "ERREUR BLOQUANTE: Collision de numérotation détectée (0071-0073 non-supplier)."
  exit 1
fi
echo "Collision de numérotation : Aucune"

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
  apply_migration_psql "$MIGRATION_0071" "0071 (garde-fou surdébit BL)"
  apply_migration_psql "$MIGRATION_0072" "0072 (lignes facture fournisseur)"
  apply_migration_psql "$MIGRATION_0073" "0073 (garde-fou quantité retour)"
else
  apply_migration_supabase "$MIGRATION_0071" "0071 (garde-fou surdébit BL)"
  apply_migration_supabase "$MIGRATION_0072" "0072 (lignes facture fournisseur)"
  apply_migration_supabase "$MIGRATION_0073" "0073 (garde-fou quantité retour)"
fi

echo ""
echo "=== MIGRATIONS 0071, 0072, 0073 APPLIQUÉES AVEC SUCCÈS ==="
echo "Exécutez maintenant le postcheck pour vérifier."
