#!/usr/bin/env bash
set -euo pipefail

# Test concurrence local (PostgreSQL temporaire) — reset-compte-pro
# Preuve: verrou advisory par établissement, pas de suppression partielle,
# pas de blocage inter-établissements, rollback isolé sur erreur.
# Aucun Staging/Production touché. Données synthétiques uniquement.

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PG_BIN="/Library/PostgreSQL/18/bin"
PORT="${PGPORT:-55432}"
TMP="${TMPDIR:-/tmp}/reset-concurrency-$$"
DATA="$TMP/data"
LOG="$TMP/postgres.log"
OUT="$TMP/out"
mkdir -p "$OUT"

cleanup() {
  if [ -f "$DATA/postmaster.pid" ]; then
    "$PG_BIN/pg_ctl" -D "$DATA" -m fast stop >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT

echo "== initdb =="
"$PG_BIN/initdb" -D "$DATA" --auth=trust --username=postgres >/dev/null
cat >> "$DATA/postgresql.conf" <<CONF
port = $PORT
listen_addresses = ''
unix_socket_directories = '$TMP'
max_connections = 20
CONF

echo "== start postgres =="
"$PG_BIN/pg_ctl" -D "$DATA" -l "$LOG" -w start >/dev/null

psqlq() { "$PG_BIN/psql" -h "$TMP" -p "$PORT" -U postgres -d reset_test -v ON_ERROR_STOP=1 "$@"; }

"$PG_BIN/createdb" -h "$TMP" -p "$PORT" -U postgres reset_test >/dev/null

echo "== schema stub =="
psqlq <<'SQL'
create extension if not exists pgcrypto;
create schema if not exists auth;
do $$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role; end if;
end $$;
create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

create table public.establishments(id uuid primary key, name text not null, slug text, plan text, is_active boolean default true);
create table public.profiles(id uuid primary key, full_name text, establishment_id uuid references public.establishments(id), role text, is_active boolean default true);
create table public.subscriptions(id uuid primary key default gen_random_uuid(), establishment_id uuid references public.establishments(id), plan_code text, status text);
create table public.permissions(id uuid primary key default gen_random_uuid(), establishment_id uuid references public.establishments(id), role text, module text, can_view boolean default true);
create table public.clients(id uuid primary key, establishment_id uuid not null references public.establishments(id), code text not null, full_name text not null, balance_due numeric default 0);
create table public.products(id uuid primary key, establishment_id uuid not null references public.establishments(id), name text not null, sku text not null, barcode text, sale_price numeric, stock numeric default 0, category text not null default 'piece');
create table public.sales(id uuid primary key, establishment_id uuid not null references public.establishments(id), reference text not null, status text, total numeric);
create table public.sale_items(id uuid primary key, establishment_id uuid not null references public.establishments(id), sale_id uuid not null references public.sales(id) on delete cascade, label text not null, quantity numeric, unit_price numeric);
create table public.payments(id uuid primary key, establishment_id uuid not null references public.establishments(id), sale_id uuid not null references public.sales(id) on delete cascade, method text not null, amount numeric not null);
create table public.stock_movements(id uuid primary key, establishment_id uuid not null references public.establishments(id), product_id uuid references public.products(id), quantity numeric not null, direction text not null, reason text);
create table public.invoices(id uuid primary key, establishment_id uuid not null references public.establishments(id), sale_id uuid references public.sales(id), number text not null, total numeric not null);
create table public.cheques(id uuid primary key, establishment_id uuid not null references public.establishments(id), amount numeric not null, status text);
create table public.cheque_events(id uuid primary key default gen_random_uuid(), establishment_id uuid not null references public.establishments(id), cheque_id uuid not null references public.cheques(id) on delete cascade, kind text not null, note text);
create table public.audit_log(id bigserial primary key, establishment_id uuid, actor_id uuid, action text, entity text, entity_id uuid, payload_json jsonb, created_at timestamptz default now());
create table public.establishment_storage_files(id uuid primary key default gen_random_uuid(), establishment_id uuid not null references public.establishments(id), category text not null, bucket_id text not null, object_path text not null, size_bytes bigint not null, deleted_at timestamptz);

create or replace function public.is_saas_admin() returns boolean language sql stable as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.role='saas_admin')
$$;
SQL

