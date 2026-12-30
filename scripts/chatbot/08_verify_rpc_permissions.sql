-- AUTO DYALI — Vérification des signatures et permissions des RPC chatbot (Staging uniquement)
-- Lecture seule, transaction en rollback.

begin transaction read only;

select
    n.nspname as schema_name,
    p.proname as function_name,
    pg_get_function_identity_arguments(p.oid) as arguments,
    pg_get_function_result(p.oid) as return_type,
    p.prosecdef as security_definer,
    p.proconfig as function_settings
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (
    'chatbot_est_manager_courant',
    'chatbot_ai_autorise',
    'chatbot_inserer_message_entrant_idempotent',
    'admin_chatbot_stats',
    'admin_list_chatbot_establishments',
    'admin_list_chatbot_events',
    'admin_list_chatbot_transfers',
    'admin_update_chatbot_config',
    'admin_update_chatbot_transfer'
  )
order by p.proname;

select
    routine_name,
    grantee,
    privilege_type
from information_schema.routine_privileges
where specific_schema = 'public'
  and routine_name in (
    'chatbot_est_manager_courant',
    'chatbot_ai_autorise',
    'chatbot_inserer_message_entrant_idempotent',
    'admin_chatbot_stats',
    'admin_list_chatbot_establishments',
    'admin_list_chatbot_events',
    'admin_list_chatbot_transfers',
    'admin_update_chatbot_config',
    'admin_update_chatbot_transfer'
  )
order by routine_name, grantee;

select
    p.proname,
    pg_get_functiondef(p.oid) as function_definition
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (
    'chatbot_est_manager_courant',
    'chatbot_ai_autorise',
    'chatbot_inserer_message_entrant_idempotent',
    'admin_chatbot_stats',
    'admin_list_chatbot_establishments',
    'admin_list_chatbot_events',
    'admin_list_chatbot_transfers',
    'admin_update_chatbot_config',
    'admin_update_chatbot_transfer'
  )
order by p.proname;

rollback;
