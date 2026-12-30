-- AUTO DYALI — Script 10 : PRÉ-VÉRIFICATION COMPLÈTE (Staging uniquement)
-- ============================================================================
-- Vérifie, SANS aucune écriture :
--   1. les 6 tables chatbot et leurs politiques RLS effectives ;
--   2. les 7 RPC, propriétaires et privilèges ;
--   3. les configurations WhatsApp et IA existantes ;
--   4. les droits "ai" des rôles réellement utilisés ;
--   5. les incohérences de configuration ;
--   6. les établissements concernés.
--
-- Lecture seule : transaction en ROLLBACK. Aucune donnée n'est modifiée.
-- Exécution : psql "$STAGING_DATABASE_URL" -X -v ON_ERROR_STOP=1 -f scripts/chatbot/10_precheck_completion.sql

begin;

-- ---------------------------------------------------------------------------
-- 1. TABLES + RLS EFFECTIF
-- ---------------------------------------------------------------------------
select
    n.nspname as schema_name,
    c.relname as table_name,
    c.relrowsecurity as rls_enabled,
    c.relforcerowsecurity as force_rls,
    c.relowner::regrole as proprietaire
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
join pg_roles r on r.oid = c.relowner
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

-- Politiques RLS effectives (attentes : 13 — voir 07_diagnostic_completion.sql)
select
    tablename, policyname, permissive, roles, cmd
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

-- ---------------------------------------------------------------------------
-- 2. RPC — signatures, propriétaires, privilèges
-- ---------------------------------------------------------------------------
select
    p.proname as function_name,
    pg_get_function_identity_arguments(p.oid) as arguments,
    r.rolname as proprietaire,
    p.prosecdef as security_definer,
    p.proconfig as function_settings
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
join pg_roles r on r.oid = p.proowner
where n.nspname = 'public'
  and p.proname in (
    'chatbot_est_manager_courant',
    'admin_chatbot_stats',
    'admin_list_chatbot_establishments',
    'admin_list_chatbot_events',
    'admin_list_chatbot_transfers',
    'admin_update_chatbot_config',
    'admin_update_chatbot_transfer'
  )
order by p.proname;

-- Privilèges : aucun EXECUTE pour anon, PUBLIC ne doit rien tenir
select
    p.proname as function_name,
    p.proacl as privileges
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (
    'chatbot_est_manager_courant',
    'admin_chatbot_stats',
    'admin_list_chatbot_establishments',
    'admin_list_chatbot_events',
    'admin_list_chatbot_transfers',
    'admin_update_chatbot_config',
    'admin_update_chatbot_transfer'
  )
order by p.proname;

-- ---------------------------------------------------------------------------
-- 3. CONFIGURATIONS EXISTANTES (WhatsApp + IA)
-- ---------------------------------------------------------------------------
select
    w.establishment_id,
    e.name as etablishment,
    w.enabled as whatsapp_enabled,
    w.phone_number_id is not null and length(trim(w.phone_number_id)) > 0 as phone_configure,
    w.chatbot_enabled,
    w.chatbot_language,
    w.chatbot_handoff_enabled,
    a.enabled as ai_enabled,
    a.provider as ai_provider,
    a.model as ai_model,
    a.daily_limit,
    a.last_status
from public.establishment_whatsapp_config w
join public.establishments e on e.id = w.establishment_id
left join public.chatbot_ai_config a on a.establishment_id = w.establishment_id
order by e.name;

select
    a.establishment_id,
    e.name as etablishment,
    a.enabled as ai_enabled,
    a.provider,
    a.model
from public.chatbot_ai_config a
join public.establishments e on e.id = a.establishment_id
order by e.name;

-- ---------------------------------------------------------------------------
-- 4. DROITS "ai" DES RÔLES RÉELLEMENT UTILISÉS
-- ---------------------------------------------------------------------------
select
    p.establishment_id,
    e.name as etablishment,
    p.role,
    p.module,
    p.can_view,
    p.can_create,
    p.can_edit,
    p.can_delete
from public.permissions p
join public.establishments e on e.id = p.establishment_id
where p.module = 'ai'
order by e.name, p.role;

-- Profils réellement présents par établissement (rôles utilisés)
select
    pr.establishment_id,
    e.name as etablishment,
    pr.role,
    count(*) as profils
from public.profiles pr
join public.establishments e on e.id = pr.establishment_id
group by pr.establishment_id, e.name, pr.role
order by e.name, pr.role;

-- ---------------------------------------------------------------------------
-- 5. INCOHÉRENCES DE CONFIGURATION (démontrées, sans correction ici)
-- ---------------------------------------------------------------------------
-- 5a. Chatbot WhatsApp activé mais AUCUNE configuration IA associée
select
    w.establishment_id,
    e.name as etablishment,
    'chatbot_active_sans_config_ia' as anomalie
from public.establishment_whatsapp_config w
join public.establishments e on e.id = w.establishment_id
left join public.chatbot_ai_config a on a.establishment_id = w.establishment_id
where w.chatbot_enabled = true
  and a.establishment_id is null;

-- 5b. Configuration IA présente mais AUCUNE ligne WhatsApp (chatbot inatteignable)
select
    a.establishment_id,
    e.name as etablishment,
    'config_ia_sans_ligne_whatsapp' as anomalie
from public.chatbot_ai_config a
join public.establishments e on e.id = a.establishment_id
left join public.establishment_whatsapp_config w on w.establishment_id = a.establishment_id
where w.establishment_id is null;

-- 5c. WhatsApp activé (rappels chèques) sans phone_number_id renseigné
select
    w.establishment_id,
    e.name as etablishment,
    'whatsapp_active_sans_phone_number_id' as anomalie
from public.establishment_whatsapp_config w
join public.establishments e on e.id = w.establishment_id
where w.enabled = true
  and (w.phone_number_id is null or length(trim(w.phone_number_id)) = 0);

-- 5d. Chatbot activé mais AUCUN manager du profil disposant du droit 'ai'
select
    w.establishment_id,
    e.name as etablishment,
    'chatbot_active_sans_manager_droit_ai' as anomalie
from public.establishment_whatsapp_config w
join public.establishments e on e.id = w.establishment_id
where w.chatbot_enabled = true
  and not exists (
    select 1
      from public.permissions p
     where p.establishment_id = w.establishment_id
       and p.role = 'manager'
       and p.module = 'ai'
       and p.can_view = true
  );

-- 5e. Ligne WhatsApp ORPHANE (établissement inexistant — impossible via FK, vérifié quand même)
select
    w.establishment_id,
    'ligne_orphane' as anomalie
from public.establishment_whatsapp_config w
left join public.establishments e on e.id = w.establishment_id
where e.id is null;

-- ---------------------------------------------------------------------------
-- 6. COMPTEURS DE DONNÉES (traçabilité, aucune suppression)
-- ---------------------------------------------------------------------------
select
    (select count(*) from public.chatbot_conversations) as conversations,
    (select count(*) from public.chatbot_messages) as messages,
    (select count(*) from public.chatbot_events) as events,
    (select count(*) from public.chatbot_transfers) as transfers;

rollback;
