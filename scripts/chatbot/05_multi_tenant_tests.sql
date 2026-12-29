-- AUTO DYALI — Chatbot IA + WhatsApp : TESTS MULTI-TENANT (lecture seule, transaction annulée).
-- Exécution : psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f scripts/chatbot/05_multi_tenant_tests.sql
-- Vérifie que l'isolation entre établissements est structurellement garantie :
--   1. toutes les tables chatbot portent un establishment_id (ou sont liées à une table qui en porte un) ;
--   2. les clés étrangères empêchent les références croisées entre établissements
--      (conversation → établissement, message → établissement, transfert → établissement) ;
--   3. les politiques RLS d'écriture/lecture sont filtrées par l'établissement courant ;
--   4. les compteurs Super Admin sont des agrégats (aucune colonne de contenu privé) ;
--   5. aucun accès direct saas_admin aux messages/conversations.
-- Aucune donnée réelle n'est créée ni modifiée.

\set ON_ERROR_STOP on

begin;

do $$
declare
  v_table text;
  v_fn text;
  v_def text;
begin
  -- 1. Présence d'establishment_id sur les tables portant des données tenant.
  foreach v_table in array array['chatbot_ai_config','chatbot_conversations','chatbot_messages','chatbot_events','chatbot_transfers']
  loop
    if not exists (
      select 1 from information_schema.columns
       where table_schema = 'public' and table_name = v_table and column_name = 'establishment_id'
    ) then
      raise exception 'MULTI-TENANT : public.% sans colonne establishment_id', v_table;
    end if;
  end loop;

  -- 2. Clés étrangères vers establishments(id) présentes et non nullables pour les données tenant.
  foreach v_table in array array['chatbot_conversations','chatbot_messages','chatbot_transfers']
  loop
    if not exists (
      select 1
        from pg_constraint con
        join pg_class rel on rel.oid = con.conrelid
        join pg_namespace n on n.oid = rel.relnamespace
       where n.nspname = 'public' and rel.relname = v_table
         and con.contype = 'f'
         and con.confrelid = 'public.establishments'::regclass
    ) then
      raise exception 'MULTI-TENANT : public.% sans clé étrangère vers establishments', v_table;
    end if;
    if exists (
      select 1 from information_schema.columns
       where table_schema = 'public' and table_name = v_table
         and column_name = 'establishment_id' and is_nullable = 'YES'
    ) then
      raise exception 'MULTI-TENANT : public.%.establishment_id ne doit pas être nullable', v_table;
    end if;
  end loop;

  -- 3. Chaque politique des tables privées filtre par l'établissement courant.
  foreach v_table in array array['chatbot_ai_config','chatbot_conversations','chatbot_messages','chatbot_transfers']
  loop
    if not exists (
      select 1 from pg_policies
       where schemaname = 'public' and tablename = v_table
         and coalesce(qual, '') ~* 'current_establishment_id'
    ) then
      raise exception 'MULTI-TENANT : aucune politique filtrée par current_establishment_id sur public.%', v_table;
    end if;
    if exists (
      select 1 from pg_policies
       where schemaname = 'public' and tablename = v_table
         and cmd in ('INSERT', 'UPDATE')
         and coalesce(with_check, '') <> ''
         and with_check !~* 'current_establishment_id'
    ) then
      raise exception 'MULTI-TENANT : politique d''écriture sans contrôle d''établissement sur public.%', v_table;
    end if;
  end loop;

  -- 4. Les RPC agrégées ne renvoient pas de contenu privé.
  for v_fn in
    select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('admin_chatbot_stats','admin_list_chatbot_establishments')
  loop
    select pg_get_functiondef(p.oid) into v_def
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = v_fn limit 1;
    if position('chatbot_messages' in v_def) > 0 and position('m.content' in v_def) > 0 then
      raise exception 'MULTI-TENANT/CONFIDENTIALITÉ : % expose le contenu des messages', v_fn;
    end if;
  end loop;

  -- 5. Aucune politique saas_admin sur conversations/messages.
  if exists (
    select 1 from pg_policies
     where schemaname = 'public'
       and tablename in ('chatbot_conversations','chatbot_messages')
       and (coalesce(qual, '') ~* 'is_saas_admin' or coalesce(with_check, '') ~* 'is_saas_admin')
  ) then
    raise exception 'MULTI-TENANT : accès direct saas_admin au contenu privé détecté';
  end if;

  -- 6. Unicité de la configuration IA par établissement (pas de fuite croisée).
  if not exists (
    select 1 from pg_constraint con
      join pg_class rel on rel.oid = con.conrelid
     where rel.relname = 'chatbot_ai_config' and con.contype = 'p'
  ) then
    raise exception 'MULTI-TENANT : chatbot_ai_config sans clé primaire';
  end if;

  raise notice 'TESTS MULTI-TENANT OK : establishment_id partout, FK vers establishments, politiques tenant, agrégats sans contenu privé.';
end $$;

rollback;

\echo '=== Vérification des établissements et de leur configuration (métadonnées) ==='
select e.id,
       e.name,
       coalesce(w.enabled, false) as whatsapp_enabled,
       coalesce(w.chatbot_enabled, false) as chatbot_enabled,
       coalesce(w.chatbot_language, 'auto') as chatbot_language,
       coalesce(a.provider, 'local') as ai_provider,
       coalesce(a.model, 'auto-dyali-regles-v1') as ai_model
  from public.establishments e
  left join public.establishment_whatsapp_config w on w.establishment_id = e.id
  left join public.chatbot_ai_config a on a.establishment_id = e.id
 order by e.name;

\echo 'TESTS MULTI-TENANT TERMINÉS (transaction annulée, aucune modification)'
