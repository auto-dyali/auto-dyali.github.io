-- Rollback de 0013_tires_and_quotes.sql
-- Refuse si des données métier existent (aucune destruction de données client).
do $$
begin
  if to_regclass('public.quotes') is not null and exists (select 1 from public.quotes) then
    raise exception 'rollback_bloque: devis existants';
  end if;
  if to_regclass('public.quote_items') is not null and exists (select 1 from public.quote_items) then
    raise exception 'rollback_bloque: lignes de devis existantes';
  end if;
  if to_regclass('public.tire_specs') is not null and exists (select 1 from public.tire_specs) then
    raise exception 'rollback_bloque: specifications pneus existantes';
  end if;
end $$;

drop table if exists public.quote_items;
drop table if exists public.quotes;
drop table if exists public.tire_specs;

-- Retire uniquement le catalogue de prestations pneus semé par 0013.
delete from public.services
 where category = 'pneumatiques'
   and name in (
     'Montage pneu (par pneu)', 'Équilibrage (par roue)', 'Permutation 4 pneus',
     'Réparation crevaison', 'Géométrie / parallélisme', 'Remplacement valve',
     'Contrôle de pression'
   );
