-- Stub fidèle à la base de Production nxmsqqoflskfajqrqddw (PG 17.11)
-- Reproduit : rôles, types, tables (products SANS updated_at), RLS,
-- fonctions de droit et RPC 0012 en place (cassée : updated_at).
\set ON_ERROR_STOP on

create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;

create type public.stock_move_dir as enum ('in','out','transfer','adjustment');
create type public.user_role as enum ('manager','saas_admin','technician','cashier');

create table public.establishments (
  id uuid primary key default gen_random_uuid(),
  is_active boolean default true,
  suspended_at timestamptz
);
create table public.profiles (
  id uuid primary key default gen_random_uuid(),
  establishment_id uuid references public.establishments(id),
  role public.user_role,
  is_active boolean default true
);
create table public.clients (
  id uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id),
  code text not null,
  full_name text not null,
  phone text, email text, address text, city text,
  notes text,
  balance_due numeric not null default 0,
  created_at timestamptz not null default now(),
  consents jsonb not null default '{}'::jsonb
);
create table public.suppliers (
  id uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id),
  name text not null,
  contact_name text, phone text, email text,
  notes text,
  balance_due numeric not null default 0,
  created_at timestamptz not null default now()
);
create table public.products (
  id uuid primary key default gen_random_uuid(),
  establishment_id uuid not null,
  sku text not null, barcode text, name text not null, category text not null,
  unit text not null default 'unité',
  purchase_price numeric not null default 0, sale_price numeric not null default 0,
  tax_rate numeric not null default 20, min_stock integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  stock integer not null default 0,
  brand text, manufacturer_ref text, oem_ref text, image_url text
);
create table public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  establishment_id uuid not null,
  product_id uuid not null,
  lot_id uuid,
  direction public.stock_move_dir not null,
  quantity numeric not null,
  reference text,
  related_work_order uuid,
  actor_id uuid,
  created_at timestamptz not null default now()
);

create or replace function auth.uid() returns uuid language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
                   (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid
$$;

create or replace function public.must_change_password() returns boolean
  language sql stable as $$ select false $$;

create or replace function public.autoplus_current_role() returns public.user_role
  language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select role from public.profiles where id = auth.uid()
$$;

create or replace function public.is_manager() returns boolean language sql stable as $$
  select coalesce(public.autoplus_current_role() in ('manager','saas_admin'), false)
$$;

create or replace function public.is_saas_admin() returns boolean
  language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select case when auth.uid() is null then false
              else exists (select 1 from public.profiles
                            where id = auth.uid() and role = 'saas_admin' and is_active) end
$$;

create or replace function public.current_establishment_id() returns uuid
  language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select p.establishment_id
    from public.profiles p
    join public.establishments e on e.id = p.establishment_id
   where p.id = auth.uid()
     and coalesce(p.is_active, true)
     and coalesce(e.is_active, true)
     and e.suspended_at is null
$$;

-- RLS identique à Production (rôle public, isolement par établissement)
alter table public.clients enable row level security;
create policy tenant_isolation on public.clients as permissive for all to public
  using (establishment_id = public.current_establishment_id())
  with check (establishment_id = public.current_establishment_id());
create policy password_rotation_required on public.clients as restrictive for all to public
  using (not public.must_change_password()) with check (not public.must_change_password());
create policy clients_saas_admin on public.clients as permissive for all to public
  using (public.is_saas_admin()) with check (public.is_saas_admin());

alter table public.suppliers enable row level security;
create policy tenant_isolation on public.suppliers as permissive for all to public
  using (establishment_id = public.current_establishment_id())
  with check (establishment_id = public.current_establishment_id());
create policy password_rotation_required on public.suppliers as restrictive for all to public
  using (not public.must_change_password()) with check (not public.must_change_password());

grant usage on schema public to anon, authenticated, service_role;
grant select, insert, update on public.clients to authenticated, anon;
grant select, insert, update on public.suppliers to authenticated, anon;
grant select, update on public.products to authenticated, anon;
grant select, insert on public.stock_movements to authenticated, anon;

-- RPC 0012 EXACTEMENT en place en Production (elle référence updated_at,
-- colonne inexistante sur products : elle est donc cassée).
create or replace function public.decrement_product_stock(
  p_product_id uuid,
  p_quantity integer
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_stock integer;
begin
  if not (public.is_manager() or public.is_saas_admin()) then
    raise exception 'Accès refusé : réservé aux managers.';
  end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Quantité invalide : %', p_quantity;
  end if;

  update public.products
     set stock = greatest(coalesce(stock, 0) - p_quantity, 0),
         updated_at = now()
   where id = p_product_id
     and establishment_id = public.current_establishment_id()
  returning stock into v_stock;

  if v_stock is null then
    raise exception 'Produit introuvable dans votre établissement.';
  end if;
end;
$$;

grant execute on function public.decrement_product_stock(uuid, integer) to authenticated;

-- Jeu de données minimal
insert into public.establishments (id) values ('00000000-0000-0000-0000-000000000001');
insert into public.establishments (id) values ('40ea985e-e2b1-402e-a6b3-64cb3b11c624');
insert into public.profiles (id, establishment_id, role, is_active)
values ('c415906e-0231-442b-a165-3dc3f389b52f','00000000-0000-0000-0000-000000000001','saas_admin', true);
insert into public.profiles (id, establishment_id, role, is_active)
values ('a7185d53-4906-4eb5-95a8-b0b457216346','40ea985e-e2b1-402e-a6b3-64cb3b11c624','manager', true);
insert into public.products (establishment_id, sku, name, category, stock)
values ('00000000-0000-0000-0000-000000000001','TEST-1','Produit test','test',40);
