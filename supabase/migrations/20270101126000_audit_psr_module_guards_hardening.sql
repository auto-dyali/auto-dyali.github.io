-- Audit PSR — Gardes permissions / ACL / rotation MDP sur les tables de modules.
--
-- Complète :
--   • 20270101120000_audit_psr_perm_guards (helper audit_psr_has_permission) ;
--   • 0013/0015/0016/0018/0023/0024/0029 (tables modules) ;
--   • 20270101125000_audit_psr_pre_purchase_backend (pré-achat).
--
-- Objet :
--   1. Policies RLS RESTRICTIVE de permissions sur les nouvelles tables
--      (quotes, quote_items, tire_specs, part_compatibilities,
--      product_barcodes, printer_configs, print_jobs, support_tickets,
--      ticket_messages) : un rôle non manager suit strictement
--      public.permissions (comme les tables cœur protégées par S-01).
--   2. Policy restrictive de rotation de mot de passe sur ces tables.
--   3. ACL minimales : révocation anon/public + grants ciblés authenticated.
--   4. Durcissement RPC :
--        - add_product_barcode / remove_product_barcode : permission barcode ;
--        - resolve_product_by_barcode / count_print_jobs / open_ticket_count :
--          rattachés à l'établissement courant et réservés aux authentifiés ;
--        - open_ticket_count : corps durci déjà en Production ;
--        - count_print_jobs : filtre establishment_id (pas de fuite inter-tenant).
--
-- Idempotente, aucune donnée supprimée ou modifiée.
-- Rollback : supabase/rollbacks/auto-d/20270101126000_audit_psr_module_guards_hardening.sql

-- ---------------------------------------------------------------------------
-- 1. GARDES RLS RESTRICTIVES PAR MODULE
-- ---------------------------------------------------------------------------
-- Devis
drop policy if exists audit_psr_quotes_insert_guard on public.quotes;
create policy audit_psr_quotes_insert_guard on public.quotes
  as restrictive for insert to authenticated
  with check (public.audit_psr_has_permission('quotes', 'create'));
drop policy if exists audit_psr_quotes_update_guard on public.quotes;
create policy audit_psr_quotes_update_guard on public.quotes
  as restrictive for update to authenticated
  using (public.audit_psr_has_permission('quotes', 'edit'))
  with check (public.audit_psr_has_permission('quotes', 'edit'));
drop policy if exists audit_psr_quotes_delete_guard on public.quotes;
create policy audit_psr_quotes_delete_guard on public.quotes
  as restrictive for delete to authenticated
  using (public.audit_psr_has_permission('quotes', 'delete'));

drop policy if exists audit_psr_quote_items_insert_guard on public.quote_items;
create policy audit_psr_quote_items_insert_guard on public.quote_items
  as restrictive for insert to authenticated
  with check (public.audit_psr_has_permission('quotes', 'create'));
drop policy if exists audit_psr_quote_items_update_guard on public.quote_items;
create policy audit_psr_quote_items_update_guard on public.quote_items
  as restrictive for update to authenticated
  using (public.audit_psr_has_permission('quotes', 'edit'))
  with check (public.audit_psr_has_permission('quotes', 'edit'));
drop policy if exists audit_psr_quote_items_delete_guard on public.quote_items;
create policy audit_psr_quote_items_delete_guard on public.quote_items
  as restrictive for delete to authenticated
  using (public.audit_psr_has_permission('quotes', 'delete'));

-- Pneumatiques
drop policy if exists audit_psr_tire_specs_insert_guard on public.tire_specs;
create policy audit_psr_tire_specs_insert_guard on public.tire_specs
  as restrictive for insert to authenticated
  with check (public.audit_psr_has_permission('tires', 'create'));
drop policy if exists audit_psr_tire_specs_update_guard on public.tire_specs;
create policy audit_psr_tire_specs_update_guard on public.tire_specs
  as restrictive for update to authenticated
  using (public.audit_psr_has_permission('tires', 'edit'))
  with check (public.audit_psr_has_permission('tires', 'edit'));
drop policy if exists audit_psr_tire_specs_delete_guard on public.tire_specs;
create policy audit_psr_tire_specs_delete_guard on public.tire_specs
  as restrictive for delete to authenticated
  using (public.audit_psr_has_permission('tires', 'delete'));

