-- =====================================================================
-- AUTO DYALI — ROLLBACK ops/fix-manager-login-rls.sql
--
-- Inverse exact du correctif :
--   • retrait du grant EXECUTE sur resolve_login_email pour anon
--     (le rôle authenticated/contenu de la fonction sont inchangés) ;
--   • restauration du search_path de get_my_security_state (public).
--
-- ATTENTION : ce rollback ne restaure PAS les grants EXECUTE pour
-- authenticated sur les fonctions de vérification du compte (get_my_profile,
-- get_my_security_state, my_features, my_permissions) : ils existaient déjà
-- avant le correctif et ne sont que ré-affirmés par le correctif.
-- =====================================================================
begin;

revoke execute on function public.resolve_login_email(text) from anon;

alter function public.get_my_security_state() set search_path to public;

commit;
