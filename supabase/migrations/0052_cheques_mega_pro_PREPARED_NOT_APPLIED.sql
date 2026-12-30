-- 0052_cheques_mega_pro_PREPARED_NOT_APPLIED.sql
-- PREPARED / NOT APPLIED — NE PAS EXECUTER EN PRODUCTION SANS VALIDATION.
-- Objectif : finalisation méga PRO du module Chèques (clients + fournisseurs),
-- photo jointe privée, métadonnées de capture/lecture, série, type.
-- Non destructif : ADD COLUMN IF NOT EXISTS, index IF NOT EXISTS, contraintes
-- élargies compatibles avec les valeurs existantes.

begin;

alter table public.cheques
  add column if not exists direction text not null default 'recu_client',
  add column if not exists supplier_id uuid references public.suppliers(id) on delete set null,
  add column if not exists supplier_invoice_id uuid references public.supplier_invoices(id) on delete set null,
  add column if not exists supplier_payment_id uuid references public.supplier_payments(id) on delete set null,
  add column if not exists series text,
  add column if not exists photo_storage_bucket text,
  add column if not exists photo_storage_path text,
  add column if not exists photo_captured_at timestamptz,
  add column if not exists ocr_payload jsonb not null default '{}'::jsonb,
  add column if not exists ocr_confidence numeric(5,2),
  add column if not exists ocr_provider text,
  add column if not exists cashout_date date,
  add column if not exists rejected_at date,
  add column if not exists rejection_reason text;

-- élargit la contrainte de statut pour couvrir les statuts fournisseurs.
alter table public.cheques drop constraint if exists cheques_status_check;
alter table public.cheques add constraint cheques_status_check check (status in (
  'recu','en_attente','a_deposer','depose','encaisse','rejete','remis_fournisseur','annule',
  'prepare','emis','remis','en_attente_debit','debite'
));

alter table public.cheques drop constraint if exists cheques_direction_check;
alter table public.cheques add constraint cheques_direction_check check (direction in ('recu_client','emis_fournisseur'));

create index if not exists cheques_direction_idx on public.cheques(establishment_id, direction, due_date);
create index if not exists cheques_supplier_idx on public.cheques(supplier_id) where supplier_id is not null;
create index if not exists cheques_supplier_invoice_idx on public.cheques(supplier_invoice_id) where supplier_invoice_id is not null;

comment on column public.cheques.direction is 'recu_client = chèque reçu client/POS ; emis_fournisseur = chèque émis pour payer un fournisseur.';
comment on column public.cheques.photo_storage_path is 'Chemin privé (bucket) de la photo du chèque ; ne jamais exposer publiquement.';
comment on column public.cheques.ocr_payload is 'Résultat brut de la reconnaissance (audit) ; jamais considéré comme vérité sans validation humaine.';

commit;

-- Vérification (lecture seule, après application) :
-- select column_name, data_type from information_schema.columns where table_schema='public' and table_name='cheques' order by ordinal_position;
-- select conname, pg_get_constraintdef(c.oid) from pg_constraint c join pg_class t on t.oid=c.conrelid where t.relname='cheques';

-- Rollback (préparé, non exécuté) :
-- begin;
-- alter table public.cheques drop constraint if exists cheques_direction_check;
-- alter table public.cheques drop column if exists direction;
-- alter table public.cheques drop column if exists supplier_id;
-- alter table public.cheques drop column if exists supplier_invoice_id;
-- alter table public.cheques drop column if exists supplier_payment_id;
-- alter table public.cheques drop column if exists series;
-- alter table public.cheques drop column if exists photo_storage_bucket;
-- alter table public.cheques drop column if exists photo_storage_path;
-- alter table public.cheques drop column if exists photo_captured_at;
-- alter table public.cheques drop column if exists ocr_payload;
-- alter table public.cheques drop column if exists ocr_confidence;
-- alter table public.cheques drop column if exists ocr_provider;
-- alter table public.cheques drop column if exists cashout_date;
-- alter table public.cheques drop column if exists rejected_at;
-- alter table public.cheques drop column if exists rejection_reason;
-- -- remettre l'ancien check statut si nécessaire après audit
-- commit;
