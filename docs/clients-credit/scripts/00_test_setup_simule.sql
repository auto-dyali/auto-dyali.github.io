-- Schéma simulé minimal pour tester la migration de règlement de crédits.
create schema if not exists auth;

create table if not exists auth.users (
  id uuid primary key
);

create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('test.uid', true), '')::uuid;
$$;

do $$ begin create type public.user_role as enum ('manager','saas_admin','cashier','caissier','employee'); exception when duplicate_object then null; end $$;
do $$ begin create type public.payment_method as enum ('cash','card','cheque','credit','transfer','mobile','avoir'); exception when duplicate_object then null; end $$;
do $$ begin create type public.sale_status as enum ('open','paid','partial','refunded','cancelled'); exception when duplicate_object then null; end $$;

create table public.establishments (
  id uuid primary key default gen_random_uuid(),
  name text not null
);

create table public.profiles (
  id uuid primary key,
  establishment_id uuid,
  role public.user_role
);

create table public.clients (
  id uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id),
  code text not null,
  full_name text not null,
  balance_due numeric(12,2) not null default 0,
  unique (establishment_id, code)
);

create table public.vehicles (
  id uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id),
  client_id uuid not null references public.clients(id),
  plate text not null,
  brand text not null,
  model text not null
);

create table public.sales (
  id uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id),
  client_id uuid,
  vehicle_id uuid,
  reference text not null,
  status public.sale_status not null default 'open',
  total numeric(12,2) not null default 0,
  paid_total numeric(12,2) not null default 0,
  created_at timestamptz not null default now(),
  unique (establishment_id, reference)
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id),
  sale_id uuid not null references public.sales(id) on delete cascade,
  method public.payment_method not null,
  amount numeric(12,2) not null,
  paid_at timestamptz not null default now(),
  received_by uuid
);

create table public.permissions (
  id uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id),
  role public.user_role not null,
  module text not null,
  can_view boolean not null default false,
  can_create boolean not null default false,
  can_edit boolean not null default false,
  can_delete boolean not null default false,
  unique (establishment_id, role, module)
);

create or replace function public.current_establishment_id()
returns uuid language sql stable security definer set search_path = public as $$
  select establishment_id from public.profiles where id = auth.uid();
$$;

create or replace function public.autoplus_current_role()
returns public.user_role language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid();
$$;

create or replace function public.is_saas_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select public.autoplus_current_role() = 'saas_admin';
$$;

do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
grant usage on schema public, auth to anon, authenticated;

-- Comme en Supabase réel : l'authentifié a les droits DML sur les tables métier.
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;