#!/usr/bin/env bash
# =============================================================================
# AUTO DYALI — Application PRODUCTION de la migration 0072 (VERROUILLÉE).
#
# ⚠ SÉCURITÉ — ce script est le SEUL chemin d'application de 0072 en
#   Production (`nxmsqqoflskfajqrqddw`) :
#   • cible codée en dur ; la Production est refusée sans `--go` ET sans
#     `--confirm-project=nxmsqqoflskfajqrqddw` ;
#   • SHA256 du fichier de migration revérifié AVANT toute écriture
#     (attendu 60605dd9b6132ad8c4b73ead3d86c7a99aef594b74503e8a9aef96332ce0bbbd) ;
#   • pré-contrôle LECTURE SEULE : 0072 pas déjà appliquée (md5 prosrc
#     ecd36d6b1fb2606a94c6e3a6f0aa849c) + ACL `pos_checkout_intervention` ;
#   • SAUVEGARDE FRAÎCHE avant écriture : dump complet horodaté + SHA256
#     (même procédé que la Phase 1B, restauration vérifiée le 2026-12-20) ;
#   • post-contrôle LECTURE SEULE : garde `intervention_payment_incomplete`
#     présente, ACL inchangées, compteurs métier inchangés ;
#   • mot de passe PostgreSQL lu dans ~/.pgpass, jamais affiché ni journalisé ;
#   • aucune suppression, aucune autre objet, aucune donnée modifiée par la
#     migration elle-même (CREATE OR REPLACE d'une seule fonction + ACL).
#
# Usage (après GO explicite uniquement) :
#   supabase/production/chantier-2/c2-prod-0072-apply.sh --go \
#     --confirm-project=nxmsqqoflskfajqrqddw
# =============================================================================
set -euo pipefail

REF="nxmsqqoflskfajqrqddw"   # PRODUCTION — non modifiable
RACINE="$(cd "$(dirname "$0")/../../.." && pwd)"
MIG="$RACINE/supabase/migrations/0072_pos_checkout_intervention_paid_guard_PREPARED_NOT_APPLIED.sql"
EXPECTED_SHA="60605dd9b6132ad8c4b73ead3d86c7a99aef594b74503e8a9aef96332ce0bbbd"
OLD_MD5="ecd36d6b1fb2606a94c6e3a6f0aa849c"
BACKUP_DIR="$HOME/Backups/AUTO-DYALI/CHANTIER-2"

GO=0
CONFIRM=""
for arg in "$@"; do
  case "$arg" in
    --go) GO=1 ;;
    --confirm-project=*) CONFIRM="${arg#*=}" ;;
    *) echo "Argument inconnu : $arg" >&2; exit 64 ;;
  esac
done
if [ "$GO" -ne 1 ]; then
  echo "REFUS : l'application de 0072 exige --go (autorisation explicite)." >&2; exit 2
fi
if [ "$CONFIRM" != "$REF" ]; then
  echo "REFUS : --confirm-project=$REF obligatoire (cible unique Production)." >&2; exit 2
fi
if [ ! -f "$MIG" ]; then echo "REFUS : migration introuvable : $MIG" >&2; exit 2; fi

ACTUAL_SHA="$(shasum -a 256 "$MIG" | awk '{print $1}')"
if [ "$ACTUAL_SHA" != "$EXPECTED_SHA" ]; then
  echo "REFUS : SHA256 inattendu ($ACTUAL_SHA ≠ $EXPECTED_SHA)." >&2; exit 2
fi

if [ -d "/Library/PostgreSQL/18/bin" ]; then export PATH="/Library/PostgreSQL/18/bin:$PATH"; fi
PGPASSFILE="${PGPASSFILE:-$HOME/.pgpass}"
LIGNE="$(grep -E "^[^:]*:[^:]*:[^:]*:postgres\.${REF}:" "$PGPASSFILE" | head -1)"
if [ -z "$LIGNE" ]; then echo "REFUS : aucune entrée pgpass pour postgres.${REF}." >&2; exit 2; fi
PGPW="$(printf '%s' "$LIGNE" | sed -E 's/^[^:]*:[^:]*:[^:]*:[^:]*://')"
if [ -z "$PGPW" ]; then echo "REFUS : mot de passe PostgreSQL vide." >&2; exit 2; fi

PSQL=(psql --host=aws-0-eu-west-1.pooler.supabase.com --port=5432 --dbname=postgres
      --username="postgres.${REF}" --no-password --no-psqlrc --set=ON_ERROR_STOP=1 -At)

COUNT_SQL="select 'interventions='||(select count(*) from public.interventions),
 'sales='||(select count(*) from public.sales),
 'payments='||(select count(*) from public.payments),
 'sale_items='||(select count(*) from public.sale_items),
 'stock_movements='||(select count(*) from public.stock_movements),
 'permissions='||(select count(*) from public.permissions),
 'profiles='||(select count(*) from public.profiles),
 'stock_total='||(select coalesce(sum(stock),0)::int from public.products)"

