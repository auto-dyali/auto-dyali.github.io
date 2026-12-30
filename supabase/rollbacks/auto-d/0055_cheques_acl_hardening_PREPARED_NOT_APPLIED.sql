-- ROLLBACK 0055 — ACL fonctions chèques (retour EXACT à l'état pré-0055).
-- ⚠ Ne s'applique QUE si 0055 a été appliquée.
-- Référence de l'état initial : sauvegarde des grants STAGING du 30/12/2026
--   supabase/verification/auto-d/20261230144303_backup_grants_avant_0055_staging.txt
--   - generate_cheque_reminders  : {postgres=X, anon=X, authenticated=X, service_role=X}
--                                  (PAS de grant PUBLIC d'origine)
--   - cheques_echeances_proches  : {PUBLIC(=X), postgres=X, anon=X, authenticated=X, service_role=X}
--   - guard_cheque_sensitive_update : {PUBLIC(=X), postgres=X, anon=X, authenticated=X, service_role=X}

begin;

-- 1) generate_cheque_reminders : rétablit anon + authenticated + service_role
--    (SANS PUBLIC, conformément à l'état initial ; le revoke public est un
--    garde-fou no-op si un PUBLIC avait été accordé entre-temps).
revoke execute on function public.generate_cheque_reminders(uuid) from public;
grant execute on function public.generate_cheque_reminders(uuid) to anon, authenticated, service_role;

-- 2) cheques_echeances_proches : rétablit PUBLIC + anon + authenticated + service_role.
revoke execute on function public.cheques_echeances_proches() from authenticated, service_role;
grant execute on function public.cheques_echeances_proches() to public, anon, authenticated, service_role;

-- 3) guard_cheque_sensitive_update : rétablit PUBLIC + anon + authenticated
--    (service_role conservait son EXECUTE d'origine, non révoqué par 0055).
grant execute on function public.guard_cheque_sensitive_update() to public, anon, authenticated;

commit;

-- Vérification (doit reproduire la sauvegarde 20261230144303) :
-- select p.proname, p.proacl
--   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'public'
--    and p.proname in ('generate_cheque_reminders', 'cheques_echeances_proches', 'guard_cheque_sensitive_update')
--  order by 1;
