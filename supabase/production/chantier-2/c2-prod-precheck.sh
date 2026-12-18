#!/usr/bin/env bash
# =============================================================================
# CHANTIER 2 AUTO DYALI — PRÉ-CONTRÔLE PRODUCTION (LECTURE SEULE STRICTE)
#
# Ce script :
#   1. vérifie l'intégrité du manifeste SHA256 et des 7 fichiers du paquet
#      dans l'ordre imposé 0070 → 0071 → 0066 → 0067 → 0068_fiche → 0068_data → 0069 ;
#   2. interroge la PRODUCTION (nxmsqqoflskfajqrqddw) EXCLUSIVEMENT en
#      lecture seule via scripts/psql-readonly.sh --allow-production
#      (transaction BEGIN READ ONLY : aucune écriture possible) ;
#   3. constate l'état réel de Production avant application :
#      - dépendances (tables/fonctions) ;
#      - enum user_role (0070 en attente ou déjà présente) ;
#      - 0066/0067/0068/0069 déjà présents (idempotence) ou à appliquer ;
#      - impact réel de 0068_data (nombre de lignes à mettre à jour) ;
#      - RLS, GRANT permissions, ACL des RPC ;
#      - 0071 : flux actuel de intervention_submit_to_cashier et absence de
#        fiches en statut soumise_manager/validee (garde de migration).
#
# Ce script n'écrit JAMAIS en Production et n'ouvre aucune transaction
# d'écriture. Il ne constitue pas le GO final : celui-ci reste distinct.
#
# Usage : supabase/production/chantier-2/c2-prod-precheck.sh
# =============================================================================
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
cd "$ROOT"

PROD_REF="nxmsqqoflskfajqrqddw"
PACKAGE_DIR="supabase/production/chantier-2"
SHA_FILE="$PACKAGE_DIR/SHA256SUMS.txt"
# SHA256 du fichier SHA256SUMS.txt lui-même (protège la liste des hashes).
EXPECTED_PACKAGE_SHA256="a0f9849fa4337091fd0bd9aa16bde2357703d0e22ff40d9abc9b8ef622e9c3bf"

declare -a EXPECTED_FILES=(
  "supabase/migrations/0070_add_caissier_to_user_role.sql"
  "supabase/migrations/0071_restore_direct_submit_to_cashier_PREPARED_NOT_APPLIED.sql"
  "supabase/migrations/0066_intervention_stock_checks_PREPARED_NOT_APPLIED.sql"
  "supabase/migrations/0067_permissions_select_grant_fix_PREPARED_NOT_APPLIED.sql"
  "supabase/migrations/0068_intervention_fiche_structured_PREPARED_NOT_APPLIED.sql"
  "supabase/migrations/0068_data_migrate_notes_to_columns_PREPARED_NOT_APPLIED.sql"
  "supabase/migrations/0069_intervention_multi_timer_PREPARED_NOT_APPLIED.sql"
)

if [ -d "/Library/PostgreSQL/18/bin" ]; then
  export PATH="/Library/PostgreSQL/18/bin:$PATH"
fi

echo "== PRÉ-CONTRÔLE CHANTIER 2 — PRODUCTION (LECTURE SEULE STRICTE) =="
echo "repo    : $(git rev-parse --show-toplevel 2>/dev/null || pwd)"
echo "branche : $(git branch --show-current 2>/dev/null || echo '?')"
echo "HEAD    : $(git rev-parse HEAD 2>/dev/null || echo '?')"
echo "cible   : PRODUCTION ($PROD_REF)"
echo "date    : $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo

echo "-- 1) Intégrité du paquet (manifeste + 7 fichiers, ordre imposé)"
if [ ! -f "$SHA_FILE" ]; then
  echo "REFUS : manifeste SHA256 introuvable : $SHA_FILE" >&2
  exit 2
fi
ACTUAL_PACKAGE_SHA256="$(shasum -a 256 "$SHA_FILE" | awk '{print $1}')"
if [ "$ACTUAL_PACKAGE_SHA256" != "$EXPECTED_PACKAGE_SHA256" ]; then
  echo "REFUS : SHA256 du manifeste non conforme." >&2
  echo "  attendu : $EXPECTED_PACKAGE_SHA256" >&2
  echo "  obtenu  : $ACTUAL_PACKAGE_SHA256" >&2
  exit 2
