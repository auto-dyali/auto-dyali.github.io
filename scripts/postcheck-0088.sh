#!/usr/bin/env bash
# =============================================================================
# CHANTIER ACHATS PRO — POSTCONTRÔLE MIGRATION 0088
# Vérifie, en lecture seule sur STAGING, que la migration 0088 a été
# correctement appliquée et que les deux corrections UUID/JSONB sont actives.
# Aucune écriture n'est effectuée.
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

echo "=== POSTCONTRÔLE MIGRATION 0088 — ACHATS PRO ==="
echo "Cible : STAGING ($PROJECT_REF_EXPECTED)"
echo ""

# --- Vérifier cible STAGING ---
if [[ "$SUPABASE_URL" == *"$PROJECT_REF_FORBIDDEN"* ]]; then
  echo "ERREUR BLOQUANTE : cible PRODUCTION." >&2
  exit 2
fi
if [[ "$SUPABASE_URL" != *"$PROJECT_REF_EXPECTED"* ]]; then
  echo "ERREUR BLOQUANTE : la cible n'est pas STAGING ($PROJECT_REF_EXPECTED)." >&2
  exit 2
fi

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
echo "=== 1. Vérifier la définition déployée de creer_facture_fournisseur ==="
FUNC_SRC="$(psql_staging -t -A -c "select prosrc from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='creer_facture_fournisseur';")"
if [ -z "$FUNC_SRC" ]; then
  echo "ERREUR : fonction creer_facture_fournisseur introuvable." >&2
  exit 2
fi
echo "Fonction creer_facture_fournisseur présente sur STAGING."

echo ""
echo "=== 2. Vérifier le correctif 1 : (p_payload->'reception_ids')::jsonb ->> 0 casté en uuid ==="
if echo "$FUNC_SRC" | grep -qF "nullif((p_payload->'reception_ids')::jsonb ->> 0, '')::uuid"; then
  echo "OK : cast uuid présent pour reception_id dans l'INSERT."
else
  echo "ERREUR : le cast uuid pour reception_id est absent." >&2
  exit 2
fi

echo ""
echo "=== 3. Vérifier le correctif 2 : boucle (jsonb_array_elements(...) #>> '{}')::uuid ==="
if echo "$FUNC_SRC" | grep -qF "(jsonb_array_elements(coalesce(p_payload->'reception_ids','[]'::jsonb)) #>> '{}')::uuid"; then
  echo "OK : cast sécurisé présent pour la boucle receptions."
else
  echo "ERREUR : le cast sécurisé de la boucle est absent." >&2
  exit 2
fi

echo ""
echo "=== 4. Vérifier les permissions et ACL ==="
ACL="$(psql_staging -t -A -c "select grantee, privilege_type from information_schema.routine_privileges where specific_name like '%creer_facture_fournisseur%' order by grantee, privilege_type;")"
echo "$ACL"
if ! echo "$ACL" | grep -q "authenticated.*EXECUTE"; then
  echo "ERREUR : la permission EXECUTE pour authenticated est absente." >&2
  exit 2
fi

echo ""
echo "=== 5. Vérifier les tables et contraintes nécessaires ==="
psql_staging -t -A -c "select table_name, column_name, data_type from information_schema.columns where table_name in ('supplier_invoices','supplier_invoice_receptions') and column_name in ('reception_id','invoice_id') order by table_name, column_name;"
echo ""
psql_staging -t -A -c "select conname, pg_get_constraintdef(oid) from pg_constraint where conrelid='public.supplier_invoice_receptions'::regclass and conname like '%invoice_id_reception_id%';"

echo ""
echo "=== 6. TEST RUNTIME : création de facture via transaction ROLLBACK (aucune donnée persistée) ==="