echo "== load migration =="
psqlq -f "$ROOT/supabase/migrations/20261231100000_reset_compte_pro.sql" >/dev/null

echo "== fixtures =="
psqlq <<'SQL'
insert into public.establishments(id,name,slug,plan,is_active) values
 ('aaaaaaaa-0000-0000-0000-000000000001','ZZ_CONC_A','zz-conc-a','standard',true),
 ('bbbbbbbb-0000-0000-0000-000000000001','ZZ_CONC_B','zz-conc-b','standard',true);
insert into public.profiles(id,full_name,establishment_id,role,is_active) values
 ('00000000-0000-0000-0000-000000000099','SA','aaaaaaaa-0000-0000-0000-000000000001','saas_admin',true);
insert into public.subscriptions(establishment_id,plan_code,status) values
 ('aaaaaaaa-0000-0000-0000-000000000001','standard','active'),
 ('bbbbbbbb-0000-0000-0000-000000000001','standard','active');
insert into public.products(id,establishment_id,name,sku,sale_price,stock,category) values
 ('aaaaaaaa-0000-0000-0000-000000000010','aaaaaaaa-0000-0000-0000-000000000001','PA','SKU-A',10,5,'piece'),
 ('bbbbbbbb-0000-0000-0000-000000000010','bbbbbbbb-0000-0000-0000-000000000001','PB','SKU-B',10,5,'piece');
insert into public.clients(id,establishment_id,code,full_name) values
 ('aaaaaaaa-0000-0000-0000-000000000020','aaaaaaaa-0000-0000-0000-000000000001','CA','Client A'),
 ('bbbbbbbb-0000-0000-0000-000000000020','bbbbbbbb-0000-0000-0000-000000000001','CB','Client B');
insert into public.sales(id,establishment_id,reference,status,total) values
 ('aaaaaaaa-0000-0000-0000-000000000030','aaaaaaaa-0000-0000-0000-000000000001','SA1','paid',100),
 ('aaaaaaaa-0000-0000-0000-000000000031','aaaaaaaa-0000-0000-0000-000000000001','SA2','paid',100),
 ('bbbbbbbb-0000-0000-0000-000000000030','bbbbbbbb-0000-0000-0000-000000000001','SB1','paid',100);
insert into public.sale_items(id,establishment_id,sale_id,label,quantity,unit_price) values
 ('aaaaaaaa-0000-0000-0000-000000000040','aaaaaaaa-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000030','L1',1,100),
 ('aaaaaaaa-0000-0000-0000-000000000041','aaaaaaaa-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000031','L2',1,100),
 ('bbbbbbbb-0000-0000-0000-000000000040','bbbbbbbb-0000-0000-0000-000000000001','bbbbbbbb-0000-0000-0000-000000000030','L1',1,100);
insert into public.payments(id,establishment_id,sale_id,method,amount) values
 ('aaaaaaaa-0000-0000-0000-000000000050','aaaaaaaa-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000030','cash',100),
 ('bbbbbbbb-0000-0000-0000-000000000050','bbbbbbbb-0000-0000-0000-000000000001','bbbbbbbb-0000-0000-0000-000000000030','cash',100);
insert into public.cheques(id,establishment_id,amount,status) values
 ('aaaaaaaa-0000-0000-0000-000000000060','aaaaaaaa-0000-0000-0000-000000000001',50,'encaisse');
insert into public.cheque_events(id,establishment_id,cheque_id,kind) values
 ('aaaaaaaa-0000-0000-0000-000000000061','aaaaaaaa-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000060','status_change');
