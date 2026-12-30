-- AUTO DYALI — Vérification de la configuration chatbot par établissement (Staging uniquement)
-- Lecture seule, transaction en rollback.

begin transaction read only;

select
    establishment_id,
    chatbot_enabled,
    chatbot_language,
    chatbot_handoff_enabled
from public.establishment_whatsapp_config
order by establishment_id;

select
    establishment_id
from public.chatbot_ai_config
order by establishment_id;

select
    establishment_id,
    role,
    module,
    can_view,
    can_create,
    can_edit,
    can_delete
from public.permissions
where module = 'ai'
order by establishment_id, role;

select
    (select count(*) from public.chatbot_conversations)
        as conversations,
    (select count(*) from public.chatbot_messages)
        as messages,
    (select count(*) from public.chatbot_events)
        as events,
    (select count(*) from public.chatbot_transfers)
        as transfers;

rollback;
