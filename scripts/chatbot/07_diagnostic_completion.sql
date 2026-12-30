-- AUTO DYALI — Diagnostic complet des tables et RLS du chatbot (Staging uniquement)
-- Lecture seule, transaction en rollback.

begin transaction read only;

select
    n.nspname as schema_name,
    c.relname as table_name,
    c.relrowsecurity as rls_enabled,
    c.relforcerowsecurity as force_rls
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname in (
    'establishment_whatsapp_config',
    'chatbot_ai_config',
    'chatbot_conversations',
    'chatbot_messages',
    'chatbot_events',
    'chatbot_transfers'
  )
order by c.relname;

select
    tablename,
    policyname,
    permissive,
    roles,
    cmd,
    qual,
    with_check
from pg_policies
where schemaname = 'public'
  and tablename in (
    'establishment_whatsapp_config',
    'chatbot_ai_config',
    'chatbot_conversations',
    'chatbot_messages',
    'chatbot_events',
    'chatbot_transfers'
  )
order by tablename, policyname;

select
    table_name,
    column_name,
    data_type,
    is_nullable,
    column_default
from information_schema.columns
where table_schema = 'public'
  and table_name in (
    'establishment_whatsapp_config',
    'chatbot_ai_config',
    'chatbot_conversations',
    'chatbot_messages',
    'chatbot_events',
    'chatbot_transfers'
  )
order by table_name, ordinal_position;

select
    tc.table_name,
    tc.constraint_name,
    tc.constraint_type
from information_schema.table_constraints tc
where tc.table_schema = 'public'
  and tc.table_name in (
    'establishment_whatsapp_config',
    'chatbot_ai_config',
    'chatbot_conversations',
    'chatbot_messages',
    'chatbot_events',
    'chatbot_transfers'
  )
order by tc.table_name, tc.constraint_type;

select
    indexname,
    tablename,
    indexdef
from pg_indexes
where schemaname = 'public'
  and tablename in (
    'establishment_whatsapp_config',
    'chatbot_ai_config',
    'chatbot_conversations',
    'chatbot_messages',
    'chatbot_events',
    'chatbot_transfers'
  )
order by tablename, indexname;

rollback;
