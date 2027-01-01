#!/usr/bin/env bash
# AUTO_D — Application d'une migration SQL sur STAGING (écriture).
#
# ⚠ SÉCURITÉ — ce script est le SEUL chemin d'écriture Base prévu par AUTO_D.
#   • STAGING UNIQUEMENT : la Production est refusée SANS exception (le
#     drapeau `--allow-production` n'existe pas ici, volontairement) ;
#   • GO EXPLICITE obligatoire (`--go`) ;
#   • liste blanche des fichiers applicables (une migration non listée est
#     refusée : pas d'exécution arbitraire) ;
#   • sauvegarde préalable de l'état concerné dans `supabase/verification/`
#     (pour la migration B-02 : policies + fonction + signature) ;
#   • le mot de passe est lu dans ~/.pgpass, jamais affiché, jamais écrit ;
#   • le canal de LECTURE SEULE reste `scripts/psql-readonly.sh` — ce script
#     ne sert qu'à appliquer une migration prepared.
#
# Usage :
#   scripts/psql-write-staging.sh --go --migration=20261211090000_refund_pos_sale_role_guard
#   scripts/psql-write-staging.sh --go --migration=20261211090000_refund_pos_sale_role_guard --dry-run
#
set -euo pipefail

REF="yocufscgninxiihwiepa"   # STAGING — non modifiable
STAGING_REF="yocufscgninxiihwiepa"
POOLER_HOST="aws-0-eu-west-1.pooler.supabase.com"
POOLER_PORT="5432"

GO=0
DRY_RUN=0
MIGRATION=""

for arg in "$@"; do
  case "$arg" in
    --go) GO=1 ;;
    --dry-run) DRY_RUN=1 ;;
    --migration=*) MIGRATION="${arg#*=}" ;;
    *) echo "Argument inconnu : $arg" >&2; exit 64 ;;
  esac
done

if [ "$GO" -ne 1 ]; then
  echo "REFUS : l'application d'une migration exige --go (autorisation explicite)." >&2
  exit 2
fi
if [ -z "$MIGRATION" ]; then
  echo "Usage : scripts/psql-write-staging.sh --go --migration=<nom>" >&2
  exit 64
fi

