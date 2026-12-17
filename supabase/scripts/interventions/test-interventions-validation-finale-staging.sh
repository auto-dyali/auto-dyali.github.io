#!/usr/bin/env bash
# =====================================================================
# AUTO DYALI — Chantier 2 : Validation finale → transfert AUTO POS
# Test fonctionnel STAGING transactionnel (tout est annulé en ROLLBACK).
#
# CIBLE : STAGING uniquement (yocufscgninxiihwiepa). Production INTERDITE.
# AUCUNE donnée persistante : la transaction se termine par ROLLBACK.
# AUCUN compte / permission modifié.
#
# Couverture (exigences Chantier 2) :
#  1. Création → statut 'brouillon' (« En attente »), RIEN en caisse
#     (submitted_at null, sale_id null → aucune apparition prématurée).
#  2. Pièce (catalogue STOCK existant) + main-d'œuvre manuelle (RPC existante).
#  3. Chronomètre serveur : start → pause → resume → finish.
#  4. Validation finale (intervention_submit_to_cashier) → 'a_encaisser'
#     + idempotence (re-submit → idempotent, un seul événement 'submit').
#  5. Payload caisse (intervention_get_checkout_payload) : conservation
#     client / véhicule / pièces / quantités / prix / TVA / total.
#  6. Checkout AUTO POS existant (pos_checkout_intervention) : UNE seule
#     vente, stock mouvu une seule fois, statut 'payee'.
#  7. Protection doublons : re-checkout → idempotent, même vente,
#     aucun deuxième débit de stock.
#
# Comptes de test AUTORISÉS sur Staging (voir .env.playwright.local) :
#  - employe.test.staging@gmail.com        (role employee + fiche employé)
#  - e2e.manager.cheques3@staging…         (role manager, côté caisse)
# NOTE : le caissier Staging (e2e.caissier.cheques3@…) n'a PAS la permission
# pos/can_edit (permissions table vide pour l'établissement) — faille connue,
# migration 0070 en attente. Le circuit caisse est donc vérifié avec le rôle
# manager (contournement prévu par les RPC). Aucune permission n'est créée.
# =====================================================================
set -euo pipefail

REF="yocufscgninxiihwiepa"
if [ "$REF" != "yocufscgninxiihwiepa" ]; then
  echo "REFUS : ce script est réservé au STAGING (yocufscgninxiihwiepa)." >&2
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
PRODUCT="09260c21-61ea-4701-ba24-c53f159aed9c"      # produit actif avec stock>0

TS="$(date +%s)"
SALE_REF="E2E-INT-RB-${TS}"
CLIENT_CODE="E2E-RB-${TS}"
PLATE="E2E${TS: -6}"

echo "== TEST VALIDATION FINALE → AUTO POS (STAGING, ROLLBACK) =="
echo "sale_ref=$SALE_REF client_code=$CLIENT_CODE plate=$PLATE"

PGPASSWORD="$PASSWORD" "${PSQL[@]}" \
  -v emp_profile="$EMP_PROFILE" \
  -v mgr_profile="$MGR_PROFILE" \
  -v estab="$ESTAB" \
  -v product="$PRODUCT" \
  -v sale_ref="$SALE_REF" \
  -v client_code="$CLIENT_CODE" \
  -v plate="$PLATE" <<'SQL'
\set ON_ERROR_STOP on
begin;

-- Assistant d'assertions (fonction temporaire de transaction : CREATE TEMP est
-- refusé par le pooler Staging ; une fonction classique créée dans la transaction
-- disparaît au ROLLBACK, aucune donnée/objet ne persiste)
create or replace function _assert(cond boolean, msg text) returns void
language plpgsql as $$
begin
  if cond is not true then raise exception 'ASSERT_FAILED: %', msg; end if;
end;
$$;

-- ===== Acteur : EMPLOYÉ (compte de test autorisé) =====
select set_config('request.jwt.claim.sub', :'emp_profile', true);
select set_config('request.jwt.claim.role', 'authenticated', true);

-- Client + véhicule de test (insérés dans la transaction, annulés au ROLLBACK)
insert into public.clients (establishment_id, code, full_name)
values (:'estab', :'client_code', 'Client E2E Rollback')
returning id as client_id \gset

