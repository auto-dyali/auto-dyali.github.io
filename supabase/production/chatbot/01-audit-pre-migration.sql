-- AUTO DYALI — PR #25 — AUDIT PRÉ-MIGRATION (LECTURE SEULE)
-- ============================================================================
-- Mission 1 — Inspection SQL réelle AVANT application de la migration
-- 20261223120000_chatbot_mega.sql.
--
-- Transaction en LECTURE SEULE : aucune écriture, aucun DDL, aucune modification.
-- Exécution :
--   psql "<DATABASE_URL>" -v ON_ERROR_STOP=1 \
--     -f supabase/production/chatbot/01-audit-pre-migration.sql
--
-- Staging : yocufscgninxiihwiepa (port 5432, ~/.pgpass)
-- Production : nxmsqqoflskfajqrqddw (LECTURE SEULE uniquement, jamais d'écriture)
--
-- Note schéma réel : la contrainte de direction de public.chatbot_messages
-- utilise 'in' / 'out' (PAS 'incoming' / 'outgoing'). Toutes les requêtes de
-- ce paquet sont alignées sur le schéma réel constaté.

\echo '=== 0. Contexte de connexion ==='
BEGIN READ ONLY;

SELECT
    current_database() AS database_name,
    current_user AS database_user,
    now() AS checked_at;

\echo '=== 1. Tables chatbot / WhatsApp existantes ==='
SELECT
    table_name
FROM information_schema.tables
WHERE table_schema = 'public'
  AND (
      table_name LIKE 'chatbot_%'
      OR table_name = 'establishment_whatsapp_config'
  )
ORDER BY table_name;

\echo '=== 2. Colonnes des tables chatbot / WhatsApp ==='
SELECT
    table_name,
    column_name,
    data_type,
    is_nullable,
    column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND (
      table_name LIKE 'chatbot_%'
      OR table_name = 'establishment_whatsapp_config'
  )
ORDER BY table_name, ordinal_position;

\echo '=== 3. Fonctions chatbot (public) ==='
SELECT
    n.nspname AS schema_name,
    p.proname AS function_name,
    pg_get_function_identity_arguments(p.oid) AS arguments,
    p.prosecdef AS security_definer
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname LIKE 'chatbot_%'
ORDER BY p.proname;

\echo '=== 4. Index des tables chatbot / WhatsApp ==='
SELECT
    schemaname,
    tablename,
    indexname,
    indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND (
      tablename LIKE 'chatbot_%'
      OR tablename = 'establishment_whatsapp_config'
  )
ORDER BY tablename, indexname;

\echo '=== 5. RLS des tables chatbot / WhatsApp ==='
-- Schéma réel : pg_tables expose `rowsecurity` ; la colonne `forcerowsecurity`
-- du gabarit initial n'existe pas dans pg_tables. Le drapeau FORCE ROW LEVEL
-- SECURITY est lu dans pg_class.relforcerowsecurity.
SELECT
    t.schemaname,
    t.tablename,
    t.rowsecurity,
    c.relforcerowsecurity AS forcerowsecurity
FROM pg_tables t
JOIN pg_class c ON c.relname = t.tablename
JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = t.schemaname
WHERE t.schemaname = 'public'
  AND (
      t.tablename LIKE 'chatbot_%'
      OR t.tablename = 'establishment_whatsapp_config'
  )
ORDER BY t.tablename;

\echo '=== 6. Politiques RLS des tables chatbot / WhatsApp ==='
SELECT
    schemaname,
    tablename,
    policyname,
    roles,
    cmd,
    qual,
    with_check
FROM pg_policies
WHERE schemaname = 'public'
  AND (
      tablename LIKE 'chatbot_%'
      OR tablename = 'establishment_whatsapp_config'
  )
ORDER BY tablename, policyname;

ROLLBACK;
\echo '=== AUDIT PRÉ-MIGRATION TERMINÉ (lecture seule) ==='
