-- =====================================================================
-- AUTO DYALI — MIGRATION 0056 : Thèmes de personnalisation
-- Fichier : supabase/migrations/0056_theme_settings_corrected.sql
--
-- Crée la table theme_settings pour stocker les configurations de
-- personnalisation visuelle de deux interfaces :
--   • super_admin : interface Super Admin
--   • auto_dyali_pro : interface AUTO DYALI PRO (Managers et Employés)
--
-- Chaque établissement peut avoir sa propre configuration de thème.
-- Les valeurs par défaut sont définies dans le code frontend.
--
-- ⚠ CE SCRIPT CONTIENT DES ÉCRITURES sur la base de données.
--   À appliquer sur Staging puis sur Production avec un GO explicite.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Table des paramètres de thème par établissement
-- ---------------------------------------------------------------------
create table if not exists public.theme_settings (
  id              uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id) on delete cascade,
  theme_type       text not null check (theme_type in ('super_admin', 'auto_dyali_pro')),
  theme_name       text not null default 'default',

  -- Arrière-plan général
  background_color   text default '#252d2d',
  background_image_url text default null,

  -- Menu latéral
  sidebar_bg_color     text default '#2c3735',
  sidebar_text_color   text default '#a7b7a8',
  sidebar_icon_color   text default '#8fb59b',
  sidebar_selected_color text default '#5d9e7f',

  -- Barre supérieure
  header_bg_color   text default '#1a211e',
  header_text_color text default '#e8ece8',

  -- Cartes et tableaux de bord
  card_bg_color     text default '#2c3735',
  card_border_color text default '#46524d',

  -- Boutons
  button_primary_color   text default '#49675b',
  button_secondary_color text default '#344440',

  -- Textes et titres
  text_color   text default '#e8ece8',
  title_color  text default '#d0c6ae',

  -- Bordures et séparateurs
  border_color    text default '#46524d',
  separator_color text default '#46524d',

  -- Ombres
  shadow_color text default 'rgba(0, 0, 0, 0.22)',

  -- Notifications et statuts
  notification_color text default '#5d9e7f',
  status_color   text default '#d6a34d',

  -- Couleur d'accentuation
  accent_color text default '#8fb59b',

  is_active   boolean default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),

  constraint unique_theme_per_establishment unique (establishment_id, theme_type)
);

-- ---------------------------------------------------------------------
-- 2. Index pour accélérer les lectures
-- ---------------------------------------------------------------------
create index if not exists idx_theme_settings_establishment_type
  on public.theme_settings(establishment_id, theme_type);

-- ---------------------------------------------------------------------
-- 3. RLS : seuls les propriétaires de l'établissement et le SAAS_ADMIN
--    peuvent gérer
-- ---------------------------------------------------------------------
alter table public.theme_settings enable row level security;

drop policy if exists theme_settings_owner on public.theme_settings;
create policy theme_settings_owner on public.theme_settings
  for all
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.establishment_id = theme_settings.establishment_id
        and p.is_active = true
    )
  );

drop policy if exists theme_settings_saas_admin on public.theme_settings;
create policy theme_settings_saas_admin on public.theme_settings
  for all
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.role = 'saas_admin'
        and p.is_active = true
    )
  );

