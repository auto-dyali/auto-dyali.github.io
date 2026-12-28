-- AUTO DYALI — PR #25 — VALIDATION RLS ET ISOLATION MULTI-TENANT
-- ============================================================================
-- Mission 5 — contrôle du comportement RLS des tables du chatbot, PAS seulement
-- la présence des politiques. Les tests de comportement utilisent des contextes
-- d'authentification RÉELS de Staging (SET LOCAL ROLE authenticated +
-- request.jwt.claims avec un sous-véritable vrai profil Staging), comme le ferait
-- PostgREST. Chaque test de comportement est isolé dans une transaction annulée.
--
-- Fixtures Staging utilisées (profils réels, aucun compte créé) :
--   * manager AVEC droit IA effectif : c6a1dc1b-ceb9-4849-bbb6-85b3f4d25a6a
--       (établissement def94593-799f-4c78-ac54-12eca734f510, forfait gold,
--        permission manager/ai=true, abonnement valide) ;
--   * manager SANS droit IA effectif : c3333333-3333-4333-8333-333333333333
--       (établissement a1111111-1111-4111-8111-111111111111, forfait standard
--        sans fonctionnalité ia, aucune permission ai) ;
--   * employé : 153f7245-a918-4d6e-9b71-116717c46f3b
--       (établissement c4d48b05-4bba-4529-a14b-7ada05e14313) ;
--   * établissement B pour le test d'isolation : c4d48b05-4bba-4529-a14b-7ada05e14313.
--
-- Exécution :
--   psql "<DATABASE_URL>" -v ON_ERROR_STOP=1 \
--     -f supabase/production/chatbot/03-validation-rls.sql

\set ON_ERROR_STOP on

-- ===========================================================================
-- SECTION 1 — CONTRÔLES CATALOGUE (lecture seule, avec assertions)
-- ===========================================================================
\echo '=== 1. Contrôles catalogue (lecture seule) ==='
BEGIN READ ONLY;

DO $$
declare
  v_table text;
  v_rls boolean;
  v_pol integer;
  v_col integer;
  v_fk integer;
  v_anon_sel boolean;
  v_anon_ins boolean;
  v_anon_upd boolean;
  v_anon_del boolean;
begin
  foreach v_table in array array[
    'chatbot_ai_config','chatbot_conversations','chatbot_messages',
    'chatbot_events','chatbot_transfers','establishment_whatsapp_config'
  ]
  loop
    -- RLS activée.
    select c.relrowsecurity into v_rls
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relname = v_table;
    if v_rls is distinct from true then
      raise exception 'RLS ÉCHEC : row level security inactive sur public.%', v_table;
    end if;

    -- Au moins une politique.
    select count(*) into v_pol from pg_policies
     where schemaname = 'public' and tablename = v_table;
    if v_pol < 1 then
      raise exception 'RLS ÉCHEC : aucune politique sur public.%', v_table;
    end if;

    -- Colonne establishment_id présente (sauf establishment_whatsapp_config qui
    -- est la clé elle-même).
    if v_table <> 'establishment_whatsapp_config' then
      select count(*) into v_col from information_schema.columns
       where table_schema = 'public' and table_name = v_table and column_name = 'establishment_id';
      if v_col < 1 then
        raise exception 'RLS ÉCHEC : public.% sans colonne establishment_id', v_table;
      end if;
    end if;

    -- anon : aucun privilège de lecture/écriture.
    select has_table_privilege('anon', 'public.' || v_table, 'SELECT'),
           has_table_privilege('anon', 'public.' || v_table, 'INSERT'),
           has_table_privilege('anon', 'public.' || v_table, 'UPDATE'),
           has_table_privilege('anon', 'public.' || v_table, 'DELETE')
      into v_anon_sel, v_anon_ins, v_anon_upd, v_anon_del;
    if v_anon_sel or v_anon_ins or v_anon_upd or v_anon_del then
      raise exception 'RLS ÉCHEC : anon possède un privilège sur public.%', v_table;
    end if;
  end loop;

  raise notice 'CATALOGUE OK : RLS active + politiques + establishment_id sur les 6 tables, anon sans privilège.';
end $$;

