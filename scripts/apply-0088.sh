#!/usr/bin/env bash
# =============================================================================
# CHANTIER ACHATS PRO — APPLICATION MIGRATION 0088
# Applique en une transaction le fichier supabase/migrations/0088_fix_supplier_invoice_reception_uuid.sql.
# Cible : STAGING uniquement.
# =============================================================================

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

PROJECT_REF_EXPECTED="yocufscgninxiihwiepa"
PROJECT_REF_FORBIDDEN="nxmsqqoflskfajqrqddw"
SQL_FILE="supabase/migrations/0088_fix_supplier_invoice_reception_uuid.sql"
EXPECTED_SHA256="d5302b24d4a585fcbc1741a8c6e661853d373154b0d430af7a307c30e469bd1d"

if [ -f .env.local ]; then
  SUPABASE_URL="$(grep -E '^NEXT_PUBLIC_SUPABASE_URL=' .env.local | head -1 | cut -d= -f2-)"
fi

echo "=== APPLICATION MIGRATION 0088 — ACHATS PRO ==="
echo "Cible : STAGING ($PROJECT_REF_EXPECTED)"

# --- Vérifier cible STAGING ---
if [[ "$SUPABASE_URL" == *"$PROJECT_REF_FORBIDDEN"* ]]; then
  echo "ERREUR BLOQUANTE : cible PRODUCTION." >&2
  exit 2
fi
if [[ "$SUPABASE_URL" != *"$PROJECT_REF_EXPECTED"* ]]; then
  echo "ERREUR BLOQUANTE : la cible n'est pas STAGING ($PROJECT_REF_EXPECTED)." >&2
  exit 2
fi

# --- Vérifier fichier et SHA256 ---
if [ ! -f "$SQL_FILE" ]; then
  echo "ERREUR BLOQUANTE : fichier introuvable : $SQL_FILE" >&2
  exit 2
fi
SHA_ACTUEL="$(shasum -a 256 "$SQL_FILE" | cut -d' ' -f1)"
if [ "$SHA_ACTUEL" != "$EXPECTED_SHA256" ]; then
  echo "ERREUR BLOQUANTE : SHA256 non conforme." >&2
  echo "  Attendu : $EXPECTED_SHA256" >&2
  echo "  Actuel  : $SHA_ACTUEL" >&2
  exit 2
fi
echo "SHA256 OK : $SHA_ACTUEL"

# --- Vérifier psql et .pgpass ---
if ! command -v psql >/dev/null 2>&1; then
  echo "ERREUR BLOQUANTE : psql introuvable." >&2
  exit 2
fi
PGPASSFILE="${PGPASSFILE:-$HOME/.pgpass}"
if [ ! -f "$PGPASSFILE" ]; then
  echo "ERREUR BLOQUANTE : $PGPASSFILE introuvable." >&2
  exit 2
fi
DB_PASSWORD="$(grep -E "^[^:]*:[^:]*:[^:]*:postgres\.${PROJECT_REF_EXPECTED}:" "$PGPASSFILE" | head -1 | sed -E 's/^[^:]*:[^:]*:[^:]*:[^:]*://')"
if [ -z "$DB_PASSWORD" ]; then
  echo "ERREUR BLOQUANTE : aucun mot de passe pour postgres.${PROJECT_REF_EXPECTED}." >&2
  exit 2
fi

echo ""
echo "Application de $SQL_FILE..."
PGPASSWORD="$DB_PASSWORD" psql \
  --host="aws-0-eu-west-1.pooler.supabase.com" --port=5432 \
  --username="postgres.${PROJECT_REF_EXPECTED}" --dbname=postgres --no-password \
  -v ON_ERROR_STOP=1 \
  -f "$SQL_FILE" 2>&1 | sed -e "s/${DB_PASSWORD}/***/g"

echo ""
echo "=== MIGRATION 0088 APPLIQUÉE AVEC SUCCÈS ==="