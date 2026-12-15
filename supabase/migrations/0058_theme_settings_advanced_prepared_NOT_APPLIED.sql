-- 0058 — Thèmes : personnalisation avancée (textures, logos, images, sidebar)
-- Préparée (NOT APPLIED par défaut). Additive, non destructive.
-- Ajoute des colonnes optionnelles à public.theme_settings et met à jour les RPC.

begin;

alter table public.theme_settings
  add column if not exists background_texture text not null default 'none',
  add column if not exists background_texture_color text null default '#8fb59b',
  add column if not exists background_texture_opacity numeric(4,2) not null default 0.08,
  add column if not exists background_image_position text not null default 'center',
  add column if not exists background_image_size text not null default 'cover',
  add column if not exists background_image_opacity numeric(4,2) not null default 1.00,
  add column if not exists logo_url text null,
  add column if not exists logo_size integer not null default 100,
  add column if not exists logo_position text not null default 'left',
  add column if not exists sidebar_image_url text null,
  add column if not exists sidebar_image_opacity numeric(4,2) not null default 0.25,
  add column if not exists sidebar_image_position text not null default 'center',
  add column if not exists card_background_image_url text null,
  add column if not exists card_background_opacity numeric(4,2) not null default 0.15,
  add column if not exists mode text not null default 'sombre';

-- sanitize/normalize existing nulls
update public.theme_settings set background_texture = coalesce(background_texture,'none') where background_texture is null;
update public.theme_settings set background_image_position = coalesce(background_image_position,'center') where background_image_position is null;
update public.theme_settings set background_image_size = coalesce(background_image_size,'cover') where background_image_size is null;
update public.theme_settings set logo_position = coalesce(logo_position,'left') where logo_position is null;
update public.theme_settings set sidebar_image_position = coalesce(sidebar_image_position,'center') where sidebar_image_position is null;
update public.theme_settings set mode = coalesce(mode,'sombre') where mode is null;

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
  v_scope record;
  v_row public.theme_settings%rowtype;
  v_defaults jsonb := jsonb_build_object(
    'theme_name','default','mode','sombre',
    'background_color','#252d2d','background_image_url',null,
    'background_texture','none','background_texture_color','#8fb59b','background_texture_opacity',0.08,
    'background_image_position','center','background_image_size','cover','background_image_opacity',1.00,
    'logo_url',null,'logo_size',100,'logo_position','left',
    'sidebar_image_url',null,'sidebar_image_opacity',0.25,'sidebar_image_position','center',
    'card_background_image_url',null,'card_background_opacity',0.15,
    'sidebar_bg_color','#2c3735','sidebar_text_color','#a7b7a8','sidebar_icon_color','#8fb59b','sidebar_selected_color','#5d9e7f',
    'header_bg_color','#1a211e','header_text_color','#e8ece8',
    'card_bg_color','#2c3735','card_border_color','#46524d',
    'button_primary_color','#49675b','button_secondary_color','#344440',
    'text_color','#e8ece8','title_color','#d0c6ae',
    'border_color','#46524d','separator_color','#46524d','shadow_color','rgba(0, 0, 0, 0.22)',
    'notification_color','#5d9e7f','status_color','#d6a34d','accent_color','#8fb59b'
  );
