-- 0068_data_migrate_notes_to_columns_PREPARED_NOT_APPLIED.sql
-- PREPARED ONLY — DO NOT APPLY IN PRODUCTION WITHOUT EXACT SHA256 + EXPLICIT GO.
-- Purpose: migrate ICE and phone_secondary from clients.notes to dedicated columns
-- (added by 0068). Extract structured intervention fields from description
-- when the pattern is certain. Zero-data-loss: original notes preserved.
-- Depends on: 0068 applied first.

begin;

-- =====================================================================
-- CLIENTS : extraire ICE et téléphone secondaire depuis notes
-- Format stocké dans notes : "Tél. secondaire: 06... | ICE: 123..." (ordre variable)
-- =====================================================================

-- ICE : extraire après "ICE:" jusqu'au séparateur " | " ou fin de chaîne
update public.clients
set ice = trim(
    substring(notes from 'ICE:[[:space:]]*([^|]*)')
  )
where notes is not null
  and notes ILIKE '%ICE:%'
  and (ice is null or ice = '');

-- Téléphone secondaire : extraire après "Tél. secondaire:" jusqu'au séparateur " | " ou fin de chaîne
update public.clients
set phone_secondary = trim(
    substring(notes from 'Tél\\. secondaire:[[:space:]]*([^|]*)')
  )
where notes is not null
  and notes ILIKE '%Tél. secondaire:%'
  and (phone_secondary is null or phone_secondary = '');

-- client_type : déduire depuis la présence d'une société/ICE dans le nom ou notes
update public.clients
set client_type = 'professionnel'
where client_type is null
  and (
    notes ILIKE '%ICE:%'
    or full_name ILIKE '%(%'  -- pattern "Nom (Société)"
  );

-- client_type par défaut 'particulier' pour le reste
update public.clients
set client_type = 'particulier'
where client_type is null;

-- =====================================================================
-- INTERVENTIONS : extraire les champs structurés depuis description
-- Format stocké : "Motif: ...\nSymptômes/constat employé: ...\nDiagnostic: ..."
-- =====================================================================

update public.interventions
set customer_complaint = trim(substring(description from 'Motif:[[:space:]]*([^\n]*)'))
where customer_complaint is null
  and description ILIKE '%Motif:%';

update public.interventions
set symptoms = trim(substring(description from 'Symptômes/constat employé:[[:space:]]*([^\n]*)'))
where symptoms is null
  and description ILIKE '%Symptômes/constat employé:%';

update public.interventions
set diagnosis_text = trim(substring(description from 'Diagnostic:[[:space:]]*([^\n]*)'))
where diagnosis_text is null
  and description ILIKE '%Diagnostic:%';

update public.interventions
set requested_work = trim(substring(description from 'Travaux demandés/réalisés:[[:space:]]*([^\n]*)'))
where requested_work is null
  and description ILIKE '%Travaux demandés/réalisés:%';

update public.interventions
set employee_observations = trim(substring(description from 'Observations réception:[[:space:]]*([^\n]*)'))
where employee_observations is null
  and description ILIKE '%Observations réception:%';

update public.interventions
set mileage_km = trim(substring(description from 'Kilométrage:[[:space:]]*([0-9]+)'))::integer
where mileage_km is null
  and description ILIKE '%Kilométrage:%';

update public.interventions
set fuel_level = trim(substring(description from 'Niveau carburant:[[:space:]]*([^\n]*)'))
where fuel_level is null
  and description ILIKE '%Niveau carburant:%';

-- =====================================================================
-- VERIFICATION : aucun NULL résiduel là où la donnée existait dans notes
-- (idempotent : relancer ne modifie rien déjà rempli)
-- =====================================================================
select 'clients_without_ice' as check_name, count(*) as cnt
from public.clients
where notes ILIKE '%ICE:%' and (ice is null or ice = '')
union all
select 'clients_without_phone_secondary', count(*)
from public.clients
where notes ILIKE '%Tél. secondaire:%' and (phone_secondary is null or phone_secondary = '')
union all
select 'clients_without_client_type', count(*)
from public.clients
where client_type is null;

commit;
