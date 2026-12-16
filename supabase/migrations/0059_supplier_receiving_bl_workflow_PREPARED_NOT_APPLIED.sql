-- 0059_supplier_receiving_bl_workflow_PREPARED_NOT_APPLIED.sql
-- Achats fournisseurs / Bons de livraison / Réceptions (transactionnel, anti-doublon).
-- NON DESTRUCTIF. Réutilise purchase_orders / purchase_order_items / stock_movements.
-- Ne pas appliquer en Production sans GO explicite.
-- Correctif intégrité/sécurité: vérif BL/PO/établissement, quantités, grants, transaction unique.

begin;

-- ---------------------------------------------------------------------------
-- 1) Bons de livraison fournisseur (BL)
-- ---------------------------------------------------------------------------
create table if not exists public.supplier_delivery_notes (
  id uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id) on delete cascade,
  supplier_id uuid not null references public.suppliers(id) on delete restrict,
  purchase_order_id uuid references public.purchase_orders(id) on delete set null,
  internal_reference text not null,
  supplier_reference text,
  document_date date,
  received_at timestamptz,
  status text not null default 'enregistre' check (status in ('enregistre','controle','valide','refuse','annule')),
  barcode_value text,
  source_document_url text,
  notes text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (establishment_id, internal_reference)
);

create index if not exists supplier_delivery_notes_establishment_id_idx on public.supplier_delivery_notes(establishment_id);
create index if not exists supplier_delivery_notes_supplier_id_idx on public.supplier_delivery_notes(supplier_id);
create index if not exists supplier_delivery_notes_po_id_idx on public.supplier_delivery_notes(purchase_order_id);

-- Doublon document fournisseur (même fournisseur + même référence fournisseur) bloqué quand référence renseignée.
create unique index if not exists supplier_delivery_notes_supplier_ref_uidx
  on public.supplier_delivery_notes(establishment_id, supplier_id, supplier_reference)
  where supplier_reference is not null and btrim(supplier_reference) <> '';

create table if not exists public.supplier_delivery_note_items (
  id uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id) on delete cascade,
  delivery_note_id uuid not null references public.supplier_delivery_notes(id) on delete cascade,
  purchase_order_item_id uuid references public.purchase_order_items(id) on delete set null,
  product_id uuid references public.products(id) on delete set null,
  label text not null,
  supplier_sku text,
  ean text,
  quantity_ordered numeric not null default 0,
  quantity_delivered numeric not null default 0 check (quantity_delivered >= 0),
  quantity_accepted numeric not null default 0 check (quantity_accepted >= 0),
  quantity_rejected numeric not null default 0 check (quantity_rejected >= 0),
  unit_price numeric,
  discrepancy_status text not null default 'a_controler'
    check (discrepancy_status in ('a_controler','conforme','partiel','manquant','surplus','incorrect','endommage','inconnu')),
  notes text,
  created_at timestamptz not null default now()
);

create index if not exists supplier_delivery_note_items_note_idx on public.supplier_delivery_note_items(delivery_note_id);
create index if not exists supplier_delivery_note_items_product_idx on public.supplier_delivery_note_items(product_id);

-- ---------------------------------------------------------------------------
-- 2) Réceptions (validation = entrée stock). Anti double comptage.
-- ---------------------------------------------------------------------------
create table if not exists public.supplier_receptions (
  id uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id) on delete cascade,
  supplier_id uuid not null references public.suppliers(id) on delete restrict,
  purchase_order_id uuid references public.purchase_orders(id) on delete set null,
  delivery_note_id uuid references public.supplier_delivery_notes(id) on delete set null,
  status text not null default 'brouillon' check (status in ('brouillon','validee','annulee')),
  received_at timestamptz not null default now(),
  validated_at timestamptz,
  received_by uuid references public.profiles(id) on delete set null,
  validated_by uuid references public.profiles(id) on delete set null,
  notes text,
  created_at timestamptz not null default now(),
  unique (delivery_note_id) -- une réception validée par BL (anti double traitement simple)
);

-- Autoriser plusieurs BL sans réception en autorisant NULL delivery_note_id (unique ignore NULL) ;
-- pour les réceptions sans BL, l'unicité est gérée par id.

create index if not exists supplier_receptions_establishment_id_idx on public.supplier_receptions(establishment_id);
create index if not exists supplier_receptions_po_id_idx on public.supplier_receptions(purchase_order_id);

create table if not exists public.supplier_reception_items (
  id uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id) on delete cascade,
  reception_id uuid not null references public.supplier_receptions(id) on delete cascade,
  delivery_note_item_id uuid references public.supplier_delivery_note_items(id) on delete set null,
  purchase_order_item_id uuid references public.purchase_order_items(id) on delete set null,
  product_id uuid references public.products(id) on delete set null,
  quantity_received numeric not null check (quantity_received > 0),
  stock_movement_id uuid references public.stock_movements(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (reception_id, delivery_note_item_id) -- empêche double comptage de la même ligne BL
);

create index if not exists supplier_reception_items_reception_idx on public.supplier_reception_items(reception_id);
create index if not exists supplier_reception_items_product_idx on public.supplier_reception_items(product_id);

-- ---------------------------------------------------------------------------
-- 3) RLS + GRANTS
-- ---------------------------------------------------------------------------
alter table public.supplier_delivery_notes enable row level security;
alter table public.supplier_delivery_note_items enable row level security;
alter table public.supplier_receptions enable row level security;
alter table public.supplier_reception_items enable row level security;