fi
echo "  OK       SHA256SUMS.txt ($ACTUAL_PACKAGE_SHA256)"

INDEX=0
while IFS= read -r line || [ -n "$line" ]; do
  case "$line" in ''|'#'*) continue ;; esac
  EXPECTED="${line%%  *}"
  FILE="${line##*  }"
  if [ "$INDEX" -ge "${#EXPECTED_FILES[@]}" ]; then
    echo "REFUS : entrée supplémentaire inattendue dans le manifeste : $FILE" >&2
    exit 2
  fi
  if [ "$FILE" != "${EXPECTED_FILES[$INDEX]}" ]; then
    echo "REFUS : ordre ou fichier inattendu dans le manifeste : $FILE (attendu ${EXPECTED_FILES[$INDEX]})" >&2
    exit 2
  fi
  if [ ! -f "$FILE" ]; then
    echo "  MISSING  $FILE" >&2
    exit 2
  fi
  ACTUAL="$(shasum -a 256 "$FILE" | awk '{print $1}')"
  if [ "$ACTUAL" != "$EXPECTED" ]; then
    echo "  SHA FAIL $FILE (attendu $EXPECTED, obtenu $ACTUAL)" >&2
    exit 2
  fi
  echo "  OK       $FILE (${ACTUAL:0:16}…)"
  INDEX=$((INDEX + 1))
done < "$SHA_FILE"

if [ "$INDEX" -ne "${#EXPECTED_FILES[@]}" ]; then
  echo "REFUS : manifeste incomplet ($INDEX/${#EXPECTED_FILES[@]} fichiers)." >&2
  exit 2
fi
echo

echo "-- 2) État Production (LECTURE SEULE — BEGIN READ ONLY)"
SQL="
select 'BASE|tables_manquantes' as controle,
       coalesce((select string_agg(x, ',' order by x) from unnest(array[
         'interventions','intervention_items','intervention_time_events',
         'intervention_daily_counters','products','clients','vehicles',
         'permissions','sales','sale_items','payments','stock_movements',
         'employees','profiles','establishments','work_orders']) x
         where to_regclass('public.'||x) is null), '') as valeur;

select 'BASE|fonctions_manquantes' as controle,
       coalesce((select string_agg(f, ',' order by f) from unnest(array[
         'intervention_create','intervention_update','intervention_add_item',
         'intervention_update_item','intervention_set_labor',
         'intervention_timer_start','intervention_timer_resume',
         'intervention_timer_finish','intervention_timer_pause',
         'intervention_submit_to_cashier','intervention_get_checkout_payload',
         'intervention_remove_item','intervention_cancel',
         'pos_checkout_intervention','_intervention_actor_context',
         '_intervention_recalc','create_pos_sale_v2']) f
         where not exists (select 1 from pg_proc p
                           join pg_namespace n on n.oid=p.pronamespace
                           where n.nspname='public' and p.proname=f)), '') as valeur;

select 'BASE|products_stock_type' as controle,
       coalesce((select format_type(a.atttypid,a.atttypmod)
                 from pg_attribute a
                 where a.attrelid='public.products'::regclass
                   and a.attname='stock' and not a.attisdropped), 'ABSENTE') as valeur;

select '0070|enum_user_role' as controle,
       coalesce((select string_agg(enumlabel, ',' order by enumsortorder)
                 from pg_enum e join pg_type t on t.oid=e.enumtypid
                 where t.typname='user_role'), 'ABSENT') as valeur;

select '0070|caissier_present' as controle,
       case when exists(select 1 from pg_enum e join pg_type t on t.oid=e.enumtypid
                        where t.typname='user_role' and e.enumlabel='caissier')
            then 'OUI' else 'NON' end as valeur;

select '0070|actor_context_reference_caissier' as controle,
       case when exists(select 1 from pg_proc p
                        join pg_namespace n on n.oid=p.pronamespace
                        where n.nspname='public'
                          and p.proname='_intervention_actor_context'
                          and pg_get_functiondef(p.oid) like '%''caissier''%')
            then 'OUI' else 'NON' end as valeur;