-- Catalogue / compatibilités
drop policy if exists audit_psr_part_compat_insert_guard on public.part_compatibilities;
create policy audit_psr_part_compat_insert_guard on public.part_compatibilities
  as restrictive for insert to authenticated
  with check (public.audit_psr_has_permission('catalogue', 'create'));
drop policy if exists audit_psr_part_compat_delete_guard on public.part_compatibilities;
create policy audit_psr_part_compat_delete_guard on public.part_compatibilities
  as restrictive for delete to authenticated
  using (public.audit_psr_has_permission('catalogue', 'delete'));

-- Scan Pro / codes-barres
drop policy if exists audit_psr_product_barcodes_insert_guard on public.product_barcodes;
create policy audit_psr_product_barcodes_insert_guard on public.product_barcodes
  as restrictive for insert to authenticated
  with check (public.audit_psr_has_permission('barcode', 'create'));
drop policy if exists audit_psr_product_barcodes_update_guard on public.product_barcodes;
create policy audit_psr_product_barcodes_update_guard on public.product_barcodes
  as restrictive for update to authenticated
  using (public.audit_psr_has_permission('barcode', 'edit'))
  with check (public.audit_psr_has_permission('barcode', 'edit'));
drop policy if exists audit_psr_product_barcodes_delete_guard on public.product_barcodes;
create policy audit_psr_product_barcodes_delete_guard on public.product_barcodes
  as restrictive for delete to authenticated
  using (public.audit_psr_has_permission('barcode', 'delete'));

-- Print Pro (mêmes droits que le contrôle UI : édition du module POS)
drop policy if exists audit_psr_printer_configs_insert_guard on public.printer_configs;
create policy audit_psr_printer_configs_insert_guard on public.printer_configs
  as restrictive for insert to authenticated
  with check (public.audit_psr_has_permission('pos', 'edit'));
drop policy if exists audit_psr_printer_configs_update_guard on public.printer_configs;
create policy audit_psr_printer_configs_update_guard on public.printer_configs
  as restrictive for update to authenticated
  using (public.audit_psr_has_permission('pos', 'edit'))
  with check (public.audit_psr_has_permission('pos', 'edit'));
drop policy if exists audit_psr_printer_configs_delete_guard on public.printer_configs;
create policy audit_psr_printer_configs_delete_guard on public.printer_configs
  as restrictive for delete to authenticated
  using (public.audit_psr_has_permission('pos', 'edit'));

drop policy if exists audit_psr_print_jobs_insert_guard on public.print_jobs;
create policy audit_psr_print_jobs_insert_guard on public.print_jobs
  as restrictive for insert to authenticated
  with check (public.audit_psr_has_permission('pos', 'edit'));

-- Support & tickets
drop policy if exists audit_psr_support_tickets_insert_guard on public.support_tickets;
create policy audit_psr_support_tickets_insert_guard on public.support_tickets
  as restrictive for insert to authenticated
  with check (public.audit_psr_has_permission('support', 'create'));
drop policy if exists audit_psr_support_tickets_update_guard on public.support_tickets;
create policy audit_psr_support_tickets_update_guard on public.support_tickets
  as restrictive for update to authenticated
  using (public.audit_psr_has_permission('support', 'edit'))
  with check (public.audit_psr_has_permission('support', 'edit'));

drop policy if exists audit_psr_ticket_messages_insert_guard on public.ticket_messages;
create policy audit_psr_ticket_messages_insert_guard on public.ticket_messages
  as restrictive for insert to authenticated
  with check (public.audit_psr_has_permission('support', 'create'));
drop policy if exists audit_psr_ticket_messages_update_guard on public.ticket_messages;
create policy audit_psr_ticket_messages_update_guard on public.ticket_messages
  as restrictive for update to authenticated
  using (public.audit_psr_has_permission('support', 'edit'))
  with check (public.audit_psr_has_permission('support', 'edit'));

-- ---------------------------------------------------------------------------
-- 2. ROTATION DE MOT DE PASSE (miroir des tables cœur)
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
  tables text[] := array[
    'quotes','quote_items','tire_specs','part_compatibilities',
    'product_barcodes','printer_configs','print_jobs',
    'support_tickets','ticket_messages',
    'pre_purchase_requests','pre_purchase_events'
  ];
