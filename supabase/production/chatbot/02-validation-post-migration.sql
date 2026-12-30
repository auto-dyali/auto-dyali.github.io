-- AUTO DYALI — PR #25 — VALIDATION POST-MIGRATION (LECTURE SEULE)
-- ============================================================================
-- Mission 4 (sections A à D) — contrôles APRÈS application de la migration
-- 20261223120000_chatbot_mega.sql. Transaction en LECTURE SEULE : aucune
-- écriture. Les tests fonctionnels transactionnels (mission 4E) et la
-- concurrence à deux sessions sont dans scripts/chatbot/09_tests_anti_rejeu_staging.sh.
--
-- Schéma réel vérifié : la direction des messages vaut 'in' / 'out' (PAS
-- 'incoming'). Les requêtes ci-dessous utilisent 'in'.
--
-- Exécution :
--   psql "<DATABASE_URL>" -v ON_ERROR_STOP=1 \
--     -f supabase/production/chatbot/02-validation-post-migration.sql

\set ON_ERROR_STOP on
\echo '=== A. Présence des objets ==='
BEGIN READ ONLY;

SELECT
    to_regclass('public.chatbot_messages')                          AS chatbot_messages,
    to_regclass('public.establishment_whatsapp_config')             AS whatsapp_config,
    to_regclass('public.chatbot_messages_provider_message_id_uidx') AS anti_rejeu_index;

\echo '=== B. Validation de l''index unique partiel ==='
SELECT
    c.relname AS index_name,
    i.indisunique,
    i.indisvalid,
    i.indisready,
    pg_get_indexdef(i.indexrelid) AS definition,
    pg_get_expr(i.indpred, i.indrelid) AS predicate
FROM pg_index i
JOIN pg_class c ON c.oid = i.indexrelid
WHERE c.relname = 'chatbot_messages_provider_message_id_uidx';

\echo '=== B2. AssertionError si index absent / non unique / non valide ==='
DO $$
declare v record;
begin
  select i.indisunique, i.indisvalid, i.indisready,
         pg_get_expr(i.indpred, i.indrelid) as pred
    into v
  from pg_index i join pg_class c on c.oid = i.indexrelid
  where c.relname = 'chatbot_messages_provider_message_id_uidx';
  if v.indisunique is distinct from true then
    raise exception 'VALIDATION ÉCHEC : index anti-rejeu non UNIQUE';
  end if;
  if v.indisvalid is distinct from true or v.indisready is distinct from true then
    raise exception 'VALIDATION ÉCHEC : index anti-rejeu non valide / non prêt';
  end if;
  if v.pred is null or v.pred !~ 'direction' or v.pred !~ 'provider_message_id' then
    raise exception 'VALIDATION ÉCHEC : prédicat de l''index anti-rejeu inattendu : %', v.pred;
  end if;
  raise notice 'INDEX OK : unique, valide, prêt, prédicat direction/provider_message_id';
end $$;

\echo '=== C. Validation de la RPC et de sa sécurité ==='
SELECT
    p.proname,
    pg_get_function_identity_arguments(p.oid) AS arguments,
    p.prosecdef AS security_definer,
    p.proconfig,
    has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_execute,
    has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_execute,
    has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_role_execute
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname = 'chatbot_inserer_message_entrant_idempotent';

\echo '=== C2. AssertionError si RPC absente / sécurité non conforme ==='
DO $$
declare
  v_anon boolean; v_auth boolean; v_serv boolean; v_secdef boolean;
  v_cfg text; v_args text;
begin
  select has_function_privilege('anon', p.oid, 'EXECUTE'),
         has_function_privilege('authenticated', p.oid, 'EXECUTE'),
         has_function_privilege('service_role', p.oid, 'EXECUTE'),
         p.prosecdef, p.proconfig::text,
         pg_get_function_identity_arguments(p.oid)
    into v_anon, v_auth, v_serv, v_secdef, v_cfg, v_args
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'chatbot_inserer_message_entrant_idempotent';

  if v_anon is null then
    raise exception 'VALIDATION ÉCHEC : RPC chatbot_inserer_message_entrant_idempotent absente';
  end if;
  if v_anon then raise exception 'VALIDATION ÉCHEC : anon peut exécuter la RPC'; end if;
  if v_auth then raise exception 'VALIDATION ÉCHEC : authenticated peut exécuter la RPC'; end if;
  if v_serv is distinct from true then raise exception 'VALIDATION ÉCHEC : service_role ne peut pas exécuter la RPC'; end if;
  if v_secdef is distinct from true then raise exception 'VALIDATION ÉCHEC : la RPC doit être SECURITY DEFINER'; end if;
  if v_cfg is null or v_cfg !~ 'search_path' then
    raise exception 'VALIDATION ÉCHEC : search_path non fixé sur la RPC (% )', coalesce(v_cfg,'null');
  end if;
  if v_args !~ 'uuid' or v_args !~ 'text' or v_args !~ 'jsonb' then
    raise exception 'VALIDATION ÉCHEC : signature inattendue (%)', v_args;
  end if;
  raise notice 'RPC OK : SECURITY DEFINER, search_path fixé, anon/authenticated refusés, service_role autorisé';
end $$;

\echo '=== D. Vérification des doublons entrants (doit être 0) ==='
SELECT COUNT(*) AS duplicate_groups
FROM (
    SELECT
        establishment_id,
        meta->>'provider_message_id'
    FROM public.chatbot_messages
    WHERE direction = 'in'
      AND NULLIF(btrim(meta->>'provider_message_id'), '') IS NOT NULL
    GROUP BY
        establishment_id,
        meta->>'provider_message_id'
    HAVING COUNT(*) > 1
) duplicates;

\echo '=== D2. AssertionError s''il existe des doublons ==='
DO $$
declare v bigint;
begin
  select count(*) into v
  from (
    select establishment_id, meta->>'provider_message_id'
    from public.chatbot_messages
    where direction = 'in'
      and nullif(btrim(meta->>'provider_message_id'), '') is not null
    group by establishment_id, meta->>'provider_message_id'
    having count(*) > 1
  ) d;
  if v > 0 then
    raise exception 'VALIDATION ÉCHEC : % groupe(s) de doublons entrants — aucun message supprimé automatiquement', v;
  end if;
  raise notice 'DOUBLONS OK : 0 groupe de doublons entrants';
end $$;

ROLLBACK;
\echo '=== VALIDATION POST-MIGRATION TERMINÉE (lecture seule) ==='