drop policy if exists supplier_delivery_notes_tenant on public.supplier_delivery_notes;
create policy supplier_delivery_notes_tenant on public.supplier_delivery_notes
  for all to authenticated
  using (establishment_id = public.current_establishment_id())
  with check (establishment_id = public.current_establishment_id());

drop policy if exists supplier_delivery_note_items_tenant on public.supplier_delivery_note_items;
create policy supplier_delivery_note_items_tenant on public.supplier_delivery_note_items
  for all to authenticated
  using (establishment_id = public.current_establishment_id())
  with check (establishment_id = public.current_establishment_id());

drop policy if exists supplier_receptions_tenant on public.supplier_receptions;
create policy supplier_receptions_tenant on public.supplier_receptions
  for all to authenticated
  using (establishment_id = public.current_establishment_id())
  with check (establishment_id = public.current_establishment_id());

drop policy if exists supplier_reception_items_tenant on public.supplier_reception_items;
create policy supplier_reception_items_tenant on public.supplier_reception_items
  for all to authenticated
  using (establishment_id = public.current_establishment_id())
  with check (establishment_id = public.current_establishment_id());

revoke all on public.supplier_delivery_notes from anon;
revoke all on public.supplier_delivery_note_items from anon;
revoke all on public.supplier_receptions from anon;
revoke all on public.supplier_reception_items from anon;
grant select, insert, update, delete on public.supplier_delivery_notes to authenticated;
grant select, insert, update, delete on public.supplier_delivery_note_items to authenticated;
grant select, insert, update, delete on public.supplier_receptions to authenticated;
grant select, insert, update, delete on public.supplier_reception_items to authenticated;

-- ---------------------------------------------------------------------------
-- 4) RPC transactionnelle de réception (entrée stock UNIQUEMENT ici)
-- ---------------------------------------------------------------------------
create or replace function public.receive_purchase_order(
  p_purchase_order_id uuid,
  p_delivery_note_id uuid default null,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_profile record;
  v_po record;
  v_dn record;
  v_reception_id uuid;
  v_item record;
  v_remaining numeric;
  v_received_total int := 0;
  v_all_received boolean := true;
begin
  if v_uid is null then
    raise exception 'Authentification requise.';
  end if;

  select p.establishment_id, p.role, p.is_active
    into v_profile
    from public.profiles p
   where p.id = v_uid
   limit 1;

  if v_profile is null or v_profile.is_active is not true then
    raise exception 'Profil inactif ou introuvable.';
  end if;
  if v_profile.role not in ('manager','saas_admin','employee') then
    raise exception 'Rôle non autorisé pour la réception.';
  end if;

  select * into v_po
    from public.purchase_orders
   where id = p_purchase_order_id
     and establishment_id = v_profile.establishment_id
   for update;

  if v_po is null then
    raise exception 'Bon de commande introuvable pour cet établissement.';
  end if;
  if v_po.status = 'cancelled' then
    raise exception 'Commande annulée: réception impossible.';
  end if;

  -- Validation BL: même établissement + même BC + même fournisseur
  if p_delivery_note_id is not null then
    select * into v_dn
      from public.supplier_delivery_notes
     where id = p_delivery_note_id
     for update;
    if v_dn is null then
      raise exception 'Bon de livraison introuvable.';
    end if;
    if v_dn.establishment_id <> v_profile.establishment_id then
      raise exception 'Bon de livraison hors établissement (refusé).';
    end if;
    if v_dn.purchase_order_id is distinct from v_po.id then
      raise exception 'Bon de livraison non lié à ce bon de commande (refusé).';
    end if;
    if v_dn.supplier_id <> v_po.supplier_id then
      raise exception 'Fournisseur du BL incohérent avec la commande.';
    end if;
    if exists (select 1 from public.supplier_receptions r where r.delivery_note_id = p_delivery_note_id and r.status = 'validee') then
      raise exception 'Ce bon de livraison a déjà été réceptionné (doublon refusé).';
    end if;
    -- Sécurité: une réception liée à un BL doit passer par le chemin détaillé (v2) avec lignes.
    raise exception 'Réception avec BL: utilisez receive_purchase_order_v2 avec lignes détaillées (fallback interdit).';
  end if;

  insert into public.supplier_receptions (
    establishment_id, supplier_id, purchase_order_id, delivery_note_id,
    status, received_at, validated_at, received_by, validated_by, notes
  ) values (
    v_po.establishment_id, v_po.supplier_id, v_po.id, p_delivery_note_id,
    'validee', now(), now(), v_uid, v_uid, p_notes
  ) returning id into v_reception_id;

  for v_item in
    select poi.id, poi.product_id, poi.quantity, coalesce(poi.received_quantity,0) as received_quantity
      from public.purchase_order_items poi
     where poi.purchase_order_id = v_po.id
       and poi.establishment_id = v_po.establishment_id
     for update
  loop
    if v_item.received_quantity < 0 or v_item.received_quantity > v_item.quantity then
      raise exception 'Quantité reçue incohérente sur une ligne.';
    end if;
    v_remaining := greatest(0, v_item.quantity - v_item.received_quantity);
    if v_remaining > 0 then
      v_received_total := v_received_total + 1;

      insert into public.supplier_reception_items (
        establishment_id, reception_id, purchase_order_item_id, product_id, quantity_received
      ) values (
        v_po.establishment_id, v_reception_id, v_item.id, v_item.product_id, v_remaining
      );

      update public.purchase_order_items
         set received_quantity = v_item.quantity
       where id = v_item.id;

      if v_item.product_id is not null then
        -- Vérifie appartenance produit au même établissement
        if not exists (select 1 from public.products pr where pr.id = v_item.product_id and pr.establishment_id = v_po.establishment_id) then
          raise exception 'Produit hors établissement (refusé).';
        end if;
        insert into public.stock_movements (
          establishment_id, product_id, direction, quantity, reference, actor_id
        ) values (
          v_po.establishment_id, v_item.product_id, 'in', v_remaining, v_po.reference, v_uid
        );

        update public.products
           set stock = coalesce(stock,0) + v_remaining
         where id = v_item.product_id
           and establishment_id = v_po.establishment_id;
      end if;
    end if;
  end loop;

  select exists(
    select 1 from public.purchase_order_items poi
     where poi.purchase_order_id = v_po.id
       and coalesce(poi.received_quantity,0) < poi.quantity
  ) into v_all_received;

  update public.purchase_orders
     set status = case when v_all_received then 'partially_received'::public.po_status else 'received'::public.po_status end,
         received_at = case when v_all_received then null else now() end
   where id = v_po.id;

  return jsonb_build_object(
    'ok', true,
    'reception_id', v_reception_id,
    'lines_received', v_received_total,
    'po_status', case when v_all_received then 'partially_received'::public.po_status else 'received'::public.po_status end
  );
end;
$$;

revoke all on function public.receive_purchase_order(uuid, uuid, text) from public;
revoke execute on function public.receive_purchase_order(uuid, uuid, text) from anon;
revoke execute on function public.receive_purchase_order(uuid, uuid, text) from authenticated;
grant execute on function public.receive_purchase_order(uuid, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5) Avoirs fournisseurs (crédit fournisseur) — retours partiels/totaux
-- ---------------------------------------------------------------------------
create table if not exists public.supplier_credit_notes (
  id uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id) on delete cascade,
  supplier_id uuid not null references public.suppliers(id) on delete restrict,
  supplier_return_id uuid references public.supplier_returns(id) on delete set null,
  supplier_invoice_id uuid references public.supplier_invoices(id) on delete set null,
  number text not null,
  credit_date date not null default current_date,
  amount_ht numeric not null default 0 check (amount_ht >= 0),
  vat_amount numeric not null default 0 check (vat_amount >= 0),
  amount_ttc numeric not null default 0 check (amount_ttc >= 0),
  amount_used numeric not null default 0 check (amount_used >= 0),
  status text not null default 'en_attente' check (status in ('en_attente','recu','valide','utilise_partiellement','utilise_totalement','rembourse','conteste','annule')),
  notes text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (establishment_id, number)
);

