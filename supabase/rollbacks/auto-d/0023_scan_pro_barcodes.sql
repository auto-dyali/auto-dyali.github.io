-- Rollback de 0023_scan_pro_barcodes.sql
-- Refuse si des codes-barres ajoutés après migration existent (hors backfill dérivé de products.barcode).
do $$
begin
  if to_regclass('public.product_barcodes') is not null and exists (
    select 1 from public.product_barcodes where coalesce(format,'') <> 'migration_0023'
  ) then
    raise exception 'rollback_bloque: codes-barres ajoutes apres migration';
  end if;
end $$;
drop function if exists public.remove_product_barcode(uuid);
drop function if exists public.add_product_barcode(uuid, text, text, text, uuid, boolean);
drop function if exists public.resolve_product_by_barcode(text);
drop table if exists public.product_barcodes;