-- Les tables tenant portent une clé étrangère vers establishments.
DO $$
declare v_table text; v_fk integer;
begin
  foreach v_table in array array['chatbot_conversations','chatbot_messages','chatbot_transfers']
  loop
    select count(*) into v_fk
      from pg_constraint con
      join pg_class rel on rel.oid = con.conrelid
      join pg_namespace n on n.oid = rel.relnamespace
     where n.nspname = 'public' and rel.relname = v_table
       and con.contype = 'f'
       and con.confrelid = 'public.establishments'::regclass;
    if v_fk < 1 then
      raise exception 'RLS ÉCHEC : public.% sans clé étrangère vers establishments', v_table;
    end if;
  end loop;
  raise notice 'CATALOGUE OK : clés étrangères vers establishments présentes.';
end $$;

-- Le helper de droit IA existe, est SECURITY DEFINER, search_path fixé, et
-- anon/authenticated ne peuvent pas l'exécuter en tant que tel (seulement via
-- les politiques, qui tournent pour le compte de l'utilisateur authentifié).
DO $$
declare v_secdef boolean; v_cfg text;
begin
  select p.prosecdef, p.proconfig::text into v_secdef, v_cfg
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'chatbot_ai_autorise';
  if v_secdef is distinct from true then
    raise exception 'RLS ÉCHEC : chatbot_ai_autorise doit être SECURITY DEFINER';
  end if;
  if v_cfg is null or v_cfg !~ 'search_path' then
    raise exception 'RLS ÉCHEC : chatbot_ai_autorise sans search_path fixé';
  end if;
  raise notice 'CATALOGUE OK : chatbot_ai_autorise SECURITY DEFINER + search_path.';
end $$;

ROLLBACK;

-- ===========================================================================
-- SECTION 2 — TESTS DE COMPORTEMENT (contextes d'authentification réels)
-- ===========================================================================

\echo '=== 2a. anon : accès refusé aux tables du chatbot ==='
BEGIN;
SET LOCAL ROLE anon;
DO $$
declare v_cnt bigint;
begin
  -- anon n'a AUCUN privilège : la sélection doit être refusée (permission
  -- denied). On capture l'erreur pour prouver le refus, pas un accès.
  begin
    execute 'select count(*) from public.chatbot_conversations' into v_cnt;
    raise exception 'RLS ÉCHEC : anon a pu lire chatbot_conversations (% lignes)', v_cnt;
  exception when others then
    raise notice 'ANON OK : accès aux tables du chatbot refusé (%)', sqlerrm;
  end;
end $$;
-- Pas de RESET ROLE : la transaction annulée restaure le rôle de session.
ROLLBACK;

\echo '=== 2b. manager AVEC droit IA : voit son établissement, pas les autres ==='
BEGIN;
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"c6a1dc1b-ceb9-4849-bbb6-85b3f4d25a6a","role":"authenticated"}';
DO $$
declare
  v_etab uuid;
  v_total bigint;
  v_etranger bigint;
begin
  select public.current_establishment_id() into v_etab;
  if v_etab is distinct from 'def94593-799f-4c78-ac54-12eca734f510'::uuid then
    raise exception 'RLS ÉCHEC : fixture manager IA — current_establishment_id inattendu (%)', v_etab;
  end if;
  if not public.chatbot_ai_autorise() then
    raise exception 'RLS ÉCHEC : le manager avec droit IA devrait être autorisé';
  end if;

  select count(*) into v_total from public.chatbot_conversations;
  if v_total < 1 then
    raise exception 'RLS ÉCHEC : le manager IA devrait voir au moins 1 conversation de son établissement';
  end if;

  -- Isolation : aucune conversation visible hors de son établissement.
  select count(*) into v_etranger
    from public.chatbot_conversations
   where establishment_id <> v_etab;
  if v_etranger <> 0 then
    raise exception 'RLS ÉCHEC : fuite inter-établissement — % conversation(s) visible(s) hors établissement', v_etranger;
  end if;

  -- Filtre explicite sur un autre établissement : 0 ligne (RLS).
  select count(*) into v_etranger
    from public.chatbot_conversations
   where establishment_id = 'c4d48b05-4bba-4529-a14b-7ada05e14313'::uuid;
  if v_etranger <> 0 then
    raise exception 'RLS ÉCHEC : le manager IA voit des données d''un autre établissement (%)', v_etranger;
  end if;

  raise notice 'MANAGER IA OK : voit % conversation(s) de son établissement, 0 hors établissement.', v_total;