-- ---------------------------------------------------------------------
-- 4. Fonction RPC : obtenir les paramètres de thème d'un établissement
-- ---------------------------------------------------------------------
create or replace function public.get_theme_settings(
  p_establishment_id uuid,
  p_theme_type text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_result jsonb;
begin
  select jsonb_build_object(
    'theme_name', coalesce(ts.theme_name, 'default'),
    'background_color', coalesce(ts.background_color, '#252d2d'),
    'background_image_url', coalesce(ts.background_image_url, null),
    'sidebar_bg_color', coalesce(ts.sidebar_bg_color, '#2c3735'),
    'sidebar_text_color', coalesce(ts.sidebar_text_color, '#a7b7a8'),
    'sidebar_icon_color', coalesce(ts.sidebar_icon_color, '#8fb59b'),
    'sidebar_selected_color', coalesce(ts.sidebar_selected_color, '#5d9e7f'),
    'header_bg_color', coalesce(ts.header_bg_color, '#1a211e'),
    'header_text_color', coalesce(ts.header_text_color, '#e8ece8'),
    'card_bg_color', coalesce(ts.card_bg_color, '#2c3735'),
    'card_border_color', coalesce(ts.card_border_color, '#46524d'),
    'button_primary_color', coalesce(ts.button_primary_color, '#49675b'),
    'button_secondary_color', coalesce(ts.button_secondary_color, '#344440'),
    'text_color', coalesce(ts.text_color, '#e8ece8'),
    'title_color', coalesce(ts.title_color, '#d0c6ae'),
    'border_color', coalesce(ts.border_color, '#46524d'),
    'separator_color', coalesce(ts.separator_color, '#46524d'),
    'shadow_color', coalesce(ts.shadow_color, 'rgba(0, 0, 0, 0.22)'),
    'notification_color', coalesce(ts.notification_color, '#5d9e7f'),
    'status_color', coalesce(ts.status_color, '#d6a34d'),
    'accent_color', coalesce(ts.accent_color, '#8fb59b')
  ) into v_result
  from public.theme_settings ts
  where ts.establishment_id = p_establishment_id
    and ts.theme_type = p_theme_type
    and ts.is_active = true;

  if v_result is null then
    v_result := jsonb_build_object(
      'theme_name', 'default',
      'background_color', '#252d2d',
      'background_image_url', null,
      'sidebar_bg_color', '#2c3735',
      'sidebar_text_color', '#a7b7a8',
      'sidebar_icon_color', '#8fb59b',
      'sidebar_selected_color', '#5d9e7f',
      'header_bg_color', '#1a211e',
      'header_text_color', '#e8ece8',
      'card_bg_color', '#2c3735',
      'card_border_color', '#46524d',
      'button_primary_color', '#49675b',
      'button_secondary_color', '#344440',
      'text_color', '#e8ece8',
      'title_color', '#d0c6ae',
      'border_color', '#46524d',
      'separator_color', '#46524d',
      'shadow_color', 'rgba(0, 0, 0, 0.22)',
      'notification_color', '#5d9e7f',
      'status_color', '#d6a34d',
      'accent_color', '#8fb59b'
    );
  end if;

  return v_result;
end;
$$;

-- ---------------------------------------------------------------------
-- 5. Fonction RPC : sauvegarder les paramètres de thème
-- ---------------------------------------------------------------------
create or replace function public.save_theme_settings(
  p_establishment_id uuid,
  p_theme_type text,
  p_theme_settings jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing_id uuid;
begin
  -- Vérifier que l'utilisateur est propriétaire de l'établissement ou SAAS_ADMIN
  if not exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.is_active = true
      and (
        p.establishment_id = p_establishment_id
        or p.role = 'saas_admin'
      )
  ) then
    return jsonb_build_object(
      'ok', false,
      'error', 'Accès refusé : vous n''êtes pas autorisé à modifier les thèmes de cet établissement.'
    );
  end if;

  -- Insérer ou mettre à jour
  insert into public.theme_settings (
    establishment_id, theme_type,
    theme_name, background_color, background_image_url,
    sidebar_bg_color, sidebar_text_color, sidebar_icon_color, sidebar_selected_color,
    header_bg_color, header_text_color,
    card_bg_color, card_border_color,
    button_primary_color, button_secondary_color,
    text_color, title_color,
    border_color, separator_color, shadow_color,
    notification_color, status_color, accent_color,
    is_active, updated_at
  ) values (
    p_establishment_id, p_theme_type,
    coalesce(p_theme_settings->>'theme_name', 'default'),
    coalesce(p_theme_settings->>'background_color', '#252d2d'),
    p_theme_settings->>'background_image_url',
    coalesce(p_theme_settings->>'sidebar_bg_color', '#2c3735'),
    coalesce(p_theme_settings->>'sidebar_text_color', '#a7b7a8'),
    coalesce(p_theme_settings->>'sidebar_icon_color', '#8fb59b'),
    coalesce(p_theme_settings->>'sidebar_selected_color', '#5d9e7f'),
    coalesce(p_theme_settings->>'header_bg_color', '#1a211e'),
    coalesce(p_theme_settings->>'header_text_color', '#e8ece8'),
    coalesce(p_theme_settings->>'card_bg_color', '#2c3735'),
    coalesce(p_theme_settings->>'card_border_color', '#46524d'),
    coalesce(p_theme_settings->>'button_primary_color', '#49675b'),
    coalesce(p_theme_settings->>'button_secondary_color', '#344440'),
    coalesce(p_theme_settings->>'text_color', '#e8ece8'),
    coalesce(p_theme_settings->>'title_color', '#d0c6ae'),
    coalesce(p_theme_settings->>'border_color', '#46524d'),
    coalesce(p_theme_settings->>'separator_color', '#46524d'),
    coalesce(p_theme_settings->>'shadow_color', 'rgba(0, 0, 0, 0.22)'),
    coalesce(p_theme_settings->>'notification_color', '#5d9e7f'),
    coalesce(p_theme_settings->>'status_color', '#d6a34d'),
    coalesce(p_theme_settings->>'accent_color', '#8fb59b'),
    true,
    now()
  )
  on conflict (establishment_id, theme_type) do update set
    theme_name = excluded.theme_name,
    background_color = excluded.background_color,
    background_image_url = excluded.background_image_url,
    sidebar_bg_color = excluded.sidebar_bg_color,
    sidebar_text_color = excluded.sidebar_text_color,
    sidebar_icon_color = excluded.sidebar_icon_color,
    sidebar_selected_color = excluded.sidebar_selected_color,
    header_bg_color = excluded.header_bg_color,
    header_text_color = excluded.header_text_color,
    card_bg_color = excluded.card_bg_color,
    card_border_color = excluded.card_border_color,
    button_primary_color = excluded.button_primary_color,
    button_secondary_color = excluded.button_secondary_color,
    text_color = excluded.text_color,
    title_color = excluded.title_color,
    border_color = excluded.border_color,
    separator_color = excluded.separator_color,
    shadow_color = excluded.shadow_color,
    notification_color = excluded.notification_color,
    status_color = excluded.status_color,
    accent_color = excluded.accent_color,
    is_active = true,
    updated_at = now()
  returning id into v_existing_id;

  return jsonb_build_object(
    'ok', true,
    'id', v_existing_id,
    'message', 'Thème sauvegardé avec succès.'
  );
end;
$$;

-- ---------------------------------------------------------------------
-- 6. Fonction RPC : réinitialiser les paramètres de thème
-- ---------------------------------------------------------------------
create or replace function public.reset_theme_settings(
  p_establishment_id uuid,
  p_theme_type text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Vérifier que l'utilisateur est propriétaire de l'établissement ou SAAS_ADMIN
  if not exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.is_active = true
      and (
        p.establishment_id = p_establishment_id
        or p.role = 'saas_admin'
      )
  ) then
    return jsonb_build_object(
      'ok', false,
      'error', 'Accès refusé : vous n''êtes pas autorisé à réinitialiser les thèmes de cet établissement.'
    );
  end if;

  delete from public.theme_settings
  where establishment_id = p_establishment_id
    and theme_type = p_theme_type;

  return jsonb_build_object(
    'ok', true,
    'message', 'Thème réinitialisé aux valeurs par défaut.'
  );
end;
$$;

-- ---------------------------------------------------------------------
-- 7. Privilèges
-- ---------------------------------------------------------------------
revoke all on function public.get_theme_settings(uuid, text) from public;
revoke all on function public.get_theme_settings(uuid, text) from anon;
grant execute on function public.get_theme_settings(uuid, text) to authenticated;
grant execute on function public.get_theme_settings(uuid, text) to service_role;

revoke all on function public.save_theme_settings(uuid, text, jsonb) from public;
revoke all on function public.save_theme_settings(uuid, text, jsonb) from anon;
grant execute on function public.save_theme_settings(uuid, text, jsonb) to authenticated;
grant execute on function public.save_theme_settings(uuid, text, jsonb) to service_role;

revoke all on function public.reset_theme_settings(uuid, text) from public;
revoke all on function public.reset_theme_settings(uuid, text) from anon;
grant execute on function public.reset_theme_settings(uuid, text) to authenticated;
grant execute on function public.reset_theme_settings(uuid, text) to service_role;

-- ---------------------------------------------------------------------
-- 7. Commentaires
-- ---------------------------------------------------------------------
comment on table public.theme_settings is
  'Paramètres de personnalisation visuelle (thèmes) par établissement et par type d''interface (super_admin / auto_dyali_pro).';

comment on function public.get_theme_settings(uuid, text) is
  'Retourne les paramètres de thème d''un établissement pour un type d''interface donné. Retourne les valeurs par défaut si aucune configuration n''existe.';

comment on function public.save_theme_settings(uuid, text, jsonb) is
  'Sauvegarde ou met à jour les paramètres de thème d''un établissement pour un type d''interface donné.';

comment on function public.reset_theme_settings(uuid, text) is
  'Réinitialise les paramètres de thème d''un établissement pour un type d''interface donné aux valeurs par défaut.';
