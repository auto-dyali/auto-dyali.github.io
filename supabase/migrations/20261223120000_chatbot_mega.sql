-- AUTO DYALI — MÉGA CHATBOT IA + WHATSAPP (Super Admin & AUTO DYALI PRO)
-- ============================================================================
-- Socle de données du chatbot PARTAGÉ (même moteur pour l'application et
-- WhatsApp), réutilisant les tables existantes quand elles conviennent :
--   * `establishment_whatsapp_config` (20261222130000) est créée si absente
--     (socle identique, prérequis pour une base où 20261222130000 n'a pas
--     encore été appliquée) puis ÉTENDUE (aucune suppression, aucune donnée
--     existante modifiée) pour le chatbot ;
--   * `cheque_messages` / `cheque_notifications` restent la référence pour
--     les rappels de chèques (non dupliqués ici).
--
-- Tables créées :
--   1. chatbot_ai_config        : configuration IA PAR ÉTABLISSEMENT (fournisseur,
--                                 modèle, limites, état de connexion — AUCUN secret).
--   2. chatbot_conversations    : conversations (app / whatsapp), statut,
--                                 transfert humain, langue, page.
--   3. chatbot_messages         : messages entrants/sortants (RLS stricte).
--   4. chatbot_events           : historique d'événements/erreurs SANITISÉ
--                                 (métadonnées uniquement, jamais de contenu privé).
--   5. chatbot_transfers        : transferts superviseur / demandes client.
--
-- SÉCURITÉ / MULTI-TENANT :
--   * RLS activée sur TOUTES les tables ; politiques par établissement via
--     `current_establishment_id()`.
--   * AUCUNE politique ne donne au Super Admin accès direct au contenu des
--     conversations/messages : uniquement des RPC agrégées `security definer`
--     contrôlées par `is_saas_admin()` (statistiques, métadonnées d'événements
--     et de transferts).
--   * AUCUN secret en base : jetons Meta, clés Mistral, URL Ollama restent
--     exclusivement dans les secrets des Edge Functions.
--   * `anon` n'a AUCUN droit sur ces tables/fonctions.
--   * Migration idempotente, NON DESTRUCTIVE et AUTONOME : elle crée le socle
--     `establishment_whatsapp_config` s'il est absent, puis l'étend. Elle peut
--     donc être appliquée après 20261222130000 comme seule sur une base où
--     cette dernière n'a pas encore été jouée.

begin;

-- ---------------------------------------------------------------------------
-- 0. Helper de rôle : manager de l'établissement courant (pour les politiques)
-- ---------------------------------------------------------------------------
create or replace function public.chatbot_est_manager_courant()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
      from public.profiles p
     where p.id = auth.uid()
       and p.role = 'manager'
       and coalesce(p.is_active, true)
       and p.establishment_id = public.current_establishment_id()
  );
$$;

comment on function public.chatbot_est_manager_courant() is
  'Vrai si l''utilisateur courant est manager actif de l''établissement courant (utilisé par les politiques RLS du chatbot).';

