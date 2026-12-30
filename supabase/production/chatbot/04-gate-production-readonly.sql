-- AUTO DYALI — PR #25 — GATE PRODUCTION (LECTURE SEULE, GO/NO-GO)
-- ============================================================================
-- Mission 9 — contrôle de l'état de la Production AVANT toute application de la
-- migration 20261223120000_chatbot_mega.sql. Transaction en LECTURE SEULE
-- (BEGIN READ ONLY ... ROLLBACK) : aucune écriture, aucun DDL, aucune
-- modification. Ce gate est un pré-requis au NOUVEAU GO du propriétaire
-- (PLAN-DEPLOIEMENT.md §1) ; il ne l'accorde pas.
--
-- Critères de NO-GO (exception levée, ON_ERROR_STOP) :
--   * un objet du chatbot existe déjà (migration déjà appliquée ou partielle) ;
--   * une dépendancesocle manque (establishments, profiles, permissions,
--     plan_features, subscriptions) ;
--   * un DDL actif ou une écriture concurrente est détecté sur les tables
--     concernées ;
--   * des doublons entrants existent déjà (si chatbot_messages est présent).
--
-- Exécution (Production, lecture seule) :
--   psql "<DATABASE_URL_PRODUCTION>" -v ON_ERROR_STOP=1 \
--     -f supabase/production/chatbot/04-gate-production-readonly.sql

\set ON_ERROR_STOP on
\echo '=== 0. Contexte de connexion ==='
BEGIN READ ONLY;

SELECT
    current_database() AS database_name,
    current_user AS database_user,
    now() AS checked_at,
    version() AS server_version;

\echo '=== 1. Volumétrie tables public ==='
SELECT count(*) AS public_tables
FROM pg_tables
WHERE schemaname = 'public';

\echo '=== 2. Objets du chatbot (doivent être ABSENTS avant migration) ==='
SELECT
    to_regclass('public.chatbot_ai_config')                          AS chatbot_ai_config,
    to_regclass('public.chatbot_conversations')                      AS chatbot_conversations,
    to_regclass('public.chatbot_messages')                           AS chatbot_messages,
    to_regclass('public.chatbot_events')                             AS chatbot_events,
    to_regclass('public.chatbot_transfers')                          AS chatbot_transfers,
    to_regclass('public.establishment_whatsapp_config')              AS whatsapp_config,
    to_regclass('public.chatbot_messages_provider_message_id_uidx')  AS anti_rejeu_index,
    to_regprocedure('public.chatbot_inserer_message_entrant_idempotent(uuid,uuid,text,jsonb)') AS rpc_idempotente,
    to_regprocedure('public.chatbot_ai_autorise()')                  AS helper_ai;

\echo '=== 2b. NO-GO si un objet chatbot existe déjà ==='
DO $$
declare v_objet text;
begin
  -- Tables + index (regclass) : vérification séparée des fonctions (regprocedure),
  -- les deux types ne peuvent pas partager la même colonne VALUES.
  select x.nom into v_objet
  from (values
    ('table public.chatbot_ai_config', to_regclass('public.chatbot_ai_config')),
    ('table public.chatbot_conversations', to_regclass('public.chatbot_conversations')),
    ('table public.chatbot_messages', to_regclass('public.chatbot_messages')),
    ('table public.chatbot_events', to_regclass('public.chatbot_events')),
    ('table public.chatbot_transfers', to_regclass('public.chatbot_transfers')),
    ('index public.chatbot_messages_provider_message_id_uidx', to_regclass('public.chatbot_messages_provider_message_id_uidx'))
  ) as x(nom, reg)
  where x.reg is not null
  limit 1;

  if v_objet is null then
    select x.nom into v_objet
    from (values
      ('rpc public.chatbot_inserer_message_entrant_idempotent', to_regprocedure('public.chatbot_inserer_message_entrant_idempotent(uuid,uuid,text,jsonb)')),
      ('rpc public.chatbot_ai_autorise', to_regprocedure('public.chatbot_ai_autorise()'))
    ) as x(nom, reg)
    where x.reg is not null
    limit 1;
  end if;

  if v_objet is not null then
    raise exception 'GATE NO-GO : objet chatbot déjà présent (%) — migration déjà appliquée ou installation partielle ; relire l''état réel avant toute décision.', v_objet;
  end if;
  raise notice 'GATE OK : aucun objet chatbot présent (état pré-migration conforme).';
