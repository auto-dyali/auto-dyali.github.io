-- ROLLBACK 0052 — colonnes/statuts chèques méga (STAGING yocufscgninxiihwiepa).
-- ⚠ Déstructif sur les colonnes ajoutées par 0052 : toute donnée saisie dans
--   direction / series / photo_* / ocr_* / supplier_* / cashout / rejection
--   sera PERDUE. À n'exécuter qu'après sauvegarde vérifiée.
-- Prérequis : 0054 puis 0053 doivent être annulés AVANT celui-ci (ordre inverse).

begin;

-- 1) Annuler d'abord 0054 (index/contraintes/policies) et 0053 (RPC) si présents.

-- 2) Remettre la contrainte de statut d'origine (8 statuts, pré-0052).
alter table public.cheques drop constraint if exists cheques_direction_check;
alter table public.cheques drop constraint if exists cheques_status_check;
alter table public.cheques add constraint cheques_status_check check (status in (
  'recu','en_attente','a_deposer','depose','encaisse','rejete','remis_fournisseur','annule'
));

-- 3) Supprimer les colonnes ajoutées par 0052.
alter table public.cheques drop column if exists rejection_reason;
alter table public.cheques drop column if exists rejected_at;
alter table public.cheques drop column if exists cashout_date;
alter table public.cheques drop column if exists ocr_provider;
alter table public.cheques drop column if exists ocr_confidence;
alter table public.cheques drop column if exists ocr_payload;
alter table public.cheques drop column if exists photo_captured_at;
alter table public.cheques drop column if exists photo_storage_path;
alter table public.cheques drop column if exists photo_storage_bucket;
alter table public.cheques drop column if exists series;
alter table public.cheques drop column if exists supplier_payment_id;
alter table public.cheques drop column if exists supplier_invoice_id;
alter table public.cheques drop column if exists supplier_id;
alter table public.cheques drop column if exists direction;

commit;

-- Vérification :
-- select column_name from information_schema.columns where table_schema='public' and table_name='cheques' order by ordinal_position;
-- select conname, pg_get_constraintdef(c.oid) from pg_constraint c where c.conname like 'cheques_%';