insert into public.establishment_storage_files(id,establishment_id,category,bucket_id,object_path,size_bytes) values
 ('aaaaaaaa-0000-0000-0000-000000000070','aaaaaaaa-0000-0000-0000-000000000001','factures','etablissements','aaaaaaaa-0000-0000-0000-000000000001/factures/f.pdf',10);
SQL

snapshot() {
  local label="$1"
  psqlq -t -A -F '|' -c "select '$label', e.name,
    (select count(*) from public.sales s where s.establishment_id=e.id),
    (select count(*) from public.sale_items si where si.establishment_id=e.id),
    (select count(*) from public.payments p where p.establishment_id=e.id),
    (select count(*) from public.cheques c where c.establishment_id=e.id),
    (select count(*) from public.cheque_events ce where ce.establishment_id=e.id),
    (select count(*) from public.products pr where pr.establishment_id=e.id),
    (select count(*) from public.clients cl where cl.establishment_id=e.id),
    (select count(*) from public.profiles pf where pf.establishment_id=e.id),
    (select count(*) from public.audit_log al where al.establishment_id=e.id and al.action='reset_establishment_operations')
  from public.establishments e order by e.name;" 
}

echo "== SNAPSHOT BEFORE =="
snapshot BEFORE | tee "$OUT/before.txt"

echo "== SCENARIO A: meme etablissement, 2 resets simultanes =="
# trigger de ralentissement pour forcer chevauchement réel
psqlq <<'SQL'
create or replace function public._test_sleep_on_sale_delete() returns trigger language plpgsql as $$
begin
  if current_setting('test.sleep_ms', true) = '500' then
    perform pg_sleep(0.5);
  end if;
  return old;
end $$;
drop trigger if exists trg_test_sleep_sale_delete on public.sales;
create trigger trg_test_sleep_sale_delete before delete on public.sales for each row execute function public._test_sleep_on_sale_delete();
SQL

run_reset() {
  local tag="$1" estab="$2" name="$3" sleepms="$4"
  "$PG_BIN/psql" -h "$TMP" -p "$PORT" -U postgres -d reset_test -v ON_ERROR_STOP=1 -t -A -F '|' > "$OUT/$tag.out" 2> "$OUT/$tag.err" <<SQL
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000099',false);
select set_config('test.sleep_ms','$sleepms',false);
select '$tag', clock_timestamp()::text, (public.admin_reset_establishment('$estab'::uuid,'complet','$name',true)->>'ok');
select '$tag', clock_timestamp()::text, 'DONE';
SQL
}

run_reset A1 aaaaaaaa-0000-0000-0000-000000000001 ZZ_CONC_A 500 &
PID1=$!
run_reset A2 aaaaaaaa-0000-0000-0000-000000000001 ZZ_CONC_A 500 &
PID2=$!
wait $PID1 || true
wait $PID2 || true

echo "--- A1 out ---"; cat "$OUT/A1.out" || true
echo "--- A1 err ---"; cat "$OUT/A1.err" || true
echo "--- A2 out ---"; cat "$OUT/A2.out" || true
echo "--- A2 err ---"; cat "$OUT/A2.err" || true

echo "== SNAPSHOT AFTER A =="
snapshot AFTER_A | tee "$OUT/after_a.txt"