revoke all on function public.chatbot_est_manager_courant() from public, anon;
grant execute on function public.chatbot_est_manager_courant() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 0ter. Helper : droit IA du manager courant (pour les politiques RLS).
--       Réutilise EXACTEMENT le gating applicatif : manager actif de
--       l'établissement courant (chatbot_est_manager_courant) ET fonctionnalité
--       « ai » du forfait intersectée avec les permissions (has_feature('ai'),
--       même fonction que my_features() utilisée par l'interface). Un manager
--       SANS droit IA est donc refusé par les politiques du chatbot.
-- ---------------------------------------------------------------------------
create or replace function public.chatbot_ai_autorise()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select public.chatbot_est_manager_courant() and public.has_feature('ai');
$$;

comment on function public.chatbot_ai_autorise() is
  'Vrai si l''utilisateur courant est manager actif de l''établissement courant ET que la fonctionnalité ia est active pour ce etablissement (has_feature ai = forfait ∩ permissions). Utilisé par les politiques RLS du chatbot pour refuser tout utilisateur sans droit IA.';

revoke all on function public.chatbot_ai_autorise() from public, anon;
grant execute on function public.chatbot_ai_autorise() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 0bis. Socle de configuration WhatsApp par établissement (idempotent,
--       identique à 20261222130000 — prérequis si elle n'est pas appliquée)
-- ---------------------------------------------------------------------------
create table if not exists public.establishment_whatsapp_config (
  establishment_id        uuid primary key references public.establishments(id) on delete cascade,
  enabled                 boolean not null default false,
  phone_number_id         text,
  template_name           text,
  template_name_ar        text,
  notify_manager          boolean not null default true,
  notify_client           boolean not null default true,
  client_consent_required boolean not null default true,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);

comment on table public.establishment_whatsapp_config is
  'Configuration WhatsApp Business par établissement (rappels chèques + chatbot). AUCUN secret en base : le jeton vient des secrets Supabase. phone_number_id/template_name = identifiants non secrets.';

create index if not exists establishment_whatsapp_config_enabled_idx
  on public.establishment_whatsapp_config (enabled) where enabled = true;

alter table public.establishment_whatsapp_config enable row level security;

drop policy if exists tenant_isolation on public.establishment_whatsapp_config;
create policy tenant_isolation on public.establishment_whatsapp_config
  using (establishment_id = public.current_establishment_id())
  with check (establishment_id = public.current_establishment_id());

create or replace function public._establishment_whatsapp_config_touch()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end;
$$;

drop trigger if exists trg_establishment_whatsapp_config_updated on public.establishment_whatsapp_config;
create trigger trg_establishment_whatsapp_config_updated
  before update on public.establishment_whatsapp_config
  for each row execute function public._establishment_whatsapp_config_touch();

revoke all on public.establishment_whatsapp_config from public, anon;
grant select, insert, update on public.establishment_whatsapp_config to authenticated;
grant all on public.establishment_whatsapp_config to service_role;

-- ---------------------------------------------------------------------------
-- 1. Étendre la configuration WhatsApp par établissement (réutilisation)
-- ---------------------------------------------------------------------------
alter table public.establishment_whatsapp_config
  add column if not exists chatbot_enabled boolean not null default false,
  add column if not exists chatbot_language text not null default 'auto',
  add column if not exists chatbot_handoff_enabled boolean not null default true,
  add column if not exists chatbot_greeting_fr text,
  add column if not exists chatbot_greeting_ar text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'establishment_whatsapp_config_chatbot_language_chk'
       and conrelid = 'public.establishment_whatsapp_config'::regclass
  ) then
    alter table public.establishment_whatsapp_config
      add constraint establishment_whatsapp_config_chatbot_language_chk
      check (chatbot_language in ('auto', 'fr', 'ar', 'darija'));
  end if;
end $$;

comment on column public.establishment_whatsapp_config.chatbot_enabled is
  'Chatbot WhatsApp client activé pour cet établissement (les envois réels restent soumis aux secrets serveur Meta).';
comment on column public.establishment_whatsapp_config.chatbot_language is
  'Langue de réponse du chatbot : auto (détection FR/AR/Darija), fr, ar ou darija.';
comment on column public.establishment_whatsapp_config.chatbot_handoff_enabled is
  'Autorise le transfert vers un responsable humain.';

-- ---------------------------------------------------------------------------
-- 2. Configuration IA par établissement (aucun secret)
-- ---------------------------------------------------------------------------
create table if not exists public.chatbot_ai_config (
  establishment_id    uuid primary key references public.establishments(id) on delete cascade,
  enabled             boolean not null default true,
  provider            text not null default 'local'
                      constraint chatbot_ai_config_provider_chk check (provider in ('local', 'ollama', 'mistral')),
  model               text not null default 'auto-dyali-regles-v1'
                      constraint chatbot_ai_config_model_len_chk check (char_length(model) between 1 and 100),
  daily_limit         integer not null default 200
                      constraint chatbot_ai_config_daily_limit_chk check (daily_limit between 0 and 100000),
  max_tokens          integer not null default 600
                      constraint chatbot_ai_config_max_tokens_chk check (max_tokens between 64 and 4000),
  temperature         numeric(3,2) not null default 0.20
                      constraint chatbot_ai_config_temperature_chk check (temperature between 0 and 1),
  fallback_mode       text not null default 'local'
                      constraint chatbot_ai_config_fallback_chk check (fallback_mode in ('local', 'message')),
  last_check_at       timestamptz,
  last_status         text not null default 'unknown'
                      constraint chatbot_ai_config_last_status_chk check (last_status in ('unknown', 'ok', 'unavailable')),
  last_error          text,
  system_prompt_extra text,
  updated_by          uuid references public.profiles(id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

comment on table public.chatbot_ai_config is
  'Configuration du moteur IA PAR ÉTABLISSEMENT (local / Ollama / Mistral). AUCUN secret : les clés et URL serveur restent dans les secrets Supabase des Edge Functions.';
comment on column public.chatbot_ai_config.last_status is
  'Dernier état de connexion constaté côté serveur (ok / unavailable / unknown) — jamais un secret.';

alter table public.chatbot_ai_config enable row level security;

drop policy if exists chatbot_ai_config_tenant_select on public.chatbot_ai_config;
create policy chatbot_ai_config_tenant_select on public.chatbot_ai_config
  for select to authenticated
  using (establishment_id = public.current_establishment_id() and public.chatbot_ai_autorise());

drop policy if exists chatbot_ai_config_saas_all on public.chatbot_ai_config;
create policy chatbot_ai_config_saas_all on public.chatbot_ai_config
  for all to authenticated
  using (public.is_saas_admin())
  with check (public.is_saas_admin());

revoke all on public.chatbot_ai_config from public, anon;
grant select on public.chatbot_ai_config to authenticated;
grant all on public.chatbot_ai_config to service_role;

-- ---------------------------------------------------------------------------
-- 3. Conversations
-- ---------------------------------------------------------------------------
create table if not exists public.chatbot_conversations (
  id              uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id) on delete cascade,
  channel         text not null default 'app'
                  constraint chatbot_conversations_channel_chk check (channel in ('app', 'whatsapp')),
  user_id         uuid,
  client_id       uuid references public.clients(id) on delete set null,
  contact_phone   text,
  contact_name    text,
  status          text not null default 'active'
                  constraint chatbot_conversations_status_chk check (status in ('active', 'pending_human', 'transferred', 'closed')),
  langue          text not null default 'auto'
                  constraint chatbot_conversations_langue_chk check (langue in ('auto', 'fr', 'ar', 'darija')),
  page            text,
  assigned_to     uuid,
  last_message_at timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

comment on table public.chatbot_conversations is
  'Conversations du chatbot IA (application AUTO DYALI PRO et WhatsApp client). Isolation stricte par établissement (RLS) ; le Super Admin n''a aucun accès direct au contenu.';

create index if not exists chatbot_conversations_etab_updated_idx
  on public.chatbot_conversations (establishment_id, updated_at desc);
create index if not exists chatbot_conversations_etab_channel_status_idx
  on public.chatbot_conversations (establishment_id, channel, status);
create index if not exists chatbot_conversations_whatsapp_phone_idx
  on public.chatbot_conversations (establishment_id, contact_phone) where channel = 'whatsapp';

alter table public.chatbot_conversations enable row level security;

drop policy if exists chatbot_conversations_select on public.chatbot_conversations;
create policy chatbot_conversations_select on public.chatbot_conversations
  for select to authenticated
  using (
    establishment_id = public.current_establishment_id()
    and public.chatbot_ai_autorise()
    and (
      public.chatbot_est_manager_courant()
      or (channel = 'app' and user_id = auth.uid())
    )
  );

drop policy if exists chatbot_conversations_insert on public.chatbot_conversations;
create policy chatbot_conversations_insert on public.chatbot_conversations
  for insert to authenticated
  with check (
    establishment_id = public.current_establishment_id()
    and public.chatbot_ai_autorise()
    and (user_id = auth.uid() or public.chatbot_est_manager_courant())
  );

drop policy if exists chatbot_conversations_update on public.chatbot_conversations;
create policy chatbot_conversations_update on public.chatbot_conversations
  for update to authenticated
  using (
    establishment_id = public.current_establishment_id()
    and public.chatbot_ai_autorise()
    and (
      public.chatbot_est_manager_courant()
      or (channel = 'app' and user_id = auth.uid())
    )
  )
  with check (
    establishment_id = public.current_establishment_id()
    and public.chatbot_ai_autorise()
    and (
      public.chatbot_est_manager_courant()
      or (channel = 'app' and user_id = auth.uid())
    )
  );

revoke all on public.chatbot_conversations from public, anon;
grant select, insert, update on public.chatbot_conversations to authenticated;
grant all on public.chatbot_conversations to service_role;

-- ---------------------------------------------------------------------------
-- 4. Messages
-- ---------------------------------------------------------------------------
create table if not exists public.chatbot_messages (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.chatbot_conversations(id) on delete cascade,
  establishment_id uuid not null references public.establishments(id) on delete cascade,
  direction       text not null
                  constraint chatbot_messages_direction_chk check (direction in ('in', 'out')),
  sender          text not null
                  constraint chatbot_messages_sender_chk check (sender in ('user', 'assistant', 'system', 'manager', 'client')),
  content         text not null constraint chatbot_messages_content_len_chk check (char_length(content) between 1 and 8000),
  meta            jsonb not null default '{}'::jsonb,
  created_at      timestamptz not null default now()
);

comment on table public.chatbot_messages is
  'Messages des conversations chatbot (contenu privé). RLS par établissement ET par conversation visible ; jamais accessible directement au Super Admin.';

create index if not exists chatbot_messages_conversation_idx
  on public.chatbot_messages (conversation_id, created_at asc);
create index if not exists chatbot_messages_etab_created_idx
  on public.chatbot_messages (establishment_id, created_at desc);

-- Anti-rejeu atomique des messages entrants WhatsApp : un seul message par
-- (établissement, provider_message_id) lorsque l'identifiant est présent et
-- non vide. L'index unique partiel ne contraint QUE les lignes à identifiant
-- valide ; les lignes sans identifiant (NULL, absent ou vide — par exemple les
-- messages de canal application insérés directement) ne sont jamais contraintes
-- et peuvent rester multiples. La RPC d'insertion des messages entrants WhatsApp
-- (chatbot_inserer_message_entrant_idempotent), réservée à service_role, REJETTE
-- en revanche tout identifiant fournisseur absent ou invalide.
-- Vérification préalable non destructive : si des doublons existent déjà, la
-- migration s'arrête (transaction annulée) ; aucun message n'est supprimé.
do $$
declare
  v_doublons bigint;
begin
  select count(*) into v_doublons
    from (
      select establishment_id, meta->>'provider_message_id'
        from public.chatbot_messages
       where direction = 'in'
         and nullif(btrim(meta->>'provider_message_id'), '') is not null
       group by establishment_id, meta->>'provider_message_id'
      having count(*) > 1
    ) d;
  if v_doublons > 0 then
    raise exception 'Migration interrompue : % groupe(s) de messages entrants en doublon sur (establishment_id, provider_message_id). Aucun message supprimé automatiquement ; corriger manuellement après décision explicite avant de relancer.', v_doublons;
  end if;
end $$;

create unique index if not exists chatbot_messages_provider_message_id_uidx
  on public.chatbot_messages (establishment_id, (meta->>'provider_message_id'))
  where direction = 'in'
    and nullif(btrim(meta->>'provider_message_id'), '') is not null;

alter table public.chatbot_messages enable row level security;

drop policy if exists chatbot_messages_select on public.chatbot_messages;
create policy chatbot_messages_select on public.chatbot_messages
  for select to authenticated
  using (
    establishment_id = public.current_establishment_id()
    and public.chatbot_ai_autorise()
    and exists (
      select 1 from public.chatbot_conversations c where c.id = chatbot_messages.conversation_id
    )
  );

drop policy if exists chatbot_messages_insert on public.chatbot_messages;
create policy chatbot_messages_insert on public.chatbot_messages
  for insert to authenticated
  with check (
    establishment_id = public.current_establishment_id()
    and public.chatbot_ai_autorise()
    and exists (
      select 1 from public.chatbot_conversations c where c.id = chatbot_messages.conversation_id
    )
  );

revoke all on public.chatbot_messages from public, anon;
grant select, insert on public.chatbot_messages to authenticated;
grant all on public.chatbot_messages to service_role;

-- Insertion atomique idempotente d'un message entrant WhatsApp (réservée à
-- service_role). Contrat TypeScript : retourne true si le message a été inséré,
-- false si un doublon a été absorbé par la contrainte unique (ON CONFLICT).
--
-- SÉCURITÉ / ATOMICITÉ (mission PR #25) :
--   * validation explicite des paramètres (établissement, conversation,
--     contenu, métadonnées) ;
--   * REJET des identifiants fournisseur invalides : provider_message_id doit
--     être présent et non vide après suppression des espaces — même prédicat que
--     l'index unique partiel. Aucun message entrant WhatsApp sans identifiant
--     exploitable n'est accepté par cette RPC ;
--   * insertion ATOMIQUE par INSERT ... SELECT ... JOIN : la conversation doit
--     appartenir à l'établissement (jointure) et la contrainte unique
--     (establishment_id, provider_message_id) départage les appels concurrents
--     via ON CONFLICT DO NOTHING. Aucun mécanisme « SELECT puis INSERT »
--     non atomique : la décision d'insertion/doublon est portée par la
--     contrainte unique, pas par une vérification préalable ;
--   * la classification « doublon » vs « conversation/établissement invalide »
--     est faite APRÈS l'insertion atomique (jamais avant), uniquement pour le
--     message d'erreur.
create or replace function public.chatbot_inserer_message_entrant_idempotent(
  p_conversation_id uuid,
  p_establishment_id uuid,
  p_content text,
  p_meta jsonb
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_id uuid;
  v_provider_id text;
begin
  -- 1. Validation des paramètres obligatoires.
  if p_conversation_id is null or p_establishment_id is null then
    raise exception 'Paramètres invalides : conversation et établissement obligatoires.';
  end if;

  -- 2. Validation du contenu : non vide après trim et borné comme la contrainte
  --    de table (char_length entre 1 et 8000).
  if p_content is null or char_length(btrim(p_content)) = 0 or char_length(p_content) > 8000 then
    raise exception 'Contenu du message invalide.';
  end if;

  -- 3. Les métadonnées doivent être un objet JSON.
  if p_meta is null or jsonb_typeof(p_meta) <> 'object' then
    raise exception 'Métadonnées invalides : un objet JSON est attendu.';
  end if;

  -- 4. Rejet des identifiants fournisseur invalides : provider_message_id doit
  --    être présent et non vide après trim (prédicat identique à l'index unique).
  v_provider_id := btrim(coalesce(p_meta->>'provider_message_id', ''));
  if v_provider_id = '' then
    raise exception 'Identifiant fournisseur (provider_message_id) absent ou invalide.';
  end if;

  -- 5. Insertion ATOMIQUE : le JOIN garantit que la conversation appartient à
  --    l'établissement ; ON CONFLICT DO NOTHING absorbe les doublons concurrents
  --    via la contrainte unique. Aucun SELECT préalable puis INSERT.
  insert into public.chatbot_messages (
    conversation_id, establishment_id, direction, sender, content, meta
  )
  select p_conversation_id, p_establishment_id, 'in', 'client', p_content, p_meta
    from public.chatbot_conversations c
   where c.id = p_conversation_id
     and c.establishment_id = p_establishment_id
  on conflict (establishment_id, (meta->>'provider_message_id'))
    where direction = 'in'
      and nullif(btrim(meta->>'provider_message_id'), '') is not null
  do nothing
  returning id into v_id;

  if v_id is not null then
    return true; -- message inséré
  end if;

  -- 6. Aucune ligne insérée : soit doublon (conversation valide), soit
  --    conversation/établissement invalide. Classification APRÈS l'insertion
  --    atomique — la décision d'insertion reste portée par la contrainte unique.
  if exists (
    select 1 from public.chatbot_conversations c
     where c.id = p_conversation_id
       and c.establishment_id = p_establishment_id
  ) then
    return false; -- doublon absorbé par ON CONFLICT
  end if;

  raise exception 'Conversation introuvable pour cet établissement.';
end;
$$;

comment on function public.chatbot_inserer_message_entrant_idempotent(uuid, uuid, text, jsonb) is
  'Insertion atomique idempotente d''un message entrant WhatsApp par (establishment_id, provider_message_id) ; true si inséré, false si doublon absorbé ; rejette tout identifiant fournisseur absent ou invalide.';

revoke all on function public.chatbot_inserer_message_entrant_idempotent(uuid, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.chatbot_inserer_message_entrant_idempotent(uuid, uuid, text, jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- 5. Événements / erreurs (métadonnées SANITISÉES uniquement)
-- ---------------------------------------------------------------------------
create table if not exists public.chatbot_events (
  id              uuid primary key default gen_random_uuid(),
  establishment_id uuid references public.establishments(id) on delete cascade,
  conversation_id uuid references public.chatbot_conversations(id) on delete set null,
  event_type      text not null
                  constraint chatbot_events_type_chk check (event_type in (
                    'error', 'ai_unavailable', 'fallback', 'transfer', 'send_failed',
                    'config_change', 'security_block', 'whatsapp_in', 'whatsapp_out', 'consent',
                    'ai_call'
                  )),
  severity        text not null default 'info'
                  constraint chatbot_events_severity_chk check (severity in ('info', 'warning', 'error')),
  provider        text,
  message         text not null constraint chatbot_events_message_len_chk check (char_length(message) between 1 and 500),
  details         jsonb not null default '{}'::jsonb,
  created_at      timestamptz not null default now()
);

comment on table public.chatbot_events is
  'Historique des événements/erreurs du chatbot : MÉTADONNÉES SANITISÉES uniquement (jamais de contenu de message ni de secret). Le Super Admin peut lire ces métadonnées via les RPC agrégées.';

create index if not exists chatbot_events_etab_created_idx
  on public.chatbot_events (establishment_id, created_at desc);
create index if not exists chatbot_events_type_created_idx
  on public.chatbot_events (event_type, created_at desc);

alter table public.chatbot_events enable row level security;

drop policy if exists chatbot_events_select on public.chatbot_events;
create policy chatbot_events_select on public.chatbot_events
  for select to authenticated
  using (
    public.is_saas_admin()
    or (establishment_id = public.current_establishment_id() and public.chatbot_ai_autorise())
  );

drop policy if exists chatbot_events_insert on public.chatbot_events;
create policy chatbot_events_insert on public.chatbot_events
  for insert to authenticated
  with check (establishment_id = public.current_establishment_id() and public.chatbot_ai_autorise());

revoke all on public.chatbot_events from public, anon;
grant select, insert on public.chatbot_events to authenticated;
grant all on public.chatbot_events to service_role;

-- ---------------------------------------------------------------------------
-- 6. Transferts superviseur / humain
-- ---------------------------------------------------------------------------
create table if not exists public.chatbot_transfers (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.chatbot_conversations(id) on delete cascade,
  establishment_id uuid not null references public.establishments(id) on delete cascade,
  requested_by    text not null default 'client'
                  constraint chatbot_transfers_requested_by_chk check (requested_by in ('client', 'utilisateur', 'ia', 'system')),
  reason          text,
  status          text not null default 'pending'
                  constraint chatbot_transfers_status_chk check (status in ('pending', 'acknowledged', 'resolved', 'cancelled')),
  assigned_to     uuid,
  resolved_at     timestamptz,
  notes           text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

comment on table public.chatbot_transfers is
  'Demandes de transfert vers un humain / superviseur. Le suivi Super Admin est métadonnée uniquement (motif, statut) sans contenu de conversation.';

create index if not exists chatbot_transfers_etab_status_idx
  on public.chatbot_transfers (establishment_id, status, created_at desc);
create index if not exists chatbot_transfers_conversation_idx
  on public.chatbot_transfers (conversation_id);

alter table public.chatbot_transfers enable row level security;

drop policy if exists chatbot_transfers_select on public.chatbot_transfers;
create policy chatbot_transfers_select on public.chatbot_transfers
  for select to authenticated
  using (
    establishment_id = public.current_establishment_id()
    and public.chatbot_ai_autorise()
    and public.chatbot_est_manager_courant()
  );

drop policy if exists chatbot_transfers_insert on public.chatbot_transfers;
create policy chatbot_transfers_insert on public.chatbot_transfers
  for insert to authenticated
  with check (establishment_id = public.current_establishment_id() and public.chatbot_ai_autorise());

drop policy if exists chatbot_transfers_update on public.chatbot_transfers;
create policy chatbot_transfers_update on public.chatbot_transfers
  for update to authenticated
  using (
    establishment_id = public.current_establishment_id()
    and public.chatbot_ai_autorise()
    and public.chatbot_est_manager_courant()
  )
  with check (
    establishment_id = public.current_establishment_id()
    and public.chatbot_ai_autorise()
    and public.chatbot_est_manager_courant()
  );

revoke all on public.chatbot_transfers from public, anon;
grant select, insert, update on public.chatbot_transfers to authenticated;
grant all on public.chatbot_transfers to service_role;

-- ---------------------------------------------------------------------------
-- 7. Trigger updated_at partagé
-- ---------------------------------------------------------------------------
create or replace function public._chatbot_touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_chatbot_ai_config_updated on public.chatbot_ai_config;
create trigger trg_chatbot_ai_config_updated
  before update on public.chatbot_ai_config
  for each row execute function public._chatbot_touch_updated_at();

drop trigger if exists trg_chatbot_conversations_updated on public.chatbot_conversations;
create trigger trg_chatbot_conversations_updated
  before update on public.chatbot_conversations
  for each row execute function public._chatbot_touch_updated_at();

drop trigger if exists trg_chatbot_transfers_updated on public.chatbot_transfers;
create trigger trg_chatbot_transfers_updated
  before update on public.chatbot_transfers
  for each row execute function public._chatbot_touch_updated_at();

-- ---------------------------------------------------------------------------
-- 8. RPC Super Admin — statistiques AGRÉGÉES (aucun contenu privé)
-- ---------------------------------------------------------------------------
create or replace function public.admin_chatbot_stats()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  result jsonb;
begin
  if not public.is_saas_admin() then
    raise exception 'Accès refusé : réservé au Super Admin.';
  end if;

  select jsonb_build_object(
    'etablissements_total', (select count(*) from public.establishments),
    'etablissements_whatsapp_actifs', (select count(*) from public.establishment_whatsapp_config where enabled),
    'etablissements_chatbot_actifs', (select count(*) from public.establishment_whatsapp_config where chatbot_enabled),
    'whatsapp_actifs', (select count(*) from public.establishment_whatsapp_config where enabled),
    'chatbot_actifs', (select count(*) from public.establishment_whatsapp_config where chatbot_enabled),
    'ia_actifs', (select count(*) from public.chatbot_ai_config where enabled and provider <> 'local'),
    'meta_phone_ids_configures', (
      select count(*) from public.establishment_whatsapp_config
       where enabled and phone_number_id is not null and length(trim(phone_number_id)) > 0
    ),
    'conversations_total', (select count(*) from public.chatbot_conversations),
    'conversations_actives', (select count(*) from public.chatbot_conversations where status = 'active'),
    'en_attente_humain', (
      select count(*) from public.chatbot_conversations c
       where c.status in ('pending_human', 'transferred')
          or exists (
            select 1 from public.chatbot_transfers t
             where t.conversation_id = c.id and t.status = 'pending'
          )
    ),
    'messages_recus', (select count(*) from public.chatbot_messages where direction = 'in'),
    'messages_envoyes', (select count(*) from public.chatbot_messages where direction = 'out'),
    'messages_recus_30j', (
      select count(*) from public.chatbot_messages
       where direction = 'in' and created_at >= now() - interval '30 days'
    ),
    'messages_envoyes_30j', (
      select count(*) from public.chatbot_messages
       where direction = 'out' and created_at >= now() - interval '30 days'
    ),
    'erreurs_24h', (
      select count(*) from public.chatbot_events
       where severity = 'error' and created_at >= now() - interval '24 hours'
    ),
    'transferts_en_attente', (select count(*) from public.chatbot_transfers where status = 'pending'),
    'conversations_par_canal', coalesce((
      select jsonb_object_agg(x.channel, x.n)
        from (select channel, count(*) as n from public.chatbot_conversations group by channel) x
    ), '{}'::jsonb),
    'events_par_type', coalesce((
      select jsonb_object_agg(x.event_type, x.n)
        from (select event_type, count(*) as n from public.chatbot_events group by event_type) x
    ), '{}'::jsonb),
    'langues', coalesce((
      select jsonb_object_agg(x.langue, x.n)
        from (select langue, count(*) as n from public.chatbot_conversations group by langue) x
    ), '{}'::jsonb)
  ) into result;

  return result;
end;
$$;

comment on function public.admin_chatbot_stats() is
  'Statistiques agrégées du chatbot/WhatsApp pour le Super Admin. Aucun contenu privé, aucun secret.';

revoke all on function public.admin_chatbot_stats() from public, anon;
grant execute on function public.admin_chatbot_stats() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 9. RPC Super Admin — liste des établissements + configuration (métadonnées)
-- ---------------------------------------------------------------------------
create or replace function public.admin_list_chatbot_establishments()
returns table (
  establishment_id uuid,
  name text,
  city text,
  plan text,
  whatsapp_enabled boolean,
  chatbot_enabled boolean,
  chatbot_language text,
  phone_configured boolean,
  ai_enabled boolean,
  ai_provider text,
  ai_model text,
  ai_daily_limit integer,
  ai_last_status text,
  ai_last_error text,
  conversations_count bigint,
  messages_count bigint,
  pending_transfers bigint,
  last_event_at timestamptz,
  last_error text
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
begin
  if not public.is_saas_admin() then
    raise exception 'Accès refusé : réservé au Super Admin.';
  end if;

  return query
  select
    e.id,
    e.name::text,
    e.city::text,
    e.plan::text,
    coalesce(w.enabled, false),
    coalesce(w.chatbot_enabled, false),
    coalesce(w.chatbot_language, 'auto'),
    (coalesce(w.enabled, false) and coalesce(length(trim(w.phone_number_id)) > 0, false)),
    coalesce(a.enabled, true),
    coalesce(a.provider, 'local'),
    coalesce(a.model, 'auto-dyali-regles-v1'),
    coalesce(a.daily_limit, 200),
    coalesce(a.last_status, 'unknown'),
    a.last_error,
    (select count(*) from public.chatbot_conversations c where c.establishment_id = e.id),
    (select count(*) from public.chatbot_messages m where m.establishment_id = e.id),
    (select count(*) from public.chatbot_transfers t where t.establishment_id = e.id and t.status = 'pending'),
    (select max(ev.created_at) from public.chatbot_events ev where ev.establishment_id = e.id),
    (
      select ev.message from public.chatbot_events ev
       where ev.establishment_id = e.id and ev.severity = 'error'
       order by ev.created_at desc limit 1
    )
  from public.establishments e
  left join public.establishment_whatsapp_config w on w.establishment_id = e.id
  left join public.chatbot_ai_config a on a.establishment_id = e.id
  order by e.name asc;
end;
$$;

comment on function public.admin_list_chatbot_establishments() is
  'Liste des établissements avec configuration chatbot/WhatsApp/IA et compteurs agrégés. Aucun contenu de conversation.';

revoke all on function public.admin_list_chatbot_establishments() from public, anon;
grant execute on function public.admin_list_chatbot_establishments() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 10. RPC Super Admin — événements & transferts (métadonnées uniquement)
-- ---------------------------------------------------------------------------
create or replace function public.admin_list_chatbot_events(p_limit integer default 50)
returns table (
  id uuid,
  establishment_id uuid,
  establishment_name text,
  event_type text,
  severity text,
  provider text,
  message text,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200);
begin
  if not public.is_saas_admin() then
    raise exception 'Accès refusé : réservé au Super Admin.';
  end if;

  return query
  select ev.id, ev.establishment_id, e.name::text, ev.event_type, ev.severity, ev.provider, ev.message, ev.created_at
    from public.chatbot_events ev
    left join public.establishments e on e.id = ev.establishment_id
   order by ev.created_at desc
   limit v_limit;
end;
$$;

comment on function public.admin_list_chatbot_events(integer) is
  'Historique sanitisé des événements/erreurs chatbot pour le Super Admin (métadonnées uniquement, jamais de contenu de message).';

revoke all on function public.admin_list_chatbot_events(integer) from public, anon;
grant execute on function public.admin_list_chatbot_events(integer) to authenticated, service_role;

create or replace function public.admin_list_chatbot_transfers(p_limit integer default 50)
returns table (
  id uuid,
  establishment_id uuid,
  establishment_name text,
  created_at timestamptz,
  requested_by text,
  reason text,
  status text,
  assigned_to uuid,
  assigned_to_name text,
  resolved_at timestamptz
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200);
begin
  if not public.is_saas_admin() then
    raise exception 'Accès refusé : réservé au Super Admin.';
  end if;

  return query
  select t.id, t.establishment_id, e.name::text, t.created_at, t.requested_by, t.reason,
         t.status, t.assigned_to, p.full_name::text, t.resolved_at
    from public.chatbot_transfers t
    left join public.establishments e on e.id = t.establishment_id
    left join public.profiles p on p.id = t.assigned_to
   order by (t.status = 'pending') desc, t.created_at desc
   limit v_limit;
end;
$$;

comment on function public.admin_list_chatbot_transfers(integer) is
  'File des transferts superviseur (métadonnées : établissement, motif, statut, assigné) — sans contenu de conversation.';

revoke all on function public.admin_list_chatbot_transfers(integer) from public, anon;
grant execute on function public.admin_list_chatbot_transfers(integer) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 11. RPC Super Admin — mise à jour configuration (par établissement)
-- ---------------------------------------------------------------------------
create or replace function public.admin_update_chatbot_config(
  p_establishment_id uuid,
  p_whatsapp_enabled boolean,
  p_chatbot_enabled boolean,
  p_language text,
  p_ai_enabled boolean,
  p_ai_provider text,
  p_ai_model text,
  p_ai_daily_limit integer
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_langue text := lower(coalesce(nullif(trim(p_language), ''), 'auto'));
  v_provider text := lower(coalesce(nullif(trim(p_ai_provider), ''), 'local'));
  v_model text;
  v_limit integer := least(greatest(coalesce(p_ai_daily_limit, 200), 0), 100000);
  v_old_provider text;
begin
  if not public.is_saas_admin() then
    raise exception 'Accès refusé : réservé au Super Admin.';
  end if;

  if not exists (select 1 from public.establishments where id = p_establishment_id) then
    raise exception 'Établissement introuvable.';
  end if;

  if v_langue not in ('auto', 'fr', 'ar', 'darija') then
    raise exception 'Langue invalide (auto, fr, ar ou darija attendue).';
  end if;
  if v_provider not in ('local', 'ollama', 'mistral') then
    raise exception 'Fournisseur IA invalide (local, ollama ou mistral attendu).';
  end if;

  v_model := coalesce(nullif(trim(p_ai_model), ''), case when v_provider = 'local' then 'auto-dyali-regles-v1' else '' end);
  if char_length(v_model) > 100 or (v_provider <> 'local' and v_model = '') then
    raise exception 'Modèle IA invalide.';
  end if;

  insert into public.establishment_whatsapp_config as w (establishment_id, enabled, chatbot_enabled, chatbot_language)
  values (p_establishment_id, coalesce(p_whatsapp_enabled, false), coalesce(p_chatbot_enabled, false), v_langue)
  on conflict (establishment_id) do update
    set enabled = coalesce(p_whatsapp_enabled, w.enabled),
        chatbot_enabled = coalesce(p_chatbot_enabled, w.chatbot_enabled),
        chatbot_language = v_langue;

  select provider into v_old_provider from public.chatbot_ai_config where establishment_id = p_establishment_id;

  insert into public.chatbot_ai_config as a (establishment_id, enabled, provider, model, daily_limit, last_status, updated_by)
  values (
    p_establishment_id,
    coalesce(p_ai_enabled, true),
    v_provider,
    v_model,
    v_limit,
    case when v_provider = 'local' then 'ok' else 'unknown' end,
    auth.uid()
  )
  on conflict (establishment_id) do update
    set enabled = coalesce(p_ai_enabled, a.enabled),
        provider = v_provider,
        model = v_model,
        daily_limit = v_limit,
        last_status = case when v_provider = 'local' then 'ok'
                           when v_old_provider is distinct from v_provider then 'unknown'
                           else a.last_status end,
        updated_by = auth.uid();

  insert into public.chatbot_events (establishment_id, event_type, severity, provider, message, details)
  values (
    p_establishment_id,
    'config_change',
    'info',
    v_provider,
    'Configuration chatbot mise à jour par le Super Admin',
    jsonb_build_object(
      'whatsapp_enabled', coalesce(p_whatsapp_enabled, false),
      'chatbot_enabled', coalesce(p_chatbot_enabled, false),
      'language', v_langue,
      'ai_enabled', coalesce(p_ai_enabled, true),
      'ai_provider', v_provider,
      'ai_model', v_model,
      'ai_daily_limit', v_limit
    )
  );

  return jsonb_build_object('ok', true, 'establishment_id', p_establishment_id, 'provider', v_provider, 'model', v_model, 'language', v_langue);
end;
$$;

comment on function public.admin_update_chatbot_config(uuid, boolean, boolean, text, boolean, text, text, integer) is
  'Mise à jour Super Admin de la configuration chatbot/WhatsApp/IA d''un établissement (journalisée en métadonnées). Aucun secret manipulé ni stocké.';

revoke all on function public.admin_update_chatbot_config(uuid, boolean, boolean, text, boolean, text, text, integer) from public, anon;
grant execute on function public.admin_update_chatbot_config(uuid, boolean, boolean, text, boolean, text, text, integer) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 12. RPC Super Admin — suivi des transferts superviseur
-- ---------------------------------------------------------------------------
create or replace function public.admin_update_chatbot_transfer(p_transfer_id uuid, p_status text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_statut text := lower(coalesce(trim(p_status), ''));
  v_etab uuid;
begin
  if not public.is_saas_admin() then
    raise exception 'Accès refusé : réservé au Super Admin.';
  end if;
  if v_statut not in ('pending', 'acknowledged', 'resolved', 'cancelled') then
    raise exception 'Statut de transfert invalide.';
  end if;

  select establishment_id into v_etab from public.chatbot_transfers where id = p_transfer_id;
  if v_etab is null then
    raise exception 'Transfert introuvable.';
  end if;

  update public.chatbot_transfers
     set status = v_statut,
         assigned_to = case when v_statut in ('acknowledged', 'resolved') then auth.uid() else assigned_to end,
         resolved_at = case when v_statut in ('resolved', 'cancelled') then now() else null end,
         updated_at = now()
   where id = p_transfer_id;

  insert into public.chatbot_events (establishment_id, event_type, severity, message, details)
  values (
    v_etab, 'transfer', 'info',
    'Statut de transfert supervisé mis à jour',
    jsonb_build_object('transfer_id', p_transfer_id, 'status', v_statut)
  );

  return jsonb_build_object('ok', true, 'id', p_transfer_id, 'status', v_statut);
end;
$$;

comment on function public.admin_update_chatbot_transfer(uuid, text) is
  'Prise en charge / résolution d''un transfert superviseur (métadonnées uniquement, journalisée).';

revoke all on function public.admin_update_chatbot_transfer(uuid, text) from public, anon;
grant execute on function public.admin_update_chatbot_transfer(uuid, text) to authenticated, service_role;

commit;