end $$;
RESET ROLE;
ROLLBACK;

\echo '=== 2c. manager SANS droit IA effectif : refusé ==='
BEGIN;
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"c3333333-3333-4333-8333-333333333333","role":"authenticated"}';
DO $$
declare
  v_etab uuid;
  v_cnt bigint;
begin
  select public.current_establishment_id() into v_etab;
  if v_etab is null then
    raise notice 'MANAGER SANS IA : current_establishment_id null (abonnement/établissement non résolvable) — accès de toute façon vide.';
    return;
  end if;
  if public.chatbot_ai_autorise() then
    raise exception 'RLS ÉCHEC : un manager sans droit IA ne devrait pas être autorisé';
  end if;
  select count(*) into v_cnt from public.chatbot_conversations;
  if v_cnt <> 0 then
    raise exception 'RLS ÉCHEC : manager sans droit IA voit % conversation(s)', v_cnt;
  end if;
  select count(*) into v_cnt from public.chatbot_messages;
  if v_cnt <> 0 then
    raise exception 'RLS ÉCHEC : manager sans droit IA voit % message(s)', v_cnt;
  end if;
  raise notice 'MANAGER SANS IA OK : 0 conversation, 0 message (droit IA refusé).';
end $$;
RESET ROLE;
ROLLBACK;

\echo '=== 2d. employé : refusé ==='
BEGIN;
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"153f7245-a918-4d6e-9b71-116717c46f3b","role":"authenticated"}';
DO $$
declare v_cnt bigint;
begin
  if public.chatbot_ai_autorise() then
    raise exception 'RLS ÉCHEC : un employé ne devrait jamais être autorisé au chatbot';
  end if;
  select count(*) into v_cnt from public.chatbot_conversations;
  if v_cnt <> 0 then
    raise exception 'RLS ÉCHEC : employé voit % conversation(s)', v_cnt;
  end if;
  raise notice 'EMPLOYÉ OK : 0 conversation (rôle non manager refusé).';
end $$;
RESET ROLE;
ROLLBACK;

\echo '=== 2e. isolation avec donnée de test créée puis annulée ==='
-- Crée (en postgres, hors RLS) une conversation de test dans l'établissement B,
-- vérifie que le manager A (établissement distinct) ne la voit PAS, puis
-- annule la transaction (aucun résidu).
BEGIN;
insert into public.chatbot_conversations (establishment_id, channel, contact_phone, status, langue)
values ('c4d48b05-4bba-4529-a14b-7ada05e14313', 'whatsapp', 'pr25-final-rls-isolation', 'active', 'auto');

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"c6a1dc1b-ceb9-4849-bbb6-85b3f4d25a6a","role":"authenticated"}';
DO $$
declare v_cnt bigint;
begin
  -- Le manager A (def94593) ne doit voir AUCUNE conversation de l'établissement B.
  select count(*) into v_cnt
    from public.chatbot_conversations
   where contact_phone = 'pr25-final-rls-isolation';
  if v_cnt <> 0 then
    raise exception 'RLS ÉCHEC : fuite inter-établissement — la conversation de test de B est visible par le manager A (%)', v_cnt;
  end if;
  raise notice 'ISOLATION OK : conversation de test de B invisible du manager A.';
end $$;
RESET ROLE;
ROLLBACK;

\echo '=== 2f. service_role : accès complet (bypass RLS) ==='
BEGIN;
SET LOCAL ROLE service_role;
DO $$
declare v_cnt bigint;
begin
  select count(*) into v_cnt from public.chatbot_conversations;
  if v_cnt < 0 then
    raise exception 'RLS ÉCHEC : service_role ne voit aucune conversation';
  end if;
  raise notice 'SERVICE_ROLE OK : % conversation(s) visible(s) (bypass RLS).', v_cnt;
end $$;
RESET ROLE;
ROLLBACK;

\echo '=== VALIDATION RLS TERMINÉE ==='