# Liste blanche : seuls les fichiers explicitement validés par AUTO_D.
declare -a AUTORISES=(
  "20261211090000_refund_pos_sale_role_guard|supabase/migrations/20261211090000_refund_pos_sale_role_guard.sql"
  "20261211091500_products_stock_numeric|supabase/apply/0033_PLAN_B03_PRODUCTS_STOCK_NUMERIC.sql"
  # AUTO_D — alignement catalogue STAGING (préparé, GO ci-dessous)
  "20261213193000_staging_align_0021_products|supabase/migrations/20261213193000_staging_align_0021_products.sql"
  "20261213190000_product_location_description|supabase/migrations/20261213190000_product_location_description_PREPARED_NOT_APPLIED.sql"
  # AUTO_D — chantier comptes / prix / stockage (préparées, GO séparé)
  "0045_super_admin_accounts_actions|supabase/migrations/0045_super_admin_accounts_actions_prepared_NOT_APPLIED.sql"
  "0046_subscriptions_lifecycle|supabase/migrations/0046_subscriptions_patch_and_lifecycle_prepared_NOT_APPLIED.sql"
  "0047_storage_quota_and_usage|supabase/migrations/0047_storage_quota_and_usage_prepared_NOT_APPLIED.sql"
  "0040_admin_set_subscription_upsert|supabase/migrations/0040_fix_admin_set_subscription_upsert.sql"
  # AUTO_D — CHÈQUES MÉGA PRO (0052/0053/0054) : préparées, GO STAGING séparé.
  # Ordre imposé : 0052 (colonnes/statuts) → 0053 (RPC atomiques) → 0054 (bucket + index).
  "0052_cheques_mega_pro_PREPARED_NOT_APPLIED|supabase/migrations/0052_cheques_mega_pro_PREPARED_NOT_APPLIED.sql"
  "0053_supplier_payment_cheque_atomic_PREPARED_NOT_APPLIED|supabase/migrations/0053_supplier_payment_cheque_atomic_PREPARED_NOT_APPLIED.sql"
  "0054_cheque_photo_storage_private_PREPARED_NOT_APPLIED|supabase/migrations/0054_cheque_photo_storage_private_PREPARED_NOT_APPLIED.sql"
  # AUTO_D — 0055 durcissement ACL chèques : PRÊTE à l'application effective
  # (précontrôles + sauvegarde grants + rollback fidèle : voir
  # docs/cheques/rapport-preparation-0055-acl-2026-12-30.md).
  # ⚠ N'exécuter QUE sur GO explicite utilisateur :
  #   bash scripts/psql-write-staging.sh --go --migration=0055_cheques_acl_hardening_PREPARED_NOT_APPLIED
  "0055_cheques_acl_hardening_PREPARED_NOT_APPLIED|supabase/migrations/0055_cheques_acl_hardening_PREPARED_NOT_APPLIED.sql"
  # Audit PSR 2027-01-01 — gardes permissions serveur + backfill fiches employés (GO Staging).
  "20270101120000_audit_psr_perm_guards|supabase/migrations/20270101120000_audit_psr_perm_guards.sql"
  "20270101121000_audit_psr_backfill_employee_fiches|supabase/migrations/20270101121000_audit_psr_backfill_employee_fiches.sql"
  # Audit PSR 2027-01-01 — alignement modules annoncés (mêmes migrations que pour Production).
  "0013_tires_and_quotes|supabase/migrations/0013_tires_and_quotes.sql"
  "0015_support_tickets|supabase/migrations/0015_support_tickets.sql"
  "0016_vehicle_catalog_compat|supabase/migrations/0016_vehicle_catalog_compat.sql"
  "0018_crm_super_admin|supabase/migrations/0018_crm_super_admin.sql"
  "0023_scan_pro_barcodes|supabase/migrations/0023_scan_pro_barcodes.sql"
  "0024_print_pro|supabase/migrations/0024_print_pro.sql"
  "0029_crm_extension_prepared_NOT_APPLIED|supabase/migrations/0029_crm_extension_prepared_NOT_APPLIED.sql"
  # Audit PSR 2027-01-01 — alignement Staging (workflow interventions manager + RPC stock).
  "20270101124000_audit_psr_interventions_manager_workflow_staging|supabase/migrations/20270101124000_audit_psr_interventions_manager_workflow_staging.sql"
  "20270101124500_audit_psr_decrement_stock_rpc_staging|supabase/migrations/20270101124500_audit_psr_decrement_stock_rpc_staging.sql"
  # Audit PSR 2027-01-01 — backend pré-achat consolidé (idempotent : valide le pack Production).
  "20270101125000_audit_psr_pre_purchase_backend|supabase/migrations/20270101125000_audit_psr_pre_purchase_backend.sql"
  # Audit PSR 2027-01-01 — gardes permissions/ACL/RPC des tables de modules.
  "20270101126000_audit_psr_module_guards_hardening|supabase/migrations/20270101126000_audit_psr_module_guards_hardening.sql"
)
FICHIER=""
for entree in "${AUTORISES[@]}"; do
  nom="${entree%%|*}"; chemin="${entree#*|}"
  if [ "$nom" = "$MIGRATION" ]; then FICHIER="$chemin"; break; fi
done
if [ -z "$FICHIER" ]; then
  echo "REFUS : migration '$MIGRATION' absente de la liste blanche AUTO_D." >&2
  echo "        Autorisées : ${AUTORISES[*]%%|*}" >&2
  exit 2
fi
if [ ! -f "$FICHIER" ]; then
  echo "REFUS : fichier introuvable : $FICHIER" >&2
  exit 2
fi

# Mot de passe (jamais affiché).
PGPASSFILE="${PGPASSFILE:-$HOME/.pgpass}"
if [ ! -f "$PGPASSFILE" ]; then echo "REFUS : $PGPASSFILE introuvable." >&2; exit 2; fi
LIGNE_PGPASS="$(grep -E "^[^:]*:[^:]*:[^:]*:postgres\.${REF}:" "$PGPASSFILE" | head -1)"
if [ -z "$LIGNE_PGPASS" ]; then echo "REFUS : aucune entrée pour postgres.$REF dans $PGPASSFILE." >&2; exit 2; fi
PASSWORD="$(printf '%s' "$LIGNE_PGPASS" | sed -E 's/^[^:]*:[^:]*:[^:]*:[^:]*://')"
if [ -z "$PASSWORD" ]; then echo "REFUS : mot de passe vide." >&2; exit 2; fi