select '0067|grant_select_permissions_authenticated' as controle,
       case when exists(select 1 from information_schema.role_table_grants
                        where table_schema='public' and table_name='permissions'
                          and grantee='authenticated' and privilege_type='SELECT')
            then 'OUI' else 'NON' end as valeur;

select 'RLS|tables_sans_rls' as controle,
       coalesce((select string_agg(c.relname, ',' order by c.relname)
                 from pg_class c join pg_namespace n on n.oid=c.relnamespace
                 where n.nspname='public' and c.relkind='r'
                   and c.relname = any(array[
                     'interventions','intervention_items','intervention_time_events',
                     'intervention_daily_counters','clients','vehicles','products',
                     'permissions','sales','sale_items','payments','stock_movements'])
                   and not c.relrowsecurity), '') as valeur;

select '0066|add_item_insufficient_stock' as controle,
       case when exists(select 1 from pg_proc p
                        join pg_namespace n on n.oid=p.pronamespace
                        where n.nspname='public' and p.proname='intervention_add_item'
                          and pg_get_functiondef(p.oid) like '%insufficient_stock%')
            then 'OUI' else 'NON' end as valeur;

select '0066|update_item_insufficient_stock' as controle,
       case when exists(select 1 from pg_proc p
                        join pg_namespace n on n.oid=p.pronamespace
                        where n.nspname='public' and p.proname='intervention_update_item'
                          and pg_get_functiondef(p.oid) like '%insufficient_stock%')
            then 'OUI' else 'NON' end as valeur;

select '0068|colonnes_presentes' as controle,
       (select count(*)::text || '/24'
        from (values ('clients','client_type'),('clients','first_name'),
                     ('clients','last_name'),('clients','phone_secondary'),
                     ('clients','company_name'),('clients','ice'),
                     ('vehicles','version'),('vehicles','color'),
                     ('vehicles','gearbox'),('vehicles','vehicle_type'),
                     ('vehicles','notes'),
                     ('interventions','arrival_at'),('interventions','mileage_km'),
                     ('interventions','fuel_level'),('interventions','customer_complaint'),
                     ('interventions','symptoms'),('interventions','employee_observations'),
                     ('interventions','diagnosis_text'),('interventions','requested_work'),
                     ('interventions','performed_work'),('interventions','vehicle_condition_notes'),
                     ('interventions','accessories_notes'),('interventions','body_damage_notes'),
                     ('interventions','intervention_category')) v(t,c)
        where exists(select 1 from information_schema.columns ic
                     where ic.table_schema='public' and ic.table_name=v.t and ic.column_name=v.c)) as valeur;

select '0068|contraintes_manquantes' as controle,
       coalesce((select string_agg(x, ',' order by x)
                 from unnest(array['clients_client_type_chk','vehicles_vehicle_type_chk']) x
                 where not exists(select 1 from pg_constraint where conname=x)), '') as valeur;

select '0068|index_manquants' as controle,
       coalesce((select string_agg(x, ',' order by x)
                 from unnest(array['idx_clients_estab_phone','idx_clients_estab_full_name',
                   'idx_vehicles_estab_plate_norm','idx_vehicles_estab_client',
                   'uq_vehicles_estab_plate_norm','idx_interventions_estab_vehicle',
                   'idx_interventions_estab_client']) x
                 where not exists(select 1 from pg_indexes
                                  where schemaname='public' and indexname=x)), '') as valeur;

select '0068|normalize_plate_presente' as controle,
       case when exists(select 1 from pg_proc p
                        join pg_namespace n on n.oid=p.pronamespace
                        where n.nspname='public' and p.proname='_normalize_plate')
            then 'OUI' else 'NON' end as valeur;

select '0068|create_arg_count' as controle,
       coalesce((select string_agg(((length(pg_get_function_identity_arguments(p.oid))
                  - length(replace(pg_get_function_identity_arguments(p.oid), ',', ''))) + 1)::text, ' ; ')
                 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                 where n.nspname='public' and p.proname='intervention_create'), 'ABSENTE') as valeur;

select '0068|update_arg_count' as controle,
       coalesce((select string_agg(((length(pg_get_function_identity_arguments(p.oid))
                  - length(replace(pg_get_function_identity_arguments(p.oid), ',', ''))) + 1)::text, ' ; ')
                 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                 where n.nspname='public' and p.proname='intervention_update'), 'ABSENTE') as valeur;

