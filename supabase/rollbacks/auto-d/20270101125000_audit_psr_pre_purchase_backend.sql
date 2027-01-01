-- Rollback de 20270101125000_audit_psr_pre_purchase_backend.sql
-- Cible PRODUCTION (où les tables/RPC étaient absentes avant la migration).
-- Garde-fou : refuse si des demandes existent (aucune destruction de données).
begin;

do $$
begin
  if to_regclass('public.pre_purchase_requests') is not null
     and exists (select 1 from public.pre_purchase_requests) then
    raise exception 'rollback_bloque: des demandes de pre-achat existent (exporter les donnees avant rollback)';
  end if;
end $$;

drop function if exists public.submit_pre_purchase_request(text,text,text,text,text,text,text,text,text,text,text,text,text,integer,integer,jsonb,boolean,boolean);
drop function if exists public.admin_get_pre_purchase_history(uuid);
drop function if exists public.admin_set_pre_purchase_status(uuid, text, text);
drop table if exists public.pre_purchase_events;
drop table if exists public.pre_purchase_requests;

commit;
