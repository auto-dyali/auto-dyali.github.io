-- TEST 0097 PHASE 2 — Session B2 (APRÈS commit du paiement de A) :
-- l'annulation passe le verrou (plus détenu) mais le GARDE SERVEUR 0097 la
-- refuse : solde effectif 100 > 0 → P0001 « Annulation refusée ».
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '69567f3a-f8a4-40ed-9af3-166bb9439c69', true);
update public.supplier_invoices set status = 'annulee' where number = 'T97-RACE';
commit;
