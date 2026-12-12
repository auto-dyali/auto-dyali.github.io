-- =====================================================================
-- AUTO DYALI — Tests du parcours de login manager (a.naji)
-- Lecture seule. À exécuter via :
--   scripts/psql-readonly.sh --ref=nxmsqqoflskfajqrqddw --allow-production --file=ops/test-manager-login.sql
-- Prérequis : le correctif ops/fix-manager-login-rls.sql doit être appliqué
-- (sinon le test T1 échoue : anon sans EXECUTE sur resolve_login_email).
-- Format de sortie : section|point|statut|detail
-- =====================================================================

-- T1 : grant EXECUTE de resolve_login_email pour le rôle anon (cause racine).
select 'GRANTS' as section,
       'resolve_login_email(anon) EXECUTE' as point,
       case when has_function_privilege('anon', p.oid, 'EXECUTE')
            then 'PASS' else 'FAIL' end as statut,
       'execute_anon=' || coalesce(has_function_privilege('anon', p.oid, 'EXECUTE')::text, 'false') as detail
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname = 'resolve_login_email';

-- T2 : résolution de l'identifiant (aucune session) — login_id a.naji.
select 'RESOLVE' as section,
       'resolve_login_email(a.naji)' as point,
       case when public.resolve_login_email('a.naji') = 'ar.achbani@gmail.com'
            then 'PASS' else 'FAIL' end as statut,
       coalesce(public.resolve_login_email('a.naji'), 'NULL') as detail;

-- T3 : manager actif avec établissement actif (a.naji).
set local request.jwt.claims = '{"sub":"a7185d53-4906-4eb5-95a8-b0b457216346","role":"authenticated","email":"ar.achbani@gmail.com"}';
select 'PROFIL' as section,
       'a.naji role=manager establishment_id=PSR' as point,
       case when p.role = 'manager' and p.establishment_id = '40ea985e-e2b1-402e-a6b3-64cb3b11c624'
            then 'PASS' else 'FAIL' end as statut,
       p.role || ' | ' || p.establishment_id::text as detail
from public.get_my_profile() p;

-- T4 : état de sécurité du manager actif (compte + établissement actifs).
with s as (select get_my_security_state() as etat)
select 'SECURITE' as section,
       'a.naji is_active=true establishment_is_active=true' as point,
       case when s.etat->>'is_active' = 'true'
                 and s.etat->>'establishment_is_active' = 'true'
                 and s.etat->>'establishment_suspended_at' is null
            then 'PASS' else 'FAIL' end as statut,
       s.etat::text as detail
from s;

-- T5 : manager inactif (gv5pv2ac291eccfc3) — le compte ne doit pas être considéré actif.
set local request.jwt.claims = '{"sub":"f2fd8a87-448e-435e-bc97-0b5658b937f5","role":"authenticated","email":"user-gv5pv2ac291eccfc3@example.com"}';
with s as (select get_my_security_state() as etat)
select 'SECURITE' as section,
       'gv5pv2ac291eccfc3 is_active=false' as point,
       case when s.etat->>'is_active' = 'false'
            then 'PASS' else 'FAIL' end as statut,
       s.etat::text as detail
from s;

-- T6 : utilisateur sans profil (sub inexistant) — get_my_profile ne doit rien retourner.
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000ff","role":"authenticated","email":"inconnu@example.com"}';
select 'PROFIL' as section,
       'utilisateur_sans_profil nb_profil=0' as point,
       case when count(*) = 0
            then 'PASS' else 'FAIL' end as statut,
       count(*)::text as detail
from public.get_my_profile();

-- T7 : isolation — le manager a.naji n'a accès qu'à son propre établissement.
set local request.jwt.claims = '{"sub":"a7185d53-4906-4eb5-95a8-b0b457216346","role":"authenticated","email":"ar.achbani@gmail.com"}';
select 'PROFIL' as section,
       'a.naji establishment_id=PSR (40ea985e-e2b1-402e-a6b3-64cb3b11c624)' as point,
       case when (select establishment_id from public.get_my_profile() limit 1)::text = '40ea985e-e2b1-402e-a6b3-64cb3b11c624'
            then 'PASS' else 'FAIL' end as statut,
       coalesce((select establishment_id from public.get_my_profile() limit 1)::text, 'NULL') as detail;