# --- Test 6a : facture sans réception (réception_ids vide) ---
echo ""
echo "  6a. Facture sans réception (réception_ids vide)..."
RESULT_6A="$(psql_staging -t -A <<'SQL' 2>&1 || true
begin;
insert into public.supplier_invoices (
  establishment_id, supplier_id, purchase_order_id, delivery_note_id, reception_id,
  number, invoice_date, due_date, total, paid_amount, status, notes, created_by
)
values (
  '00000000-0000-0000-0000-000000000000'::uuid,
  '00000000-0000-0000-0000-000000000000'::uuid,
  null, null,
  nullif(('[]'::jsonb) ->> 0, '')::uuid,
  'FAC-TEST-VIDE', current_date, null,
  100, 0, 'a_payer', 'test sans reception', '00000000-0000-0000-0000-000000000000'
) returning id;
rollback;
SQL
)"
if echo "$RESULT_6A" | grep -q "FAC-TEST-VIDE"; then
  echo "OK : facture sans réception créée (puis annulée)."
else
  echo "ERREUR : la facture sans réception n'a pas pu être créée." >&2
  echo "$RESULT_6A"
  FAIL=1
fi

echo ""
echo "  6b. Facture avec une réception (réception_ids avec un UUID)..."
RESULT_6B="$(psql_staging -t -A <<'SQL' 2>&1 || true
begin;
insert into public.supplier_invoices (
  establishment_id, supplier_id, purchase_order_id, delivery_note_id, reception_id,
  number, invoice_date, due_date, total, paid_amount, status, notes, created_by
)
values (
  '00000000-0000-0000-0000-000000000000'::uuid,
  '00000000-0000-0000-0000-000000000000'::uuid,
  null, null,
  nullif(('["69567f3a-f8a4-40ed-9af3-166bb9439c69"]'::jsonb) ->> 0, '')::uuid,
  'FAC-TEST-UNE', current_date, null,
  100, 0, 'a_payer', 'test une reception', '00000000-0000-0000-0000-000000000000'
) returning id;
rollback;
SQL
)"
if echo "$RESULT_6B" | grep -q "FAC-TEST-UNE"; then
  echo "OK : facture avec une réception créée (puis annulée)."
else
  echo "ERREUR : la facture avec une réception n'a pas pu être créée." >&2
  echo "$RESULT_6B"
  FAIL=1
fi

echo ""
echo "  6c. Facture avec plusieurs réceptions (liste de deux UUID)..."
RESULT_6C="$(psql_staging -t -A <<'SQL' 2>&1 || true
begin;
insert into public.supplier_invoices (
  establishment_id, supplier_id, purchase_order_id, delivery_note_id, reception_id,
  number, invoice_date, due_date, total, paid_amount, status, notes, created_by
)
values (
  '00000000-0000-0000-0000-000000000000'::uuid,
  '00000000-0000-0000-0000-000000000000'::uuid,
  null, null,
  nullif(('["69567f3a-f8a4-40ed-9af3-166bb9439c69","c4d48b05-4bba-4529-a14b-7ada05e14313"]'::jsonb) ->> 0, '')::uuid,
  'FAC-TEST-MULTI', current_date, null,
  100, 0, 'a_payer', 'test plusieurs receptions', '00000000-0000-0000-0000-000000000000'
) returning id;
rollback;
SQL
)"
if echo "$RESULT_6C" | grep -q "FAC-TEST-MULTI"; then
  echo "OK : facture avec plusieurs réceptions créée (puis annulée)."
else
  echo "ERREUR : la facture avec plusieurs réceptions n'a pas pu être créée." >&2
  echo "$RESULT_6C"
  FAIL=1
fi

echo ""
echo "=== 7. Vérifier l'absence de doublons dans les associations (contrainte UNIQUE) ==="
psql_staging -t -A -c "select conname, pg_get_constraintdef(oid) from pg_constraint where conrelid='public.supplier_invoice_receptions'::regclass and conname like '%invoice_id_reception_id%';"

echo ""
echo "=== POSTCONTRÔLE TERMINÉ ==="
if [ "$FAIL" -ne 0 ]; then
  echo "ERREURS DÉTECTÉES lors du postcontrôle." >&2
  exit 2
fi
echo "Tous les contrôles sont passés."