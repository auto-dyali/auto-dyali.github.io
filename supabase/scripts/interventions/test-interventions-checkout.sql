-- Checkout test (STAGING) - ROLLBACK. Requires create_pos_sale_v2 present.
begin;
select set_config('request.jwt.claim.sub', '<MANAGER_PROFILE>', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
-- after creating/finishing/submitting intervention with items:
-- select public.pos_checkout_intervention('<INTERVENTION_UUID>','TEST-INT-001','[{"method":"cash","amount":100.00}]'::jsonb);
-- repeat for idempotence
-- select count(*) from public.sales where reference='TEST-INT-001'; -- expect 1
-- select count(*) from public.stock_movements where reference='TEST-INT-001';
rollback;
