#!/usr/bin/env bash
# =====================================================================
# AUTO DYALI — Chantier 2 : durcissement serveur pos_checkout_intervention (0072)
# Test fonctionnel STAGING TRANSACTIONNEL (tout est annulé en ROLLBACK).
#
# CIBLE : STAGING uniquement (yocufscgninxiihwiepa). Production INTERDITE.
# AUCUNE donnée persistante : la transaction se termine par ROLLBACK.
# Le NOUVEAU corps de pos_checkout_intervention (fichier 0072 prepared) est
# appliqué DANS la transaction puis annulé au ROLLBACK : rien n'est persisté,
# ni fonction, ni vente, ni paiement, ni mouvement de stock.
#
# Couverture (défauts corrigés par 0072) :
#  T1 paiement partiel (50/150)            → exception intervention_payment_incomplete,
#                                             AUCUNE écriture (fiche toujours a_encaisser,
#                                             aucune vente, aucun mouvement de stock).
#  T2 référence déjà portée par une autre vente → exception reference_already_used_by_other_sale
#                                             (la vente étrangère n'est PAS rattachée).
#  T3 chèque en_attente                   → exception intervention_payment_incomplete
#                                             (un chèque non encaissé n'est pas un encaissement).
#  T4 espèces complètes (150/150)         → ok, fiche payee, vente 'paid', sale_total/sale_status
#                                             retournés, stock bougé UNE seule fois.
#  T5 re-checkout même référence          → idempotent, même vente, stock inchangé,
#                                             sale_status/sale_total toujours exacts.
#
# Comptes de test AUTORISÉS sur Staging (voir .env.playwright.local) :
#  - employe.test.staging@gmail.com        (role employee + fiche employé)
#  - e2e.manager.cheques3@staging…         (role manager, côté caisse)
# =====================================================================
set -euo pipefail

REF="yocufscgninxiihwiepa"
if [ "$REF" != "yocufscgninxiihwiepa" ]; then
  echo "REFUS : ce script est réservé au STAGING (yocufscgninxiihwiepa)." >&2
  exit 2
fi

RACINE="$(cd "$(dirname "$0")/../../.." && pwd)"
MIGRATION="$RACINE/supabase/migrations/0072_pos_checkout_intervention_paid_guard_PREPARED_NOT_APPLIED.sql"
if [ ! -f "$MIGRATION" ]; then
  echo "REFUS : migration 0072 introuvable : $MIGRATION" >&2
  exit 2
fi

# Extraction du NOUVEAU corps de la fonction depuis le fichier 0072 (source unique).
BODY_FILE="$(mktemp -t pos-checkout-0072-body.XXXXXX.sql)"
trap 'rm -f "$BODY_FILE"' EXIT
awk '
  index($0, "create or replace function public.pos_checkout_intervention(") > 0 { f = 1 }
  f { print }
  f && index($0, "end; $$;") > 0 { exit }
' "$MIGRATION" > "$BODY_FILE"
if ! grep -q "intervention_payment_incomplete" "$BODY_FILE"; then
  echo "REFUS : corps 0072 incomplet ou non extrait (garde intervention_payment_incomplete absente)." >&2
  exit 2
fi

export PATH="/Library/PostgreSQL/18/bin:$PATH"
PGPASSFILE="${PGPASSFILE:-$HOME/.pgpass}"
LIGNE_PGPASS="$(grep -E "^[^:]*:[^:]*:[^:]*:postgres\.${REF}:" "$PGPASSFILE" | head -1)"
PASSWORD="$(printf '%s' "$LIGNE_PGPASS" | sed -E 's/^[^:]*:[^:]*:[^:]*:[^:]*://')"
PSQL=(psql --host=aws-0-eu-west-1.pooler.supabase.com --port=5432 --username="postgres.${REF}" --dbname=postgres -v ON_ERROR_STOP=1)

# Profils / établissement / produit de test (Staging) — vérifiés en lecture seule.
EMP_PROFILE="153f7245-a918-4d6e-9b71-116717c46f3b"  # employe.test.staging@gmail.com
MGR_PROFILE="21db4bf7-f66b-45d5-8120-6ca36d6c8b47"  # e2e.manager.cheques3@staging.autodyali.test
ESTAB="c4d48b05-4bba-4529-a14b-7ada05e14313"
# Produit de test choisi DANS la transaction parmi les produits actifs avec
# stock >= 1 (le stock réel bouge avec les ventes E2E : jamais de hardcoded).