select '0068|ancienne_signature_create_presente' as controle,
       case when exists(select 1 from pg_proc p
                        join pg_namespace n on n.oid=p.pronamespace
                        where n.nspname='public' and p.proname='intervention_create'
                          and pg_get_function_identity_arguments(p.oid) = 'uuid, uuid, text, text')
            then 'OUI' else 'NON' end as valeur;

select '0068|ancienne_signature_update_presente' as controle,
       case when exists(select 1 from pg_proc p
                        join pg_namespace n on n.oid=p.pronamespace
                        where n.nspname='public' and p.proname='intervention_update'
                          and pg_get_function_identity_arguments(p.oid) = 'uuid, uuid, uuid, text, text')
            then 'OUI' else 'NON' end as valeur;

select '0068|overloads_inattendus_create_update' as controle,
       coalesce((select string_agg(p.proname || '(' || ((length(pg_get_function_identity_arguments(p.oid))
                          - length(replace(pg_get_function_identity_arguments(p.oid), ',', ''))) + 1)::text || ' args)', ' ; ')
                 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                 where n.nspname='public'
                   and ((p.proname='intervention_create'
                         and ((length(pg_get_function_identity_arguments(p.oid))
                               - length(replace(pg_get_function_identity_arguments(p.oid), ',', ''))) + 1) <> 17)
                     or (p.proname='intervention_update'
                         and ((length(pg_get_function_identity_arguments(p.oid))
                               - length(replace(pg_get_function_identity_arguments(p.oid), ',', ''))) + 1) <> 18))), '') as valeur;

select '0068|client_type_invalides' as controle,
       (select count(*)::text from public.clients
        where client_type is not null
          and client_type not in ('particulier','professionnel')) as valeur;

select '0068|vehicle_type_invalides' as controle,
       (select count(*)::text from public.vehicles
        where vehicle_type is not null
          and vehicle_type not in ('voiture','utilitaire','camion','moto','autre')) as valeur;

select '0068|plaque_doublons_normalises' as controle,
       (select count(*)::text from (
          select establishment_id,
                 nullif(upper(regexp_replace(coalesce(plate,''), '[^A-Za-z0-9]', '', 'g')), '') as p
          from public.vehicles
          group by establishment_id, 2
          having count(*) > 1
        ) x where x.p is not null) as valeur;

select '0068_data|clients_ice_a_migrer' as controle,
       (select count(*)::text from public.clients
        where notes is not null and notes ilike '%ICE:%'
          and (ice is null or ice='')) as valeur;
select '0068_data|clients_tel2_a_migrer' as controle,
       (select count(*)::text from public.clients
        where notes is not null and notes ilike '%Tél. secondaire:%'
          and (phone_secondary is null or phone_secondary='')) as valeur;
select '0068_data|clients_pro_type_a_migrer' as controle,
       (select count(*)::text from public.clients
        where client_type is null
          and (notes ilike '%ICE:%' or full_name ilike '%(%')) as valeur;
select '0068_data|clients_type_defaut_a_migrer' as controle,
       (select count(*)::text from public.clients where client_type is null) as valeur;
select '0068_data|interventions_motif_a_migrer' as controle,
       (select count(*)::text from public.interventions
        where customer_complaint is null and description ilike '%Motif:%') as valeur;
select '0068_data|interventions_symptomes_a_migrer' as controle,
       (select count(*)::text from public.interventions
        where symptoms is null and description ilike '%Symptômes/constat employé:%') as valeur;
select '0068_data|interventions_diagnostic_a_migrer' as controle,
       (select count(*)::text from public.interventions
        where diagnosis_text is null and description ilike '%Diagnostic:%') as valeur;
select '0068_data|interventions_travaux_a_migrer' as controle,
       (select count(*)::text from public.interventions
        where requested_work is null and description ilike '%Travaux demandés/réalisés:%') as valeur;
select '0068_data|interventions_observations_a_migrer' as controle,
       (select count(*)::text from public.interventions
        where employee_observations is null and description ilike '%Observations réception:%') as valeur;
select '0068_data|interventions_km_a_migrer' as controle,
       (select count(*)::text from public.interventions
        where mileage_km is null and description ilike '%Kilométrage:%') as valeur;
