#!/usr/bin/env bash
# =============================================================================
# CHANTIER 2 AUTO DYALI — POST-CONTRÔLE PRODUCTION (LECTURE SEULE STRICTE)
#
# Vérifie, après application du paquet, l'état réel de la Production :
#   0070 → enum user_role contient 'caissier' ;
#   0066 → contrôles de stock + ACL des RPC add/update item ;
#   0067 → GRANT SELECT sur public.permissions → authenticated ;
#   0068 → 24 colonnes, contraintes, index, _normalize_plate,
#          intervention_create 17 args / update 18 args, anciennes signatures
#          et surcharges inattendues absentes, données valides, RLS active,
#          aucun résidu de migration notes/description ;
#   0069 → multi_timer dans timer_start et timer_resume + ACL ;
#   0071 → flux direct rétabli (md5 prosrc identique Staging) + ACL ;
#   0065 → RPC manager conservées mais neutralisées par le flux direct ;
#   invariants → fonctions hors paquet inchangées ;
#   données    → comparaison optionnelle avec l'empreinte AVANT écriture
#                (--baseline=<fichier>) : comptages + empreinte stock.
#
# Sort en code 1 si au moins un contrôle échoue (ou si la comparaison
# d'empreinte fournie diffère). Aucune écriture : la requête structurelle passe
# par scripts/psql-readonly.sh --allow-production (BEGIN READ ONLY) et la
# comparaison d'empreinte par une transaction BEGIN READ ONLY dédiée.
#
# Usage :
#   supabase/production/chantier-2/c2-prod-postcheck.sh
#   supabase/production/chantier-2/c2-prod-postcheck.sh --baseline=/chemin/baseline.txt
# =============================================================================
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
cd "$ROOT"

PROD_REF="nxmsqqoflskfajqrqddw"
BASELINE=""
for arg in "$@"; do
  case "$arg" in
    --baseline=*) BASELINE="${arg#*=}" ;;
    *) echo "Argument inconnu : $arg" >&2; exit 64 ;;
  esac
done
if [ -n "$BASELINE" ] && [ ! -f "$BASELINE" ]; then
  echo "REFUS : fichier baseline introuvable : $BASELINE" >&2
  exit 2
fi

if [ -d "/Library/PostgreSQL/18/bin" ]; then
  export PATH="/Library/PostgreSQL/18/bin:$PATH"
fi

echo "== POST-CONTRÔLE CHANTIER 2 — PRODUCTION (LECTURE SEULE) =="
echo "cible : PRODUCTION ($PROD_REF)"
echo "date  : $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo

