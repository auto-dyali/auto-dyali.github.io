-- Rollback de 20270101124500_audit_psr_decrement_stock_rpc_staging.sql
-- (Le Staging ne possédait pas cette RPC avant la migration.)
begin;
drop function if exists public.decrement_product_stock(uuid, integer);
commit;
