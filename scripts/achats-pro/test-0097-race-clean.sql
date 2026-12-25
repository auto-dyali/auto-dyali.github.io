-- TEST 0097 PHASE 2 — CLEANUP (commit) : démontre aussi que le garde ne bloque
-- la suppression QUE si le solde effectif > 0. Ordre imposé : paid_amount → 0,
-- puis paiements, puis facture.
begin;
update public.supplier_invoices set paid_amount = 0 where number = 'T97-RACE';
delete from public.supplier_payments where reference = 'T97-RACE-PAY';
delete from public.supplier_invoices where number = 'T97-RACE';
select (select count(*) from public.supplier_invoices where number = 'T97-RACE') as residu_factures,
       (select count(*) from public.supplier_payments where reference = 'T97-RACE-PAY') as residu_paiements;
commit;