create index if not exists supplier_credit_notes_establishment_id_idx on public.supplier_credit_notes(establishment_id);
create index if not exists supplier_credit_notes_supplier_id_idx on public.supplier_credit_notes(supplier_id);

alter table public.supplier_credit_notes enable row level security;
drop policy if exists supplier_credit_notes_tenant on public.supplier_credit_notes;
create policy supplier_credit_notes_tenant on public.supplier_credit_notes
  for all to authenticated
  using (establishment_id = public.current_establishment_id())
  with check (establishment_id = public.current_establishment_id());

revoke all on public.supplier_credit_notes from anon;
grant select, insert, update, delete on public.supplier_credit_notes to authenticated;

-- ---------------------------------------------------------------------------
-- 6) Validation retour fournisseur (sortie stock transactionnelle, anti-doublon)
-- Correctif compatibilité: 0020 définit supplier_returns.status sans 'valide'.
-- Élargissement contrainte de façon non destructive (idempotente).
-- ---------------------------------------------------------------------------
do $$ begin
  if exists (
    select 1 from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname='public' and t.relname='supplier_returns' and c.conname='supplier_returns_status_check'
  ) then
    alter table public.supplier_returns drop constraint supplier_returns_status_check;
  end if;
  alter table public.supplier_returns add constraint supplier_returns_status_check
    check (status in ('en_attente','expedie','valide','rembourse','annule'));
end $$;