begin
  select * into v_scope from public._theme_resolve_scope(p_establishment_id, p_theme_type, 'read');
  if not coalesce(v_scope.ok,false) then
    return jsonb_build_object('ok', false, 'error', coalesce(v_scope.error, 'Accès refusé.'));
  end if;

  select * into v_row
  from public.theme_settings ts
  where ts.establishment_id is not distinct from v_scope.establishment_id
    and ts.theme_type = p_theme_type
    and ts.is_active = true
  limit 1;

  if not found then
    return v_defaults;
  end if;

  return jsonb_build_object(
      'theme_name', coalesce(v_row.theme_name,'default'),
      'mode', coalesce(v_row.mode,'sombre'),
      'background_color', coalesce(v_row.background_color,'#252d2d'),
      'background_image_url', v_row.background_image_url,
      'background_texture', coalesce(v_row.background_texture,'none'),
      'background_texture_color', coalesce(v_row.background_texture_color,'#8fb59b'),
      'background_texture_opacity', coalesce(v_row.background_texture_opacity,0.08),
      'background_image_position', coalesce(v_row.background_image_position,'center'),
      'background_image_size', coalesce(v_row.background_image_size,'cover'),
      'background_image_opacity', coalesce(v_row.background_image_opacity,1.00),
      'logo_url', v_row.logo_url,
      'logo_size', coalesce(v_row.logo_size,100),
      'logo_position', coalesce(v_row.logo_position,'left'),
      'sidebar_image_url', v_row.sidebar_image_url,
      'sidebar_image_opacity', coalesce(v_row.sidebar_image_opacity,0.25),
      'sidebar_image_position', coalesce(v_row.sidebar_image_position,'center'),
      'card_background_image_url', v_row.card_background_image_url,
      'card_background_opacity', coalesce(v_row.card_background_opacity,0.15),
      'sidebar_bg_color', coalesce(v_row.sidebar_bg_color,'#2c3735'),
      'sidebar_text_color', coalesce(v_row.sidebar_text_color,'#a7b7a8'),
      'sidebar_icon_color', coalesce(v_row.sidebar_icon_color,'#8fb59b'),
      'sidebar_selected_color', coalesce(v_row.sidebar_selected_color,'#5d9e7f'),
      'header_bg_color', coalesce(v_row.header_bg_color,'#1a211e'),
      'header_text_color', coalesce(v_row.header_text_color,'#e8ece8'),
      'card_bg_color', coalesce(v_row.card_bg_color,'#2c3735'),
      'card_border_color', coalesce(v_row.card_border_color,'#46524d'),
      'button_primary_color', coalesce(v_row.button_primary_color,'#49675b'),
      'button_secondary_color', coalesce(v_row.button_secondary_color,'#344440'),
      'text_color', coalesce(v_row.text_color,'#e8ece8'),
      'title_color', coalesce(v_row.title_color,'#d0c6ae'),
      'border_color', coalesce(v_row.border_color,'#46524d'),
      'separator_color', coalesce(v_row.separator_color,'#46524d'),
      'shadow_color', coalesce(v_row.shadow_color,'rgba(0, 0, 0, 0.22)'),
      'notification_color', coalesce(v_row.notification_color,'#5d9e7f'),
      'status_color', coalesce(v_row.status_color,'#d6a34d'),
      'accent_color', coalesce(v_row.accent_color,'#8fb59b')
  );
end;
$$;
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
  v_scope record;
  v_row public.theme_settings%rowtype;
  v_s jsonb := coalesce(p_theme_settings, '{}'::jsonb);