select '0068_data|interventions_carburant_a_migrer' as controle,
       (select count(*)::text from public.interventions
        where fuel_level is null and description ilike '%Niveau carburant:%') as valeur;

select '0069|timer_start_multi_timer' as controle,
       case when exists(select 1 from pg_proc p
                        join pg_namespace n on n.oid=p.pronamespace
                        where n.nspname='public' and p.proname='intervention_timer_start'
                          and pg_get_functiondef(p.oid) like '%multi_timer%')
            then 'OUI' else 'NON' end as valeur;
select '0069|timer_resume_multi_timer' as controle,
       case when exists(select 1 from pg_proc p
                        join pg_namespace n on n.oid=p.pronamespace
                        where n.nspname='public' and p.proname='intervention_timer_resume'
                          and pg_get_functiondef(p.oid) like '%multi_timer%')
            then 'OUI' else 'NON' end as valeur;

select '0065|manager_rpcs_presents' as controle,
       (select count(*)::text from pg_proc p
        join pg_namespace n on n.oid=p.pronamespace
        where n.nspname='public'
          and p.proname in ('intervention_manager_validate','intervention_manager_refuse')) as valeur;
select '0071|submit_prosrc_md5' as controle,
       coalesce((select md5(p.prosrc) from pg_proc p
                 join pg_namespace n on n.oid=p.pronamespace
                 where n.nspname='public' and p.proname='intervention_submit_to_cashier'
                 limit 1), 'ABSENTE') as valeur;
select '0071|submit_flux_actuel' as controle,
       case when exists(select 1 from pg_proc p
                        join pg_namespace n on n.oid=p.pronamespace
                        where n.nspname='public' and p.proname='intervention_submit_to_cashier'
                          and md5(p.prosrc) = 'c75bf921b26acae9d76b063f680b3ed8')
            then 'direct a_encaisser (conforme)'
            when exists(select 1 from pg_proc p
                        join pg_namespace n on n.oid=p.pronamespace
                        where n.nspname='public' and p.proname='intervention_submit_to_cashier'
                          and pg_get_functiondef(p.oid) like '%soumise_manager%')
            then 'soumise_manager (0065 préexistant — 0071 à appliquer)'
            else 'INCONNU' end as valeur;
select '0071|fiches_statut_0065_a_migrer' as controle,
       (select count(*)::text from public.interventions
        where status in ('soumise_manager','validee')) as valeur;

select 'PERMISSIONS|lignes_par_role' as controle,
       coalesce((select string_agg(role::text || ':' || nb, ', ' order by role::text)
                 from (select role, count(*)::text as nb from public.permissions group by role) x), '') as valeur;
select 'PERMISSIONS|pos_can_edit_par_role' as controle,
       coalesce((select string_agg(role::text || ':' || nb, ', ' order by role::text)
                 from (select role, count(*)::text as nb from public.permissions
                       where module='pos' and can_edit group by role) x), '') as valeur;

select 'ACL|anon_peut_executer_fonctions_c2' as controle,
       coalesce((select string_agg(p.proname, ',' order by p.proname)
                 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                 where n.nspname='public'
                   and p.proname in ('intervention_add_item','intervention_update_item',
                     'intervention_create','intervention_update',
                     'intervention_timer_start','intervention_timer_resume')
                   and has_function_privilege('anon', p.oid, 'EXECUTE')), '') as valeur;
select 'ACL|authenticated_sans_execute_fonctions_c2' as controle,
       coalesce((select string_agg(p.proname, ',' order by p.proname)
                 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                 where n.nspname='public'
                   and p.proname in ('intervention_add_item','intervention_update_item',
                     'intervention_create','intervention_update',
                     'intervention_timer_start','intervention_timer_resume')
                   and not has_function_privilege('authenticated', p.oid, 'EXECUTE')), '') as valeur;

select 'INVARIANT|fonctions_non_modifiees_md5' as controle,
       coalesce((select string_agg(p.proname || '=' || md5(p.prosrc), ', ' order by p.proname)
                 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                 where n.nspname='public'
                   and p.proname in ('_intervention_actor_context','intervention_submit_to_cashier',
                     'intervention_timer_finish','create_pos_sale_v2',
                     'intervention_get_checkout_payload','pos_checkout_intervention',
                     '_intervention_recalc')), '') as valeur;

