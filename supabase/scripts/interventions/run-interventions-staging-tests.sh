#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
cd "$ROOT"
REF="${1:-yocufscgninxiihwiepa}"
export PATH="/Library/PostgreSQL/18/bin:$PATH"
export PGPASSFILE="${PGPASSFILE:-$HOME/.pgpass}"
LIGNE_PGPASS="$(grep -E "^[^:]*:[^:]*:[^:]*:postgres\.${REF}:" "$PGPASSFILE" | head -1)"
PASSWORD="$(printf '%s' "$LIGNE_PGPASS" | sed -E 's/^[^:]*:[^:]*:[^:]*:[^:]*://')"
PSQL=(psql --host=aws-0-eu-west-1.pooler.supabase.com --port=5432 --username="postgres.${REF}" --dbname=postgres -v ON_ERROR_STOP=1)

echo "== SCHEMA CHECK =="
scripts/psql-readonly.sh --ref="$REF" --file=supabase/scripts/interventions/test-interventions-schema.sql

echo
echo "== PICK TEST ACTOR =="
# Acteur côté employé : tout profil actif avec fiche employé et SANS intervention
# active (le pooler Staging peut refuser timer_start si une autre l'est).
# Un profil 'employee' est préféré (rôle réel du parcours employé).
read -r PROFILE_ID EMPLOYEE_ID ESTAB_ID < <(PGPASSWORD="$PASSWORD" psql --host=aws-0-eu-west-1.pooler.supabase.com --port=5432 --username="postgres.${REF}" --dbname=postgres -t -A -F' ' -c "
select p.id, e.id, p.establishment_id
from public.profiles p
join public.employees e on e.profile_id=p.id and e.establishment_id=p.establishment_id
where p.is_active=true and p.establishment_id is not null
  and not exists (select 1 from public.interventions i
                   where i.employee_id=e.id and i.status in ('en_cours','en_pause'))
  and exists (select 1 from public.profiles m
               where m.is_active=true and m.role in ('manager','saas_admin')
                 and m.establishment_id=p.establishment_id)
order by case when p.role='employee' then 0 else 1 end, e.created_at
limit 1;")
echo "profile=$PROFILE_ID employee=$EMPLOYEE_ID estab=$ESTAB_ID"

echo "== PICK CHECKOUT ACTOR (côté caisse) =="
# Le caissier Staging n'a pas la permission pos/can_edit (permissions vide,
# migration 0070 en attente) : les RPC autorisent manager/saas_admin à encaisser.
CHECKOUT_PROFILE_ID=""
read -r CHECKOUT_PROFILE_ID < <(PGPASSWORD="$PASSWORD" psql --host=aws-0-eu-west-1.pooler.supabase.com --port=5432 --username="postgres.${REF}" --dbname=postgres -t -A -F' ' -c "
select p.id
from public.profiles p
where p.is_active=true and p.role in ('manager','saas_admin')
  and p.establishment_id = '$ESTAB_ID'
limit 1;") || true
echo "checkout_profile=$CHECKOUT_PROFILE_ID"

echo
echo "== FUNCTIONAL TEST (ROLLBACK) =="
PGPASSWORD="$PASSWORD" "${PSQL[@]}" -v profile_id="$PROFILE_ID" -v estab_id="$ESTAB_ID" <<'SQL'
\set ON_ERROR_STOP on
begin;
select set_config('request.jwt.claim.sub', :'profile_id', true);
select set_config('request.jwt.claim.role', 'authenticated', true);

-- create
select public.intervention_create(null,null,'Diagnostic','test functional') as created \gset
select (:'created'::jsonb)->>'id' as intervention_id \gset
\echo created intervention :intervention_id

select public.intervention_set_labor(:'intervention_id'::uuid, $$Main-d'œuvre$$, 150.00, 0);
select public.intervention_timer_start(:'intervention_id'::uuid);
select pg_sleep(1);
select public.intervention_timer_pause(:'intervention_id'::uuid);
select public.intervention_timer_resume(:'intervention_id'::uuid);
select public.intervention_timer_finish(:'intervention_id'::uuid);
select public.intervention_submit_to_cashier(:'intervention_id'::uuid);
select public.intervention_submit_to_cashier(:'intervention_id'::uuid) as submit_idempotent;
select id,status,sale_id,active_seconds,grand_total from public.interventions where id=:'intervention_id'::uuid;

-- 51 limit
insert into public.intervention_daily_counters(establishment_id, day_date, last_number)
values (:'estab_id'::uuid, (now() at time zone 'Africa/Casablanca')::date, 50)
on conflict (establishment_id, day_date) do update set last_number=50;
do $$
begin
  perform public.intervention_create(null,null,'Diagnostic','should fail 51');
  raise exception 'EXPECTED_LIMIT_FAILURE';
exception when others then
  if position('daily_limit_reached' in sqlerrm) = 0 then raise; end if;
  raise notice 'LIMIT_51_OK: %', sqlerrm;
end $$;
rollback;
SQL

echo
echo "== CHECKOUT TEST (ROLLBACK) =="
# find a product and its price
read -r PRODUCT_ID PRODUCT_PRICE < <(PGPASSWORD="$PASSWORD" psql --host=aws-0-eu-west-1.pooler.supabase.com --port=5432 --username="postgres.${REF}" --dbname=postgres -t -A -F' ' -c "
select id, sale_price from public.products where establishment_id='$ESTAB_ID' and is_active=true and stock > 0 order by id limit 1;")
echo "product=$PRODUCT_ID price=$PRODUCT_PRICE"
if [ -n "${PRODUCT_ID:-}" ] && [ -n "${CHECKOUT_PROFILE_ID:-}" ]; then
PGPASSWORD="$PASSWORD" "${PSQL[@]}" -v profile_id="$PROFILE_ID" -v estab_id="$ESTAB_ID" -v product_id="$PRODUCT_ID" -v checkout_profile_id="$CHECKOUT_PROFILE_ID" <<'SQL'
\set ON_ERROR_STOP on
begin;
select set_config('request.jwt.claim.sub', :'profile_id', true);
select set_config('request.jwt.claim.role', 'authenticated', true);

select public.intervention_create(null,null,'Diagnostic','checkout test') as created \gset
select (:'created'::jsonb)->>'id' as intervention_id \gset
select public.intervention_add_item(:'intervention_id'::uuid, :'product_id'::uuid, 1);
select public.intervention_set_labor(:'intervention_id'::uuid, $$Main-d'œuvre$$, 100.00, 0);
select public.intervention_timer_start(:'intervention_id'::uuid);
select public.intervention_timer_finish(:'intervention_id'::uuid);
select public.intervention_submit_to_cashier(:'intervention_id'::uuid);

select grand_total from public.interventions where id=:'intervention_id'::uuid \gset
\echo grand_total :grand_total

-- Bascule côté caisse : caissier Staging sans permission pos/can_edit (0070 en
-- attente) ; les RPC permettent à manager/saas_admin d'encaisser.
select set_config('request.jwt.claim.sub', :'checkout_profile_id', true);

select public.pos_checkout_intervention(:'intervention_id'::uuid, 'TEST-INT-ROLLBACK-001', jsonb_build_array(jsonb_build_object('method','cash','amount', :'grand_total'::numeric))) as checkout;
-- idempotent
select public.pos_checkout_intervention(:'intervention_id'::uuid, 'TEST-INT-ROLLBACK-001', jsonb_build_array(jsonb_build_object('method','cash','amount', :'grand_total'::numeric))) as checkout2;

select i.status, i.sale_id is not null as has_sale, s.reference, s.status as sale_status
from public.interventions i left join public.sales s on s.id=i.sale_id
where i.id=:'intervention_id'::uuid;

select count(*) as sales_count from public.sales where reference='TEST-INT-ROLLBACK-001';
select count(*) as stock_mv_count from public.stock_movements where reference='TEST-INT-ROLLBACK-001';
rollback;
SQL
else
  echo "SKIP checkout test: no active product with stock or no manager in the same establishment"
fi

echo
echo "== TESTS DONE =="