begin
  if jsonb_typeof(v_s) <> 'object' then
    return jsonb_build_object('ok', false, 'error', 'Payload thème invalide.');
  end if;
  select * into v_scope from public._theme_resolve_scope(p_establishment_id, p_theme_type, 'write');
  if not coalesce(v_scope.ok,false) then
    return jsonb_build_object('ok', false, 'error', coalesce(v_scope.error, 'Accès refusé.'));
  end if;

  insert into public.theme_settings (
    establishment_id, theme_type, theme_name, mode,
    background_color, background_image_url,
    background_texture, background_texture_color, background_texture_opacity,
    background_image_position, background_image_size, background_image_opacity,
    logo_url, logo_size, logo_position,
    sidebar_image_url, sidebar_image_opacity, sidebar_image_position,
    card_background_image_url, card_background_opacity,
    sidebar_bg_color, sidebar_text_color, sidebar_icon_color, sidebar_selected_color,
    header_bg_color, header_text_color,
    card_bg_color, card_border_color,
    button_primary_color, button_secondary_color,
    text_color, title_color, border_color, separator_color, shadow_color,
    notification_color, status_color, accent_color,
    is_active, updated_at
  ) values (
    v_scope.establishment_id,
    p_theme_type,
    coalesce(nullif(v_s->>'theme_name',''),'default'),
    coalesce(nullif(v_s->>'mode',''),'sombre'),
    coalesce(nullif(v_s->>'background_color',''),'#252d2d'),
    nullif(v_s->>'background_image_url',''),
    coalesce(nullif(v_s->>'background_texture',''),'none'),
    nullif(v_s->>'background_texture_color',''),
    least(greatest(coalesce((v_s->>'background_texture_opacity')::numeric,0.08),0),1),
    coalesce(nullif(v_s->>'background_image_position',''),'center'),
    coalesce(nullif(v_s->>'background_image_size',''),'cover'),
    least(greatest(coalesce((v_s->>'background_image_opacity')::numeric,1),0),1),
    nullif(v_s->>'logo_url',''),
    least(greatest(coalesce((v_s->>'logo_size')::int,100),24),400),
    coalesce(nullif(v_s->>'logo_position',''),'left'),
    nullif(v_s->>'sidebar_image_url',''),
    least(greatest(coalesce((v_s->>'sidebar_image_opacity')::numeric,0.25),0),1),
    coalesce(nullif(v_s->>'sidebar_image_position',''),'center'),
    nullif(v_s->>'card_background_image_url',''),
    least(greatest(coalesce((v_s->>'card_background_opacity')::numeric,0.15),0),1),
    coalesce(nullif(v_s->>'sidebar_bg_color',''),'#2c3735'),
    coalesce(nullif(v_s->>'sidebar_text_color',''),'#a7b7a8'),
    coalesce(nullif(v_s->>'sidebar_icon_color',''),'#8fb59b'),
    coalesce(nullif(v_s->>'sidebar_selected_color',''),'#5d9e7f'),
    coalesce(nullif(v_s->>'header_bg_color',''),'#1a211e'),
    coalesce(nullif(v_s->>'header_text_color',''),'#e8ece8'),
    coalesce(nullif(v_s->>'card_bg_color',''),'#2c3735'),
    coalesce(nullif(v_s->>'card_border_color',''),'#46524d'),
    coalesce(nullif(v_s->>'button_primary_color',''),'#49675b'),
    coalesce(nullif(v_s->>'button_secondary_color',''),'#344440'),
    coalesce(nullif(v_s->>'text_color',''),'#e8ece8'),
    coalesce(nullif(v_s->>'title_color',''),'#d0c6ae'),
    coalesce(nullif(v_s->>'border_color',''),'#46524d'),
    coalesce(nullif(v_s->>'separator_color',''),'#46524d'),
    coalesce(nullif(v_s->>'shadow_color',''),'rgba(0, 0, 0, 0.22)'),
    coalesce(nullif(v_s->>'notification_color',''),'#5d9e7f'),
    coalesce(nullif(v_s->>'status_color',''),'#d6a34d'),
    coalesce(nullif(v_s->>'accent_color',''),'#8fb59b'),
    true, now()
  )
  on conflict (establishment_id, theme_type) do update set
    theme_name = excluded.theme_name,
    mode = excluded.mode,
    background_color = excluded.background_color,
    background_image_url = excluded.background_image_url,
    background_texture = excluded.background_texture,
    background_texture_color = excluded.background_texture_color,
    background_texture_opacity = excluded.background_texture_opacity,
    background_image_position = excluded.background_image_position,
    background_image_size = excluded.background_image_size,
    background_image_opacity = excluded.background_image_opacity,
    logo_url = excluded.logo_url,
    logo_size = excluded.logo_size,
    logo_position = excluded.logo_position,
    sidebar_image_url = excluded.sidebar_image_url,
    sidebar_image_opacity = excluded.sidebar_image_opacity,
    sidebar_image_position = excluded.sidebar_image_position,
    card_background_image_url = excluded.card_background_image_url,
    card_background_opacity = excluded.card_background_opacity,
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
  returning * into v_row;

  return jsonb_build_object('ok', true, 'message', 'Thème enregistré.');
end;
$$;

-- reset keeps same signature and behavior (delete row => defaults)
create or replace function public.reset_theme_settings(
  p_establishment_id uuid,
  p_theme_type text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_scope record;
begin
  select * into v_scope from public._theme_resolve_scope(p_establishment_id, p_theme_type, 'write');
  if not coalesce(v_scope.ok,false) then
    return jsonb_build_object('ok', false, 'error', coalesce(v_scope.error, 'Accès refusé.'));
  end if;
  delete from public.theme_settings
   where establishment_id is not distinct from v_scope.establishment_id
     and theme_type = p_theme_type;
  return jsonb_build_object('ok', true, 'message', 'Thème réinitialisé aux valeurs par défaut.');
end;
$$;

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

notify pgrst, 'reload schema';

commit;
