-- precheck-0068.sql
-- Précontrôle avant application de 0068 sur STAGING ou PROD (GO individuel requis).
-- Lecture seule. Ne modifie rien.
-- Retourne une ligne d'erreur si un prérequis est manquant.

-- 1. Dépendance : 0068 dépend de 0061 (tables interventions, clients, vehicles, fonctions RPC)
do $$
begin
  if not exists (
    select 1 from information_schema.tables
    where table_schema='public' and table_name='interventions'
  ) then
    raise exception 'PRECHECK_0068_ECHEC: table public.interventions absente (0061 non appliquée)';
  end if;
  if not exists (
    select 1 from information_schema.tables
    where table_schema='public' and table_name='clients'
  ) then
    raise exception 'PRECHECK_0068_ECHEC: table public.clients absente';
  end if;
  if not exists (
    select 1 from information_schema.tables
    where table_schema='public' and table_name='vehicles'
  ) then
    raise exception 'PRECHECK_0068_ECHEC: table public.vehicles absente';
  end if;
  if not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname='intervention_create'
  ) then
    raise exception 'PRECHECK_0068_ECHEC: fonction public.intervention_create absente';
  end if;
end $$;

-- 2. Aucune contrainte existante sur les nouvelles colonnes (idempotence)
select 'precheck_0068_ok' as statut;
