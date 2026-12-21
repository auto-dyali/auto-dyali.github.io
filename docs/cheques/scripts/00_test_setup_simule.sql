-- Schéma simulé complet pour tester l'intégration règlement ↔ chèques ↔ ventes.
create schema if not exists auth;
create table if not exists auth.users (id uuid primary key);
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('test.uid', true), '')::uuid;
$$;
create or replace function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('test.jwt', true), '')::jsonb, '{}'::jsonb);
$$;

create extension if not exists "uuid-ossp";
create extension if not exists pgcrypto;

do $$ begin create type public.user_role as enum ('manager','saas_admin','caissier','cashier','employee'); exception when duplicate_object then null; end $$;
do $$ begin create type public.payment_method as enum ('cash','card','cheque','credit','transfer','avoir'); exception when duplicate_object then null; end $$;
do $$ begin create type public.sale_status as enum ('open','paid','partial','refunded','cancelled'); exception when duplicate_object then null; end $$;

create table public.establishments (id uuid primary key default uuid_generate_v4(), name text not null);
create table public.profiles (id uuid primary key, establishment_id uuid, role public.user_role);
create table public.clients (id uuid primary key default uuid_generate_v4(), establishment_id uuid not null references public.establishments(id), code text, full_name text not null, balance_due numeric(12,2) not null default 0);
create table public.vehicles (id uuid primary key default uuid_generate_v4(), establishment_id uuid not null references public.establishments(id), client_id uuid not null references public.clients(id), plate text not null, brand text not null, model text not null);
create table public.sales (
  id uuid primary key default uuid_generate_v4(),
  establishment_id uuid not null references public.establishments(id),
  client_id uuid references public.clients(id),
  vehicle_id uuid references public.vehicles(id),
  reference text not null,
  status public.sale_status not null default 'open',
  subtotal numeric(12,2) not null default 0,
  discount numeric(12,2) not null default 0,
  tax_total numeric(12,2) not null default 0,
  total numeric(12,2) not null default 0,
  paid_total numeric(12,2) not null default 0,
  created_at timestamptz not null default now(),
  unique (establishment_id, reference)
);
create table public.payments (
  id uuid primary key default uuid_generate_v4(),
  establishment_id uuid not null references public.establishments(id),
  sale_id uuid not null references public.sales(id) on delete cascade,
  method public.payment_method not null,
  amount numeric(12,2) not null,
  paid_at timestamptz not null default now(),
  received_by uuid references auth.users(id) on delete set null
);
create table public.permissions (id uuid primary key default uuid_generate_v4(), establishment_id uuid not null references public.establishments(id), role public.user_role not null, module text not null, can_edit boolean not null default false, unique (establishment_id, role, module));

create or replace function public.current_establishment_id() returns uuid language sql stable security definer set search_path = public as $$
  select establishment_id from public.profiles where id = auth.uid();
$$;
create or replace function public.autoplus_current_role() returns public.user_role language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid();
$$;
create or replace function public.is_saas_admin() returns boolean language sql stable security definer set search_path = public as $$
  select public.autoplus_current_role() = 'saas_admin';
$$;

do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
grant usage on schema public, auth to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;