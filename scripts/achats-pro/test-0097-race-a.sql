-- TEST 0097 PHASE 2 — Session A : PAIEMENT sous verrou de ligne.
-- Séquence : verrou FOR UPDATE sur la facture → sleep (la session B attend) →
-- paiement RPC (qui re-verrouille la même ligne dans la même transaction) → commit.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '69567f3a-f8a4-40ed-9af3-166bb9439c69', true);
select id from public.supplier_invoices where number = 'T97-RACE' for update;
select pg_sleep(8);
select public.enregistrer_paiement_facture(
  (select id from public.supplier_invoices where number = 'T97-RACE'),
  100, 'virement', current_date, 'T97-RACE-PAY', null
);
commit;