begin
  foreach t in array tables loop
    execute format('drop policy if exists password_rotation_required on public.%I', t);
    execute format(
      'create policy password_rotation_required on public.%I as restrictive for all '
      'using (not public.must_change_password()) with check (not public.must_change_password())',
      t
    );
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 3. ACL MINIMALES (moindre privilège, zéro accès anon)
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
  -- tables tenant sans suppression côté client
  tables_no_delete text[] := array['print_jobs'];
  tables_catalog text[] := array['vehicle_catalog']; -- select, insert, update (pas de delete)
  tables_all text[] := array['quotes','quote_items','tire_specs','product_barcodes','printer_configs'];
  tables_ci text[] := array['part_compatibilities']; -- select, insert, delete
  tables_support text[] := array['support_tickets','ticket_messages'];
  tables_pre text[] := array['pre_purchase_requests','pre_purchase_events'];
  tables_crm text[] := array['crm_leads','crm_events'];
  all_tables text[] := tables_all || tables_ci || tables_catalog || tables_support || tables_pre || tables_crm || tables_no_delete;
begin
  -- Révocation générale anon/public.
  foreach t in array all_tables loop
    execute format('revoke all on table public.%I from anon, public', t);
  end loop;

  -- Réapplication de grants authenticated ciblés.
  foreach t in array tables_all loop
    execute format('revoke all on table public.%I from authenticated', t);
    execute format('grant select, insert, update, delete on table public.%I to authenticated', t);
  end loop;
  foreach t in array tables_ci loop
    execute format('revoke all on table public.%I from authenticated', t);
    execute format('grant select, insert, delete on table public.%I to authenticated', t);
  end loop;
  foreach t in array tables_no_delete loop
    execute format('revoke all on table public.%I from authenticated', t);
    execute format('grant select, insert on table public.%I to authenticated', t);
  end loop;
  foreach t in array tables_catalog loop
    execute format('revoke all on table public.%I from authenticated', t);
    execute format('grant select, insert, update on table public.%I to authenticated', t);
  end loop;
  foreach t in array tables_support loop
    execute format('revoke all on table public.%I from authenticated', t);
    execute format('grant select, insert, update on table public.%I to authenticated', t);
  end loop;
  foreach t in array tables_pre loop
    execute format('revoke all on table public.%I from authenticated', t);
    if t = 'pre_purchase_requests' then
      execute format('grant select, insert, update, delete on table public.%I to authenticated', t);
    else
      execute format('grant select, insert on table public.%I to authenticated', t);
    end if;
  end loop;
  foreach t in array tables_crm loop
    execute format('revoke all on table public.%I from authenticated', t);
    execute format('grant select, insert, update, delete on table public.%I to authenticated', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 4. RPC : permissions + rattachement établissement + ACL
-- ---------------------------------------------------------------------------
create or replace function public.resolve_product_by_barcode(p_barcode text)
returns table (
  product_id    uuid,
  product_sku   text,
  product_name  text,
  product_price numeric(10,2),
  product_stock numeric,
  barcode_text  text,
  barcode_type  text,
  origine       text
) language plpgsql security definer set search_path = public as $$
declare
  v_est uuid := public.current_establishment_id();
begin
  return query
  select
    p.id, p.sku, p.name, p.sale_price,
    coalesce(l.total_qty, 0),
    b.barcode, b.type, 'code_associé'
  from public.product_barcodes b
  join public.products p on p.id = b.product_id
  left join lateral (
    select sum(quantity) as total_qty
    from public.product_lots pl
    where pl.product_id = p.id
  ) l on true
  where b.establishment_id = v_est
    and b.barcode = p_barcode
    and p.is_active = true;

  return query
  select
    p.id, p.sku, p.name, p.sale_price,
    coalesce(l.total_qty, 0),
    p.barcode, 'ean13', 'code_barres_produit'
  from public.products p
  left join lateral (
    select sum(quantity) as total_qty
    from public.product_lots pl
    where pl.product_id = p.id
  ) l on true
  where p.establishment_id = v_est
    and p.barcode = p_barcode
    and p.is_active = true
    and not exists (
      select 1 from public.product_barcodes b
       where b.establishment_id = v_est and b.product_id = p.id
        and b.barcode = p_barcode
    );

  return query
  select
    p.id, p.sku, p.name, p.sale_price,
    coalesce(l.total_qty, 0),
    p.sku, 'sku', 'reference_sku'
  from public.products p
  left join lateral (
    select sum(quantity) as total_qty
    from public.product_lots pl
    where pl.product_id = p.id
  ) l on true
  where p.establishment_id = v_est
    and p.sku = p_barcode
    and p.is_active = true
    and not exists (
      select 1 from public.product_barcodes b
       where b.establishment_id = v_est and b.product_id = p.id
        and b.barcode = p_barcode
    )
    and not exists (
      select 1 from public.products p2
       where p2.establishment_id = v_est and p2.barcode = p_barcode
        and p2.is_active = true
    );

  return;
end;
$$;

create or replace function public.add_product_barcode(
  p_product_id  uuid,
  p_barcode     text,
  p_type        text default 'ean13',
  p_variant     text default null,
  p_lot_id      uuid default null,
  p_is_primary  boolean default false
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_est uuid := public.current_establishment_id();
  v_id  uuid;
begin
  if public.audit_psr_has_permission('barcode', 'create') is not true then
    raise exception 'Permission refusée : création de code-barres non autorisée.' using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.products
     where id = p_product_id and establishment_id = v_est and is_active = true
  ) then
    raise exception 'Produit introuvable dans votre établissement.';
  end if;

  if p_is_primary then
    update public.product_barcodes
       set is_primary = false
     where establishment_id = v_est and product_id = p_product_id;
  end if;

  insert into public.product_barcodes
    (establishment_id, product_id, barcode, type, variant, lot_id, is_primary)
  values
    (v_est, p_product_id, p_barcode, p_type, p_variant, p_lot_id, p_is_primary)
  returning id into v_id;

  insert into public.audit_log
    (establishment_id, actor_id, action, entity, entity_id, payload_json)
  values
    (v_est, auth.uid(), 'add_product_barcode', 'product_barcodes', v_id,
     jsonb_build_object('product_id', p_product_id, 'barcode', p_barcode, 'type', p_type));

  return v_id;
end;
$$;

create or replace function public.remove_product_barcode(p_barcode_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_est uuid := public.current_establishment_id();
begin
  if public.audit_psr_has_permission('barcode', 'delete') is not true then
    raise exception 'Permission refusée : suppression de code-barres non autorisée.' using errcode = '42501';
  end if;

  delete from public.product_barcodes
   where id = p_barcode_id and establishment_id = v_est;

  insert into public.audit_log
    (establishment_id, actor_id, action, entity, entity_id, payload_json)
  values
    (v_est, auth.uid(), 'remove_product_barcode', 'product_barcodes', p_barcode_id,
     jsonb_build_object('barcode_id', p_barcode_id));

  return;
end;
$$;

create or replace function public.open_ticket_count(p_establishment_id uuid)
returns integer
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid;
  v_role text;
  v_own uuid;
  v_target uuid;
begin
  v_uid := auth.uid();
  if v_uid is null then return 0; end if;
  select p.role::text, p.establishment_id into v_role, v_own from public.profiles p where p.id = v_uid;
  if v_role is null then return 0; end if;
  if v_role = 'saas_admin' then v_target := p_establishment_id; else v_target := v_own; end if;
  if v_target is null then return 0; end if;
  return (select count(*)::integer from public.support_tickets t
            where t.establishment_id = v_target and t.status in ('open', 'in_progress', 'waiting_reply'));
end;
$$;

create or replace function public.count_print_jobs(
  p_reference text,
  p_document_type text
)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(*)::integer
  from public.print_jobs
  where reference = p_reference
    and document_type = p_document_type
    and status = 'ok'
    and establishment_id = public.current_establishment_id();
$$;

revoke all on function public.resolve_product_by_barcode(text) from public, anon;
revoke all on function public.add_product_barcode(uuid, text, text, text, uuid, boolean) from public, anon;
revoke all on function public.remove_product_barcode(uuid) from public, anon;
revoke all on function public.open_ticket_count(uuid) from public, anon;
revoke all on function public.count_print_jobs(text, text) from public, anon;
grant execute on function public.resolve_product_by_barcode(text) to authenticated;
grant execute on function public.add_product_barcode(uuid, text, text, text, uuid, boolean) to authenticated;
grant execute on function public.remove_product_barcode(uuid) to authenticated;
grant execute on function public.open_ticket_count(uuid) to authenticated;
grant execute on function public.count_print_jobs(text, text) to authenticated;
