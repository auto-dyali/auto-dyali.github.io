-- AUTO DYALI — Chèques : configuration WhatsApp PAR ÉTABLISSEMENT (WhatsAuto).
--
-- Support de l'envoi réel des rappels WhatsApp d'échéance de dépôt chèques
-- (J-5 / J-1 / jour J) aux destinataires autorisés (manager + client).
--
-- SÉCURITÉ — AUCUN SECRET EN BASE :
--   * le jeton d'accès WhatsApp Business (WHATSAPP_ACCESS_TOKEN) N'EST PAS stocké
--     ici ; il provient exclusivement des secrets Supabase / variables d'environnement
--     de l'Edge Function (jamais versionné, jamais journalisé, jamais exposé).
--   * `phone_number_id` et `template_name` sont des IDENTIFIANTS (non secrets) :
--     ils permettent une configuration PAR ÉTABLISSEMENT (numéro WhatsApp Business
--     et modèle approuvé propres à chaque garage).
--
-- CONSENTEMENT : `notify_client` + `client_consent_required` gouvernent l'envoi au
-- client. Un client sans numéro WhatsApp valide, ou sans consentement (« service »),
-- n'est JAMAIS destinataire. Aucune donnée d'un établissement vers un autre.
--
-- Migration idempotente et non destructive. À exécuter APRÈS 20261222120000.

begin;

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
  'Configuration WhatsApp Business par établissement (rappels chèques). AUCUN secret en base : le jeton vient des secrets Supabase. phone_number_id/template_name = identifiants non secrets.';

create index if not exists establishment_whatsapp_config_enabled_idx
  on public.establishment_whatsapp_config (enabled) where enabled = true;

-- Isolation inter-établissements (RLS).
alter table public.establishment_whatsapp_config enable row level security;

drop policy if exists tenant_isolation on public.establishment_whatsapp_config;
create policy tenant_isolation on public.establishment_whatsapp_config
  using (establishment_id = public.current_establishment_id())
  with check (establishment_id = public.current_establishment_id());

-- Trigger updated_at.
create or replace function public._establishment_whatsapp_config_touch()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end;
$$;
drop trigger if exists trg_establishment_whatsapp_config_updated on public.establishment_whatsapp_config;
create trigger trg_establishment_whatsapp_config_updated
  before update on public.establishment_whatsapp_config
  for each row execute function public._establishment_whatsapp_config_touch();

-- Lecture/écriture réservées aux gestionnaires de l'établissement (RLS déjà isolante).
grant select, insert, update on public.establishment_whatsapp_config to authenticated;

commit;