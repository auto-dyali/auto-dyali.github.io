-- AUTO DYALI — Chatbot IA + WhatsApp : POSTCHECK (lecture seule).
-- Exécution : psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f scripts/chatbot/03_postcheck.sql
-- Objectif : vérifier APRÈS migration 20261223120000_chatbot_mega.sql que le socle
-- est bien présent, isolé (RLS), protégé (anon sans droit) et sans secret en base.
-- Lève une exception (ON_ERROR_STOP) si une vérification bloquante échoue.

\set ON_ERROR_STOP on

begin;

do $$
declare
  v_manquant text := '';
  v_table text;
  v_fn text;
  v_acl text;
  v_col text;
begin
  -- 1. Les 5 tables existent.
  foreach v_table in array array['chatbot_ai_config','chatbot_conversations','chatbot_messages','chatbot_events','chatbot_transfers']
  loop
    if to_regclass('public.' || v_table) is null then
      v_manquant := v_manquant || 'table ' || v_table || '; ';
    end if;
  end loop;
  if v_manquant <> '' then
    raise exception 'POSTCHECK échoué : éléments manquants : %', v_manquant;
  end if;

  -- 2. RLS activée sur les 5 tables.
  foreach v_table in array array['chatbot_ai_config','chatbot_conversations','chatbot_messages','chatbot_events','chatbot_transfers']
  loop
    if not (select c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace
             where n.nspname = 'public' and c.relname = v_table) then
      raise exception 'POSTCHECK échoué : RLS non activée sur public.%', v_table;
    end if;
  end loop;

  -- 3. Chaque table a au moins une politique.
  foreach v_table in array array['chatbot_ai_config','chatbot_conversations','chatbot_messages','chatbot_events','chatbot_transfers']
  loop
    if (select count(*) from pg_policies p where p.schemaname = 'public' and p.tablename = v_table) < 1 then
      raise exception 'POSTCHECK échoué : aucune politique RLS sur public.%', v_table;
    end if;
  end loop;

  -- 4. Colonnes chatbot ajoutées à establishment_whatsapp_config.
  foreach v_col in array array['chatbot_enabled','chatbot_language','chatbot_handoff_enabled','chatbot_greeting_fr','chatbot_greeting_ar']
  loop
    if not exists (
      select 1 from information_schema.columns
       where table_schema = 'public' and table_name = 'establishment_whatsapp_config' and column_name = v_col
    ) then
      raise exception 'POSTCHECK échoué : colonne establishment_whatsapp_config.% absente', v_col;
    end if;
  end loop;

  -- 5. Fonctions RPC présentes.
  foreach v_fn in array array[
    'chatbot_est_manager_courant','admin_chatbot_stats','admin_list_chatbot_establishments',
    'admin_list_chatbot_events','admin_list_chatbot_transfers','admin_update_chatbot_config','admin_update_chatbot_transfer'
  ]
  loop
    if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                    where n.nspname = 'public' and p.proname = v_fn) then
      raise exception 'POSTCHECK échoué : fonction public.% absente', v_fn;
    end if;
  end loop;

  -- 5b. Anti-rejeu atomique : index unique partiel + RPC d'insertion idempotente.
  if not exists (
    select 1
      from pg_index i
      join pg_class idx on idx.oid = i.indexrelid
      join pg_namespace n on n.oid = idx.relnamespace
     where n.nspname = 'public'
       and idx.relname = 'chatbot_messages_provider_message_id_uidx'
       and i.indisunique
       and pg_get_expr(i.indpred, i.indrelid) ilike '%direction%in%provider_message_id%'
  ) then
    raise exception 'POSTCHECK échoué : index unique partiel anti-rejeu chatbot_messages_provider_message_id_uidx absent ou incorrect';
  end if;
  if not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = 'chatbot_inserer_message_entrant_idempotent'
  ) then
    raise exception 'POSTCHECK échoué : fonction public.chatbot_inserer_message_entrant_idempotent absente';
  end if;
  if has_function_privilege('anon', 'public.chatbot_inserer_message_entrant_idempotent(uuid,uuid,text,jsonb)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.chatbot_inserer_message_entrant_idempotent(uuid,uuid,text,jsonb)', 'EXECUTE') then
    raise exception 'POSTCHECK échoué : RPC insertion message entrant exécutable par anon/authenticated';
  end if;
  if not has_function_privilege('service_role', 'public.chatbot_inserer_message_entrant_idempotent(uuid,uuid,text,jsonb)', 'EXECUTE') then
    raise exception 'POSTCHECK échoué : service_role sans EXECUTE sur chatbot_inserer_message_entrant_idempotent';
  end if;

  -- 6. Aucun privilège pour anon ni PUBLIC sur les tables chatbot.
  foreach v_table in array array['chatbot_ai_config','chatbot_conversations','chatbot_messages','chatbot_events','chatbot_transfers']
  loop
    select coalesce(array_to_string(c.relacl, ','), '') into v_acl
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relname = v_table;
    if has_table_privilege('anon', 'public.' || v_table, 'SELECT')
       or has_table_privilege('anon', 'public.' || v_table, 'INSERT')
       or has_table_privilege('anon', 'public.' || v_table, 'UPDATE')
       or has_table_privilege('anon', 'public.' || v_table, 'DELETE') then
      raise exception 'POSTCHECK échoué : privilège anon détecté sur public.% (ACL: %)', v_table, v_acl;
    end if;
    if exists (
      select 1
        from pg_class c
        join pg_namespace n on n.oid = c.relnamespace,
        lateral aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
       where n.nspname = 'public' and c.relname = v_table
         and (a.grantee = 0 or a.grantee = (select oid from pg_roles where rolname = 'anon'))
    ) then
      raise exception 'POSTCHECK échoué : privilège PUBLIC/anon détecté sur public.% (ACL: %)', v_table, v_acl;
    end if;
  end loop;

  -- 7. Aucune colonne secrète dans les tables chatbot.
  if exists (
    select 1 from information_schema.columns
     where table_schema = 'public'
       and table_name in ('chatbot_ai_config','chatbot_conversations','chatbot_messages','chatbot_events','chatbot_transfers')
       and column_name ~* '(^|_)(token|secret|password|api_key|apikey|service_role)($|_)'
  ) then
    raise exception 'POSTCHECK échoué : colonne potentiellement secrète détectée dans une table chatbot';
  end if;

  -- 8. service_role a bien accès (pour les Edge Functions).
  foreach v_table in array array['chatbot_ai_config','chatbot_conversations','chatbot_messages','chatbot_events','chatbot_transfers']
  loop
    if not has_table_privilege('service_role', 'public.' || v_table, 'SELECT') then
      raise exception 'POSTCHECK échoué : service_role sans SELECT sur public.%', v_table;
    end if;
  end loop;

  raise notice 'POSTCHECK OK : tables, RLS, politiques, colonnes, RPC et privilèges conformes.';
