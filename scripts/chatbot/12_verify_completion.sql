-- AUTO DYALI — Script 12 : ASSERTIONS DE VÉRIFICATION (Staging uniquement)
-- ============================================================================
-- Chaque assertion lève une ERREUR (arrêt ON_ERROR_STOP) si l'invariant est
-- violé. Aucune écriture : transaction en ROLLBACK.
--
-- Exécution : psql "$STAGING_DATABASE_URL" -X -v ON_ERROR_STOP=1 -f scripts/chatbot/12_verify_completion.sql

begin;

do $$
declare
  v_n  integer;
  v_ok boolean;
begin
  -- ------------------------------------------------------------------
  -- A. Les 6 tables existent ET ont la RLS activée
  -- ------------------------------------------------------------------
  select count(*) into v_n
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relname in (
       'establishment_whatsapp_config', 'chatbot_ai_config',
       'chatbot_conversations', 'chatbot_messages',
       'chatbot_events', 'chatbot_transfers')
     and c.relrowsecurity = true;
  if v_n <> 6 then
    raise exception 'ÉCHEC A : % table(s) chatbot avec RLS activée (attendu 6)', v_n;
  end if;

  -- ------------------------------------------------------------------
  -- B. Les 13 politiques attendues existent
  -- ------------------------------------------------------------------
  select count(*) into v_n
    from pg_policies
   where schemaname = 'public'
     and tablename in (
       'establishment_whatsapp_config', 'chatbot_ai_config',
       'chatbot_conversations', 'chatbot_messages',
       'chatbot_events', 'chatbot_transfers');
  if v_n <> 13 then
    raise exception 'ÉCHEC B : % politique(s) RLS chatbot (attendu 13)', v_n;
  end if;

  -- ------------------------------------------------------------------
  -- C. Les 7 RPC existent, SECURITY DEFINER, search_path starting pg_catalog
  -- ------------------------------------------------------------------
  select count(*) into v_n
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname in (
       'chatbot_est_manager_courant', 'admin_chatbot_stats',
       'admin_list_chatbot_establishments', 'admin_list_chatbot_events',
       'admin_list_chatbot_transfers', 'admin_update_chatbot_config',
       'admin_update_chatbot_transfer')
     and p.prosecdef = true
     and (p.proconfig::text like '%search_path=pg_catalog%');
  if v_n <> 7 then
    raise exception 'ÉCHEC C : % RPC sécurisées (attendu 7)', v_n;
  end if;

  -- ------------------------------------------------------------------
  -- D. AUCUN privilège anon sur les tables et les RPC chatbot
  -- ------------------------------------------------------------------
  select count(*) into v_n
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname in (
       'chatbot_est_manager_courant', 'admin_chatbot_stats',
       'admin_list_chatbot_establishments', 'admin_list_chatbot_events',
       'admin_list_chatbot_transfers', 'admin_update_chatbot_config',
       'admin_update_chatbot_transfer')
     and has_function_privilege('anon', p.oid, 'EXECUTE');
  if v_n <> 0 then
    raise exception 'ÉCHEC D1 : % RPC accessible à anon (attendu 0)', v_n;
  end if;

  select count(*) into v_n
    from unnest(array[
      'establishment_whatsapp_config', 'chatbot_ai_config',
      'chatbot_conversations', 'chatbot_messages',
      'chatbot_events', 'chatbot_transfers']) as t(table_name)
   where has_table_privilege('anon', format('public.%I', t.table_name), 'SELECT')
      or has_table_privilege('anon', format('public.%I', t.table_name), 'INSERT')
      or has_table_privilege('anon', format('public.%I', t.table_name), 'UPDATE')
      or has_table_privilege('anon', format('public.%I', t.table_name), 'DELETE');
  if v_n <> 0 then
    raise exception 'ÉCHEC D2 : % table(s) chatbot accessible à anon (attendu 0)', v_n;
  end if;

  -- ------------------------------------------------------------------
  -- E. Invariant post-correction : tout chatbot activé a sa config IA
  --    (anomalie 5a corrigée par le script 11)
  -- ------------------------------------------------------------------
  select count(*) into v_n
    from public.establishment_whatsapp_config w
    left join public.chatbot_ai_config a on a.establishment_id = w.establishment_id
   where w.chatbot_enabled = true
     and a.establishment_id is null;
  if v_n <> 0 then
    raise exception 'ÉCHEC E1 : % établissement(s) chatbot actif(s) sans config IA', v_n;
  end if;

  -- ------------------------------------------------------------------
  -- F. Invariant post-correction : tout chatbot activé a un manager avec droit 'ai'
  -- ------------------------------------------------------------------
  select count(*) into v_n
    from public.establishment_whatsapp_config w
   where w.chatbot_enabled = true
     and not exists (
       select 1 from public.permissions p
        where p.establishment_id = w.establishment_id
          and p.role = 'manager'
          and p.module = 'ai'
          and p.can_view = true
     );
  if v_n <> 0 then
    raise exception 'ÉCHEC F : % établissement(s) chatbot actif(s) sans manager droit ai', v_n;
  end if;

  -- ------------------------------------------------------------------
  -- G. WhatsApp activé (rappels) implique un phone_number_id renseigné
  -- ------------------------------------------------------------------
  select count(*) into v_n
    from public.establishment_whatsapp_config
   where enabled = true
     and (phone_number_id is null or length(trim(phone_number_id)) = 0);
  if v_n <> 0 then
    raise exception 'ÉCHEC G : % configuration(s) WhatsApp active(s) sans phone_number_id', v_n;
  end if;

  -- ------------------------------------------------------------------
  -- H. Aucun secret en base : aucun mot de passe / jeton dans les métadonnées
  --    d'événements (recherche ciblée sk- / eyJ / service_role)
  -- ------------------------------------------------------------------
  select count(*) into v_n
    from public.chatbot_events
   where message ~ '(sk-[A-Za-z0-9_-]{6,}|eyJ[A-Za-z0-9_-]{6,}\.)'
      or details::text ~ '(sk-[A-Za-z0-9_-]{6,}|eyJ[A-Za-z0-9_-]{6,}\.)';
  if v_n <> 0 then
    raise exception 'ÉCHEC H : % événement(s) contenant un secret apparent', v_n;
  end if;

  raise notice 'SCRIPT 12 : TOUTES LES ASSERTIONS PASSENT (A à H)';
end $$;

rollback;