echo "== ASSERT A =="
psqlq <<'SQL'
do $$ declare a_sales int; a_items int; a_pay int; a_cheq int; a_audit int; b_sales int; b_prod int; begin
  select count(*) into a_sales from public.sales where establishment_id='aaaaaaaa-0000-0000-0000-000000000001';
  select count(*) into a_items from public.sale_items where establishment_id='aaaaaaaa-0000-0000-0000-000000000001';
  select count(*) into a_pay from public.payments where establishment_id='aaaaaaaa-0000-0000-0000-000000000001';
  select count(*) into a_cheq from public.cheques where establishment_id='aaaaaaaa-0000-0000-0000-000000000001';
  select count(*) into a_audit from public.audit_log where establishment_id='aaaaaaaa-0000-0000-0000-000000000001' and action='reset_establishment_operations';
  select count(*) into b_sales from public.sales where establishment_id='bbbbbbbb-0000-0000-0000-000000000001';
  select count(*) into b_prod from public.products where establishment_id='bbbbbbbb-0000-0000-0000-000000000001';
  if a_sales<>0 or a_items<>0 or a_pay<>0 or a_cheq<>0 then raise exception 'A_NOT_CLEAN % % % %',a_sales,a_items,a_pay,a_cheq; end if;
  if a_audit < 1 then raise exception 'A_AUDIT_MISSING %', a_audit; end if;
  if b_sales<>1 or b_prod<>1 then raise exception 'A_TOUCHED_B % %', b_sales,b_prod; end if;
  raise notice 'SCENARIO_A_OK audit=% (2 appels concurrents meme etablissement, etat final coherent, B intact)', a_audit;
end $$;
SQL

echo "== SCENARIO B: etablissements differents en parallele =="
# re-seed
psqlq <<'SQL'
insert into public.sales(id,establishment_id,reference,status,total) values
 ('aaaaaaaa-0000-0000-0000-000000000032','aaaaaaaa-0000-0000-0000-000000000001','SA3','paid',100),
 ('bbbbbbbb-0000-0000-0000-000000000031','bbbbbbbb-0000-0000-0000-000000000001','SB2','paid',100);
insert into public.sale_items(id,establishment_id,sale_id,label,quantity,unit_price) values
 ('aaaaaaaa-0000-0000-0000-000000000042','aaaaaaaa-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000032','L3',1,100),
 ('bbbbbbbb-0000-0000-0000-000000000041','bbbbbbbb-0000-0000-0000-000000000001','bbbbbbbb-0000-0000-0000-000000000031','L2',1,100);
SQL

run_reset B1 aaaaaaaa-0000-0000-0000-000000000001 ZZ_CONC_A 500 &
PID1=$!
run_reset B2 bbbbbbbb-0000-0000-0000-000000000001 ZZ_CONC_B 500 &
PID2=$!
wait $PID1 || true
wait $PID2 || true

echo "--- B1 out ---"; cat "$OUT/B1.out" || true
echo "--- B2 out ---"; cat "$OUT/B2.out" || true
echo "--- B1 err ---"; cat "$OUT/B1.err" || true
echo "--- B2 err ---"; cat "$OUT/B2.err" || true

echo "== SNAPSHOT AFTER B =="
snapshot AFTER_B | tee "$OUT/after_b.txt"

echo "== ASSERT B =="
psqlq <<'SQL'
do $$ declare a_sales int; b_sales int; a_prod int; b_prod int; b_cli int; b_sub int; begin
  select count(*) into a_sales from public.sales where establishment_id='aaaaaaaa-0000-0000-0000-000000000001';
  select count(*) into b_sales from public.sales where establishment_id='bbbbbbbb-0000-0000-0000-000000000001';
  select count(*) into a_prod from public.products where establishment_id='aaaaaaaa-0000-0000-0000-000000000001';
  select count(*) into b_prod from public.products where establishment_id='bbbbbbbb-0000-0000-0000-000000000001';
  select count(*) into b_cli from public.clients where establishment_id='bbbbbbbb-0000-0000-0000-000000000001';
  select count(*) into b_sub from public.subscriptions where establishment_id='bbbbbbbb-0000-0000-0000-000000000001';
  if a_sales<>0 or b_sales<>0 then raise exception 'B_NOT_CLEAN % %',a_sales,b_sales; end if;
  if a_prod<>1 or b_prod<>1 or b_cli<>1 or b_sub<>1 then raise exception 'B_CONSERVATION_FAIL % % % %',a_prod,b_prod,b_cli,b_sub; end if;
  raise notice 'SCENARIO_B_OK (deux etablissements differents en parallele, isoles)';
