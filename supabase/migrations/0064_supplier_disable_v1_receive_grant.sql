-- 0064_supplier_disable_v1_receive_grant.sql
-- Complément 0062: retirer EXECUTE authenticated sur v1 (fonction désactivée).
begin;
REVOKE ALL ON FUNCTION public.receive_purchase_order(uuid, uuid, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.receive_purchase_order(uuid, uuid, text) FROM anon, authenticated, service_role;
commit;
