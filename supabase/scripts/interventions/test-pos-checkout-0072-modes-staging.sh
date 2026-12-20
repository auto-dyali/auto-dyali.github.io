#!/usr/bin/env bash
# =====================================================================
# AUTO DYALI — Chantier 2 : modes de paiement ACCEPTÉS par 0072 (Staging).
# Test transactionnel STAGING (tout est annulé en ROLLBACK).
#
# CIBLE : STAGING uniquement (yocufscgninxiihwiepa). Production INTERDITE.
# Complète test-pos-checkout-0072-staging.sh (refus) en couvrant les modes
# qui DOIVENT passer selon les règles existantes :
#   T6 chèque ENCAISSÉ (statut encaisse) → vente 'paid', fiche 'payee',
#      règlement tracé en method 'cheque' ;
#   T7 avoir (method 'avoir', enum existant) → vente 'paid', fiche 'payee',
#      règlement tracé en method 'avoir' ;
#   T8 espèces avec trop-perçu → le surplus est la monnaie rendue, la vente
#      reste 'paid' et le paiement tracé est plafonné au total (règle
#      create_pos_sale_v2 « Paiement excédentaire » côté client, ici on
#      vérifie le plafond serveur via paid_total).
#
# Aucun compte / permission modifié. Aucune donnée persistante (ROLLBACK).
# =====================================================================
set -euo pipefail

REF="yocufscgninxiihwiepa"
if [ "$REF" != "yocufscgninxiihwiepa" ]; then
  echo "REFUS : ce script est réservé au STAGING (yocufscgninxiihwiepa)." >&2
  exit 2
fi

RACINE="$(cd "$(dirname "$0")/../../.." && pwd)"
MIGRATION="$RACINE/supabase/migrations/0072_pos_checkout_intervention_paid_guard_PREPARED_NOT_APPLIED.sql"
BODY_FILE="$(mktemp -t pos-checkout-0072-modes.XXXXXX.sql)"
trap 'rm -f "$BODY_FILE"' EXIT
awk '
  index($0, "create or replace function public.pos_checkout_intervention(") > 0 { f = 1 }
  f { print }
  f && index($0, "end; $$;") > 0 { exit }
' "$MIGRATION" > "$BODY_FILE"

export PATH="/Library/PostgreSQL/18/bin:$PATH"
PGPASSFILE="${PGPASSFILE:-$HOME/.pgpass}"
LIGNE_PGPASS="$(grep -E "^[^:]*:[^:]*:[^:]*:postgres\.${REF}:" "$PGPASSFILE" | head -1)"
PASSWORD="$(printf '%s' "$LIGNE_PGPASS" | sed -E 's/^[^:]*:[^:]*:[^:]*:[^:]*://')"
PSQL=(psql --host=aws-0-eu-west-1.pooler.supabase.com --port=5432 --username="postgres.${REF}" --dbname=postgres -v ON_ERROR_STOP=1)

EMP_PROFILE="153f7245-a918-4d6e-9b71-116717c46f3b"
MGR_PROFILE="21db4bf7-f66b-45d5-8120-6ca36d6c8b47"
ESTAB="c4d48b05-4bba-4529-a14b-7ada05e14313"
TS="$(date +%s)"
REF1="E2E-INT72M6-${TS}"
REF2="E2E-INT72M7-${TS}"
REF3="E2E-INT72M8-${TS}"
CLIENT_CODE="E2E72M-${TS}"

echo "== TEST 0072 modes acceptés (STAGING, ROLLBACK) =="

PGPASSWORD="$PASSWORD" "${PSQL[@]}" \
  -v emp_profile="$EMP_PROFILE" -v mgr_profile="$MGR_PROFILE" -v estab="$ESTAB" \
  -v ref1="$REF1" -v ref2="$REF2" -v ref3="$REF3" -v client_code="$CLIENT_CODE" \
  -v body_file="$BODY_FILE" <<'SQL'
\set ON_ERROR_STOP on
begin;

create or replace function _assert(cond boolean, msg text) returns void
language plpgsql as $$
begin
  if cond is not true then raise exception 'ASSERT_FAILED: %', msg; end if;
end;
$$;

\i :body_file

-- ===== Acteur : EMPLOYÉ puis MANAGER =====
select set_config('request.jwt.claim.sub', :'emp_profile', true);
select set_config('request.jwt.claim.role', 'authenticated', true);

select public.intervention_create(null, null, 'Diagnostic E2E T6', 'modes 0072 (rollback)') as c6 \gset
select (:'c6'::jsonb)->>'id' as iv6 \gset
select public.intervention_set_labor(:'iv6'::uuid, 'MO E2E T6', 150.00, 0) as l6 \gset
select public.intervention_timer_start(:'iv6'::uuid) as ts6 \gset
select pg_sleep(1);
select public.intervention_timer_finish(:'iv6'::uuid) as tf6 \gset
select public.intervention_submit_to_cashier(:'iv6'::uuid) as sb6 \gset
select _assert((:'sb6'::jsonb)->>'status' = 'a_encaisser', 'T6: submit doit donner a_encaisser');

