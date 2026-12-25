-- TEST 0097 PHASE 2 — SETUP (commit) : facture de concurrence T97-RACE.
-- Nettoyage préalable idempotent (paiements puis facture — ordre imposé par le
-- garde 0097 : une facture avec paiements n'est pas supprimable).
begin;
delete from public.supplier_payments where reference = 'T97-RACE-PAY';
delete from public.supplier_invoices where number = 'T97-RACE';
insert into public.supplier_invoices (establishment_id, supplier_id, number, invoice_date, total, paid_amount, status, created_at)
values ('c4d48b05-4bba-4529-a14b-7ada05e14313', '31ef5a81-b079-4f56-b37a-27a4a6719890', 'T97-RACE', current_date, 100, 0, 'a_payer', now());
commit;
