-- Rollback de 20270101126000_audit_psr_module_guards_hardening.sql
-- Retire les gardes RLS/DCL ajoutées et restaure les corps RPC antérieurs.
-- Les policies password_rotation_required (durcissement additif) sont conservées.

-- 1) Gardes RLS ajoutées
drop policy if exists audit_psr_quotes_insert_guard on public.quotes;
drop policy if exists audit_psr_quotes_update_guard on public.quotes;
drop policy if exists audit_psr_quotes_delete_guard on public.quotes;
drop policy if exists audit_psr_quote_items_insert_guard on public.quote_items;
drop policy if exists audit_psr_quote_items_update_guard on public.quote_items;
drop policy if exists audit_psr_quote_items_delete_guard on public.quote_items;
drop policy if exists audit_psr_tire_specs_insert_guard on public.tire_specs;
drop policy if exists audit_psr_tire_specs_update_guard on public.tire_specs;
drop policy if exists audit_psr_tire_specs_delete_guard on public.tire_specs;
drop policy if exists audit_psr_part_compat_insert_guard on public.part_compatibilities;
drop policy if exists audit_psr_part_compat_delete_guard on public.part_compatibilities;
drop policy if exists audit_psr_product_barcodes_insert_guard on public.product_barcodes;
drop policy if exists audit_psr_product_barcodes_update_guard on public.product_barcodes;
drop policy if exists audit_psr_product_barcodes_delete_guard on public.product_barcodes;
drop policy if exists audit_psr_printer_configs_insert_guard on public.printer_configs;
drop policy if exists audit_psr_printer_configs_update_guard on public.printer_configs;
drop policy if exists audit_psr_printer_configs_delete_guard on public.printer_configs;
drop policy if exists audit_psr_print_jobs_insert_guard on public.print_jobs;
drop policy if exists audit_psr_support_tickets_insert_guard on public.support_tickets;
drop policy if exists audit_psr_support_tickets_update_guard on public.support_tickets;
drop policy if exists audit_psr_ticket_messages_insert_guard on public.ticket_messages;
drop policy if exists audit_psr_ticket_messages_update_guard on public.ticket_messages;

-- 2) RPC add/remove barcode : retire le contrôle de permission ajouté
CREATE OR REPLACE FUNCTION public.add_product_barcode(p_product_id uuid, p_barcode text, p_type text DEFAULT 'ean13'::text, p_variant text DEFAULT NULL::text, p_lot_id uuid DEFAULT NULL::uuid, p_is_primary boolean DEFAULT false)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
declare
  v_est uuid := public.current_establishment_id();
  v_id  uuid;
begin
  if not exists (select 1 from public.products where id = p_product_id and establishment_id = v_est and is_active = true) then
    raise exception 'Produit introuvable dans votre établissement.';
  end if;
  if p_is_primary then
    update public.product_barcodes set is_primary = false where establishment_id = v_est and product_id = p_product_id;
  end if;
  insert into public.product_barcodes (establishment_id, product_id, barcode, type, variant, lot_id, is_primary)
  values (v_est, p_product_id, p_barcode, p_type, p_variant, p_lot_id, p_is_primary) returning id into v_id;
  insert into public.audit_log (establishment_id, actor_id, action, entity, entity_id, payload_json)
  values (v_est, auth.uid(), 'add_product_barcode', 'product_barcodes', v_id,
          jsonb_build_object('product_id', p_product_id, 'barcode', p_barcode, 'type', p_type));
  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.remove_product_barcode(p_barcode_id uuid)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
declare v_est uuid := public.current_establishment_id();
begin
  delete from public.product_barcodes where id = p_barcode_id and establishment_id = v_est;
  insert into public.audit_log (establishment_id, actor_id, action, entity, entity_id, payload_json)
  values (v_est, auth.uid(), 'remove_product_barcode', 'product_barcodes', p_barcode_id,
          jsonb_build_object('barcode_id', p_barcode_id));
end;
$function$;

-- 3) open_ticket_count / count_print_jobs : versions antérieures
CREATE OR REPLACE FUNCTION public.open_ticket_count(p_establishment_id uuid)
 RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  select count(*)::integer from public.support_tickets
   where establishment_id = p_establishment_id and status in ('open','in_progress','waiting_reply');
$function$;

CREATE OR REPLACE FUNCTION public.count_print_jobs(p_reference text, p_document_type text)
 RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  select count(*)::integer from public.print_jobs
   where reference = p_reference and document_type = p_document_type and status = 'ok';
$function$;

grant execute on function public.resolve_product_by_barcode(text) to authenticated;
grant execute on function public.add_product_barcode(uuid, text, text, text, uuid, boolean) to authenticated;
grant execute on function public.remove_product_barcode(uuid) to authenticated;
grant execute on function public.open_ticket_count(uuid) to authenticated;
grant execute on function public.count_print_jobs(text, text) to authenticated;