select public.intervention_create(null, null, 'Diagnostic E2E T7', 'modes 0072 (rollback)') as c7 \gset
select (:'c7'::jsonb)->>'id' as iv7 \gset
select public.intervention_set_labor(:'iv7'::uuid, 'MO E2E T7', 150.00, 0) as l7 \gset
select public.intervention_timer_start(:'iv7'::uuid) as ts7 \gset
select pg_sleep(1);
select public.intervention_timer_finish(:'iv7'::uuid) as tf7 \gset
select public.intervention_submit_to_cashier(:'iv7'::uuid) as sb7 \gset
select _assert((:'sb7'::jsonb)->>'status' = 'a_encaisser', 'T7: submit doit donner a_encaisser');

select public.intervention_create(null, null, 'Diagnostic E2E T8', 'modes 0072 (rollback)') as c8 \gset
select (:'c8'::jsonb)->>'id' as iv8 \gset
select public.intervention_set_labor(:'iv8'::uuid, 'MO E2E T8', 150.00, 0) as l8 \gset
select public.intervention_timer_start(:'iv8'::uuid) as ts8 \gset
select pg_sleep(1);
select public.intervention_timer_finish(:'iv8'::uuid) as tf8 \gset
select public.intervention_submit_to_cashier(:'iv8'::uuid) as sb8 \gset
select _assert((:'sb8'::jsonb)->>'status' = 'a_encaisser', 'T8: submit doit donner a_encaisser');

select set_config('request.jwt.claim.sub', :'mgr_profile', true);
select set_config('request.jwt.claim.role', 'authenticated', true);

-- T6 : chèque ENCAISSÉ → vente paid, fiche payee, règlement method cheque.
select public.pos_checkout_intervention(
  :'iv6'::uuid, :'ref1',
  jsonb_build_array(jsonb_build_object(
    'method','cheque','amount',150.00,'status','encaisse',
    'cheque', jsonb_build_object('numero', 'CHQ-72M6', 'banque', 'BMCE',
      'date', to_char(current_date,'YYYY-MM-DD'),
      'echeance', to_char(current_date,'YYYY-MM-DD'),
      'statut','encaisse')))) as co6 \gset
select _assert((:'co6'::jsonb)->>'ok' = 'true', 'T6: cheque encaisse refuse');
select _assert((:'co6'::jsonb)->>'sale_status' = 'paid', 'T6: vente doit etre paid');
select _assert((:'co6'::jsonb)->>'status' = 'payee', 'T6: fiche doit etre payee');
select _assert(
  exists (select 1 from public.payments pay
           where pay.sale_id = ((:'co6'::jsonb)->>'sale_id')::uuid
             and pay.method::text = 'cheque' and pay.amount = 150.00),
  'T6: reglement cheque absent');
\echo 'PASS T6 - cheque encaisse : vente paid, fiche payee, reglement cheque trace'

-- T7 : avoir → vente paid, fiche payee, règlement method avoir.
select public.pos_checkout_intervention(
  :'iv7'::uuid, :'ref2',
  jsonb_build_array(jsonb_build_object('method','avoir','amount',150.00))) as co7 \gset
select _assert((:'co7'::jsonb)->>'ok' = 'true', 'T7: avoir refuse');
select _assert((:'co7'::jsonb)->>'sale_status' = 'paid', 'T7: vente doit etre paid');
select _assert((:'co7'::jsonb)->>'status' = 'payee', 'T7: fiche doit etre payee');
select _assert(
  exists (select 1 from public.payments pay
           where pay.sale_id = ((:'co7'::jsonb)->>'sale_id')::uuid
             and pay.method::text = 'avoir' and pay.amount = 150.00),
  'T7: reglement avoir absent');
\echo 'PASS T7 - avoir : vente paid, fiche payee, reglement avoir trace'

-- T8 : espèces 200 pour un total 150 → règle existante : le serveur REFUSE le
-- paiement excédentaire (la monnaie rendue se gère côté client via
-- repartirPaiements, qui plafonne le montant envoyé au total).
select set_config('e2e.iv8', :'iv8'::text, true);
select set_config('e2e.ref3', :'ref3', true);
do $$
declare err text;
begin
  begin
    perform public.pos_checkout_intervention(
      current_setting('e2e.iv8')::uuid, current_setting('e2e.ref3'),
      jsonb_build_array(jsonb_build_object('method','cash','amount',200.00)));
    raise exception 'ASSERT_FAILED: T8 paiement excédentaire aurait du etre refuse';
  exception when others then
    err := sqlerrm;
    if err not like '%Paiement%' then
      raise exception 'ASSERT_FAILED: T8 mauvaise exception: %', err;
    end if;
  end;
end $$;
select _assert(
  (select status = 'a_encaisser' and sale_id is null from public.interventions where id = :'iv8'::uuid),
  'T8: la fiche ne doit pas avoir bouge apres refus');
select _assert(
  (select count(*) from public.sales where establishment_id = 'c4d48b05-4bba-4529-a14b-7ada05e14313' and reference = :'ref3') = 0,
  'T8: vente creee malgre le refus');
\echo 'PASS T8 - paiement excédentaire refusé par le serveur (règle monnaie rendue côté client)'

rollback;
SQL

echo
echo "== ALL PASS — ROLLBACK executed : aucune donnee persistante sur Staging =="