SQL="
with checks as (
  select 1 as ord, '0070_enum_caissier' as controle,
         case when exists(select 1 from pg_enum e join pg_type t on t.oid=e.enumtypid
                          where t.typname='user_role' and e.enumlabel='caissier')
              then 'OK' else 'ECHEC' end as resultat

  union all select 2, '0066_add_item_controle_stock',
         case when exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                          where n.nspname='public' and p.proname='intervention_add_item'
                            and pg_get_functiondef(p.oid) like '%insufficient_stock%')
              then 'OK' else 'ECHEC' end

  union all select 3, '0066_update_item_controle_stock',
         case when exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                          where n.nspname='public' and p.proname='intervention_update_item'
                            and pg_get_functiondef(p.oid) like '%insufficient_stock%')
              then 'OK' else 'ECHEC' end

  union all select 4, '0066_acl_authenticated_sans_anon',
         case when has_function_privilege('authenticated','public.intervention_add_item(uuid,uuid,numeric)','EXECUTE')
                   and has_function_privilege('authenticated','public.intervention_update_item(uuid,numeric)','EXECUTE')
                   and not has_function_privilege('anon','public.intervention_add_item(uuid,uuid,numeric)','EXECUTE')
                   and not has_function_privilege('anon','public.intervention_update_item(uuid,numeric)','EXECUTE')
              then 'OK' else 'ECHEC' end

  union all select 5, '0067_select_permissions_authenticated',
         case when exists(select 1 from information_schema.role_table_grants
                          where table_schema='public' and table_name='permissions'
                            and grantee='authenticated' and privilege_type='SELECT')
              then 'OK' else 'ECHEC' end

  union all select 6, '0068_colonnes_24_presentes',
         case when (select count(*) from (values
                ('clients','client_type'),('clients','first_name'),('clients','last_name'),
                ('clients','phone_secondary'),('clients','company_name'),('clients','ice'),
                ('vehicles','version'),('vehicles','color'),('vehicles','gearbox'),
                ('vehicles','vehicle_type'),('vehicles','notes'),
                ('interventions','arrival_at'),('interventions','mileage_km'),
                ('interventions','fuel_level'),('interventions','customer_complaint'),
                ('interventions','symptoms'),('interventions','employee_observations'),
                ('interventions','diagnosis_text'),('interventions','requested_work'),
                ('interventions','performed_work'),('interventions','vehicle_condition_notes'),
                ('interventions','accessories_notes'),('interventions','body_damage_notes'),
                ('interventions','intervention_category')) v(t,c)
                where exists(select 1 from information_schema.columns ic
                             where ic.table_schema='public' and ic.table_name=v.t and ic.column_name=v.c)) = 24
              then 'OK' else 'ECHEC' end

  union all select 7, '0068_contraintes_presentes',
         case when (select count(*) from pg_constraint
                    where conname in ('clients_client_type_chk','vehicles_vehicle_type_chk')) = 2
              then 'OK' else 'ECHEC' end

  union all select 8, '0068_index_presents',
         case when (select count(*) from pg_indexes
                    where schemaname='public' and indexname in (
                      'idx_clients_estab_phone','idx_clients_estab_full_name',
                      'idx_vehicles_estab_plate_norm','idx_vehicles_estab_client',
                      'uq_vehicles_estab_plate_norm','idx_interventions_estab_vehicle',
                      'idx_interventions_estab_client')) = 7
              then 'OK' else 'ECHEC' end

  union all select 9, '0068_normalize_plate_presente',
         case when exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                          where n.nspname='public' and p.proname='_normalize_plate')
              then 'OK' else 'ECHEC' end

  union all select 10, '0068_create_17_args',
         case when exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                          where n.nspname='public' and p.proname='intervention_create'
                            and ((length(pg_get_function_identity_arguments(p.oid))
                                  - length(replace(pg_get_function_identity_arguments(p.oid), ',', ''))) + 1) = 17)
              then 'OK' else 'ECHEC' end

  union all select 11, '0068_update_18_args',
         case when exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                          where n.nspname='public' and p.proname='intervention_update'
                            and ((length(pg_get_function_identity_arguments(p.oid))
                                  - length(replace(pg_get_function_identity_arguments(p.oid), ',', ''))) + 1) = 18)
              then 'OK' else 'ECHEC' end

  union all select 12, '0068_anciennes_signatures_absentes',
         case when not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                              where n.nspname='public' and p.proname='intervention_create'
                                and pg_get_function_identity_arguments(p.oid) = 'uuid, uuid, text, text')
                   and not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                              where n.nspname='public' and p.proname='intervention_update'
                                and pg_get_function_identity_arguments(p.oid) = 'uuid, uuid, uuid, text, text')
              then 'OK' else 'ECHEC' end

  union all select 13, '0068_overloads_inattendus_absents',
         case when not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                              where n.nspname='public'
                                and ((p.proname='intervention_create'
                                      and ((length(pg_get_function_identity_arguments(p.oid))
                                            - length(replace(pg_get_function_identity_arguments(p.oid), ',', ''))) + 1) <> 17)
                                  or (p.proname='intervention_update'
                                      and ((length(pg_get_function_identity_arguments(p.oid))
                                            - length(replace(pg_get_function_identity_arguments(p.oid), ',', ''))) + 1) <> 18)))
              then 'OK' else 'ECHEC' end

  union all select 14, '0068_client_type_valides',
         case when (select count(*) from public.clients
                    where client_type is not null
                      and client_type not in ('particulier','professionnel')) = 0
              then 'OK' else 'ECHEC' end

  union all select 15, '0068_vehicle_type_valides',
         case when (select count(*) from public.vehicles
                    where vehicle_type is not null
                      and vehicle_type not in ('voiture','utilitaire','camion','moto','autre')) = 0
              then 'OK' else 'ECHEC' end

  union all select 16, '0068_plaques_sans_doublon_normalise',
         case when (select count(*) from (
                      select establishment_id,
                             nullif(upper(regexp_replace(coalesce(plate,''), '[^A-Za-z0-9]', '', 'g')), '') as p
                      from public.vehicles
                      group by establishment_id, 2
                      having count(*) > 1
                    ) x where x.p is not null) = 0
              then 'OK' else 'ECHEC' end

  union all select 17, '0068_acl_authenticated_sans_anon',
         case when has_function_privilege('authenticated','public.intervention_create(uuid,uuid,text,text,timestamptz,integer,text,text,text,text,text,text,text,text,text,text,text)','EXECUTE')
                   and has_function_privilege('authenticated','public.intervention_update(uuid,uuid,uuid,text,text,timestamptz,integer,text,text,text,text,text,text,text,text,text,text,text)','EXECUTE')
                   and not has_function_privilege('anon','public.intervention_create(uuid,uuid,text,text,timestamptz,integer,text,text,text,text,text,text,text,text,text,text,text)','EXECUTE')
                   and not has_function_privilege('anon','public.intervention_update(uuid,uuid,uuid,text,text,timestamptz,integer,text,text,text,text,text,text,text,text,text,text,text)','EXECUTE')
              then 'OK' else 'ECHEC' end

  union all select 18, '0068_rls_activees_tables_c2',
         case when (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace
                    where n.nspname='public' and c.relkind='r'
                      and c.relname = any(array[
                        'clients','vehicles','interventions','intervention_items',
                        'intervention_time_events','intervention_daily_counters',
                        'products','permissions'])
                      and c.relrowsecurity) = 8
              then 'OK' else 'ECHEC' end

  union all select 19, '0068_data_clients_ice_residuels',
         case when (select count(*) from public.clients
                    where notes is not null and notes ilike '%ICE:%'
                      and (ice is null or ice='')) = 0
              then 'OK' else 'ECHEC' end

  union all select 20, '0068_data_clients_tel2_residuels',
         case when (select count(*) from public.clients
                    where notes is not null and notes ilike '%Tél. secondaire:%'
                      and (phone_secondary is null or phone_secondary='')) = 0
              then 'OK' else 'ECHEC' end

  union all select 21, '0068_data_clients_type_manquants',
         case when (select count(*) from public.clients where client_type is null) = 0
              then 'OK' else 'ECHEC' end

  union all select 22, '0068_data_interventions_motif_residuels',
         case when (select count(*) from public.interventions
                    where customer_complaint is null and description ilike '%Motif:%') = 0
              then 'OK' else 'ECHEC' end

  union all select 23, '0068_data_interventions_symptomes_residuels',
         case when (select count(*) from public.interventions
                    where symptoms is null and description ilike '%Symptômes/constat employé:%') = 0
              then 'OK' else 'ECHEC' end

  union all select 24, '0068_data_interventions_diagnostic_residuels',
         case when (select count(*) from public.interventions
                    where diagnosis_text is null and description ilike '%Diagnostic:%') = 0
              then 'OK' else 'ECHEC' end

  union all select 25, '0068_data_interventions_travaux_residuels',
         case when (select count(*) from public.interventions
                    where requested_work is null and description ilike '%Travaux demandés/réalisés:%') = 0
              then 'OK' else 'ECHEC' end

  union all select 26, '0068_data_interventions_observations_residuels',
         case when (select count(*) from public.interventions
                    where employee_observations is null and description ilike '%Observations réception:%') = 0
              then 'OK' else 'ECHEC' end

  union all select 27, '0068_data_interventions_km_residuels',
         case when (select count(*) from public.interventions
                    where mileage_km is null and description ilike '%Kilométrage:%') = 0
              then 'OK' else 'ECHEC' end

  union all select 28, '0068_data_interventions_carburant_residuels',
         case when (select count(*) from public.interventions
                    where fuel_level is null and description ilike '%Niveau carburant:%') = 0
              then 'OK' else 'ECHEC' end

  union all select 29, '0069_timer_start_multi_timer',
         case when exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                          where n.nspname='public' and p.proname='intervention_timer_start'
                            and pg_get_functiondef(p.oid) like '%multi_timer%')
              then 'OK' else 'ECHEC' end

  union all select 30, '0069_timer_resume_multi_timer',
         case when exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                          where n.nspname='public' and p.proname='intervention_timer_resume'
                            and pg_get_functiondef(p.oid) like '%multi_timer%')
              then 'OK' else 'ECHEC' end

  union all select 31, '0069_acl_authenticated_sans_anon',
         case when has_function_privilege('authenticated','public.intervention_timer_start(uuid)','EXECUTE')
                   and has_function_privilege('authenticated','public.intervention_timer_resume(uuid)','EXECUTE')
                   and not has_function_privilege('anon','public.intervention_timer_start(uuid)','EXECUTE')
                   and not has_function_privilege('anon','public.intervention_timer_resume(uuid)','EXECUTE')
              then 'OK' else 'ECHEC' end

  union all select 32, '0071_submit_direct_restaure',
         case when exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                          where n.nspname='public' and p.proname='intervention_submit_to_cashier'
                            and md5(p.prosrc) = 'c75bf921b26acae9d76b063f680b3ed8')
              then 'OK' else 'ECHEC' end

  union all select 33, '0071_acl_submit_direct',
         case when has_function_privilege('authenticated','public.intervention_submit_to_cashier(uuid)','EXECUTE')
                   and not has_function_privilege('anon','public.intervention_submit_to_cashier(uuid)','EXECUTE')
              then 'OK' else 'ECHEC' end

  union all select 34, '0065_rpcs_manager_conservees',
         case when (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                    where n.nspname='public'
                      and p.proname in ('intervention_manager_validate','intervention_manager_refuse')) = 2
              then 'OK' else 'ECHEC' end

  union all select 35, 'INVARIANT_fonctions_hors_paquet_inchangees',
         case when (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                    where n.nspname='public' and (
                      (p.proname='_intervention_actor_context' and md5(p.prosrc)='cab972454d12119486f17694afa840d9') or
                      (p.proname='_intervention_recalc' and md5(p.prosrc)='2648829912e27e453ae80999d78c11c1') or
                      (p.proname='create_pos_sale_v2' and md5(p.prosrc)='12138d1d41282d25d7e32879159aad68') or
                      (p.proname='intervention_get_checkout_payload' and md5(p.prosrc)='7f8392fb6a7cfa564316c9fcce460e55') or
                      (p.proname='pos_checkout_intervention' and md5(p.prosrc)='ecd36d6b1fb2606a94c6e3a6f0aa849c') or
                      (p.proname='intervention_timer_finish' and md5(p.prosrc)='f3a873f6ea38baca9d4b7351a31a9155')
                    )) = 6
              then 'OK' else 'ECHEC' end
),
resultats as (
  select ord, controle, resultat from checks
  union all
  select 999, 'GLOBAL',
         case when not exists(select 1 from checks
                              where resultat <> 'OK' and resultat not like 'INFO%')
              then 'OK' else 'ECHEC' end
)
select controle, resultat from resultats order by ord;
"

