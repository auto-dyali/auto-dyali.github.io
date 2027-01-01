-- AUTO DYALI — Rollback de 20270101121000_audit_psr_backfill_employee_fiches.sql
-- Supprime uniquement les fiches générées par le backfill (code EMP- + 12
-- caractères hexadécimaux du profil). Les fiches créées par l'Edge Function
-- create-member-account utilisent EMP- + 8 caractères et ne sont pas touchées.
delete from public.employees e
 where e.profile_id is not null
   and e.code = 'EMP-' || upper(substr(replace(e.profile_id::text, '-', ''), 1, 12))
   and exists (
     select 1 from public.profiles p
      where p.id = e.profile_id and p.role = 'employee'
   );