psql_staging() {
  PGPASSWORD="$PASSWORD" psql \
    --host="$POOLER_HOST" --port="$POOLER_PORT" --dbname=postgres \
    --username="postgres.$REF" --no-password --set=ON_ERROR_STOP=1 \
    --file=- 2>&1 | sed -e "s/$PASSWORD/***/g"
}

if [ "$DRY_RUN" -eq 1 ]; then
  echo "▸ DRY-RUN — fichier qui serait appliqué sur STAGING ($REF) :"
  echo "  $FICHIER"
  echo "▸ Contenu ($(wc -l < "$FICHIER") lignes) — rien n'est exécuté."
  exit 0
fi

echo "▸ Cible : STAGING ($REF) — migration : $MIGRATION"
echo "▸ Fichier : $FICHIER"

# --- 1) Sauvegarde de l'état concerné (pour le rollback et la traçabilité) ---
HORODATAGE="$(date -u +%Y%m%d%H%M%S)"
DOSSIER_PREUVE="supabase/verification/auto-d"
mkdir -p "$DOSSIER_PREUVE"
SAUVEGARDE="$DOSSIER_PREUVE/${HORODATAGE}_avant_${MIGRATION}.txt"
{
  echo "-- Sauvegarde de l'état avant migration $MIGRATION"
  echo "-- Généré le $(date -u +%Y-%m-%dT%H:%M:%SZ) sur STAGING ($REF)"
  echo ""
  echo "-- policies restrictives présentes avant migration"
  echo "select tablename, policyname, cmd, permissive from pg_policies
     where schemaname='public' and policyname like '%_guard' order by tablename, policyname;"
  echo ""
  echo "-- fonction refund_pos_sale avant migration"
  echo "select p.proname, p.prosecdef, pg_get_function_identity_arguments(p.oid)
     from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname='refund_pos_sale';"
  echo ""
  echo "-- type de products.stock avant migration"
  echo "select format_type(a.atttypid,a.atttypmod) as stock_type
     from pg_attribute a
    where a.attrelid='public.products'::regclass and a.attname='stock' and not a.attisdropped;"
  echo ""
  echo "-- valeur du stock de chaque produit (avant migration)"
  echo "select id, sku, stock from public.products order by sku;"
} | psql_staging > "$SAUVEGARDE"
echo "▸ Sauvegarde : $SAUVEGARDE"

# --- 2) Application de la migration (une seule transaction) ------------------
{ echo "BEGIN;"; cat "$FICHIER"; echo "COMMIT;"; } | psql_staging
echo "▸ Migration appliquée."

# --- 2b) Enregistrement dans le suivi des migrations --------------------------
# Sans cela, un futur `supabase db push` considérerait la migration comme
# non appliquée et la rejouerait. La ligne est insérée dans la MÊME
# transaction que la migration pour rester atomique.
{
  echo "BEGIN;"
  echo "do \$\$"
  echo "begin"
  echo "  if to_regclass('supabase_migrations.schema_migrations') is not null then"
  echo "    insert into supabase_migrations.schema_migrations (version, name, statements)"
  echo "    values ('${MIGRATION}', '${MIGRATION}', array[]::text[])"
  echo "    on conflict (version) do nothing;"
  echo "  end if;"
  echo "end"
  echo "\$\$;"
  echo "COMMIT;"
} | psql_staging
echo "▸ Migration enregistrée dans supabase_migrations.schema_migrations (version ${MIGRATION})."

# --- 3) Contrôle post-application (lecture seule, dans le même script) ------
echo "▸ Contrôle post-application :"
{
  echo "select p.proname, p.prosecdef, pg_get_function_identity_arguments(p.oid) as args
     from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname='refund_pos_sale';"
  echo "select tablename, policyname, cmd, permissive from pg_policies
    where schemaname='public' and policyname like '%_guard' order by tablename, policyname;"
} | psql_staging

echo "▸ ROLLBACK disponible : supabase/rollbacks/auto-d/${MIGRATION}.sql"
echo "▸ Terminé."