create or replace function public.validate_supplier_return(p_return_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_profile record;
  v_ret record;
  v_item record;
  v_moved int := 0;
  v_product record;
  v_current_stock numeric;
begin
  if v_uid is null then raise exception 'Authentification requise.'; end if;
  if p_return_id is null then raise exception 'Identifiant retour requis.'; end if;
  select p.establishment_id, p.role, p.is_active into v_profile
    from public.profiles p where p.id = v_uid limit 1;
  if v_profile is null or v_profile.is_active is not true then raise exception 'Profil inactif ou introuvable.'; end if;
  if v_profile.role not in ('manager','saas_admin') then raise exception 'Rôle non autorisé.'; end if;

  select * into v_ret from public.supplier_returns
   where id = p_return_id and establishment_id = v_profile.establishment_id
   for update;
  if v_ret is null then raise exception 'Retour introuvable.'; end if;
  if v_ret.status = 'valide' then
    return jsonb_build_object('ok', true, 'already_validated', true, 'moved_lines', 0);
  end if;

  -- Vérifier rattachements fournisseur/commande au même établissement
  if v_ret.supplier_id is not null then
    if not exists (select 1 from public.suppliers s where s.id = v_ret.supplier_id and s.establishment_id = v_ret.establishment_id) then
      raise exception 'Fournisseur hors établissement (refusé).';
    end if;
  end if;
  if v_ret.purchase_order_id is not null then
    if not exists (select 1 from public.purchase_orders po where po.id = v_ret.purchase_order_id and po.establishment_id = v_ret.establishment_id) then
      raise exception 'Commande hors établissement (refusé).';
    end if;
  end if;

  for v_item in
    select sri.id, sri.product_id, sri.quantity
      from public.supplier_return_items sri
     where sri.return_id = v_ret.id and sri.establishment_id = v_ret.establishment_id
     for update
  loop
    if v_item.product_id is null then continue; end if;
    if coalesce(v_item.quantity,0) <= 0 then raise exception 'Quantité retour invalide.'; end if;

    select * into v_product
      from public.products pr
     where pr.id = v_item.product_id
       and pr.establishment_id = v_ret.establishment_id
     for update;
    if v_product is null then
      raise exception 'Produit hors établissement ou introuvable (refusé).';
    end if;

    -- Idempotence PAR LIGNE de retour: on ne bloque pas deux lignes différentes du même retour.
    -- Référence par ligne (pas de colonne reason dans stock_movements).
    if exists (
      select 1 from public.stock_movements sm
       where sm.establishment_id = v_ret.establishment_id
         and sm.product_id = v_item.product_id
         and sm.direction = 'out'
         and sm.reference = (v_ret.reference || '#RETLINE:' || v_item.id::text)
    ) then
      continue; -- déjà appliquée pour CETTE ligne
    end if;

    v_current_stock := coalesce(v_product.stock, 0);
    if v_current_stock < v_item.quantity then
      raise exception 'Stock insuffisant pour le retour (produit %, stock %, demandé %).', v_product.name, v_current_stock, v_item.quantity;
    end if;

    insert into public.stock_movements (establishment_id, product_id, direction, quantity, reference, actor_id)
    values (v_ret.establishment_id, v_item.product_id, 'out', v_item.quantity, (v_ret.reference || '#RETLINE:' || v_item.id::text), v_uid);

    update public.products
       set stock = coalesce(stock,0) - v_item.quantity
     where id = v_item.product_id and establishment_id = v_ret.establishment_id;
    v_moved := v_moved + 1;
  end loop;

  update public.supplier_returns set status = 'valide' where id = v_ret.id;
  return jsonb_build_object('ok', true, 'already_validated', false, 'moved_lines', v_moved);
end;
$$;

revoke all on function public.validate_supplier_return(uuid) from public;
revoke execute on function public.validate_supplier_return(uuid) from anon;
revoke execute on function public.validate_supplier_return(uuid) from authenticated;
grant execute on function public.validate_supplier_return(uuid) to authenticated;

-- Garde-fou avoir: montant utilisé ne peut pas dépasser le montant TTC
do $$ begin
  if not exists (
    select 1 from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname='public' and t.relname='supplier_credit_notes' and c.conname='supplier_credit_notes_used_le_ttc'
  ) then
    alter table public.supplier_credit_notes
      add constraint supplier_credit_notes_used_le_ttc check (amount_used <= amount_ttc);
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 7) Extension: lignes BL détaillées + réception par lignes (accepté/refusé)
-- ---------------------------------------------------------------------------
alter table public.supplier_delivery_note_items
  add column if not exists unit_price_ht numeric,
  add column if not exists tva_rate numeric default 0,
  add column if not exists anomaly_comment text,
  add column if not exists is_damaged boolean not null default false;

alter table public.supplier_reception_items
  add column if not exists quantity_refused numeric not null default 0 check (quantity_refused >= 0),
  add column if not exists quantity_damaged numeric not null default 0 check (quantity_damaged >= 0),
  add column if not exists anomaly_comment text;

-- Usage des avoirs (historique, anti-dépassement, anti-doublon)
create table if not exists public.supplier_credit_note_usages (
  id uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id) on delete cascade,
  credit_note_id uuid not null references public.supplier_credit_notes(id) on delete cascade,
  supplier_invoice_id uuid references public.supplier_invoices(id) on delete set null,
  amount numeric not null check (amount > 0),
  usage_type text not null default 'utilisation' check (usage_type in ('utilisation','remboursement')),
  note text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists supplier_credit_note_usages_cn_idx on public.supplier_credit_note_usages(credit_note_id);
alter table public.supplier_credit_note_usages enable row level security;
drop policy if exists supplier_credit_note_usages_tenant on public.supplier_credit_note_usages;
create policy supplier_credit_note_usages_tenant on public.supplier_credit_note_usages
  for all to authenticated
  using (establishment_id = public.current_establishment_id())
  with check (establishment_id = public.current_establishment_id());

revoke all on public.supplier_credit_note_usages from anon;
grant select, insert, update, delete on public.supplier_credit_note_usages to authenticated;