insert into public.vehicles (establishment_id, client_id, plate, brand, model)
values (:'estab', :'client_id', :'plate', 'Renault', 'Clio')
returning id as vehicle_id \gset

-- 1) CRÉATION → 'brouillon' (« En attente ») : jamais la caisse à ce stade
select public.intervention_create(:'client_id', :'vehicle_id', 'Diagnostic E2E',
  'test validation finale -> AUTO POS (rollback)') as created \gset
select (:'created'::jsonb)->>'id' as iv \gset
select (:'created'::jsonb)->>'status' as created_status \gset
select _assert(:'created_status' = 'brouillon',
  'etape1: statut initial doit etre brouillon (En attente)');
select _assert(
  (select status = 'brouillon' and submitted_at is null and sale_id is null
     from public.interventions where id = :'iv'::uuid),
  'etape1: apparition prematuree en caisse (submitted_at/sale_id non nuls)');
\echo 'PASS 1 - creation : statut En attente (brouillon), rien en caisse'

-- 2) PIÈCE (catalogue STOCK) + MAIN-D'ŒUVRE manuelle (fonctionnalité existante)
select public.intervention_add_item(:'iv'::uuid, :'product'::uuid, 2) as added_item \gset
select _assert((:'added_item'::jsonb)->>'ok' = 'true', 'etape2: ajout piece refuse');
select public.intervention_set_labor(:'iv'::uuid, 'Main-d''oeuvre E2E', 150.00, 0) as added_labor \gset
select _assert((:'added_labor'::jsonb)->>'ok' = 'true', 'etape2: ajout main-oeuvre refuse');
select _assert(
  (select parts_total = 0 and labor_total = 150 and grand_total = 150
     and (select count(*) from public.intervention_items
           where intervention_id = :'iv'::uuid) = 2
     from public.interventions where id = :'iv'::uuid),
  'etape2: totaux incoherents (attendu pieces=0, MO=150, total=150, 2 lignes)');
\echo 'PASS 2 - piece + main-oeuvre : lignes et totaux corrects'

-- 3) CHRONOMÈTRE SERVEUR : start → pause → resume → finish
select public.intervention_timer_start(:'iv'::uuid) as t_start \gset
select _assert((:'t_start'::jsonb)->>'ok' = 'true', 'etape3: timer_start refuse');
select pg_sleep(1);
select public.intervention_timer_pause(:'iv'::uuid) as t_pause \gset
select _assert((:'t_pause'::jsonb)->>'status' = 'en_pause', 'etape3: pause echouee');
select public.intervention_timer_resume(:'iv'::uuid) as t_resume \gset
select _assert((:'t_resume'::jsonb)->>'ok' = 'true', 'etape3: resume refuse');
select public.intervention_timer_finish(:'iv'::uuid) as t_finish \gset
select _assert(
  (select status = 'terminee' and ended_at is not null and active_seconds >= 1
     from public.interventions where id = :'iv'::uuid),
  'etape3: finish echoue (terminee/ended_at/active_seconds)');
\echo 'PASS 3 - chronometre : start/pause/resume/finish OK'

-- 4) VALIDATION FINALE (submit) → 'a_encaisser' + idempotence
select public.intervention_submit_to_cashier(:'iv'::uuid) as submitted \gset
select _assert((:'submitted'::jsonb)->>'status' = 'a_encaisser',
  'etape4: submit doit donner a_encaisser');
select _assert(
  (select status = 'a_encaisser' and submitted_at is not null and sale_id is null
     from public.interventions where id = :'iv'::uuid),
  'etape4: transfert caisse non effectue (a_encaisser/submitted_at/sale_id)');
select public.intervention_submit_to_cashier(:'iv'::uuid) as submitted2 \gset
select _assert((:'submitted2'::jsonb)->>'idempotent' = 'true',
  'etape4: re-submit doit etre idempotent');
select _assert(
  (select count(*) from public.intervention_time_events
    where intervention_id = :'iv'::uuid and event_type = 'submit') = 1,
  'etape4: doublon - plusieurs evenements submit');
\echo 'PASS 4 - validation finale : transfert a_encaisser + idempotence'

