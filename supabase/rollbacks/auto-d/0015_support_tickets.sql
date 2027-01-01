-- Rollback de 0015_support_tickets.sql — STAGING uniquement (tables absentes avant).
-- En PRODUCTION les tables support_tickets/ticket_messages préexistent : ne pas exécuter.
do $$
begin
  if to_regclass('public.support_tickets') is not null and exists (select 1 from public.support_tickets) then
    raise exception 'rollback_bloque: tickets support existants';
  end if;
  if to_regclass('public.ticket_messages') is not null and exists (select 1 from public.ticket_messages) then
    raise exception 'rollback_bloque: messages support existants';
  end if;
end $$;
drop function if exists public.open_ticket_count(uuid);
drop table if exists public.ticket_messages;
drop table if exists public.support_tickets;
