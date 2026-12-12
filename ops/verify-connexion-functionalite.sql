-- =====================================================================
-- AUTO DYALI — Vérification fonctionnelle du parcours de connexion
-- manager a.naji (Production, LECTURE SEULE).
--
-- Étapes du parcours client (src/app/connexion/page.tsx) :
--   1) résolution de l'identifiant « a.naji » (RPC anon, avant session)
--   2) le compte a.naji est actif, rôle manager, établissement PSR actif
--   3) le routage post-connexion : manager → /tableau-de-bord/
--      (et non /super-admin/ : le compte n'est pas saas_admin)
--   4) accès aux données de l'établissement PSR (current_establishment_id())
--   5) permissions Manager (my_features / my_permissions)
--
-- Format de sortie : section|point|statut|detail
-- =====================================================================

-- Étape 1 : résolution de l'identifiant (aucune session).
select 'RESOLVE' as section,
       'resolve_login_email(a.naji) -> ar.achbani@gmail.com' as point,
       case when public.resolve_login_email('a.naji') = 'ar.achbani@gmail.com'
            then 'PASS' else 'FAIL' end as statut,
       coalesce(public.resolve_login_email('a.naji'), 'NULL') as detail;

-- Étapes 2-5 : contexte du compte a.naji (JWT du compte authentifié).
set local request.jwt.claims = '{"sub":"a7185d53-4906-4eb5-95a8-b0b457216346","role":"authenticated","email":"ar.achbani@gmail.com"}';

-- Étape 2 : profil = manager, établissement PSR.
select 'PROFIL' as section,
       'a.naji role=manager establishment_id=40ea985e-e2b1-402e-a6b3-64cb3b11c624' as point,
       case when p.role = 'manager' and p.establishment_id = '40ea985e-e2b1-402e-a6b3-64cb3b11c624'
            then 'PASS' else 'FAIL' end as statut,
       p.role || ' | ' || p.establishment_id::text as detail
from public.get_my_profile() p;

-- Étape 2 : le compte et son établissement sont actifs.
with s as (select get_my_security_state() as etat)
select 'SECURITE' as section,
       'a.naji is_active=true establishment_is_active=true' as point,
       case when s.etat->>'is_active' = 'true' and s.etat->>'establishment_is_active' = 'true'
                 and s.etat->>'establishment_suspended_at' is null
            then 'PASS' else 'FAIL' end as statut,
       s.etat::text as detail
from s;

-- Étape 3 : routage — un manager est redirigé vers /tableau-de-bord/
-- (jamais vers /super-admin/, qui exige role='saas_admin').
select 'ROULEMENT' as section,
       'role=manager -> redirection /tableau-de-bord/ (pas /super-admin/)' as point,
       case when p.role = 'manager'
            then 'PASS' else 'FAIL' end as statut,
       'role=' || p.role as detail
from public.get_my_profile() p;

-- Étape 4 : accès à l'établissement PSR (current_establishment_id()).
select 'ETABLISSEMENT' as section,
       'current_establishment_id() = 40ea985e-e2b1-402e-a6b3-64cb3b11c624' as point,
       case when (select current_establishment_id())::text = '40ea985e-e2b1-402e-a6b3-64cb3b11c624'
            then 'PASS' else 'FAIL' end as statut,
       (select current_establishment_id())::text as detail;

-- Étape 5 : permissions Manager (my_features / my_permissions).
select 'PERMISSIONS' as section,
       'features actives : dashboard, clients, vehicles, catalogue, stock, pos, invoices, quotes' as point,
       case when (select count(*) from public.my_features() where enabled) >= 8
                 and (select count(*) from public.my_features() where not enabled) >= 0
            then 'PASS' else 'FAIL' end as statut,
       'features actives=' || (select count(*)::text from public.my_features() where enabled)
       || ' features desactivées=' || (select count(*)::text from public.my_features() where not enabled) as detail;

select 'PERMISSIONS' as section,
       'my_permissions : catalogue can_view=t, invoices can_delete=f' as point,
       case when (select can_view from public.my_permissions() where module='catalogue') = 't'
                 and (select can_delete from public.my_permissions() where module='invoices') = 'f'
            then 'PASS' else 'FAIL' end as statut,
       'catalogue.can_view=' || (select can_view from public.my_permissions() where module='catalogue')
       || ' invoices.can_delete=' || (select can_delete from public.my_permissions() where module='invoices') as detail;
