-- TEST 0097 PHASE 2 — Session B1 (PENDANT que A tient le verrou) :
-- l'annulation doit ATTENDRE le verrou de ligne puis échouer en 55P03
-- (lock_timeout 3 s < sleep 8 s de A) — aucune incohérence possible.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '69567f3a-f8a4-40ed-9af3-166bb9439c69', true);
set lock_timeout = '3s';
update public.supplier_invoices set status = 'annulee' where number = 'T97-RACE';
commit;