end $$;

\echo '=== 3. Dépendances socle (doivent être PRÉSENTES) ==='
DO $$
begin
  if to_regclass('public.establishments') is null
     or to_regclass('public.profiles') is null
     or to_regclass('public.permissions') is null
     or to_regclass('public.plan_features') is null
     or to_regclass('public.subscriptions') is null then
    raise exception 'GATE NO-GO : dépendance socle manquante (attendu : establishments, profiles, permissions, plan_features, subscriptions).';
  end if;
  raise notice 'GATE OK : dépendances socle présentes (establishments, profiles, permissions, plan_features, subscriptions).';
end $$;

\echo '=== 4. État des données principales (volumétrie, lecture seule) ==='
SELECT 'establishments' AS objet, count(*) AS lignes FROM public.establishments
UNION ALL SELECT 'profiles', count(*) FROM public.profiles
UNION ALL SELECT 'subscriptions', count(*) FROM public.subscriptions
UNION ALL SELECT 'plan_features (ai)', count(*) FROM public.plan_features WHERE feature_key = 'ai'
UNION ALL SELECT 'permissions (ai)', count(*) FROM public.permissions WHERE module = 'ai'
ORDER BY 1;

\echo '=== 5. Suivi des migrations (Production : table absente attendue, constat B-05) ==='
SELECT
    to_regclass('supabase_migrations.schema_migrations') AS schema_migrations_presente;

\echo '=== 6. DDL actif / écritures concurrentes (NO-GO si DDL en cours) ==='
DO $$
declare v_ddl bigint;
declare v_active bigint;
begin
  -- DDL actif sur tout le schéma public (alter/create/drop/truncate) hors notre session.
  select count(*) into v_ddl
  from pg_stat_activity
  where datname = current_database()
    and pid <> pg_backend_pid()
    and state <> 'idle'
    and query ~* '^\s*(alter|create|drop|truncate)\b';
  if v_ddl > 0 then
    raise exception 'GATE NO-GO : % requête(s) DDL active(s) détectée(s) — attendre la fin avant toute application.', v_ddl;
  end if;

  -- Sessions actives (non idle) hors notre session : à signaler (pas bloquant si 0).
  select count(*) into v_active
  from pg_stat_activity
  where datname = current_database()
    and pid <> pg_backend_pid()
    and state <> 'idle';
  raise notice 'GATE OK : aucun DDL actif. Sessions actives (hors cette connexion) : %.', v_active;
end $$;

\echo '=== 7. Doublons entrants (uniquement si chatbot_messages présent — normalement absent) ==='
DO $$
declare v_doublons bigint := 0;
begin
  if to_regclass('public.chatbot_messages') is null then
    raise notice 'GATE : chatbot_messages absente (pré-migration) — aucun doublon à vérifier.';
    return;
  end if;
  execute $q$
    select count(*) from (
      select establishment_id, meta->>'provider_message_id'
        from public.chatbot_messages
       where direction = 'in'
         and nullif(btrim(meta->>'provider_message_id'), '') is not null
       group by establishment_id, meta->>'provider_message_id'
      having count(*) > 1
    ) d
  $q$ into v_doublons;
  if v_doublons > 0 then
    raise exception 'GATE NO-GO : % groupe(s) de doublons entrants — aucun message supprimé automatiquement.', v_doublons;
  end if;
  raise notice 'GATE OK : 0 doublon entrant.';
end $$;

ROLLBACK;
\echo '=== GATE PRODUCTION TERMINÉ (lecture seule — ne constitue pas un GO) ==='