echo "== APPLICATION 0072 — PRODUCTION ($REF) =="
echo "sha256 migration : $ACTUAL_SHA (figé)"

# ---- 1) Pré-contrôle lecture seule ------------------------------------------
PRE_MD5="$(PGPASSWORD="$PGPW" "${PSQL[@]}" -c "select md5(prosrc) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='pos_checkout_intervention'")"
if [ "$PRE_MD5" != "$OLD_MD5" ]; then
  echo "REFUS : pos_checkout_intervention md5=$PRE_MD5 (attendu $OLD_MD5 : 0072 déjà appliquée ou corps divergent)." >&2
  exit 2
fi
PRE_ACL="$(PGPASSWORD="$PGPW" "${PSQL[@]}" -c "select (select count(*) from aclexplode(p.proacl) a where a.grantee=(select oid from pg_roles where rolname='authenticated')), (select count(*) from aclexplode(p.proacl) a where a.grantee in ((select oid from pg_roles where rolname='anon'),(select oid from pg_roles where rolname='public'))) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='pos_checkout_intervention'")"
echo "pré-check md5=$PRE_MD5 acl=$PRE_ACL"
COUNTERS_AVANT="$(PGPASSWORD="$PGPW" "${PSQL[@]}" -c "$COUNT_SQL")"
echo "comptants avant : $COUNTERS_AVANT"

# ---- 2) Sauvegarde fraîche + SHA256 ------------------------------------------
TS="$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$BACKUP_DIR"
DUMP="$BACKUP_DIR/prod-full-0072-${TS}.dump"
PGPASSWORD="$PGPW" pg_dump --host=aws-0-eu-west-1.pooler.supabase.com --port=5432 \
  --dbname=postgres --username="postgres.${REF}" --no-password \
  --format=custom --file="$DUMP" 2> "$BACKUP_DIR/prod-full-0072-${TS}.dump.stderr.log"
DUMP_SHA="$(shasum -a 256 "$DUMP" | awk '{print $1}')"
if [ ! -s "$DUMP" ]; then echo "REFUS : dump vide." >&2; exit 2; fi
{
  echo "DATE_UTC=$TS"
  echo "PROJET_PRODUCTION=$REF"
  echo "DUMP_FULL=$DUMP"
  echo "DUMP_FULL_SIZE=$(wc -c < "$DUMP" | tr -d ' ')"
  echo "DUMP_FULL_SHA256=$DUMP_SHA"
} | tee "$BACKUP_DIR/SHA256SUMS-0072-${TS}.txt"
echo "sauvegarde fraîche : $DUMP ($DUMP_SHA)"

# ---- 3) Application (transaction interne à la migration) ---------------------
PGPASSWORD="$PGPW" "${PSQL[@]}" --set=ON_ERROR_STOP=1 -f "$MIG"

# ---- 4) Post-contrôle lecture seule ------------------------------------------
POST_MD5="$(PGPASSWORD="$PGPW" "${PSQL[@]}" -c "select md5(prosrc) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='pos_checkout_intervention'")"
GUARD_OK="$(PGPASSWORD="$PGPW" "${PSQL[@]}" -c "select (prosrc like '%intervention_payment_incomplete%') and (prosrc like '%reference_already_used_by_other_sale%') and (prosrc like '%sale_total%') from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='pos_checkout_intervention'")"
POST_ACL="$(PGPASSWORD="$PGPW" "${PSQL[@]}" -c "select (select count(*) from aclexplode(p.proacl) a where a.grantee=(select oid from pg_roles where rolname='authenticated')), (select count(*) from aclexplode(p.proacl) a where a.grantee in ((select oid from pg_roles where rolname='anon'),(select oid from pg_roles where rolname='public'))) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='pos_checkout_intervention'")"
COUNTERS_APRES="$(PGPASSWORD="$PGPW" "${PSQL[@]}" -c "$COUNT_SQL")"
echo "post-check md5=$POST_MD5 garde=$GUARD_OK acl=$POST_ACL"
echo "comptants après : $COUNTERS_APRES"

ECHEC=0
[ "$POST_MD5" != "$OLD_MD5" ] || { echo "ECHEC : corps inchangé (0072 non appliquée)"; ECHEC=1; }
[ "$GUARD_OK" = "t" ] || { echo "ECHEC : garde 0072 absente du corps"; ECHEC=1; }
[ "$POST_ACL" = "$PRE_ACL" ] || { echo "ECHEC : ACL modifiées"; ECHEC=1; }
[ "$COUNTERS_APRES" = "$COUNTERS_AVANT" ] || { echo "ECHEC : compteurs métier modifiés"; ECHEC=1; }

if [ "$ECHEC" -ne 0 ]; then
  echo "GLOBAL = ECHEC — sauvegarde : $DUMP ($DUMP_SHA)" >&2
  exit 1
fi
echo "GLOBAL = OK — 0072 appliquée ; sauvegarde : $DUMP ($DUMP_SHA)"
