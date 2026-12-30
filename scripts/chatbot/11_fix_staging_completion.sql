-- AUTO DYALI — Script 11 : CORRECTION CIBLÉE STAGING (transactionnelle, idempotente)
-- ============================================================================
-- NE CORRIGE QUE LES ANOMALIES DÉMONTRÉES PAR LE SCRIPT 10 (précheck) :
--   5a. Chatbot WhatsApp activé (chatbot_enabled=true) mais AUCUNE
--       configuration IA associée → création d'une configuration IA LOCALE
--       par défaut (provider 'local', AUCUN secret, AUCUN fournisseur externe,
--       AUCUN droit accordé, AUCUN identifiant codé en dur — tout est dérivé
--       des données existantes).
--
-- Chaque correction est JOURNALISÉE dans chatbot_events avec un marqueur
-- ('source' = '11_fix_staging_completion') afin que le script 13 puisse
-- restaurer uniquement les modifications effectuées par cette mission.
--
-- Idempotence : une seconde exécution ne trouve plus d'anomalie 5a → 0
-- correction, aucune écriture. Aucune permission n'est élargie par défaut
-- (règle métier : le droit 'ai' reste accordé manuellement par le Super Admin).
--
-- Exécution : psql "$STAGING_DATABASE_URL" -X -v ON_ERROR_STOP=1 -f scripts/chatbot/11_fix_staging_completion.sql

begin;

do $$
declare
  v_etab       uuid;
  v_crees      integer := 0;
begin
  -- Anomalie 5a : chatbot activé sans configuration IA.
  for v_etab in
    select w.establishment_id
      from public.establishment_whatsapp_config w
     where w.chatbot_enabled = true
       and not exists (
         select 1 from public.chatbot_ai_config a
          where a.establishment_id = w.establishment_id
       )
  loop
    insert into public.chatbot_ai_config (establishment_id)
    values (v_etab)
    on conflict (establishment_id) do nothing;

    insert into public.chatbot_events
      (establishment_id, event_type, severity, provider, message, details)
    values
      (v_etab, 'config_change', 'info', 'local',
       'Configuration IA locale créée par 11_fix_staging_completion',
       jsonb_build_object('source', '11_fix_staging_completion', 'fix', 'ai_config_local_defaut'));

    v_crees := v_crees + 1;
  end loop;

  raise notice '11_fix_staging_completion : % correction(s) appliquée(s)', v_crees;
end $$;

commit;