TS="$(date +%s)"
SALE_REF="E2E-INT72-${TS}"
COLL_REF="E2E-INT72C-${TS}"
CLIENT_CODE="E2E72-${TS}"
PLATE="E72${TS: -6}"

echo "== TEST 0072 pos_checkout_intervention (STAGING, ROLLBACK) =="
echo "sale_ref=$SALE_REF collision_ref=$COLL_REF client_code=$CLIENT_CODE plate=$PLATE"

PGPASSWORD="$PASSWORD" "${PSQL[@]}" \
  -v emp_profile="$EMP_PROFILE" \
  -v mgr_profile="$MGR_PROFILE" \
  -v estab="$ESTAB" \
  -v sale_ref="$SALE_REF" \
  -v coll_ref="$COLL_REF" \
  -v client_code="$CLIENT_CODE" \
  -v plate="$PLATE" \
  -v body_file="$BODY_FILE" <<'SQL'
\set ON_ERROR_STOP on
begin;

-- Assistant d'assertions (disparaît au ROLLBACK, comme le corps 0072).
create or replace function _assert(cond boolean, msg text) returns void
language plpgsql as $$
begin
  if cond is not true then raise exception 'ASSERT_FAILED: %', msg; end if;
end;
$$;

-- ===== NOUVEAU corps 0072 appliqué DANS la transaction (annulé au ROLLBACK) =====
\i :body_file
select _assert(
  (select position('intervention_payment_incomplete' in prosrc) > 0
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'pos_checkout_intervention'),
  'etape0: nouveau corps 0072 non applique');
\echo 'PASS 0 - nouveau corps 0072 actif dans la transaction'

-- ===== Acteur : EMPLOYÉ (création de la fiche) =====
select set_config('request.jwt.claim.sub', :'emp_profile', true);
select set_config('request.jwt.claim.role', 'authenticated', true);

insert into public.clients (establishment_id, code, full_name)
values (:'estab', :'client_code', 'Client E2E 0072 Rollback')
returning id as client_id \gset

insert into public.vehicles (establishment_id, client_id, plate, brand, model)
values (:'estab', :'client_id', :'plate', 'Renault', 'Clio')
returning id as vehicle_id \gset

select public.intervention_create(:'client_id', :'vehicle_id', 'Diagnostic E2E 0072',
  'test durcissement checkout (rollback)') as created \gset
select (:'created'::jsonb)->>'id' as iv \gset

-- Produit de test réel : choisi dans la transaction parmi les produits actifs
-- avec stock >= 1 (le stock réel évolue avec les ventes E2E ; jamais de valeur
-- figée). Quantité plafonnée au stock disponible ; total attendu = pièce + MO.
select count(*) as nb_prod from public.products
where establishment_id = :'estab' and is_active = true and coalesce(stock, 0) >= 1 \gset
select _assert(:nb_prod >= 1, 'prep: aucun produit actif avec stock >= 1 en Staging');
select id as product, stock as product_stock, coalesce(sale_price, 0) as product_price
from public.products
where establishment_id = :'estab' and is_active = true and coalesce(stock, 0) >= 1
order by stock desc limit 1 \gset
select least(2, floor(:'product_stock'::numeric)::int) as qty,
       round((least(2, floor(:'product_stock'::numeric)::int) * :'product_price'::numeric)::numeric, 2) + 150 as expected_total \gset
\echo produit= :product stock= :product_stock qty= :qty expected_total= :expected_total
select set_config('e2e.expected_total', :'expected_total'::text, true);

select public.intervention_add_item(:'iv'::uuid, :'product'::uuid, :'qty') as added_item \gset
select _assert((:'added_item'::jsonb)->>'ok' = 'true', 'prep: ajout piece refuse');
select public.intervention_set_labor(:'iv'::uuid, 'Main-d''oeuvre E2E 0072', 150.00, 0) as added_labor \gset
select _assert((:'added_labor'::jsonb)->>'ok' = 'true', 'prep: ajout main-oeuvre refuse');
select public.intervention_timer_start(:'iv'::uuid) as t_start \gset
select _assert((:'t_start'::jsonb)->>'ok' = 'true', 'prep: timer_start refuse');
select pg_sleep(1);
select public.intervention_timer_finish(:'iv'::uuid) as t_finish \gset
select _assert((:'t_finish'::jsonb)->>'status' = 'terminee', 'prep: finish echoue');
select public.intervention_submit_to_cashier(:'iv'::uuid) as submitted \gset
select _assert((:'submitted'::jsonb)->>'status' = 'a_encaisser', 'prep: submit doit donner a_encaisser');

