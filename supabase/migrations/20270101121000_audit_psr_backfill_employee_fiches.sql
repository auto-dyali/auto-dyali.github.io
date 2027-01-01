-- AUTO DYALI — Audit PSR — Backfill fiches employés (S-03)
-- ===========================================================================
-- Contexte : la Edge Function create-member-account (v11 Production / v14
-- Staging) crée désormais la fiche public.employees liée au profil pour le
-- rôle 'employee' (Phase 5b). Les comptes créés avant ce déploiement (ou par
-- import SQL) peuvent avoir un profil role='employee' sans fiche liée, ce qui
-- bloque l'espace Employé / les interventions (employee_record_missing).
--
-- Correction : créer une fiche minimale pour chaque profil role='employee'
-- rattaché à un établissement et sans fiche liée. Idempotente.
-- Aucune suppression, aucun impact sur les fiches existantes.
-- ===========================================================================

insert into public.employees (
  establishment_id,
  profile_id,
  code,
  full_name,
  job_title,
  hired_at,
  weekly_hours,
  active_permanent
)
select
  p.establishment_id,
  p.id,
  'EMP-' || upper(substr(replace(p.id::text, '-', ''), 1, 12)),
  coalesce(nullif(btrim(p.full_name), ''), nullif(btrim(p.login_id), ''), 'Employé'),
  coalesce(nullif(btrim(p.fonction), ''), 'Employé'),
  current_date,
  40,
  true
from public.profiles p
where p.role = 'employee'
  and p.establishment_id is not null
  and not exists (
    select 1 from public.employees e where e.profile_id = p.id
  )
  and not exists (
    select 1 from public.employees e2
     where e2.establishment_id = p.establishment_id
       and e2.code = 'EMP-' || upper(substr(replace(p.id::text, '-', ''), 1, 12))
  );
