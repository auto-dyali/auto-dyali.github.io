-- =====================================================================
-- AUTO DYALI — Correctif login manager (a.naji) : grants + search_path
--
-- Cause racine (diagnostiquée en Production, 12/12/2026) :
--   Le client (src/app/connexion/page.tsx) résout l'identifiant de
--   connexion (login_id, ex. « a.naji ») via la RPC
--   public.resolve_login_email(p_login text) AVANT toute session
--   Supabase Auth. La requête part donc du rôle `anon`.
--   En Production, le privilège EXECUTE sur cette fonction était
--   absent pour `anon` → PostgreSQL répond 42501
--   « permission denied for function resolve_login_email ».
--   Le client classait cette erreur 42501 comme « autorisation » et
--   affichait « Accès refusé : vous n'avez pas le droit
--   d'effectuer cette opération. », bloquant à tort la connexion du
--   manager actif a.naji (le compte, l'établissement et les RPC de
--   vérification fonctionnent déjà : seuls les grants manquaient).
--
-- Ce script est volontairement idempotent et strictement ciblé :
--   • resolve_login_email : retrait du privilège PUBLIC, grant ciblé
--     (`anon`, `authenticated`) — le rôle `public` ne doit pas pouvoir
--     exécuter la fonction ;
--   • les fonctions de vérification du compte (appelées avec la
--     session du manager) : grant EXECUTE pour `authenticated` ;
--   • get_my_security_state() : search_path durci (les autres
--     fonctions SECURITY DEFINER du parcours ont déjà un search_path
--     sûr : pg_catalog, public, pg_temp).
--
-- Aucune donnée n'est modifiée. Aucun privilège Super Admin n'est
-- accordé au manager : seul l'exécution de la fonction de résolution
-- d'identifiant (qui ne retourne que l'email d'un compte actif de
-- type manager/employee/saas_admin) est rétablie.
-- =====================================================================

-- 1) resolve_login_email : retrait du privilège PUBLIC, puis grant ciblé.
revoke all on function public.resolve_login_email(text) from public;
grant execute on function public.resolve_login_email(text) to anon, authenticated;

-- 2) Fonctions de vérification du compte (appelées avec la session).
grant execute on function public.get_my_profile() to authenticated;
grant execute on function public.get_my_security_state() to authenticated;
grant execute on function public.my_features() to authenticated;
grant execute on function public.my_permissions() to authenticated;

-- 3) search_path sûr sur les SECURITY DEFINER du parcours.
alter function public.get_my_security_state() set search_path to pg_catalog, public, pg_temp;
