-- postcheck-0068.sql
-- Postcontrôle après application de 0068.
-- Lecture seule. Vérifie que les colonnes et contraintes sont présentes.

-- Colonnes clients
select 'clients_client_type' as colonne, count(*) as present
from information_schema.columns
where table_schema='public' and table_name='clients' and column_name='client_type'
union all
select 'clients_ice', count(*)
from information_schema.columns
where table_schema='public' and table_name='clients' and column_name='ice'
union all
-- Colonnes vehicles
select 'vehicles_color', count(*)
from information_schema.columns
where table_schema='public' and table_name='vehicles' and column_name='color'
union all
select 'vehicles_gearbox', count(*)
from information_schema.columns
where table_schema='public' and table_name='vehicles' and column_name='gearbox'
union all
select 'vehicles_vehicle_type', count(*)
from information_schema.columns
where table_schema='public' and table_name='vehicles' and column_name='vehicle_type'
union all
-- Colonnes interventions
select 'interventions_arrival_at', count(*)
from information_schema.columns
where table_schema='public' and table_name='interventions' and column_name='arrival_at'
union all
select 'interventions_mileage_km', count(*)
from information_schema.columns
where table_schema='public' and table_name='interventions' and column_name='mileage_km'
union all
select 'interventions_customer_complaint', count(*)
from information_schema.columns
where table_schema='public' and table_name='interventions' and column_name='customer_complaint'
union all
select 'interventions_diagnosis_text', count(*)
from information_schema.columns
where table_schema='public' and table_name='interventions' and column_name='diagnosis_text'
union all
select 'interventions_requested_work', count(*)
from information_schema.columns
where table_schema='public' and table_name='interventions' and column_name='requested_work'
union all
select 'interventions_performed_work', count(*)
from information_schema.columns
where table_schema='public' and table_name='interventions' and column_name='performed_work'
union all
-- Unicité plaque normalisée par établissement
select 'uq_vehicles_estab_plate_norm', count(*)
from pg_index i join pg_class t on t.oid=i.indrelid
where t.relname='vehicles' and i.indisunique;
