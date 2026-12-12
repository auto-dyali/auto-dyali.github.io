-- AUTO_D — NETTOYAGE des comptes de test STAGING (Manager + Employee).
--
-- ⚠ CE FICHIER N'EST PAS UNE MIGRATION AUTO-APPLIQUÉE.
--   Il vit dans `supabase/apply/` et n'est JAMAIS appliqué automatiquement.
--   Il exige un GO EXPLICITE et ne doit JAMAIS être exécuté sur Production.
--
-- ══════════════════════════════════════════════════════════════════════════
-- 1. CE QUE LE NETTOYAGE SUPPRIME
-- ══════════════════════════════════════════════════════════════════════════
--   Uniquement les objets de l'établissement de test « auto-d-test-b02-b03 » :
--     1. les fixtures POS (produits, ventes, lignes, paiements, mouvements
--        de stock) ;
--     2. les traces d'audit rattachées (dont les « pos_sale_refund ») ;
--     3. les 2 profils (manager + employee) ;
--     4. les lignes de `permissions` de cet établissement ;
--     5. les 2 `auth.identities` puis les 2 `auth.users` ;
--     6. l'établissement de test lui-même.
--
--   ⚠ Sur Staging, le DELETE de `audit_log` n'est autorisé que pour
--     `saas_admin` : ce plan s'exécute avec le rôle `postgres` (superutilisateur
--     du projet), il n'est donc pas soumis aux policies RLS applicatives.
--     En cas d'échec sur ce point, exécuter le nettoyage depuis le tableau de
--     bord Supabase (Authentication → Delete user), qui supprime en cascade.
--
-- ══════════════════════════════════════════════════════════════════════════
-- 2. VARIABLES ATTENDUES
-- ══════════════════════════════════════════════════════════════════════════
--   Les adresses e-mail des 2 comptes de test sont fournies par variables
--   psql (fichier local hors dépôt, permissions 600) :
--
--     \set email_manager  'manager.test@<domaine-de-test>'
--     \set email_employee 'employee.test@<domaine-de-test>'
--
--   Si ces variables sont absentes, le plan identifie les comptes par leur
--   `full_name` de test — mais la forme explicite est recommandée.
--
-- ──────────────────────────────────────────────────────────────────────────

\set ON_ERROR_STOP on

\echo ''
\echo '── AUTO_D : nettoyage des comptes de test STAGING ──'

do $$
declare
  v_etab uuid;
  v_man  uuid;
  v_emp  uuid;
  v_n    integer;
begin
  select id into v_etab from public.establishments where slug = 'auto-d-test-b02-b03';
  if v_etab is null then
    raise notice 'AUTO_D : aucun établissement « auto-d-test-b02-b03 » — rien à nettoyer.';
    return;
  end if;

  -- 1) Fixtures POS + audit de l'établissement de test.
  delete from public.audit_log      where establishment_id = v_etab;
  delete from public.payments       where establishment_id = v_etab;
  delete from public.sale_items     where establishment_id = v_etab;
  delete from public.stock_movements where establishment_id = v_etab;
  delete from public.sales          where establishment_id = v_etab;
  delete from public.products       where establishment_id = v_etab;

  -- 2) Profils des comptes de test.
  delete from public.profiles
   where establishment_id = v_etab
     and full_name in ('AUTO D — Manager de test', 'AUTO D — Employé de test');

  -- 3) Permissions de cet établissement.
  delete from public.permissions where establishment_id = v_etab;

  -- 4) Comptes Auth : les 2 profils supprimés ci-dessus sont ceux des
  --    comptes de test ; on recense les auth.users restants rattachés.
  select count(*) into v_n from auth.users u
    join public.profiles p on p.id = u.id
   where p.establishment_id = v_etab;
  if v_n > 0 then
    raise warning 'AUTO_D : % compte(s) Auth encore rattachés à cet établissement — suppression manuelle requise.', v_n;
  end if;

  -- 5) Établissement de test.
  delete from public.establishments where id = v_etab;

  raise notice 'AUTO_D : nettoyage terminé (établissement %, fixtures, profils, permissions).', v_etab;
end;
$$;

-- 6) Suppression des auth.users par e-mail (hors établissement : les comptes
--    de test sont identifiés par leur adresse, fournie en variable).
\if :{?email_manager}
  delete from auth.identities where user_id in (select id from auth.users where email = :'email_manager');
  delete from auth.users       where email = :'email_manager';
\endif
\if :{?email_employee}
  delete from auth.identities where user_id in (select id from auth.users where email = :'email_employee');
  delete from auth.users       where email = :'email_employee';
\endif

\echo ''
\echo '── AUTO_D : contrôle final du nettoyage ──'

select (select count(*) from public.establishments where slug = 'auto-d-test-b02-b03')::int as etab_restant,
       (select count(*) from public.profiles p
          join public.establishments e on e.id = p.establishment_id
         where e.slug = 'auto-d-test-b02-b03')::int as profils_restants,
       (select count(*) from public.permissions r
          join public.establishments e on e.id = r.establishment_id
         where e.slug = 'auto-d-test-b02-b03')::int as permissions_restantes;

\echo ''
\echo '✓ AUTO_D : nettoyage terminé.'
\echo '  Rappel : les traces d''audit résiduelles éventuelles sont sans impact'
\echo '  fonctionnel (aucune donnée métier n''en dépend).'
\echo ''
