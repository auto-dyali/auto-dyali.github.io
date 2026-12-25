-- ROLLBACK 0100 (documenté) — NE PAS exécuter automatiquement.
-- Supprime RPC/garde ajoutés par 0100/0101. Conserve la table d'audit (append-only,
-- pas de perte de données). Pour suppression table audit: décision explicite séparée.
begin;
drop trigger if exists trg_supplier_invoices_guard_contestation on public.supplier_invoices;
drop function if exists public._supplier_invoices_guard_contestation();
revoke all on function public.resoudre_contestation_facture(uuid, text) from public, anon, authenticated;
drop function if exists public.resoudre_contestation_facture(uuid, text);
-- table supplier_invoice_status_audit CONSERVÉE volontairement (traçabilité).
commit;
