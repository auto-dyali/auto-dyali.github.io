-- =====================================================================
-- RETOUR ARRIÈRE — migration 20261231100000_reset_compte_pro.sql
-- Réinitialisation individuelle des comptes Pro (Super Admin).
--
-- À exécuter manuellement UNIQUEMENT sur autorisation explicite.
-- La migration elle-même ne modifie aucune donnée existante : ce retour
-- arrière ne fait que retirer les fonctions et la table d'archive créées.
-- NOTE : les données déjà supprimées par une réinitialisation exécutée
-- ne sont PAS restaurées par ce script ; les factures légales archivées
-- (public.commercial_documents_archive.payload) restent la source de
-- restauration documentaire.
-- =====================================================================

begin;

drop function if exists public.admin_reset_establishment(uuid, text, text, boolean);
drop function if exists public.admin_reset_establishment_preview(uuid, text);
drop function if exists public._admin_reset_compte_pro_plan(uuid, text);

-- La table d'archive n'est supprimée que si vidée (sécurité légale) :
-- sinon, alerte et conservation.
do $$
declare v_restant bigint;
begin
  select count(*) into v_restant from public.commercial_documents_archive;
  if v_restant = 0 then
    drop table if exists public.commercial_documents_archive;
    raise notice 'commercial_documents_archive supprimée (vide).';
  else
    raise notice 'commercial_documents_archive CONSERVÉE : % document(s) légal(aux) archivé(s).', v_restant;
  end if;
end $$;

commit;

-- FIN rollback 20261231100000_reset_compte_pro.sql
