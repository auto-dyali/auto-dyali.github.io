-- AUTO DYALI — Chatbot IA + WhatsApp : TESTS DE SÉCURITÉ (lecture seule, transaction annulée).
-- Exécution : psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f scripts/chatbot/04_security_tests.sql
-- Vérifie par catalogue (aucune donnée modifiée) :
--   1. anon n'a AUCUN privilège sur tables/fonctions chatbot ;
--   2. RLS active + politiques par établissement (current_establishment_id) ;
--   3. aucune politique ne donne au Super Admin l'accès direct au contenu privé
--      (chatbot_conversations / chatbot_messages) ;
--   4. les RPC Super Admin sont SECURITY DEFINER, vérifient is_saas_admin() et
--      ne renvoient aucun contenu de conversation ;
--   5. aucun secret stocké dans les tables chatbot ;
--   6. les fonctions SECURITY DEFINER ont un search_path fixé ;
--   7. aucune fonction chatbot n'est exécutable par PUBLIC.

\set ON_ERROR_STOP on

begin;

do $$
declare
  v_table text;
  v_fn text;
  v_secdef boolean;
  v_def text;
  v_acl text;
  v_pol record;
begin
  -- 1. anon : aucun privilège sur tables et fonctions.
  foreach v_table in array array['chatbot_ai_config','chatbot_conversations','chatbot_messages','chatbot_events','chatbot_transfers']
  loop
    if has_table_privilege('anon', 'public.' || v_table, 'SELECT')
       or has_table_privilege('anon', 'public.' || v_table, 'INSERT')
       or has_table_privilege('anon', 'public.' || v_table, 'UPDATE')
       or has_table_privilege('anon', 'public.' || v_table, 'DELETE') then
      raise exception 'SÉCURITÉ : anon possède un privilège sur public.%', v_table;
    end if;
  end loop;

  foreach v_fn in array array[
    'public.chatbot_est_manager_courant()',
    'public.admin_chatbot_stats()',
    'public.admin_list_chatbot_establishments()',
    'public.admin_list_chatbot_events(integer)',
    'public.admin_list_chatbot_transfers(integer)',
    'public.admin_update_chatbot_config(uuid,boolean,boolean,text,boolean,text,text,integer)',
    'public.admin_update_chatbot_transfer(uuid,text)',
    'public.chatbot_inserer_message_entrant_idempotent(uuid,uuid,text,jsonb)',
    'public.chatbot_ai_autorise()'
  ]
  loop
    if has_function_privilege('anon', v_fn, 'EXECUTE') then
      raise exception 'SÉCURITÉ : anon peut exécuter %', v_fn;
    end if;
    if has_function_privilege('public', v_fn, 'EXECUTE') then
      raise exception 'SÉCURITÉ : PUBLIC peut exécuter % (révoquer)', v_fn;
    end if;
  end loop;

  if has_function_privilege('authenticated', 'public.chatbot_inserer_message_entrant_idempotent(uuid,uuid,text,jsonb)', 'EXECUTE') then
    raise exception 'SÉCURITÉ : authenticated peut exécuter la RPC service_role chatbot_inserer_message_entrant_idempotent';
  end if;

  -- 2. RLS + politiques par établissement.
  foreach v_table in array array['chatbot_ai_config','chatbot_conversations','chatbot_messages','chatbot_events','chatbot_transfers']
  loop
    if not (select c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace
             where n.nspname = 'public' and c.relname = v_table) then
      raise exception 'SÉCURITÉ : RLS inactive sur public.%', v_table;
    end if;
    for v_pol in
      select policyname, qual, with_check from pg_policies
       where schemaname = 'public' and tablename = v_table
    loop
      if coalesce(v_pol.qual, '') = '' and coalesce(v_pol.with_check, '') = '' then
        raise exception 'SÉCURITÉ : politique % sans expression sur public.%', v_pol.policyname, v_table;
      end if;
    end loop;
  end loop;

  -- 3. Aucune politique saas_admin directe sur le contenu privé.
  foreach v_table in array array['chatbot_conversations','chatbot_messages']
  loop
    if exists (
      select 1 from pg_policies
       where schemaname = 'public' and tablename = v_table
         and (coalesce(qual, '') ~* 'is_saas_admin' or coalesce(with_check, '') ~* 'is_saas_admin')
    ) then
      raise exception 'SÉCURITÉ : politique saas_admin directe interdite sur public.% (contenu privé)', v_table;
    end if;
  end loop;

  -- Isolation : les politiques des tables privées filtrent par current_establishment_id().
  foreach v_table in array array['chatbot_conversations','chatbot_messages']
  loop
    if not exists (
      select 1 from pg_policies
       where schemaname = 'public' and tablename = v_table
         and coalesce(qual, '') ~* 'current_establishment_id'
    ) then
      raise exception 'SÉCURITÉ : aucune politique tenant (current_establishment_id) sur public.%', v_table;
    end if;
  end loop;

  -- 4. RPC Super Admin : SECURITY DEFINER + contrôle is_saas_admin + sans contenu privé.
  for v_fn in
    select p.proname
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('admin_chatbot_stats','admin_list_chatbot_establishments',
                         'admin_list_chatbot_events','admin_list_chatbot_transfers',
                         'admin_update_chatbot_config','admin_update_chatbot_transfer')
  loop
    select p.prosecdef, pg_get_functiondef(p.oid)
      into v_secdef, v_def
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = v_fn
     limit 1;
    if v_secdef is distinct from true then
      raise exception 'SÉCURITÉ : % doit être SECURITY DEFINER', v_fn;
    end if;
    if position('is_saas_admin' in v_def) = 0 then
      raise exception 'SÉCURITÉ : % ne vérifie pas is_saas_admin()', v_fn;
    end if;
    if position('set search_path' in lower(v_def)) = 0 then
      raise exception 'SÉCURITÉ : % sans search_path fixé', v_fn;
    end if;
    if position('content' in lower(v_def)) > 0 or position('select * from public.chatbot_messages' in lower(v_def)) > 0 then
      raise exception 'SÉCURITÉ : % ne doit pas lire le contenu privé des messages', v_fn;
    end if;
  end loop;

  -- 5. Aucune colonne secrète.
  if exists (
    select 1 from information_schema.columns
     where table_schema = 'public'
       and table_name in ('chatbot_ai_config','chatbot_conversations','chatbot_messages','chatbot_events','chatbot_transfers')
       and column_name ~* '(^|_)(token|secret|password|api_key|apikey|service_role)($|_)'
  ) then
    raise exception 'SÉCURITÉ : colonne secrète détectée dans les tables chatbot';
  end if;

  -- 6. Fonctions SECURITY DEFINER du périmètre chatbot avec search_path fixé.
  for v_fn in
    select p.proname
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('chatbot_est_manager_courant','chatbot_ai_autorise','admin_chatbot_stats','admin_list_chatbot_establishments',
                         'admin_list_chatbot_events','admin_list_chatbot_transfers','admin_update_chatbot_config','admin_update_chatbot_transfer',
                         'chatbot_inserer_message_entrant_idempotent')
  loop
    select pg_get_functiondef(p.oid) into v_acl
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = v_fn limit 1;
    if position('set search_path' in lower(v_acl)) = 0 then
      raise exception 'SÉCURITÉ : % sans search_path fixé', v_fn;
    end if;
  end loop;

  raise notice 'TESTS DE SÉCURITÉ OK : anon isolé, RLS active, aucun accès Super Admin au contenu privé, aucun secret en base, RPC protégées.';
end $$;

rollback;

\echo 'TESTS DE SÉCURITÉ TERMINÉS (transaction annulée, aucune modification)'
