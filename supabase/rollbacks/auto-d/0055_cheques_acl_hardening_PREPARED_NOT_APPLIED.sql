-- ROLLBACK 0055 — ACL fonctions chèques (retour à l'état Phase B).
-- ⚠ Ne s'applique QUE si 0055 a été appliquée. Rétablit les EXECUTE d'origine
--   (PUBLIC implicite) pour les trois fonctions.

begin;

revoke execute on function public.generate_cheque_reminders(uuid) from service_role;
grant execute on function public.generate_cheque_reminders(uuid) to public;

revoke execute on function public.cheques_echeances_proches() from authenticated, service_role;
grant execute on function public.cheques_echeances_proches() to public;

grant execute on function public.guard_cheque_sensitive_update() to public;

commit;

-- Note : les rôles Supabase (authenticated, anon, service_role) héritaient de
-- l'EXECUTE via PUBLIC ; la restitution de PUBLIC rétablit exactement l'état
-- pré-0055.