set +e
OUT="$(scripts/psql-readonly.sh --ref="$PROD_REF" --allow-production --sql="$SQL" 2>&1)"
RC=$?
set -e
printf '%s\n' "$OUT"

if [ "$RC" -ne 0 ]; then
  echo >&2
  echo "POST-CONTRÔLE ÉCHEC : la requête de lecture seule a échoué (code $RC)." >&2
  exit 3
fi
if printf '%s\n' "$OUT" | grep -q 'ECHEC'; then
  echo >&2
  echo "POST-CONTRÔLE ÉCHEC : au moins un contrôle est en ECHEC." >&2
  exit 1
fi
if ! printf '%s\n' "$OUT" | grep -qE 'GLOBAL[[:space:]]*\|[[:space:]]*OK'; then
  echo >&2
  echo "POST-CONTRÔLE ÉCHEC : ligne GLOBAL absente ou non OK." >&2
  exit 1
fi
echo
echo "-- Contrôles structurels : OK"
echo "   NOTE : 0071 a rétabli le flux direct Employé → Caisse (terminee →"
echo "   a_encaisser). Les RPC manager 0065 restent présentes mais ne sont plus"
echo "   déclenchées par le parcours normal. Aucune suppression destructrice."
echo

# ── Comparaison optionnelle avec l'empreinte AVANT écriture ──────────────────
if [ -n "$BASELINE" ]; then
  PGHOST="aws-0-eu-west-1.pooler.supabase.com"
  PGPORT="5432"
  PGPASSFILE="${PGPASSFILE:-$HOME/.pgpass}"
  if [ ! -f "$PGPASSFILE" ]; then echo "REFUS : $PGPASSFILE introuvable." >&2; exit 2; fi
  LIGNE_PGPASS="$(grep -E "^[^:]*:[^:]*:[^:]*:postgres\.${PROD_REF}:" "$PGPASSFILE" | head -1)"
  if [ -z "$LIGNE_PGPASS" ]; then
    echo "REFUS : aucune entrée pgpass pour postgres.${PROD_REF}." >&2
    exit 2
  fi
  PASSWORD="$(printf '%s' "$LIGNE_PGPASS" | sed -E 's/^[^:]*:[^:]*:[^:]*:[^:]*://')"
  if [ -z "$PASSWORD" ]; then echo "REFUS : mot de passe vide." >&2; exit 2; fi
  export AUTO_D_REDACT="$PASSWORD"

  BASELINE_SQL="