-- ===== Acteur : MANAGER (côté caisse ; caissier Staging sans permission POS) =====
select set_config('request.jwt.claim.sub', :'mgr_profile', true);
select set_config('request.jwt.claim.role', 'authenticated', true);

-- 5) PAYLOAD CAISSE : conservation client/véhicule/pièces/qtés/prix/TVA/total
select public.intervention_get_checkout_payload(:'iv'::uuid) as payload \gset
select _assert((:'payload'::jsonb)->>'ok' = 'true', 'etape5: payload refuse');
select _assert(
  (:'payload'::jsonb)->'intervention'->>'client_id' = :'client_id'
  and (:'payload'::jsonb)->'intervention'->>'vehicle_id' = :'vehicle_id',
  'etape5: conservation client/vehicule perdue');
select _assert(
  ((:'payload'::jsonb)->'intervention'->>'grand_total')::numeric = 150
  and ((:'payload'::jsonb)->'intervention'->>'parts_total')::numeric = 0
  and ((:'payload'::jsonb)->'intervention'->>'labor_total')::numeric = 150
  and jsonb_array_length(:'payload'::jsonb->'items') = 2
  and exists (select 1 from jsonb_array_elements(:'payload'::jsonb->'items') el
               where el->>'kind' = 'main_oeuvre'
                 and (el->>'unit_price')::numeric = 150)
  and exists (select 1 from jsonb_array_elements(:'payload'::jsonb->'items') el
               where el->>'kind' = 'piece'
                 and (el->>'quantity')::numeric = 2
                 and el->>'product_id' = :'product'
                 and (el->>'tax_rate')::numeric >= 0),
  'etape5: conservation lignes/qty/prix/TVA/total perdue');
\echo 'PASS 5 - payload caisse : client, vehicule, pieces, qtes, prix, TVA, total conserves'

-- 6) CHECKOUT AUTO POS EXISTANT : vente unique + stock bougé une seule fois
select count(*) as mv_before from public.stock_movements where reference = :'sale_ref' \gset
select _assert(:mv_before = 0, 'etape6: mouvements de stock preexistants sur cette ref');
select public.pos_checkout_intervention(
  :'iv'::uuid, :'sale_ref',
  jsonb_build_array(jsonb_build_object('method','cash','amount',150.00))) as checkout \gset
select _assert((:'checkout'::jsonb)->>'ok' = 'true', 'etape6: checkout refuse');
select _assert(
  (select status = 'payee' and sale_id is not null and paid_at is not null
     from public.interventions where id = :'iv'::uuid),
  'etape6: intervention doit etre payee avec sale_id');
select _assert(
  (select count(*) from public.sales
    where establishment_id = :'estab' and reference = :'sale_ref') = 1,
  'etape6: plusieurs ventes creees (doublon)');
select _assert(
  (select count(*) from public.stock_movements where reference = :'sale_ref') >= 1,
  'etape6: aucun mouvement de stock apres encaissement');
select count(*) as mv_after1 from public.stock_movements where reference = :'sale_ref' \gset
\echo 'PASS 6 - checkout AUTO POS : vente unique + stock bouge une seule fois + payee'

-- 7) PROTECTION DOUBLONS : re-checkout idempotent
select public.pos_checkout_intervention(
  :'iv'::uuid, :'sale_ref',
  jsonb_build_array(jsonb_build_object('method','cash','amount',150.00))) as checkout2 \gset
select _assert((:'checkout2'::jsonb)->>'idempotent' = 'true',
  'etape7: re-checkout doit etre idempotent');
select _assert(
  (:'checkout2'::jsonb)->>'sale_id'
    = (select sale_id::text from public.interventions where id = :'iv'::uuid),
  'etape7: re-checkout a retourne une autre vente');
select _assert(
  (select count(*) from public.sales
    where establishment_id = :'estab' and reference = :'sale_ref') = 1
  and (select count(*) from public.stock_movements
        where reference = :'sale_ref') = :mv_after1,
  'etape7: deuxieme vente ou double debit de stock detecte');
\echo 'PASS 7 - protection doublons : re-checkout idempotent, 1 vente, stock inchange'

rollback;
SQL

echo
echo "== ALL PASS — ROLLBACK executed : aucune donnee persistante sur Staging =="