end $$;
SQL

echo "== SCENARIO C: erreur sur A pendant concurrence avec B =="
# re-seed
psqlq <<'SQL'
insert into public.sales(id,establishment_id,reference,status,total) values
 ('aaaaaaaa-0000-0000-0000-000000000033','aaaaaaaa-0000-0000-0000-000000000001','SA4','paid',100),
 ('bbbbbbbb-0000-0000-0000-000000000032','bbbbbbbb-0000-0000-0000-000000000001','SB3','paid',100);
insert into public.sale_items(id,establishment_id,sale_id,label,quantity,unit_price) values
 ('aaaaaaaa-0000-0000-0000-000000000043','aaaaaaaa-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000033','L4',1,100),
 ('bbbbbbbb-0000-0000-0000-000000000042','bbbbbbbb-0000-0000-0000-000000000001','bbbbbbbb-0000-0000-0000-000000000032','L3',1,100);
create or replace function public._test_fail_delete_sales_a() returns trigger language plpgsql as $$
begin
  if old.establishment_id='aaaaaaaa-0000-0000-0000-000000000001'::uuid and current_setting('test.fail_a', true)='1' then
    raise exception 'ECHEC_FORCE_CONCURRENCE';
  end if;
  return old;
end $$;
drop trigger if exists trg_test_fail_a on public.sales;
create trigger trg_test_fail_a before delete on public.sales for each row execute function public._test_fail_delete_sales_a();
SQL

# C1: A échoue (trigger), C2: B réussit en parallèle
(
  "$PG_BIN/psql" -h "$TMP" -p "$PORT" -U postgres -d reset_test -v ON_ERROR_STOP=1 -t -A -F '|' > "$OUT/C1.out" 2> "$OUT/C1.err" <<'SQL'
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000099',false);
select set_config('test.sleep_ms','500',false);
select set_config('test.fail_a','1',false);
select 'C1', clock_timestamp()::text, (public.admin_reset_establishment('aaaaaaaa-0000-0000-0000-000000000001'::uuid,'complet','ZZ_CONC_A',true)->>'ok');
SQL
) &
PID1=$!
run_reset C2 bbbbbbbb-0000-0000-0000-000000000001 ZZ_CONC_B 100 &
PID2=$!
wait $PID1 || true
wait $PID2 || true

echo "--- C1 out ---"; cat "$OUT/C1.out" || true
echo "--- C1 err ---"; cat "$OUT/C1.err" || true
echo "--- C2 out ---"; cat "$OUT/C2.out" || true
echo "--- C2 err ---"; cat "$OUT/C2.err" || true

echo "== SNAPSHOT AFTER C =="
snapshot AFTER_C | tee "$OUT/after_c.txt"

echo "== ASSERT C =="
psqlq <<'SQL'
do $$ declare a_sales int; b_sales int; b_prod int; a_prod int; begin
  select count(*) into a_sales from public.sales where establishment_id='aaaaaaaa-0000-0000-0000-000000000001';
  select count(*) into b_sales from public.sales where establishment_id='bbbbbbbb-0000-0000-0000-000000000001';
  select count(*) into b_prod from public.products where establishment_id='bbbbbbbb-0000-0000-0000-000000000001';
  select count(*) into a_prod from public.products where establishment_id='aaaaaaaa-0000-0000-0000-000000000001';
  if a_sales<>1 then raise exception 'C_A_NOT_ROLLED_BACK %', a_sales; end if;
  if b_sales<>0 then raise exception 'C_B_NOT_RESET %', b_sales; end if;
  if b_prod<>1 or a_prod<>1 then raise exception 'C_CONSERVATION_FAIL % %', a_prod,b_prod; end if;
  raise notice 'SCENARIO_C_OK (A rollback erreur, B reset OK, verrou libere)';