-- ===== Acteur : MANAGER (côté caisse) =====
select set_config('request.jwt.claim.sub', :'mgr_profile', true);
select set_config('request.jwt.claim.role', 'authenticated', true);

-- T1 : paiement partiel → exception, AUCUNE écriture.
-- (psql n'interpole pas :var dans les blocs $$ → valeurs via set_config transactionnel.)
select set_config('e2e.iv', :'iv'::text, true);
select set_config('e2e.sale_ref', :'sale_ref', true);
select count(*) as pay_before from public.payments where establishment_id = :'estab' \gset
do $$
declare err text;
begin
  begin
    perform public.pos_checkout_intervention(
      current_setting('e2e.iv')::uuid, current_setting('e2e.sale_ref'),
      jsonb_build_array(jsonb_build_object('method','cash','amount',(current_setting('e2e.expected_total')::numeric - 100))));
    raise exception 'ASSERT_FAILED: T1 paiement partiel aurait du etre refuse';
  exception when others then
    err := sqlerrm;
    if err not like '%intervention_payment_incomplete%' then
      raise exception 'ASSERT_FAILED: T1 mauvaise exception: %', err;
    end if;
  end;
end $$;
select _assert(
  (select status = 'a_encaisser' and sale_id is null and paid_at is null
     from public.interventions where id = :'iv'::uuid),
  'T1: la fiche ne doit pas avoir bouge apres refus');
select _assert(
  (select count(*) from public.sales where establishment_id = :'estab' and reference = :'sale_ref') = 0
  and (select count(*) from public.stock_movements where reference = :'sale_ref') = 0
  and (select count(*) from public.payments where establishment_id = :'estab') = :pay_before,
  'T1: ecriture partielle detectee (vente/mouvement/paiement)');
\echo 'PASS T1 - paiement partiel refuse (intervention_payment_incomplete), aucune ecriture'

-- T2 : référence déjà portée par une vente non liée → refus, pas de détournement.
select public.create_pos_sale_v2(
  :'coll_ref', null, null, null,
  jsonb_build_array(jsonb_build_object(
    'product_id', null, 'service_id', null, 'label', 'Prestation collision',
    'quantity', 1, 'unit_price', 100.00, 'tax_rate', 0, 'discount', 0)),
  jsonb_build_array(jsonb_build_object('method','cash','amount',100.00))) as collision_sale \gset
select set_config('e2e.coll_ref', :'coll_ref', true);
do $$
declare err text;
begin
  begin
    perform public.pos_checkout_intervention(
      current_setting('e2e.iv')::uuid, current_setting('e2e.coll_ref'),
      jsonb_build_array(jsonb_build_object('method','cash','amount',current_setting('e2e.expected_total')::numeric)));
    raise exception 'ASSERT_FAILED: T2 reference collision aurait du etre refusee';
  exception when others then
    err := sqlerrm;
    if err not like '%reference_already_used_by_other_sale%' then
      raise exception 'ASSERT_FAILED: T2 mauvaise exception: %', err;
    end if;
  end;
end $$;
select _assert(
  (select count(*) from public.interventions
    where id = :'iv'::uuid and sale_id = :'collision_sale'::uuid) = 0,
  'T2: la vente collision ne doit PAS etre rattachee a la fiche');
select _assert(
  (select status = 'a_encaisser' and sale_id is null from public.interventions where id = :'iv'::uuid),
  'T2: la fiche ne doit pas avoir bouge');
\echo 'PASS T2 - reference collision refusee (reference_already_used_by_other_sale), aucune liaison'

-- T3 : chèque en_attente → pas un encaissement → exception, aucune écriture.
do $$
declare err text;
begin
  begin
    perform public.pos_checkout_intervention(
      current_setting('e2e.iv')::uuid, current_setting('e2e.sale_ref'),
      jsonb_build_array(jsonb_build_object(
        'method','cheque','amount',current_setting('e2e.expected_total')::numeric,'status','en_attente',
        'cheque', jsonb_build_object('numero','CHQ-72','banque','BMCE',
          'date', to_char(current_date,'YYYY-MM-DD'),
          'echeance', to_char(current_date + 30,'YYYY-MM-DD'),
          'statut','en_attente'))));
    raise exception 'ASSERT_FAILED: T3 cheque en_attente aurait du etre refuse';
  exception when others then
    err := sqlerrm;
    if err not like '%intervention_payment_incomplete%' then
      raise exception 'ASSERT_FAILED: T3 mauvaise exception: %', err;
    end if;
  end;
end $$;
select _assert(
  (select status = 'a_encaisser' and sale_id is null from public.interventions where id = :'iv'::uuid),
  'T3: la fiche ne doit pas avoir bouge');
select _assert(
  (select count(*) from public.sales where establishment_id = :'estab' and reference = :'sale_ref') = 0,
  'T3: vente partielle detectee');
\echo 'PASS T3 - cheque en_attente refuse (intervention_payment_incomplete), aucune ecriture'

-- T4 : espèces complètes → vente 'paid', fiche payee, totaux serveur retournés.
select count(*) as mv_before from public.stock_movements where reference = :'sale_ref' \gset
select _assert(:mv_before = 0, 'T4: mouvements de stock preexistants sur cette ref');
select public.pos_checkout_intervention(
  :'iv'::uuid, :'sale_ref',
  jsonb_build_array(jsonb_build_object('method','cash','amount',(:'expected_total'::numeric)))) as checkout \gset
select _assert((:'checkout'::jsonb)->>'ok' = 'true', 'T4: checkout refuse');
select _assert((:'checkout'::jsonb)->>'status' = 'payee', 'T4: statut fiche doit etre payee');
select _assert((:'checkout'::jsonb)->>'sale_status' = 'paid', 'T4: sale_status doit etre paid');
select _assert((( :'checkout'::jsonb)->>'sale_total')::numeric = :'expected_total'::numeric, 'T4: sale_total doit etre le total attendu');
select _assert((( :'checkout'::jsonb)->>'paid_total')::numeric = :'expected_total'::numeric, 'T4: paid_total doit etre le total attendu');
select _assert(
  (select status = 'payee' and sale_id is not null and paid_at is not null
     from public.interventions where id = :'iv'::uuid),
  'T4: intervention doit etre payee avec sale_id');
select _assert(
  (select count(*) from public.sales
    where establishment_id = :'estab' and reference = :'sale_ref') = 1,
  'T4: plusieurs ventes creees (doublon)');
select count(*) as mv_after4 from public.stock_movements where reference = :'sale_ref' \gset
select _assert(:mv_after4 >= 1, 'T4: aucun mouvement de stock apres encaissement');
select _assert(
  (select count(*) from public.payments
    where establishment_id = :'estab'
      and sale_id = (select sale_id from public.interventions where id = :'iv'::uuid)
      and method = 'cash' and amount = :'expected_total'::numeric) = 1,
  'T4: reglement cash 150 absent ou duplique');
\echo 'PASS T4 - checkout complet : vente paid, fiche payee, sale_total/sale_status exacts'

-- T5 : re-checkout idempotent → même vente, stock inchangé, totaux exacts.
select public.pos_checkout_intervention(
  :'iv'::uuid, :'sale_ref',
  jsonb_build_array(jsonb_build_object('method','cash','amount',(:'expected_total'::numeric)))) as checkout2 \gset
select _assert((:'checkout2'::jsonb)->>'idempotent' = 'true', 'T5: re-checkout doit etre idempotent');
select _assert(
  (:'checkout2'::jsonb)->>'sale_id'
    = (select sale_id::text from public.interventions where id = :'iv'::uuid),
  'T5: re-checkout a retourne une autre vente');
select _assert((:'checkout2'::jsonb)->>'sale_status' = 'paid', 'T5: sale_status idempotent doit etre paid');
select _assert((( :'checkout2'::jsonb)->>'sale_total')::numeric = :'expected_total'::numeric, 'T5: sale_total idempotent doit etre le total attendu');
select _assert(
  (select count(*) from public.sales
    where establishment_id = :'estab' and reference = :'sale_ref') = 1
  and (select count(*) from public.stock_movements where reference = :'sale_ref') = :mv_after4,
  'T5: deuxieme vente ou double debit de stock detecte');
\echo 'PASS T5 - re-checkout idempotent : 1 vente, stock inchange, totaux exacts'

rollback;
SQL

echo
echo "== ALL PASS — ROLLBACK executed : aucun corps 0072, aucune donnee persistante sur Staging =="