select 'DATA|interventions' as controle, count(*)::text as valeur from public.interventions
union all select 'DATA|intervention_items', count(*)::text from public.intervention_items
union all select 'DATA|intervention_time_events', count(*)::text from public.intervention_time_events
union all select 'DATA|clients', count(*)::text from public.clients
union all select 'DATA|vehicles', count(*)::text from public.vehicles
union all select 'DATA|products', count(*)::text from public.products
union all select 'DATA|stock_total', coalesce(sum(stock),0)::text from public.products
union all select 'DATA|stock_fingerprint', coalesce(md5(string_agg(id::text || ':' || trim_scale(stock::numeric)::text, ',' order by id)), 'VIDE') from public.products
union all select 'DATA|sales', count(*)::text from public.sales
union all select 'DATA|permissions', count(*)::text from public.permissions;

select 'PRECHECK_GLOBAL' as controle,
       case when
         coalesce((select count(*) from unnest(array[
           'interventions','intervention_items','intervention_time_events',
           'intervention_daily_counters','products','clients','vehicles',
           'permissions','sales','sale_items','payments','stock_movements',
           'employees','profiles','establishments','work_orders']) x
           where to_regclass('public.'||x) is null), 0) = 0
         and coalesce((select count(*) from unnest(array[
           'intervention_create','intervention_update','intervention_add_item',
           'intervention_update_item','intervention_set_labor',
           'intervention_timer_start','intervention_timer_resume',
           'intervention_timer_finish','intervention_timer_pause',
           'intervention_submit_to_cashier','intervention_get_checkout_payload',
           'intervention_remove_item','intervention_cancel',
           'pos_checkout_intervention','_intervention_actor_context',
           '_intervention_recalc','create_pos_sale_v2']) f
           where not exists (select 1 from pg_proc p
                             join pg_namespace n on n.oid=p.pronamespace
                             where n.nspname='public' and p.proname=f)), 0) = 0
         and coalesce((select count(*) from pg_class c
                       join pg_namespace n on n.oid=c.relnamespace
                       where n.nspname='public' and c.relkind='r'
                         and c.relname = any(array[
                           'interventions','intervention_items','intervention_time_events',
                           'intervention_daily_counters','clients','vehicles','products',
                           'permissions','sales','sale_items','payments','stock_movements'])
                         and not c.relrowsecurity), 0) = 0
         and (select count(*) from public.clients
              where client_type is not null and client_type not in ('particulier','professionnel')) = 0
         and (select count(*) from public.vehicles
              where vehicle_type is not null and vehicle_type not in ('voiture','utilitaire','camion','moto','autre')) = 0
         and (select count(*) from (
                select establishment_id,
                       nullif(upper(regexp_replace(coalesce(plate,''), '[^A-Za-z0-9]', '', 'g')), '') as p
                from public.vehicles group by establishment_id, 2 having count(*) > 1
              ) x where x.p is not null) = 0
         and (select count(*) from public.interventions
              where status in ('soumise_manager','validee')) = 0
       then 'OK' else 'ECHEC' end as statut;
"

set +e
OUT="$(scripts/psql-readonly.sh --ref="$PROD_REF" --allow-production --sql="$SQL" 2>&1)"
RC=$?
set -e
printf '%s\n' "$OUT"

if [ "$RC" -ne 0 ]; then
  echo
  echo "REFUS : la lecture seule de la Production a échoué (code $RC) — aucune écriture effectuée." >&2
  exit 3
fi

echo
if printf '%s\n' "$OUT" | grep -qE 'PRECHECK_GLOBAL[[:space:]]*\|[[:space:]]*OK'; then
  echo "== PRÉ-CONTRÔLE OK — état de Production compatible avec le paquet (AUCUNE écriture). =="
  echo "Rappels à lire dans MANIFEST.md / PLAN-DEPLOIEMENT.md :"
  echo "  - 0071 rétablit le flux direct Employé → Caisse (terminee → a_encaisser) ;"
  echo "    0065 préexistant en Production est neutralisé sans suppression de statut/RPC ;"
  echo "  - permissions caissier absentes (addendum séparé, hors migrations C2)."
  exit 0
else
  echo "== PRÉ-CONTRÔLE ÉCHEC — ne pas appliquer le paquet. ==" >&2
  exit 1
fi
