-- AUTO DYALI — Script 13 : ROLLBACK DES CORRECTIONS DE LA MISSION (Staging uniquement)
-- ============================================================================
-- NE RESTAURE QUE LES MODIFICATIONS EFFECTUÉES PAR LE SCRIPT 11
-- (11_fix_staging_completion), identifiées par leur marqueur de journalisation
-- dans chatbot_events (details.source = '11_fix_staging_completion') :
--   - supprime la configuration IA locale créée par le script 11 ;
--   - supprime le marqueur de journalisation associé.
--
-- Rien d'autre n'est touché : aucune configuration préexistante, aucune
-- conversation, aucun message, aucun transfert, aucun droit.
-- Idempotent : sans marqueur, 0 restauration.
--
-- Exécution : psql "$STAGING_DATABASE_URL" -X -v ON_ERROR_STOP=1 -f scripts/chatbot/13_rollback_completion.sql

begin;

do $$
declare
  v_etab       uuid;
  v_restores   integer := 0;
begin
  for v_etab in
    select distinct establishment_id
      from public.chatbot_events
     where message = 'Configuration IA locale créée par 11_fix_staging_completion'
       and coalesce(details->>'source', '') = '11_fix_staging_completion'
       and establishment_id is not null
  loop
    -- Le script 11 n'a créé la config IA que si elle n'existait pas : la
    -- suppression est donc la restauration exacte de l'état antérieur.
    delete from public.chatbot_ai_config
     where establishment_id = v_etab;

    delete from public.chatbot_events
     where message = 'Configuration IA locale créée par 11_fix_staging_completion'
       and coalesce(details->>'source', '') = '11_fix_staging_completion'
       and establishment_id = v_etab;

    v_restores := v_restores + 1;
  end loop;

  raise notice '13_rollback_completion : % établissement(s) restauré(s)', v_restores;
end $$;

commit;
