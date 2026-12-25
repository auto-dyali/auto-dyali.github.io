-- ROLLBACK 0097 — suppression du garde serveur d'annulation des factures.
-- Réversible intégralement : le garde n'a modifié AUCUNE fonction existante,
-- AUCUNE donnée, AUCUNE ACL/RLS (déclencheur + fonction uniquement).
-- À exécuter manuellement en cas d'incident (STAGING ou PRODUCTION selon GO).
begin;
drop trigger if exists trg_supplier_invoices_guard_annulation on public.supplier_invoices;
drop function if exists public._supplier_invoices_guard_annulation();
commit;