end $$;

commit;

\echo '=== Détail des politiques RLS ==='
select tablename, policyname, cmd, roles::text
  from pg_policies
 where schemaname = 'public'
   and tablename in ('chatbot_ai_config','chatbot_conversations','chatbot_messages','chatbot_events','chatbot_transfers','establishment_whatsapp_config')
 order by tablename, policyname;

\echo '=== Privilèges tables chatbot ==='
select c.relname,
       has_table_privilege('anon', c.oid, 'SELECT') as anon_select,
       has_table_privilege('authenticated', c.oid, 'SELECT') as auth_select,
       has_table_privilege('service_role', c.oid, 'SELECT') as service_select,
       c.relrowsecurity as rls
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public'
   and c.relname in ('chatbot_ai_config','chatbot_conversations','chatbot_messages','chatbot_events','chatbot_transfers')
 order by c.relname;

\echo '=== Privilèges fonctions RPC chatbot ==='
select p.oid::regprocedure as fonction,
       p.prosecdef as security_definer,
       has_function_privilege('anon', p.oid, 'EXECUTE') as anon_exec,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth_exec,
       has_function_privilege('service_role', p.oid, 'EXECUTE') as service_exec
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname in ('chatbot_est_manager_courant','chatbot_inserer_message_entrant_idempotent',
                     'admin_chatbot_stats','admin_list_chatbot_establishments',
                     'admin_list_chatbot_events','admin_list_chatbot_transfers','admin_update_chatbot_config','admin_update_chatbot_transfer')
 order by p.proname;

\echo 'POSTCHECK TERMINÉ'
