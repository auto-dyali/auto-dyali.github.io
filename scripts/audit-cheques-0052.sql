-- AUDIT LECTURE SEULE — CHÈQUES / 0052 (à exécuter AVANT toute application)
-- Ne modifie aucune donnée.

-- 1) Colonnes table cheques
select column_name, data_type, is_nullable, column_default
from information_schema.columns
where table_schema='public' and table_name='cheques'
order by ordinal_position;

-- 2) Contraintes
select conname, pg_get_constraintdef(c.oid) as def
from pg_constraint c
join pg_class t on t.oid=c.conrelid
join pg_namespace n on n.oid=t.relnamespace
where n.nspname='public' and t.relname='cheques'
order by conname;

-- 3) Index
select indexname, indexdef
from pg_indexes
where schemaname='public' and tablename='cheques'
order by indexname;

-- 4) RLS / policies
select relname, relrowsecurity, relforcerowsecurity
from pg_class where relname in ('cheques','cheque_events','cheque_messages','cheque_notifications');
select schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
from pg_policies
where schemaname='public' and tablename in ('cheques','cheque_events','cheque_messages','cheque_notifications')
order by tablename, policyname;

-- 5) Statuts existants (compatibilité)
select status, count(*) from public.cheques group by status order by 2 desc;

-- 6) Doublons potentiels numéro/établissement
select establishment_id, number, count(*) from public.cheques group by establishment_id, number having count(*) > 1;

-- 7) Lignes orphelines / liens
select count(*) filter (where sale_id is not null) as avec_vente,
       count(*) filter (where client_id is not null) as avec_client,
       count(*) filter (where image_url is not null and image_url <> '') as avec_photo
from public.cheques;

-- 8) Vérifier présence migration 0052 colonnes (après application seulement)
select column_name from information_schema.columns
where table_schema='public' and table_name='cheques'
  and column_name in ('direction','supplier_id','supplier_invoice_id','supplier_payment_id','series','photo_storage_path','ocr_payload');

-- 9) Storage bucket (à vérifier via dashboard/storage SQL selon environnement)
-- select id, name, public from storage.buckets where id='cheque-docs';
