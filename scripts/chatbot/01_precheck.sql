-- AUTO DYALI — Chatbot IA + WhatsApp : PRECHECK (lecture seule, aucune modification).
-- Exécution : psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f scripts/chatbot/01_precheck.sql
-- Objectif : constater l'état AVANT migration 20261223120000_chatbot_mega.sql.

\echo '=== 1. Tables existantes attendues (réutilisation) ==='
select t.nom,
       to_regclass('public.' || t.nom) is not null as presente
  from (values
    ('establishments'),
    ('profiles'),
    ('clients'),
    ('vehicles'),
    ('appointments'),
    ('work_orders'),
    ('invoices'),
    ('sales'),
    ('products'),
    ('suppliers'),
    ('purchase_orders'),
    ('supplier_purchase_requests'),
    ('cheques'),
    ('quotes'),
    ('establishment_whatsapp_config'),
    ('cheque_messages'),
    ('cheque_notifications'),
    ('plan_features'),
    ('permissions'),
    ('subscriptions'),
    ('audit_log')
  ) as t(nom)
 order by t.nom;

\echo '=== 2. Tables du chatbot (état actuel : doivent être absentes avant migration) ==='
select t.nom,
       to_regclass('public.' || t.nom) is not null as existe_deja
  from (values
    ('chatbot_ai_config'),
    ('chatbot_conversations'),
    ('chatbot_messages'),
    ('chatbot_events'),
    ('chatbot_transfers')
  ) as t(nom)
 order by t.nom;

\echo '=== 3. Colonnes de establishment_whatsapp_config (colonnes chatbot à ajouter) ==='
select column_name, data_type, is_nullable, column_default
  from information_schema.columns
 where table_schema = 'public'
   and table_name = 'establishment_whatsapp_config'
 order by ordinal_position;

\echo '=== 4. Fonctions socle existantes ==='
select f.nom,
       exists (
         select 1 from pg_proc p
           join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'public' and p.proname = f.nom
       ) as presente
  from (values
    ('current_establishment_id'),
    ('is_saas_admin'),
    ('has_feature'),
    ('get_my_profile'),
    ('cheques_echeances_proches'),
    ('generate_cheque_reminders'),
    ('my_features'),
    ('my_permissions')
  ) as f(nom)
 order by f.nom;

\echo '=== 5. RLS et politiques de establishment_whatsapp_config ==='
select c.relname, c.relrowsecurity as rls_active,
       (select count(*) from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname) as politiques
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relname = 'establishment_whatsapp_config';

\echo '=== 6. Volumétrie actuelle (aucune donnée inventée) ==='
select 'establishments' as objet, count(*) as lignes from public.establishments
union all select 'cheques', count(*) from public.cheques
union all select 'cheque_messages', count(*) from public.cheque_messages
union all select 'cheque_notifications', count(*) from public.cheque_notifications
union all select 'plan_features (whatsapp)', count(*) from public.plan_features where feature_key = 'whatsapp'
union all select 'plan_features (ai)', count(*) from public.plan_features where feature_key = 'ai'
order by 1;

do $$
declare
  v_n bigint;
begin
  if to_regclass('public.establishment_whatsapp_config') is null then
    raise notice 'establishment_whatsapp_config : table absente (migration 20261222130000 non appliquée ; la migration 20261223120000 crée le socle si absent)';
  else
    execute 'select count(*) from public.establishment_whatsapp_config' into v_n;
    raise notice 'establishment_whatsapp_config : % ligne(s)', v_n;
  end if;
end $$;

\echo '=== 7. Migrations chèques/WhatsApp antérieures (si suivi Supabase présent) ==='
do $$
declare
  v_row record;
  v_trouve boolean := false;
begin
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise notice 'Suivi supabase_migrations.schema_migrations absent sur cette base : vérification par catalogue uniquement.';
    return;
  end if;
  for v_row in execute $q$
    select version from supabase_migrations.schema_migrations
     where version in ('20261222120000', '20261222130000', '20261223120000')
     order by version
  $q$
  loop
    v_trouve := true;
    raise notice 'migration enregistrée : %', v_row.version;
  end loop;
  if not v_trouve then
    raise notice 'Aucune des migrations 20261222120000 / 20261222130000 / 20261223120000 n''est enregistrée dans schema_migrations.';
  end if;
end $$;

\echo '=== 8. Recherche de secrets déjà stockés dans des tables chatbot (doit être vide) ==='
select table_name, column_name
  from information_schema.columns
 where table_schema = 'public'
   and table_name in ('chatbot_ai_config', 'chatbot_conversations', 'chatbot_messages', 'chatbot_events', 'chatbot_transfers')
   and column_name ~* '(^|_)(token|secret|password|api_key|apikey|service_role)($|_)';

\echo '=== 9. Doublons entrants existants sur (establishment_id, provider_message_id) ==='
do $$
declare
  v_doublons bigint := 0;
begin
  if to_regclass('public.chatbot_messages') is null then
    raise notice 'chatbot_messages absente : aucun doublon à vérifier avant création.';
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
    raise exception 'PRECHECK : % groupe(s) de doublons entrants (establishment_id, provider_message_id) — aucun message ne sera supprimé automatiquement ; corriger manuellement avant migration.', v_doublons;
  end if;
  raise notice 'Aucun doublon entrant sur (establishment_id, provider_message_id).';
end $$;

\echo '=== PRECHECK TERMINÉ (lecture seule) ==='
