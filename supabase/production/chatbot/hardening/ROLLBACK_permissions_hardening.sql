-- =============================================================================
-- ROLLBACK EXACT — 20261229120000_permissions_ai_hardening.sql
--
-- Restaure l'état PRÉCÉDENT à l'identique :
--   · policy `permissions_tenant_write` recréée avec la définition EXACTE
--     capturée le 2026-12-29 (identique en Staging et Production, source
--     pg_policies : qual et with_check ci-dessous, copiés mot à mot) ;
--   · trigger + fonction d'audit supprimés ;
--   · AUCUNE ligne de données n'est créée, modifiée ou supprimée par ce
--     rollback (la migration n'a touché aucune ligne).
--
-- ⚠️ Le rollback rétablit la FAILLE documentée (le manager peut écrire le
--    module 'ai') : ne l'exécuter que sur décision explicite du propriétaire,
--    en comprenant qu'il réouvre le contournement du gating chatbot.
--
-- Journal d'audit : les entrées écrites par le trigger pendant que celui-ci
-- était actif SONT CONSERVÉES (elles sont un historique réel des écritures
-- effectuées ; le rollback ne réécrit pas le passé).
-- =============================================================================

-- 1. Suppression de l'audit serveur
drop trigger if exists permissions_audit_trigger on public.permissions;
drop function if exists public.permissions_audit_journaliser();

-- 2. Restauration EXACTE de la policy précédente (définition capturée 2026-12-29)
drop policy if exists permissions_tenant_write on public.permissions;

create policy permissions_tenant_write on public.permissions
  for all
  using (
    is_saas_admin()
    or (is_manager() and (establishment_id = current_establishment_id()))
  )
  with check (
    is_saas_admin()
    or (is_manager() and (establishment_id = current_establishment_id()))
  );

-- 3. Vérification post-rollback (lecture seule)
do $$
declare
  v_pol record;
begin
  select policyname, cmd, roles::text, qual, with_check into v_pol
  from pg_policies
  where schemaname = 'public' and tablename = 'permissions' and policyname = 'permissions_tenant_write';
  if v_pol.policyname is null then
    raise exception 'ROLLBACK INCOMPLET : policy permissions_tenant_write absente';
  end if;
  if v_pol.qual not like '%module <> ''ai''%' and position('module' in v_pol.qual) = 0 then
    raise notice 'ROLLBACK OK : policy restaurée sans restriction module ai (état antérieur).';
  end if;
end $$;
