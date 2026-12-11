-- AUTO_D — B-02 : ROLLBACK de 20261211090000_refund_pos_sale_role_guard.sql
--
-- Restitue EXACTEMENT l'état précédent : la RPC `refund_pos_sale` disparaît
-- et les policies restrictives sont retirées (les policies permissives
-- d'origine — `tenant_isolation`, `managers_insert_audit_log` — ne sont pas
-- touchées).
--
-- ATTENTION : ce rollback ré-ouvre la faille B-02 (un « employee » peut de
-- nouveau écrire directement via l'API REST). À n'utiliser qu'en cas de
-- blocage fonctionnel avéré, et dans ce cas rejouer la migration dans la
-- foulée. À jouer AVANT toute migration de données (ORDER BY Files).

\set ON_ERROR_STOP on

drop policy if exists payments_refund_guard            on public.payments;
drop policy if exists payments_delete_guard            on public.payments;
drop policy if exists sales_refund_guard               on public.sales;
drop policy if exists sales_delete_guard               on public.sales;
drop policy if exists stock_movements_refund_guard     on public.stock_movements;
drop policy if exists stock_movements_delete_guard     on public.stock_movements;

drop function if exists public.refund_pos_sale(uuid, text);
