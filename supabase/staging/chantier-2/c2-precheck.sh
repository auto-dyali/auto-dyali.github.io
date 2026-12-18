#!/usr/bin/env bash
# =============================================================================
# CHANTIER 2 AUTO DYALI — PRÉ-CONTRÔLE STAGING (LECTURE SEULE)
#
# Vérifie, SANS rien écrire :
#   1. l'intégrité des 6 fichiers du paquet (SHA256 contre SHA256SUMS.txt) ;
#   2. la présence des objets de base requis (0061/0062/0064 : tables,
#      fonctions, create_pos_sale_v2) ;
#   3. l'état courant de l'enum user_role (valeur 'caissier' présente ?) ;
#   4. l'état des GRANT SELECT sur public.permissions (cause du correctif
#      0067 : "permission denied for table permissions") ;
#   5. l'état d'application éventuelle des colonnes 0068 (idempotence) ;
#   6. que la cible est bien STAGING (la Production est refusée).
#
# Usage : supabase/staging/chantier-2/c2-precheck.sh [REF_STAGING]
# =============================================================================
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
cd "$ROOT"

STAGING_REF="yocufscgninxiihwiepa"
PRODUCTION_REF="nxmsqqoflskfajqrqddw"
REF="${1:-$STAGING_REF}"

if [ "$REF" = "$PRODUCTION_REF" ]; then
  echo "REFUS : ce script ne cible jamais la Production." >&2
  exit 2
fi

echo "== PRÉ-CONTRÔLE CHANTIER 2 (LECTURE SEULE) =="
echo "repo   : $(git rev-parse --show-toplevel)"
echo "branche: $(git branch --show-current)"
echo "HEAD   : $(git rev-parse HEAD)"
echo "cible  : STAGING ($REF)"
echo

# --- 1) Intégrité des fichiers ------------------------------------------------
echo "-- 1) Intégrité SHA256 des 6 fichiers du paquet"
MIGDIR="supabase/migrations"
MANIFEST="supabase/staging/chantier-2/SHA256SUMS.txt"
FAIL=0
while IFS= read -r line; do
  case "$line" in ''|'#'*) continue ;; esac
  EXPECTED="${line%%  *}"
  FILE="${line##*  }"
  if [ ! -f "$MIGDIR/$FILE" ]; then
    echo "  MISSING  $FILE"; FAIL=1; continue
  fi
  ACTUAL="$(shasum -a 256 "$MIGDIR/$FILE" | awk '{print $1}')"
  if [ "$ACTUAL" = "$EXPECTED" ]; then
    echo "  OK       $FILE"
  else
    echo "  SHA FAIL $FILE (attendu $EXPECTED, obtenu $ACTUAL)"; FAIL=1
  fi
done < "$MANIFEST"
[ "$FAIL" -eq 0 ] || { echo "ARRÊT : intégrité des fichiers non conforme."; exit 1; }
echo

# --- 2..5) Contrôles base de données (lecture seule) ---------------------------
export PATH="/Library/PostgreSQL/18/bin:$PATH"
echo "-- 2-5) Contrôles base de données (lecture seule)"
scripts/psql-readonly.sh --ref="$REF" --sql="
-- 2) Objets de base (0061/0062/0064 + noyau POS)
select 'table:'||t as controle,
       exists(select 1 from information_schema.tables
              where table_schema='public' and table_name=t) as ok
from (values ('interventions'),('intervention_items'),
             ('intervention_time_events'),('intervention_daily_counters'),
             ('products'),('clients'),('vehicles'),('permissions'),('sales')) v(t);

select 'fonction:'||f as controle,
       exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
              where n.nspname='public' and p.proname=f) as ok
from (values ('intervention_create'),('intervention_update'),
             ('intervention_add_item'),('intervention_update_item'),
             ('intervention_set_labor'),('intervention_timer_start'),
             ('intervention_timer_resume'),('intervention_timer_finish'),
             ('intervention_submit_to_cashier'),('intervention_get_checkout_payload'),
             ('pos_checkout_intervention'),('_intervention_actor_context'),
             ('_intervention_recalc'),('create_pos_sale_v2')) v(f);

-- 3) Enum user_role : 'caissier' présent ? (0070 est idempotent)
select 'enum_user_role' as controle,
       string_agg(enumlabel, ',' order by enumsortorder) as etat
from pg_enum e join pg_type t on t.oid=e.enumtypid
where t.typname='user_role';

-- 4) GRANT SELECT sur public.permissions pour authenticated (correctif 0067)
select 'grant_select_permissions' as controle,
       exists(select 1 from information_schema.role_table_grants
              where table_schema='public' and table_name='permissions'
                and grantee='authenticated' and privilege_type='SELECT') as ok;

-- 5) Colonnes 0068 déjà présentes ? (état idempotence)
select 'colonne:'||c as controle,
       exists(select 1 from information_schema.columns
              where table_schema='public' and table_name='clients' and column_name=c) as ok
from (values ('client_type'),('ice'),('phone_secondary')) v(c);
select 'colonne:interventions.'||c as controle,
       exists(select 1 from information_schema.columns
              where table_schema='public' and table_name='interventions' and column_name=c) as ok
from (values ('mileage_km'),('fuel_level'),('customer_complaint'),('symptoms'),
             ('diagnosis_text'),('requested_work'),('employee_observations')) v(c);

-- 6) Signature actuelle d'intervention_create (4 args = 0061, 17 args = 0068 déjà posé)
select 'signature_intervention_create' as controle,
       pg_get_function_identity_arguments(p.oid) as args
from pg_proc p join pg_namespace n on n.nspname='public' and n.oid=p.pronamespace
where p.proname='intervention_create' order by 1;
"
echo
echo "== PRÉ-CONTRÔLE TERMINÉ =="
echo "Lecture attendue avant application :"
echo "  - enum_user_role SANS 'caissier' (0070 l'ajoutera) ;"
echo "  - grant_select_permissions = false si 0067 non encore appliqué ;"
echo "  - colonnes 0068 absentes (false) si non encore appliquées ;"
echo "  - signature_intervention_create = uuid, uuid, text, text (0061)."
echo "Toutes les migrations du paquet sont idempotentes : un re-contrôle après"
echo "application doit montrer 'caissier' présent, grant = true, colonnes = true."
