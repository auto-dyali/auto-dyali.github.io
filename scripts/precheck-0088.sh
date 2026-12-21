#!/usr/bin/env bash
# =============================================================================
# CHANTIER ACHATS PRO — PRÉCONTRÔLE MIGRATION 0088
# Vérifie, en lecture seule sur STAGING (yocufscgninxiihwiepa), que l'on peut
# appliquer en toute sécurité la migration 0088_fix_supplier_invoice_reception_uuid.sql.
# Aucune écriture n'est effectuée.
# =============================================================================

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

PROJECT_REF_EXPECTED="yocufscgninxiihwiepa"
PROJECT_REF_FORBIDDEN="nxmsqqoflskfajqrqddw"
MIGRATIONS_DIR="supabase/migrations"
SQL_FILE="$MIGRATIONS_DIR/0088_fix_supplier_invoice_reception_uuid.sql"
EXPECTED_SHA256="d5302b24d4a585fcbc1741a8c6e661853d373154b0d430af7a307c30e469bd1d"

# Lecture de l'URL Supabase depuis .env.local (convention du dépôt)
if [ -f .env.local ]; then
  SUPABASE_URL="$(grep -E '^NEXT_PUBLIC_SUPABASE_URL=' .env.local | head -1 | cut -d= -f2-)"
fi

echo "=== PRÉCONTRÔLE MIGRATION 0088 — ACHATS PRO ==="
echo "Cible attendue : STAGING ($PROJECT_REF_EXPECTED)"
echo "Cible interdite : PRODUCTION ($PROJECT_REF_FORBIDDEN)"
echo ""

# --- 1. Vérifier que la cible est STAGING ---
if [[ "$SUPABASE_URL" == *"$PROJECT_REF_FORBIDDEN"* ]]; then
  echo "ERREUR BLOQUANTE : la cible est PRODUCTION ($PROJECT_REF_FORBIDDEN). Arrêt." >&2
  exit 2
fi
if [[ "$SUPABASE_URL" != *"$PROJECT_REF_EXPECTED"* ]]; then
  echo "ERREUR BLOQUANTE : la cible n'est pas STAGING ($PROJECT_REF_EXPECTED)." >&2
  echo "Trouvé : ${SUPABASE_URL:-'(vide)'}" >&2
  exit 2
fi
echo "Cible STAGING vérifiée : $SUPABASE_URL"

# --- 2. Vérifier le fichier SQL et son SHA256 ---
if [ ! -f "$SQL_FILE" ]; then
  echo "ERREUR BLOQUANTE : fichier introuvable : $SQL_FILE" >&2
  exit 2
fi
SHA_ACTUEL="$(shasum -a 256 "$SQL_FILE" | cut -d' ' -f1)"
if [ "$SHA_ACTUEL" != "$EXPECTED_SHA256" ]; then
  echo "ERREUR BLOQUANTE : SHA256 non conforme pour $SQL_FILE" >&2
  echo "  Attendu : $EXPECTED_SHA256" >&2
  echo "  Actuel  : $SHA_ACTUEL" >&2
  exit 2
fi
echo "SHA256 OK : $SHA_ACTUEL"

# --- 3. Vérifier la fonction déployée (lecture seule) ---
if ! command -v psql >/dev/null 2>&1; then
  echo "ERREUR BLOQUANTE : psql introuvable." >&2
  exit 2
fi
PGPASSFILE="${PGPASSFILE:-$HOME/.pgpass}"
if [ ! -f "$PGPASSFILE" ]; then
  echo "ERREUR BLOQUANTE : $PGPASSFILE introuvable." >&2
  exit 2
fi
DB_PASSWORD="$(grep -E ":postgres\.${PROJECT_REF_EXPECTED}:" "$PGPASSFILE" | head -1 | sed -E 's/^[^:]*:[^:]*:[^:]*:[^:]*://')"
if [ -z "$DB_PASSWORD" ]; then
  echo "ERREUR BLOQUANTE : aucun mot de passe pour postgres.${PROJECT_REF_EXPECTED} dans $PGPASSFILE." >&2
  exit 2
fi
export PGPASSWORD="$DB_PASSWORD"

psql_staging() {
  PGPASSWORD="$DB_PASSWORD" psql \
    --host="aws-0-eu-west-1.pooler.supabase.com" --port=5432 \
    --username="postgres.${PROJECT_REF_EXPECTED}" --dbname=postgres --no-password \
    -v ON_ERROR_STOP=1 "$@" 2>&1 | sed -e "s/${DB_PASSWORD}/***/g"
}

echo ""
echo "=== Analyse de la fonction déployée creer_facture_fournisseur ==="
FUNC_SRC="$(psql_staging -t -A -c "select prosrc from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='creer_facture_fournisseur';")"

if [ -z "$FUNC_SRC" ]; then
  echo "ERREUR BLOQUANTE : fonction creer_facture_fournisseur introuvable sur STAGING." >&2
  exit 2
fi
echo "Fonction creer_facture_fournisseur présente sur STAGING."

# Vérifier le bug 1 : (p_payload->'reception_ids')::jsonb ->> 0 sans cast uuid
if echo "$FUNC_SRC" | grep -q "p_payload->'reception_ids')::jsonb ->> 0"; then
  echo "BUG 1 CONFIRMÉ : reception_id inséré en texte sans cast ::uuid."
else
  echo "BUG 1 ABSENT : la ligne INSERT contient déjà un cast uuid."
fi

# Vérifier le bug 2 : (jsonb_array_elements(...))::uuid sans #>> '{}'
if echo "$FUNC_SRC" | grep -q "jsonb_array_elements(coalesce(p_payload->'reception_ids','[]'::jsonb)))::uuid"; then
  echo "BUG 2 CONFIRMÉ : boucle receptions castée directement jsonb->uuid sans #>> '{}'."
else
  echo "BUG 2 ABSENT : la boucle utilise déjà le cast sécurisé."
fi

# --- 4. Vérifier que 0088 n'est pas déjà appliquée avec un contenu différent ---
MIG_TABLE="supabase_migrations.schema_migrations"
if psql -t -A -c "select 1 from $MIG_TABLE where version='0088'" | grep -q 1; then
  EXISTING="$(psql -t -A -c "select prosrc from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='creer_facture_fournisseur';")"
  DEPLOYED_BODY="$(sed -n '/as \$\$/,/^\$\$/p' "$SQL_FILE" | sed '1d;$d')"
  EXISTING_BODY="$(echo "$EXISTING" | sed '1d;$d')"
  if [ "$EXISTING_BODY" = "$DEPLOYED_BODY" ]; then
    echo "NOTE : migration 0088 déjà appliquée avec un contenu identique (rien à faire)."
  else
    echo "ERREUR BLOQUANTE : migration 0088 déjà appliquée avec un contenu différent." >&2
    exit 2
  fi
else
  echo "Migration 0088 non encore appliquée : prête à être appliquée."
fi

echo ""
echo "=== PRÉCONTRÔLE TERMINÉ — Cible STAGING validée, fichier et fonction vérifiés ==="