end $$;
SQL

echo "== SCENARIO D: meme etablissement, factures archivables, 2 resets concurrents (repete) ==" 
psqlq <<'SQL'
-- nettoyage trigger d'echec
drop trigger if exists trg_test_fail_a on public.sales;
drop function if exists public._test_fail_delete_sales_a();
-- s'assurer qu'il n'y a pas de residu
delete from public.audit_log;
delete from public.commercial_documents_archive;
SQL

for REP in 1 2 3; do
  echo "-- repetition $REP --"
  psqlq <<SQL
  delete from public.payments where establishment_id in ('aaaaaaaa-0000-0000-0000-000000000001','bbbbbbbb-0000-0000-0000-000000000001');
  delete from public.sale_items where establishment_id in ('aaaaaaaa-0000-0000-0000-000000000001','bbbbbbbb-0000-0000-0000-000000000001');
  delete from public.invoices where establishment_id in ('aaaaaaaa-0000-0000-0000-000000000001','bbbbbbbb-0000-0000-0000-000000000001');
  delete from public.sales where establishment_id in ('aaaaaaaa-0000-0000-0000-000000000001','bbbbbbbb-0000-0000-0000-000000000001');
  delete from public.audit_log;
  delete from public.commercial_documents_archive;
  insert into public.sales(id,establishment_id,reference,status,total) values
   ('aaaaaaaa-0000-0000-0000-0000000000a$REP','aaaaaaaa-0000-0000-0000-000000000001','SAD$REP-1','paid',100),
   ('aaaaaaaa-0000-0000-0000-0000000000b$REP','aaaaaaaa-0000-0000-0000-000000000001','SAD$REP-2','paid',200),
   ('bbbbbbbb-0000-0000-0000-0000000000a$REP','bbbbbbbb-0000-0000-0000-000000000001','SBD$REP-1','paid',100);
  insert into public.sale_items(id,establishment_id,sale_id,label,quantity,unit_price) values
   ('aaaaaaaa-0000-0000-0000-0000000000c$REP','aaaaaaaa-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-0000000000a$REP','L1',1,100),
   ('aaaaaaaa-0000-0000-0000-0000000000d$REP','aaaaaaaa-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-0000000000b$REP','L2',1,200),
   ('bbbbbbbb-0000-0000-0000-0000000000c$REP','bbbbbbbb-0000-0000-0000-000000000001','bbbbbbbb-0000-0000-0000-0000000000a$REP','LB',1,100);
  insert into public.payments(id,establishment_id,sale_id,method,amount) values
   ('aaaaaaaa-0000-0000-0000-0000000000e$REP','aaaaaaaa-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-0000000000a$REP','cash',100),
   ('bbbbbbbb-0000-0000-0000-0000000000e$REP','bbbbbbbb-0000-0000-0000-000000000001','bbbbbbbb-0000-0000-0000-0000000000a$REP','cash',100);
  insert into public.invoices(id,establishment_id,sale_id,number,total) values
   ('aaaaaaaa-0000-0000-0000-0000000000f$REP','aaaaaaaa-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-0000000000a$REP','INV-A$REP-1',100),
   ('aaaaaaaa-0000-0000-0000-0000000001f$REP','aaaaaaaa-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-0000000000b$REP','INV-A$REP-2',200),
   ('bbbbbbbb-0000-0000-0000-0000000000f$REP','bbbbbbbb-0000-0000-0000-000000000001','bbbbbbbb-0000-0000-0000-0000000000a$REP','INV-B$REP-1',100);
