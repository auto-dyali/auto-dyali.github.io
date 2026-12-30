-- ROLLBACK 0054 — bucket cheque-docs + policies + index/contraintes (STAGING).
-- ⚠ Le bucket `cheque-docs` n'est supprimé que s'il est VIDE (aucun objet).
--   S'il contient des photos de chèques, les objets doivent d'abord être
--   examinés/supprimés manuellement (données métier privées).
-- À n'exécuter qu'avant l'annulation de 0053 puis 0052 (ordre inverse).

begin;

drop policy if exists cheque_docs_select_own on storage.objects;
drop policy if exists cheque_docs_insert_own on storage.objects;
drop policy if exists cheque_docs_update_own on storage.objects;
drop policy if exists cheque_docs_delete_own on storage.objects;

delete from storage.buckets
 where id = 'cheque-docs'
   and not exists (select 1 from storage.objects where bucket_id = 'cheque-docs');

drop index if exists public.cheques_supplier_payment_unique;
drop index if exists public.cheques_supplier_invoice_number_unique;
drop index if exists public.cheques_emis_fournisseur_number_unique;
drop index if exists public.cheques_photo_path_unique;

alter table public.cheques drop constraint if exists cheques_no_data_url_image;
alter table public.cheques drop constraint if exists cheques_photo_meta_coherent;

commit;

-- Vérification :
-- select id, public from storage.buckets where id='cheque-docs';
-- select policyname from pg_policies where schemaname='storage' and tablename='objects' and policyname like 'cheque_docs%';
-- select indexname from pg_indexes where schemaname='public' and tablename='cheques';