select 'DATA|interventions|' || count(*)::text from public.interventions
union all select 'DATA|intervention_items|' || count(*)::text from public.intervention_items
union all select 'DATA|intervention_time_events|' || count(*)::text from public.intervention_time_events
union all select 'DATA|clients|' || count(*)::text from public.clients
union all select 'DATA|vehicles|' || count(*)::text from public.vehicles
union all select 'DATA|products|' || count(*)::text from public.products
union all select 'DATA|stock_total|' || coalesce(sum(stock),0)::text from public.products
union all select 'DATA|stock_fingerprint|' || coalesce(md5(string_agg(id::text || ':' || trim_scale(stock::numeric)::text, ',' order by id)), 'VIDE') from public.products
union all select 'DATA|sales|' || count(*)::text from public.sales
union all select 'DATA|sale_items|' || count(*)::text from public.sale_items
union all select 'DATA|payments|' || count(*)::text from public.payments
union all select 'DATA|stock_movements|' || count(*)::text from public.stock_movements
union all select 'DATA|permissions|' || count(*)::text from public.permissions
union all select 'DATA|profiles|' || count(*)::text from public.profiles
union all select 'DATA|employees|' || count(*)::text from public.employees
union all select 'DATA|establishments|' || count(*)::text from public.establishments
order by 1;
"
  set +e
  NOW_DATA="$( { echo "BEGIN READ ONLY;"; printf '%s\n' "$BASELINE_SQL"; echo "COMMIT;"; } \
    | PGPASSWORD="$PASSWORD" psql \
        --host="$PGHOST" --port="$PGPORT" --dbname=postgres \
        --username="postgres.${PROD_REF}" --no-password \
        --set=ON_ERROR_STOP=1 --no-align --tuples-only --quiet \
        --field-separator='|' --file=- 2>&1 \
    | perl -pe 's/\Q$ENV{AUTO_D_REDACT}\E/***/g' )"
  NOW_RC=$?
  set -e
  if [ "$NOW_RC" -ne 0 ]; then
    echo "POST-CONTRÔLE ÉCHEC : lecture de l'empreinte après écriture impossible (code $NOW_RC)." >&2
    exit 3
  fi
  if diff -u "$BASELINE" <(printf '%s\n' "$NOW_DATA") >/dev/null 2>&1; then
    echo "-- Empreinte avant/après : OK (comptages et empreinte stock inchangés)"
  else
    echo "POST-CONTRÔLE ÉCHEC : l'empreinte après écriture diffère de l'empreinte avant écriture :" >&2
    diff -u "$BASELINE" <(printf '%s\n' "$NOW_DATA") >&2 || true
    exit 1
  fi
else
  echo "-- Aucune baseline fournie : comparaison d'empreinte non exécutée."
  echo "   Relancer avec --baseline=<fichier> pour vérifier l'absence de changement métier."
fi

echo
echo "== POST-CONTRÔLE PRODUCTION TERMINÉ : OK =="