-- RPC v2: réception par lignes (accepté/refusé/endommagé). Seules les quantités acceptées entrent en stock.
-- p_lines: [{ "purchase_order_item_id": uuid, "delivery_note_item_id": uuid|null, "accepted": number, "refused": number, "damaged": number, "comment": text }]
create or replace function public.receive_purchase_order_v2(
  p_purchase_order_id uuid,
  p_delivery_note_id uuid default null,
  p_notes text default null,
  p_lines jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_profile record;
  v_po record;
  v_dn record;
  v_reception_id uuid;
  v_line jsonb;
  v_poi record;
  v_dni record;
  v_dni_id uuid;
  v_accepted numeric;
  v_refused numeric;
  v_damaged numeric;
  v_remaining numeric;
  v_received_total int := 0;
  v_all_done boolean := true;
  v_seen_poi jsonb := '{}'::jsonb;
  v_seen_dni jsonb := '{}'::jsonb;
  v_poi_key text;
  v_dni_key text;
  v_cumul numeric;
  v_product record;
begin
  if v_uid is null then raise exception 'Authentification requise.'; end if;
  select p.establishment_id, p.role, p.is_active into v_profile
    from public.profiles p where p.id = v_uid limit 1;
  if v_profile is null or v_profile.is_active is not true then raise exception 'Profil inactif ou introuvable.'; end if;
  if v_profile.role not in ('manager','saas_admin','employee') then raise exception 'Rôle non autorisé.'; end if;

  select * into v_po from public.purchase_orders
   where id = p_purchase_order_id and establishment_id = v_profile.establishment_id
   for update;
  if v_po is null then raise exception 'Bon de commande introuvable pour cet établissement.'; end if;
  if v_po.status = 'cancelled' then raise exception 'Commande annulée.'; end if;

  if p_delivery_note_id is not null then
    select * into v_dn
      from public.supplier_delivery_notes
     where id = p_delivery_note_id
     for update;
    if v_dn is null then raise exception 'Bon de livraison introuvable.'; end if;
    if v_dn.establishment_id <> v_profile.establishment_id then
      raise exception 'Bon de livraison hors établissement (refusé).';
    end if;
    if v_dn.purchase_order_id is distinct from v_po.id then
      raise exception 'Bon de livraison non lié à ce bon de commande (refusé).';
    end if;
    if v_dn.supplier_id <> v_po.supplier_id then
      raise exception 'Fournisseur du BL incohérent avec la commande.';
    end if;
    if exists (select 1 from public.supplier_receptions r where r.delivery_note_id = p_delivery_note_id and r.status = 'validee') then
      raise exception 'Ce bon de livraison a déjà été réceptionné (doublon refusé).';
    end if;
  end if;

  -- Pas de fallback automatique: lignes détaillées obligatoires.
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'Lignes de réception requises (fallback automatique interdit).';
  end if;

  insert into public.supplier_receptions (
    establishment_id, supplier_id, purchase_order_id, delivery_note_id,
    status, received_at, validated_at, received_by, validated_by, notes
  ) values (
    v_po.establishment_id, v_po.supplier_id, v_po.id, p_delivery_note_id,
    'validee', now(), now(), v_uid, v_uid, p_notes
  ) returning id into v_reception_id;

  for v_line in select * from jsonb_array_elements(p_lines)
  loop
    if (v_line->>'purchase_order_item_id') is null then
      raise exception 'Ligne commande manquante dans la réception.';
    end if;

    v_accepted := coalesce((v_line->>'accepted')::numeric, 0);
    v_refused := coalesce((v_line->>'refused')::numeric, 0);
    v_damaged := coalesce((v_line->>'damaged')::numeric, 0);
    -- Rejet explicite des négatifs (aucune conversion silencieuse)
    if v_accepted < 0 or v_refused < 0 or v_damaged < 0 then
      raise exception 'Quantités négatives interdites.';
    end if;

    select * into v_poi from public.purchase_order_items
     where id = (v_line->>'purchase_order_item_id')::uuid
       and purchase_order_id = v_po.id and establishment_id = v_po.establishment_id
     for update;
    if v_poi is null then raise exception 'Ligne commande introuvable.'; end if;

    v_poi_key := v_poi.id::text;
    if v_seen_poi ? v_poi_key then
      raise exception 'Ligne commande répétée dans la réception (refusé).';
    end if;
    v_seen_poi := v_seen_poi || jsonb_build_object(v_poi_key, true);

    v_remaining := greatest(0, v_poi.quantity - coalesce(v_poi.received_quantity,0));
    if (v_accepted + v_refused) > v_remaining then
      raise exception 'Quantités acceptées/refusées supérieures au restant pour une ligne.';
    end if;
    if v_damaged > (v_accepted + v_refused) then
      raise exception 'Quantité endommagée incohérente (supérieure aux quantités traitées).';
    end if;
    if (v_accepted + v_refused) = 0 then continue; end if;
    v_received_total := v_received_total + 1;

    v_dni_id := nullif(v_line->>'delivery_note_item_id','')::uuid;

    -- Réception liée à un BL: liaison stricte BL -> ligne BL -> ligne BC -> produit
    if p_delivery_note_id is not null then
      if v_dni_id is null then
        raise exception 'Ligne BL obligatoire pour une réception liée à un BL.';
      end if;
      v_dni_key := v_dni_id::text;
      if v_seen_dni ? v_dni_key then
        raise exception 'Ligne BL répétée dans la réception (refusé).';
      end if;
      v_seen_dni := v_seen_dni || jsonb_build_object(v_dni_key, true);

      select * into v_dni
        from public.supplier_delivery_note_items
       where id = v_dni_id
         and delivery_note_id = p_delivery_note_id
         and establishment_id = v_profile.establishment_id
       for update;
      if v_dni is null then
        raise exception 'Ligne BL introuvable ou non liée à ce BL/établissement.';
      end if;
      if v_dni.purchase_order_item_id is null then
        raise exception 'Ligne BL sans liaison ligne de commande (refusé).';
      end if;
      if v_dni.purchase_order_item_id <> v_poi.id then
        raise exception 'Ligne BL non liée à cette ligne de commande (refusé).';
      end if;
      -- cohérence produit
      if v_dni.product_id is distinct from v_poi.product_id then
        raise exception 'Produit ligne BL différent du produit ligne commande (refusé).';
      end if;
    else
      -- Sans BL: delivery_note_item_id non attendu
      if v_dni_id is not null then
        raise exception 'Ligne BL fournie sans bon de livraison.';
      end if;
    end if;

    -- Vérification produit même établissement (si produit)
    if v_poi.product_id is not null then
      select * into v_product from public.products pr
       where pr.id = v_poi.product_id and pr.establishment_id = v_profile.establishment_id
       for update;
      if v_product is null then
        raise exception 'Produit hors établissement (refusé).';
      end if;
    end if;

    insert into public.supplier_reception_items (
      establishment_id, reception_id, delivery_note_item_id, purchase_order_item_id, product_id,
      quantity_received, quantity_refused, quantity_damaged, anomaly_comment
    ) values (
      v_po.establishment_id, v_reception_id,
      v_dni_id,
      v_poi.id, v_poi.product_id,
      v_accepted, v_refused, v_damaged, nullif(v_line->>'comment','')
    );

    update public.purchase_order_items
       set received_quantity = coalesce(received_quantity,0) + v_accepted
     where id = v_poi.id;

    -- Seules les quantités ACCEPTÉES entrent en stock
    if v_accepted > 0 and v_poi.product_id is not null then
      insert into public.stock_movements (establishment_id, product_id, direction, quantity, reference, actor_id)
      values (v_po.establishment_id, v_poi.product_id, 'in', v_accepted, v_po.reference, v_uid);
      update public.products
         set stock = coalesce(stock,0) + v_accepted
       where id = v_poi.product_id and establishment_id = v_po.establishment_id;
    end if;
  end loop;

  if v_received_total = 0 then
    raise exception 'Aucune ligne à réceptionner (quantités acceptées/refusées à 0).';
  end if;

  select exists(
    select 1 from public.purchase_order_items poi
     where poi.purchase_order_id = v_po.id and coalesce(poi.received_quantity,0) < poi.quantity
  ) into v_all_done;

  update public.purchase_orders
     set status = case when v_all_done then 'partially_received'::public.po_status else 'received'::public.po_status end,
         received_at = case when v_all_done then null else now() end
   where id = v_po.id;

  return jsonb_build_object('ok', true, 'reception_id', v_reception_id, 'lines_received', v_received_total,
    'po_status', case when v_all_done then 'partially_received'::public.po_status else 'received'::public.po_status end);
end;
$$;

revoke all on function public.receive_purchase_order_v2(uuid, uuid, text, jsonb) from public;
revoke execute on function public.receive_purchase_order_v2(uuid, uuid, text, jsonb) from anon;
revoke execute on function public.receive_purchase_order_v2(uuid, uuid, text, jsonb) from authenticated;
grant execute on function public.receive_purchase_order_v2(uuid, uuid, text, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 8) Garde-fou intégrité multi-tenant (écritures directes aussi, pas RPC only)
-- ---------------------------------------------------------------------------
create unique index if not exists suppliers_establishment_id_id_uidx on public.suppliers(establishment_id,id);
create unique index if not exists products_establishment_id_id_uidx on public.products(establishment_id,id);
create unique index if not exists purchase_orders_establishment_id_id_uidx on public.purchase_orders(establishment_id,id);
create unique index if not exists purchase_order_items_establishment_id_id_uidx on public.purchase_order_items(establishment_id,id);
create unique index if not exists supplier_returns_establishment_id_id_uidx on public.supplier_returns(establishment_id,id);
create unique index if not exists supplier_invoices_establishment_id_id_uidx on public.supplier_invoices(establishment_id,id);
create unique index if not exists supplier_delivery_notes_establishment_id_id_uidx on public.supplier_delivery_notes(establishment_id,id);
create unique index if not exists supplier_delivery_note_items_establishment_id_id_uidx on public.supplier_delivery_note_items(establishment_id,id);
create unique index if not exists supplier_receptions_establishment_id_id_uidx on public.supplier_receptions(establishment_id,id);
create unique index if not exists supplier_reception_items_establishment_id_id_uidx on public.supplier_reception_items(establishment_id,id);
create unique index if not exists supplier_credit_notes_establishment_id_id_uidx on public.supplier_credit_notes(establishment_id,id);

create or replace function public.enforce_supplier_tenant_integrity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_est uuid;
  v_po_est uuid;
  v_po_supplier uuid;
  v_supplier_est uuid;
  v_return_est uuid;
  v_return_supplier uuid;
  v_invoice_est uuid;
  v_invoice_supplier uuid;
  v_dn_est uuid;
  v_dn_po uuid;
  v_dni_est uuid;
  v_dni_po_item uuid;
  v_dni_product uuid;
  v_poi_est uuid;
  v_poi_po uuid;
  v_poi_product uuid;
  v_reception_est uuid;
  v_cn_est uuid;
  v_cn_supplier uuid;
begin
  v_est := NEW.establishment_id;
  if v_est is null then raise exception 'establishment_id requis.'; end if;

  if TG_TABLE_NAME = 'supplier_returns' then
    if NEW.supplier_id is not null then
      select establishment_id into v_supplier_est from public.suppliers where id = NEW.supplier_id;
      if v_supplier_est is null or v_supplier_est <> v_est then raise exception 'Fournisseur hors établissement.'; end if;
    end if;
    if NEW.purchase_order_id is not null then
      select establishment_id, supplier_id into v_po_est, v_po_supplier from public.purchase_orders where id = NEW.purchase_order_id;
      if v_po_est is null or v_po_est <> v_est then raise exception 'Commande hors établissement.'; end if;
      if NEW.supplier_id is not null and v_po_supplier is distinct from NEW.supplier_id then raise exception 'Commande/fournisseur incohérents.'; end if;
    end if;

  elsif TG_TABLE_NAME = 'supplier_return_items' then
    select establishment_id, supplier_id into v_return_est, v_return_supplier from public.supplier_returns where id = NEW.return_id;
    if v_return_est is null or v_return_est <> v_est then raise exception 'Retour hors établissement.'; end if;
    if NEW.product_id is not null then
      select establishment_id into v_supplier_est from public.products where id = NEW.product_id;
      if v_supplier_est is null or v_supplier_est <> v_est then raise exception 'Produit hors établissement.'; end if;
    end if;

  elsif TG_TABLE_NAME = 'supplier_invoices' then
    if NEW.supplier_id is not null then
      select establishment_id into v_supplier_est from public.suppliers where id = NEW.supplier_id;
      if v_supplier_est is null or v_supplier_est <> v_est then raise exception 'Fournisseur hors établissement.'; end if;
    end if;
    if NEW.purchase_order_id is not null then
      select establishment_id, supplier_id into v_po_est, v_po_supplier from public.purchase_orders where id = NEW.purchase_order_id;
      if v_po_est is null or v_po_est <> v_est then raise exception 'Commande hors établissement.'; end if;
      if NEW.supplier_id is not null and v_po_supplier is distinct from NEW.supplier_id then raise exception 'Commande/fournisseur incohérents.'; end if;
    end if;

  elsif TG_TABLE_NAME = 'supplier_delivery_notes' then
    select establishment_id into v_supplier_est from public.suppliers where id = NEW.supplier_id;
    if v_supplier_est is null or v_supplier_est <> v_est then raise exception 'Fournisseur hors établissement.'; end if;
    if NEW.purchase_order_id is not null then
      select establishment_id, supplier_id into v_po_est, v_po_supplier from public.purchase_orders where id = NEW.purchase_order_id;
      if v_po_est is null or v_po_est <> v_est then raise exception 'Commande hors établissement.'; end if;
      if v_po_supplier is distinct from NEW.supplier_id then raise exception 'Commande/fournisseur incohérents.'; end if;
    end if;

  elsif TG_TABLE_NAME = 'supplier_delivery_note_items' then
    select establishment_id, purchase_order_id into v_dn_est, v_dn_po from public.supplier_delivery_notes where id = NEW.delivery_note_id;
    if v_dn_est is null or v_dn_est <> v_est then raise exception 'BL hors établissement.'; end if;
    if NEW.purchase_order_item_id is not null then
      select establishment_id, purchase_order_id, product_id into v_poi_est, v_poi_po, v_poi_product from public.purchase_order_items where id = NEW.purchase_order_item_id;
      if v_poi_est is null or v_poi_est <> v_est then raise exception 'Ligne commande hors établissement.'; end if;
      if v_dn_po is not null and v_poi_po is distinct from v_dn_po then raise exception 'Ligne commande non liée au BC du BL.'; end if;
      if NEW.product_id is not null and v_poi_product is distinct from NEW.product_id then raise exception 'Produit incohérent avec la ligne commande.'; end if;
    end if;
    if NEW.product_id is not null then
      select establishment_id into v_supplier_est from public.products where id = NEW.product_id;
      if v_supplier_est is null or v_supplier_est <> v_est then raise exception 'Produit hors établissement.'; end if;
    end if;

  elsif TG_TABLE_NAME = 'supplier_receptions' then
    select establishment_id into v_supplier_est from public.suppliers where id = NEW.supplier_id;
    if v_supplier_est is null or v_supplier_est <> v_est then raise exception 'Fournisseur hors établissement.'; end if;
    if NEW.purchase_order_id is not null then
      select establishment_id, supplier_id into v_po_est, v_po_supplier from public.purchase_orders where id = NEW.purchase_order_id;
      if v_po_est is null or v_po_est <> v_est then raise exception 'Commande hors établissement.'; end if;
      if v_po_supplier is distinct from NEW.supplier_id then raise exception 'Commande/fournisseur incohérents.'; end if;
    end if;
    if NEW.delivery_note_id is not null then
      select establishment_id, purchase_order_id, supplier_id into v_dn_est, v_dn_po, v_supplier_est from public.supplier_delivery_notes where id = NEW.delivery_note_id;
      if v_dn_est is null or v_dn_est <> v_est then raise exception 'BL hors établissement.'; end if;
      if NEW.purchase_order_id is not null and v_dn_po is distinct from NEW.purchase_order_id then raise exception 'BL non lié à la commande.'; end if;
      if v_supplier_est is distinct from NEW.supplier_id then raise exception 'BL/fournisseur incohérents.'; end if;
    end if;

  elsif TG_TABLE_NAME = 'supplier_reception_items' then
    select establishment_id into v_reception_est from public.supplier_receptions where id = NEW.reception_id;
    if v_reception_est is null or v_reception_est <> v_est then raise exception 'Réception hors établissement.'; end if;
    if NEW.delivery_note_item_id is not null then
      select establishment_id, purchase_order_item_id, product_id into v_dni_est, v_dni_po_item, v_dni_product from public.supplier_delivery_note_items where id = NEW.delivery_note_item_id;
      if v_dni_est is null or v_dni_est <> v_est then raise exception 'Ligne BL hors établissement.'; end if;
      if NEW.purchase_order_item_id is not null and v_dni_po_item is not null and v_dni_po_item <> NEW.purchase_order_item_id then raise exception 'Ligne BL/BC incohérente.'; end if;
      if NEW.product_id is not null and v_dni_product is not null and v_dni_product <> NEW.product_id then raise exception 'Produit ligne BL incohérent.'; end if;
    end if;
    if NEW.purchase_order_item_id is not null then
      select establishment_id, product_id into v_poi_est, v_poi_product from public.purchase_order_items where id = NEW.purchase_order_item_id;
      if v_poi_est is null or v_poi_est <> v_est then raise exception 'Ligne commande hors établissement.'; end if;
      if NEW.product_id is not null and v_poi_product is distinct from NEW.product_id then raise exception 'Produit incohérent avec ligne commande.'; end if;
    end if;
    if NEW.product_id is not null then
      select establishment_id into v_supplier_est from public.products where id = NEW.product_id;
      if v_supplier_est is null or v_supplier_est <> v_est then raise exception 'Produit hors établissement.'; end if;
    end if;

  elsif TG_TABLE_NAME = 'supplier_credit_notes' then
    if NEW.supplier_id is not null then
      select establishment_id into v_supplier_est from public.suppliers where id = NEW.supplier_id;
      if v_supplier_est is null or v_supplier_est <> v_est then raise exception 'Fournisseur hors établissement.'; end if;
    end if;
    if NEW.supplier_return_id is not null then
      select establishment_id, supplier_id into v_return_est, v_return_supplier from public.supplier_returns where id = NEW.supplier_return_id;
      if v_return_est is null or v_return_est <> v_est then raise exception 'Retour hors établissement.'; end if;
      if NEW.supplier_id is not null and v_return_supplier is distinct from NEW.supplier_id then raise exception 'Retour/fournisseur incohérents.'; end if;
    end if;
    if NEW.supplier_invoice_id is not null then
      select establishment_id, supplier_id into v_invoice_est, v_invoice_supplier from public.supplier_invoices where id = NEW.supplier_invoice_id;
      if v_invoice_est is null or v_invoice_est <> v_est then raise exception 'Facture hors établissement.'; end if;
      if NEW.supplier_id is not null and v_invoice_supplier is distinct from NEW.supplier_id then raise exception 'Facture/fournisseur incohérents.'; end if;
    end if;

  elsif TG_TABLE_NAME = 'supplier_credit_note_usages' then
    select establishment_id, supplier_id into v_cn_est, v_cn_supplier from public.supplier_credit_notes where id = NEW.credit_note_id;
    if v_cn_est is null or v_cn_est <> v_est then raise exception 'Avoir hors établissement.'; end if;
    if NEW.supplier_invoice_id is not null then
      select establishment_id, supplier_id into v_invoice_est, v_invoice_supplier from public.supplier_invoices where id = NEW.supplier_invoice_id;
      if v_invoice_est is null or v_invoice_est <> v_est then raise exception 'Facture hors établissement.'; end if;
      if v_invoice_supplier is distinct from v_cn_supplier then raise exception 'Facture/fournisseur incohérents.'; end if;
    end if;

  elsif TG_TABLE_NAME = 'supplier_documents' then
    if NEW.supplier_id is not null then
      select establishment_id into v_supplier_est from public.suppliers where id = NEW.supplier_id;
      if v_supplier_est is null or v_supplier_est <> v_est then raise exception 'Fournisseur hors établissement.'; end if;
    end if;
  end if;

  return NEW;
end;
$$;

drop trigger if exists trg_supplier_returns_tenant on public.supplier_returns;
create trigger trg_supplier_returns_tenant before insert or update on public.supplier_returns for each row execute function public.enforce_supplier_tenant_integrity();
drop trigger if exists trg_supplier_return_items_tenant on public.supplier_return_items;
create trigger trg_supplier_return_items_tenant before insert or update on public.supplier_return_items for each row execute function public.enforce_supplier_tenant_integrity();
drop trigger if exists trg_supplier_invoices_tenant on public.supplier_invoices;
create trigger trg_supplier_invoices_tenant before insert or update on public.supplier_invoices for each row execute function public.enforce_supplier_tenant_integrity();
drop trigger if exists trg_supplier_delivery_notes_tenant on public.supplier_delivery_notes;
create trigger trg_supplier_delivery_notes_tenant before insert or update on public.supplier_delivery_notes for each row execute function public.enforce_supplier_tenant_integrity();
drop trigger if exists trg_supplier_delivery_note_items_tenant on public.supplier_delivery_note_items;
create trigger trg_supplier_delivery_note_items_tenant before insert or update on public.supplier_delivery_note_items for each row execute function public.enforce_supplier_tenant_integrity();
drop trigger if exists trg_supplier_receptions_tenant on public.supplier_receptions;
create trigger trg_supplier_receptions_tenant before insert or update on public.supplier_receptions for each row execute function public.enforce_supplier_tenant_integrity();
drop trigger if exists trg_supplier_reception_items_tenant on public.supplier_reception_items;
create trigger trg_supplier_reception_items_tenant before insert or update on public.supplier_reception_items for each row execute function public.enforce_supplier_tenant_integrity();
drop trigger if exists trg_supplier_credit_notes_tenant on public.supplier_credit_notes;
create trigger trg_supplier_credit_notes_tenant before insert or update on public.supplier_credit_notes for each row execute function public.enforce_supplier_tenant_integrity();
drop trigger if exists trg_supplier_credit_note_usages_tenant on public.supplier_credit_note_usages;
create trigger trg_supplier_credit_note_usages_tenant before insert or update on public.supplier_credit_note_usages for each row execute function public.enforce_supplier_tenant_integrity();

-- Durcissement EXECUTE (explicite)
revoke execute on function public.receive_purchase_order(uuid, uuid, text) from anon;
revoke execute on function public.receive_purchase_order(uuid, uuid, text) from service_role;
revoke execute on function public.receive_purchase_order_v2(uuid, uuid, text, jsonb) from anon;
revoke execute on function public.receive_purchase_order_v2(uuid, uuid, text, jsonb) from service_role;
revoke execute on function public.validate_supplier_return(uuid) from anon;
revoke execute on function public.validate_supplier_return(uuid) from service_role;
revoke all on function public.enforce_supplier_tenant_integrity() from public;
revoke execute on function public.enforce_supplier_tenant_integrity() from anon;
revoke execute on function public.enforce_supplier_tenant_integrity() from authenticated;
revoke execute on function public.enforce_supplier_tenant_integrity() from service_role;

commit;

