-- =====================================================================
-- AUTO DYALI — Diagnostic du parcours de login manager (a.naji)
-- Lecture seule. À exécuter via :
--   scripts/psql-readonly.sh --ref=nxmsqqoflskfajqrqddw --allow-production --file=ops/diagnose-manager-login.sql
-- Format de sortie : section|point|statut|detail
-- =====================================================================

-- 1) Privilèges EXECUTE des fonctions du parcours (pré-session / session).
select 'GRANTS' as section,
       'resolve_login_email execute_anon / get_my_profile execute_authenticated' as point,
       'INFO' as statut,
       coalesce(string_agg(p.proname || ':anon=' || coalesce(has_function_privilege('anon', p.oid, 'EXECUTE')::text, 'f') || ':authenticated=' || coalesce(has_function_privilege('authenticated', p.oid, 'EXECUTE')::text, 'f'), ', ' order by p.proname), 'NULL') as detail
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('resolve_login_email', 'get_my_profile', 'get_my_security_state', 'my_features', 'my_permissions');

-- 2) Résolution identifiant (aucune session) : login_id a.naji.
select 'RESOLVE' as section,
       'resolve_login_email(a.naji)' as point,
       'INFO' as statut,
       coalesce(public.resolve_login_email('a.naji'), 'NULL') as detail;

-- 3) État du compte a.naji simulé (JWT du compte authentifié).
set local request.jwt.claims = '{"sub":"a7185d53-4906-4eb5-95a8-b0b457216346","role":"authenticated","email":"ar.achbani@gmail.com"}';

select 'PROFIL' as section,
       'a.naji (role, establishment_id)' as point,
       'INFO' as statut,
       string_agg(p.role || ' | ' || p.establishment_id::text, ', ' order by p.role) as detail
from public.get_my_profile() p;

select 'SECURITE' as section,
       'a.naji (is_active, establishment_is_active, establishment_suspended_at)' as point,
       'INFO' as statut,
       (select etat::text from (select get_my_security_state() as etat) t) as detail;

-- 4) Politiques RLS sur public.profiles.
select 'POLICIES' as section,
       'profiles' as point,
       'INFO' as statut,
       coalesce(string_agg(polname, ', ' order by polname), 'NULL') as detail
from pg_policy
where polrelid = 'public.profiles'::regclass;
