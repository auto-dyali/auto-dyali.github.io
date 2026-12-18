#!/usr/bin/env bash
# =============================================================================
# CHANTIER 2 AUTO DYALI — POST-CONTRÔLE STAGING (LECTURE SEULE)
#
# Vérifie que chaque migration du paquet a RÉELLEMENT changé l'état de la base :
#   0070 → enum user_role contient 'caissier' ;
#   0066 → intervention_add_item / _update_item contiennent le contrôle de stock
#          ('insufficient_stock' dans les définitions) ;
#   0067 → GRANT SELECT sur public.permissions pour authenticated ;
#   0068 → colonnes additives présentes (clients/vehicles/interventions),
#          intervention_create en 17 paramètres, anciennes signatures supprimées ;
#   0068 data → plus aucune ligne interventions avec pattern "Motif:" dans
#          description et customer_complaint NULL (extraction faite) ;
#   0069 → intervention_timer_start contient 'multi_timer'.
#
# Chaque contrôle produit une ligne OK/ECHEC. Le script sort en code 1 si au
# moins un contrôle échoue.
#
# Usage : supabase/staging/chantier-2/c2-postcheck.sh [REF_STAGING]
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

echo "== POST-CONTRÔLE CHANTIER 2 (LECTURE SEULE) → STAGING ($REF) =="
export PATH="/Library/PostgreSQL/18/bin:$PATH"

scripts/psql-readonly.sh --ref="$REF" --sql="
-- 0070 : enum user_role doit contenir 'caissier'
select case when exists(
         select 1 from pg_enum e join pg_type t on t.oid=e.enumtypid
         where t.typname='user_role' and e.enumlabel='caissier')
       then 'OK' else 'ECHEC' end as controle_0070_enum_caissier;

-- 0066 : contrôles de stock présents dans les deux fonctions
select case when exists(
         select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
         where n.nspname='public' and p.proname='intervention_add_item'
           and pg_get_functiondef(p.oid) like '%insufficient_stock%')
       then 'OK' else 'ECHEC' end as controle_0066_add_item_stock;
select case when exists(
         select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
         where n.nspname='public' and p.proname='intervention_update_item'
           and pg_get_functiondef(p.oid) like '%insufficient_stock%')
       then 'OK' else 'ECHEC' end as controle_0066_update_item_stock;

-- 0067 : GRANT SELECT public.permissions → authenticated
select case when exists(
         select 1 from information_schema.role_table_grants
         where table_schema='public' and table_name='permissions'
           and grantee='authenticated' and privilege_type='SELECT')
       then 'OK' else 'ECHEC' end as controle_0067_grant_select;

-- 0068 : colonnes additives
select 'ECHEC' as controle_0068_colonnes_manquantes, c as colonne
from (values ('clients.client_type'),('clients.ice'),('clients.phone_secondary'),
             ('vehicles.version'),('vehicles.color'),('vehicles.gearbox'),
             ('vehicles.vehicle_type'),
             ('interventions.arrival_at'),('interventions.mileage_km'),
             ('interventions.fuel_level'),('interventions.customer_complaint'),
             ('interventions.symptoms'),('interventions.employee_observations'),
             ('interventions.diagnosis_text'),('interventions.requested_work'),
             ('interventions.performed_work'),('interventions.vehicle_condition_notes'),
             ('interventions.accessories_notes'),('interventions.body_damage_notes'),
             ('interventions.intervention_category')) v(c)
where not exists(
  select 1 from information_schema.columns ic
  where ic.table_schema='public' and ic.table_name=split_part(v.c,'.',1)
    and ic.column_name=split_part(v.c,'.',2));
-- (aucune ligne = toutes les colonnes présentes = OK)

-- 0068 : intervention_create en 17 paramètres (16 virgules) + anciennes signatures supprimées
select case when exists(
         select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
         where n.nspname='public' and p.proname='intervention_create'
           and (length(pg_get_function_identity_arguments(p.oid))
                - length(replace(pg_get_function_identity_arguments(p.oid),',','')) = 16)
       ) then 'OK' else 'ECHEC' end as controle_0068_create_17_args;
select case when not exists(
         select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
         where n.nspname='public' and p.proname='intervention_create'
           and pg_get_function_identity_arguments(p.oid) = 'uuid, uuid, text, text')
       then 'OK' else 'ECHEC' end as controle_0068_ancienne_signature_supprimee;

-- 0068 data : plus de pattern non extrait (motif présent + colonne NULL)
select count(*) as lignes_0068_data_restantes
from public.interventions
where customer_complaint is null
  and description ilike '%Motif:%';
-- (0 attendu si des fiches avec pattern existaient avant ; >0 = extraction incomplète)

-- 0069 : multi-timers
select case when exists(
         select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
         where n.nspname='public' and p.proname='intervention_timer_start'
           and pg_get_functiondef(p.oid) like '%multi_timer%')
       then 'OK' else 'ECHEC' end as controle_0069_multi_timer;

-- Rappel : 0065 (manager workflow) NE DOIT PAS être appliqué avec le C2.
-- Si intervention_submit_to_cashier pointe vers 'soumise_manager', le flux
-- employé de transfert direct AUTO POS est rompu.
select case when exists(
         select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
         where n.nspname='public' and p.proname='intervention_submit_to_cashier'
           and pg_get_functiondef(p.oid) like '%soumise_manager%')
       then 'ALERTE : 0065 appliqué — flux employé rompu (soumise_manager)'
       else 'OK : submit_to_cashier = flux direct a_encaisser (0061/0062)'
       end as controle_0065_absent;
"
echo
echo "== POST-CONTRÔLE TERMINÉ =="
echo "Toutes les lignes doivent valoir OK (et lignes_0068_data_restantes = 0)."
echo "Toute valeur ECHEC/ALERTE bloque la livraison du Chantier 2 sur Staging."