SQL

  run_reset D${REP}a aaaaaaaa-0000-0000-0000-000000000001 ZZ_CONC_A 300 &
  PID1=$!
  run_reset D${REP}b aaaaaaaa-0000-0000-0000-000000000001 ZZ_CONC_A 300 &
  PID2=$!
  wait $PID1 || true
  wait $PID2 || true

  echo "--- D${REP}a out ---"; cat "$OUT/D${REP}a.out" || true
  echo "--- D${REP}a err ---"; cat "$OUT/D${REP}a.err" || true
  echo "--- D${REP}b out ---"; cat "$OUT/D${REP}b.out" || true
  echo "--- D${REP}b err ---"; cat "$OUT/D${REP}b.err" || true

  echo "== SNAPSHOT AFTER D$REP =="
  snapshot AFTER_D$REP | tee "$OUT/after_d$REP.txt"

  echo "== ASSERT D$REP =="
  psqlq <<SQL
  do \$\$ declare
    a_sales int; a_inv int; b_sales int; b_inv int; b_prod int;
    arch_a int; arch_b int; arch_total int; dupes int; null_payload int; bad_estab int; a_audit int;
  begin
    select count(*) into a_sales from public.sales where establishment_id='aaaaaaaa-0000-0000-0000-000000000001';
    select count(*) into a_inv from public.invoices where establishment_id='aaaaaaaa-0000-0000-0000-000000000001';
    select count(*) into b_sales from public.sales where establishment_id='bbbbbbbb-0000-0000-0000-000000000001';
    select count(*) into b_inv from public.invoices where establishment_id='bbbbbbbb-0000-0000-0000-000000000001';
    select count(*) into b_prod from public.products where establishment_id='bbbbbbbb-0000-0000-0000-000000000001';
    select count(*) into arch_a from public.commercial_documents_archive where establishment_id='aaaaaaaa-0000-0000-0000-000000000001' and doc_type='invoice';
    select count(*) into arch_b from public.commercial_documents_archive where establishment_id='bbbbbbbb-0000-0000-0000-000000000001' and doc_type='invoice';
    select count(*) into arch_total from public.commercial_documents_archive where doc_type='invoice';
    select count(*) into dupes from (select doc_type,doc_id,count(*) c from public.commercial_documents_archive group by doc_type,doc_id having count(*)>1) t;
    select count(*) into null_payload from public.commercial_documents_archive where payload is null or payload='null'::jsonb;
    select count(*) into bad_estab from public.commercial_documents_archive a left join public.establishments e on e.id=a.establishment_id where e.id is null;
    select count(*) into a_audit from public.audit_log where establishment_id='aaaaaaaa-0000-0000-0000-000000000001' and action='reset_establishment_operations';
    if a_sales<>0 or a_inv<>0 then raise exception 'D${REP}_A_NOT_CLEAN sales=% inv=%',a_sales,a_inv; end if;
    if b_sales<>1 or b_inv<>1 or b_prod<>1 then raise exception 'D${REP}_B_TOUCHED sales=% inv=% prod=%',b_sales,b_inv,b_prod; end if;
    if arch_a<>2 then raise exception 'D${REP}_ARCHIVE_A_EXPECT_2 got=%',arch_a; end if;
    if arch_b<>0 then raise exception 'D${REP}_ARCHIVE_B_TOUCHED %',arch_b; end if;
    if arch_total<>2 then raise exception 'D${REP}_ARCHIVE_TOTAL %',arch_total; end if;
    if dupes<>0 then raise exception 'D${REP}_ARCHIVE_DUPES %',dupes; end if;
    if null_payload<>0 then raise exception 'D${REP}_NULL_PAYLOAD %',null_payload; end if;
    if bad_estab<>0 then raise exception 'D${REP}_BAD_ESTAB %',bad_estab; end if;
    if a_audit < 1 then raise exception 'D${REP}_AUDIT_MISSING %',a_audit; end if;
    raise notice 'SCENARIO_D${REP}_OK archive_a=% archive_total=% audit=% (chaque facture archivee 1 fois, B intact)', arch_a, arch_total, a_audit;
  end \$\$;
SQL

done

echo "== DONE =="
echo "RESULT=PASS"
