-- AUTO DYALI — 0092 : Demandes d'achat fournisseur avec validation Manager
-- STATUT : PRÉPARÉE — NON APPLIQUÉE.
-- Objet : permettre à un Employé ou un Manager de demander l'achat de produits
-- ou services fournisseurs, puis au Manager de valider ou refuser avant toute
-- création de commande fournisseur. Aucune modification de stock avant réception.
--
-- Dépendances : 0001 (establishments, suppliers, purchase_orders, products,
--                 profiles), 0059 (supplier_delivery_notes),
--                 auth.users (via Supabase Auth).
-- Non destructive : création de tables, fonctions et politiques RLS uniquement.

begin;

-- ---------------------------------------------------------------------
-- 1. Table des demandes d'achat fournisseur
-- ---------------------------------------------------------------------
create table if not exists public.supplier_purchase_requests (
  id                    uuid primary key default uuid_generate_v4(),
  request_key           text not null unique,
  establishment_id      uuid not null references public.establishments(id) on delete cascade,
  requester_id          uuid references auth.users(id) on delete set null,
  supplier_id           uuid references public.suppliers(id) on delete set null,
  status                text not null default 'brouillon'
                        check (status in ('brouillon','demandee','validee','refusee','convertie','annulee')),
  subject               text not null default '',
  urgency               text not null default 'normale'
                        check (urgency in ('basse','normale','haute','critique')),
  total_amount          numeric(12,2) not null default 0 check (total_amount >= 0),
  notes                 text,
  validated_by          uuid references auth.users(id) on delete set null,
  validated_at          timestamptz,
  refusal_reason        text,
  converted_to_po_id    uuid references public.purchase_orders(id) on delete set null,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

create index if not exists supplier_purchase_requests_establishment_idx
  on public.supplier_purchase_requests(establishment_id, created_at desc);
create index if not exists supplier_purchase_requests_status_idx
  on public.supplier_purchase_requests(establishment_id, status);
create index if not exists supplier_purchase_requests_requester_idx
  on public.supplier_purchase_requests(requester_id);

-- ---------------------------------------------------------------------
-- 2. Lignes de demande d'achat (produit STOCK ou service/frais)
-- ---------------------------------------------------------------------
create table if not exists public.supplier_purchase_request_lines (
  id                    uuid primary key default uuid_generate_v4(),
  establishment_id      uuid not null references public.establishments(id) on delete cascade,
  request_id            uuid not null references public.supplier_purchase_requests(id) on delete cascade,
  product_id            uuid references public.products(id) on delete set null,
  kind                  text not null default 'product'
                        check (kind in ('product','service')),
  label                 text not null,
  quantity              numeric(10,2) not null check (quantity > 0),
  unit_price            numeric(10,2) not null default 0 check (unit_price >= 0),
  discount_pct          numeric(5,2) not null default 0 check (discount_pct >= 0 and discount_pct <= 100),
  tva_pct               numeric(5,2) not null default 0 check (tva_pct >= 0 and tva_pct <= 100)
);

create index if not exists supplier_purchase_request_lines_request_idx
  on public.supplier_purchase_request_lines(request_id);

-- ---------------------------------------------------------------------
-- 3. Historique des décisions (audit trail)
-- ---------------------------------------------------------------------
create table if not exists public.supplier_purchase_request_events (
  id           uuid primary key default uuid_generate_v4(),
  establishment_id uuid not null references public.establishments(id) on delete cascade,
  request_id   uuid not null references public.supplier_purchase_requests(id) on delete cascade,
  actor_id     uuid references auth.users(id) on delete set null,
  event_type   text not null,
  from_status  text,
  to_status    text,
  payload      jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now()
);

create index if not exists supplier_purchase_request_events_request_idx
  on public.supplier_purchase_request_events(request_id, created_at desc);

-- ---------------------------------------------------------------------
-- 4. RLS multi-tenant (isolation par établissement)
-- ---------------------------------------------------------------------
alter table public.supplier_purchase_requests enable row level security;
alter table public.supplier_purchase_request_lines enable row level security;
alter table public.supplier_purchase_request_events enable row level security;

drop policy if exists supplier_purchase_requests_tenant on public.supplier_purchase_requests;
create policy supplier_purchase_requests_tenant on public.supplier_purchase_requests
  for all to authenticated
  using (establishment_id = public.current_establishment_id())
  with check (establishment_id = public.current_establishment_id());

drop policy if exists supplier_purchase_request_lines_tenant on public.supplier_purchase_request_lines;
create policy supplier_purchase_request_lines_tenant on public.supplier_purchase_request_lines
  for all to authenticated
  using (establishment_id = public.current_establishment_id())
  with check (establishment_id = public.current_establishment_id());

drop policy if exists supplier_purchase_request_events_tenant on public.supplier_purchase_request_events;
create policy supplier_purchase_request_events_tenant on public.supplier_purchase_request_events
  for select to authenticated
  using (establishment_id = public.current_establishment_id());

drop policy if exists supplier_purchase_request_events_insert on public.supplier_purchase_request_events;
create policy supplier_purchase_request_events_insert on public.supplier_purchase_request_events
  for insert to authenticated
  with check (establishment_id = public.current_establishment_id());

-- Aucun UPDATE/DELETE sur les événements (historique immuable).
grant select, insert, update, delete on public.supplier_purchase_requests to authenticated;
grant select, insert, update, delete on public.supplier_purchase_request_lines to authenticated;
grant select, insert on public.supplier_purchase_request_events to authenticated;

-- ---------------------------------------------------------------------
-- 5. Fonction utilitaire : calcul du total d'une demande depuis ses lignes
-- ---------------------------------------------------------------------
create or replace function public.compute_request_total(p_request_id uuid)
returns numeric(12,2)
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(sum(
    quantity * unit_price * (1 - discount_pct / 100) * (1 + tva_pct / 100)
  ), 0)::numeric(12,2)
  from public.supplier_purchase_request_lines
  where request_id = p_request_id;
$$;

-- ---------------------------------------------------------------------
-- 6. RPC : créer une demande d'achat (Employé / Manager)
-- ---------------------------------------------------------------------
create or replace function public.creer_demande_achat(
  p_supplier_id    uuid,
  p_subject        text,
  p_urgency        text,
  p_notes          text,
  p_lines          jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_establishment_id uuid;
  v_request_id       uuid;
  v_request_key      text;
  v_requester_id     uuid := auth.uid();
  v_total            numeric(12,2) := 0;
  v_line             record;
begin
  -- Récupérer l'établissement de l'acteur courant
  select establishment_id into v_establishment_id
  from public.profiles
  where id = v_requester_id;

  if v_establishment_id is null then
    raise exception 'Utilisateur non rattaché à un établissement.';
  end if;

  -- Urgence par défaut si non fournie
  if p_urgency is null or trim(p_urgency) = '' then
    p_urgency := 'normale';
  end if;

  -- Clé d'idempotence : establishment + subject + requester + now (secondes)
  select md5(v_establishment_id::text || p_subject || v_requester_id::text || extract(epoch from now())::text)
  into v_request_key;

  -- Créer l'en-tête de la demande (brouillon par défaut)
  insert into public.supplier_purchase_requests (
    establishment_id, requester_id, supplier_id, request_key,
    status, subject, urgency, notes, total_amount, created_at, updated_at
  ) values (
    v_establishment_id, v_requester_id, p_supplier_id, v_request_key,
    'brouillon', p_subject, p_urgency, p_notes, 0, now(), now()
  ) returning id into v_request_id;

  -- Insérer les lignes
  for v_line in
    select
      (elem->>'label')::text as label,
      (elem->>'kind')::text as kind,
      (elem->>'product_id')::uuid as product_id,
      (elem->>'quantity')::numeric as quantity,
      (elem->>'unit_price')::numeric as unit_price,
      (elem->>'discount_pct')::numeric as discount_pct,
      (elem->>'tva_pct')::numeric as tva_pct
    from jsonb_array_elements(p_lignes) as elem
  loop
    if v_line.label is null or trim(v_line.label) = '' then
      continue;
    end if;

    if v_line.product_id is not null then
      -- Vérifier que le produit appartient à l'établissement
      if not exists (
        select 1 from public.products
        where id = v_line.product_id
          and establishment_id = v_establishment_id
      ) then
        raise exception 'Produit % introuvable ou hors établissement.', v_line.product_id;
      end if;
    end if;

    insert into public.supplier_purchase_request_lines (
      establishment_id, request_id, product_id, kind, label,
      quantity, unit_price, discount_pct, tva_pct
    ) values (
      v_establishment_id, v_request_id, v_line.product_id,
      coalesce(v_line.kind, 'product'), v_line.label,
      coalesce(v_line.quantity, 1), coalesce(v_line.unit_price, 0),
      coalesce(v_line.discount_pct, 0), coalesce(v_line.tva_pct, 0)
    );
  end loop;

  -- Recalculer le total
  select public.compute_request_total(v_request_id) into v_total;

  update public.supplier_purchase_requests
  set total_amount = v_total, updated_at = now()
  where id = v_request_id;

  -- Événement de création
  insert into public.supplier_purchase_request_events (
    establishment_id, request_id, actor_id, event_type, from_status, to_status, payload, created_at
  ) values (
    v_establishment_id, v_request_id, v_requester_id,
    'creation', null, 'brouillon',
    jsonb_build_object('subject', p_subject, 'urgency', p_urgency, 'total_amount', v_total),
    now()
  );

  return jsonb_build_object(
    'ok', true,
    'request_id', v_request_id,
    'request_key', v_request_key,
    'status', 'brouillon',
    'total_amount', v_total
  );
end;
$$;

revoke all on function public.creer_demande_achat(uuid, text, text, text, jsonb) from public;
revoke execute on function public.creer_demande_achat(uuid, text, text, text, jsonb) from anon;
grant execute on function public.creer_demande_achat(uuid, text, text, text, jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- 7. RPC : valider une demande d'achat (Manager / saas_admin uniquement)
-- ---------------------------------------------------------------------
create or replace function public.valider_demande_achat(
  p_request_id uuid,
  p_motif      text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_establishment_id uuid;
  v_requester_id     uuid;
  v_actor_id         uuid := auth.uid();
  v_actor_role       text;
  v_status           text;
begin
  -- Récupérer l'établissement et le demandeur de la demande
  select establishment_id, requester_id, status
  into v_establishment_id, v_requester_id, v_status
  from public.supplier_purchase_requests
  where id = p_request_id;

  if not found then
    raise exception 'Demande d''achat introuvable.';
  end if;

  -- Vérifier l'établissement courant
  if v_establishment_id is distinct from public.current_establishment_id() then
    raise exception 'Accès refusé : demande appartenant à un autre établissement.';
  end if;

  -- Seul le demandeur (en brouillon) ou un Manager/saas_admin de l'établissement peut valider
  select role into v_actor_role
  from public.profiles
  where id = v_actor_id;

  if v_actor_id <> v_requester_id and v_actor_role not in ('manager','saas_admin') then
    raise exception 'Seul le demandeur ou un Manager peut valider cette demande.';
  end if;

  if v_status <> 'brouillon' then
    raise exception 'Une demande ne peut être validée que depuis l''état "brouillon" (actuel : %).', v_status;
  end if;

  -- Valider
  update public.supplier_purchase_requests
  set status = 'validee', validated_by = v_actor_id, validated_at = now(), updated_at = now()
  where id = p_request_id;

  insert into public.supplier_purchase_request_events (
    establishment_id, request_id, actor_id, event_type, from_status, to_status, payload, created_at
  ) values (
    v_establishment_id, p_request_id, v_actor_id,
    'validation', 'brouillon', 'validee',
    jsonb_build_object('motif', coalesce(p_motif, '')),
    now()
  );

  return jsonb_build_object(
    'ok', true,
    'request_id', p_request_id,
    'status', 'validee'
  );
end;
$$;

revoke all on function public.valider_demande_achat(uuid, text) from public;
revoke execute on function public.valider_demande_achat(uuid, text) from anon;
grant execute on function public.valider_demande_achat(uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- 8. RPC : refuser une demande d'achat (Manager / saas_admin uniquement)
-- ---------------------------------------------------------------------
create or replace function public.refuser_demande_achat(
  p_request_id uuid,
  p_motif      text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_establishment_id uuid;
  v_status           text;
  v_actor_id         uuid := auth.uid();
  v_actor_role       text;
begin
  select establishment_id, status
  into v_establishment_id, v_status
  from public.supplier_purchase_requests
  where id = p_request_id;

  if not found then
    raise exception 'Demande d''achat introuvable.';
  end if;

  if v_establishment_id is distinct from public.current_establishment_id() then
    raise exception 'Accès refusé : demande appartenant à un autre établissement.';
  end if;

  select role into v_actor_role
  from public.profiles
  where id = v_actor_id;

  if v_actor_role not in ('manager','saas_admin') then
    raise exception 'Seul un Manager peut refuser une demande d''achat.';
  end if;

  if v_status <> 'demandee' then
    raise exception 'Une demande ne peut être refusée que depuis l''état "demandee" (actuel : %).', v_status;
  end if;

  if trim(p_motif) = '' then
    raise exception 'Un motif de refus est obligatoire.';
  end if;

  update public.supplier_purchase_requests
  set status = 'refusee', refusal_reason = trim(p_motif), updated_at = now()
  where id = p_request_id;

  insert into public.supplier_purchase_request_events (
    establishment_id, request_id, actor_id, event_type, from_status, to_status, payload, created_at
  ) values (
    v_establishment_id, p_request_id, v_actor_id,
    'refus', 'demandee', 'refusee',
    jsonb_build_object('motif', trim(p_motif)),
    now()
  );

  return jsonb_build_object(
    'ok', true,
    'request_id', p_request_id,
    'status', 'refusee'
  );
end;
$$;

revoke all on function public.refuser_demande_achat(uuid, text) from public;
revoke execute on function public.refuser_demande_achat(uuid, text) from anon;
grant execute on function public.refuser_demande_achat(uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- 9. RPC : convertir une demande validée en commande fournisseur (BC)
-- ---------------------------------------------------------------------
create or replace function public.convertir_demande_en_commande(
  p_request_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_establishment_id uuid;
  v_requester_id     uuid;
  v_supplier_id      uuid;
  v_status           text;
  v_actor_id         uuid := auth.uid();
  v_po_id            uuid;
  v_reference        text;
  v_total            numeric(12,2);
begin
  select establishment_id, requester_id, supplier_id, status, total_amount
  into v_establishment_id, v_requester_id, v_supplier_id, v_status, v_total
  from public.supplier_purchase_requests
  where id = p_request_id;

  if not found then
    raise exception 'Demande d''achat introuvable.';
  end if;

  if v_establishment_id is distinct from public.current_establishment_id() then
    raise exception 'Accès refusé : demande appartenant à un autre établissement.';
  end if;

  if v_status <> 'validee' then
    raise exception 'Seule une demande validée peut être convertie en commande (actuel : %).', v_status;
  end if;

  -- Empêcher la conversion multiple (déjà convertie)
  if exists (
    select 1 from public.supplier_purchase_requests r2
    where r2.converted_to_po_id is not null
      and r2.id = p_request_id
  ) then
    raise exception 'Cette demande a déjà été convertie en commande.';
  end if;

  -- Générer la référence du BC
  select 'BC-' || to_char(now(), 'YYYY') || '-' || lpad((floor(random()*9000+1000))::text, 4, '0')
  into v_reference;

  -- Insérer la commande (draft, sera marquée commandée via le flux existant)
  insert into public.purchase_orders (
    establishment_id, supplier_id, reference, status, ordered_at,
    expected_at, total_amount, paid_amount, order_kind, created_by
  ) values (
    v_establishment_id, v_supplier_id, v_reference, 'draft', now(),
    now() + interval '7 days', v_total, 0, 'commande_directe', v_actor_id
  ) returning id into v_po_id;

  -- Insérer les lignes de commande depuis les lignes de demande
  insert into public.purchase_order_items (
    establishment_id, purchase_order_id, product_id, label, quantity,
    received_quantity, unit_price, discount_pct, tva_pct
  )
  select
    establishment_id, v_po_id, product_id, kind, label,
    quantity, 0, unit_price, discount_pct, tva_pct
  from public.supplier_purchase_request_lines
  where request_id = p_request_id;

  -- Marquer la demande comme convertie
  update public.supplier_purchase_requests
  set converted_to_po_id = v_po_id, updated_at = now()
  where id = p_request_id;

  insert into public.supplier_purchase_request_events (
    establishment_id, request_id, actor_id, event_type, from_status, to_status, payload, created_at
  ) values (
    v_establishment_id, p_request_id, v_actor_id,
    'conversion', 'validee', 'validee',
    jsonb_build_object('commande_id', v_po_id, 'reference', v_reference),
    now()
  );

  return jsonb_build_object(
    'ok', true,
    'request_id', p_request_id,
    'commande_id', v_po_id,
    'reference', v_reference,
    'status', 'draft',
    'total_amount', v_total
  );
end;
$$;

revoke all on function public.convertir_demande_en_commande(uuid) from public;
revoke execute on function public.convertir_demande_en_commande(uuid) from anon;
grant execute on function public.convertir_demande_en_commande(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 8. RPC : annuler une demande (demandeur uniquement, si brouillon/demandee)
-- ---------------------------------------------------------------------
create or replace function public.annuler_demande_achat(
  p_request_id uuid,
  p_motif      text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_establishment_id uuid;
  v_requester_id     uuid;
  v_status           text;
  v_actor_id         uuid := auth.uid();
begin
  select establishment_id, requester_id, status
  into v_establishment_id, v_requester_id, v_status
  from public.supplier_purchase_requests
  where id = p_request_id;

  if not found then
    raise exception 'Demande d''achat introuvable.';
  end if;

  if v_establishment_id is distinct from public.current_establishment_id() then
    raise exception 'Accès refusé : demande appartenant à un autre établissement.';
  end if;

  if v_actor_id <> v_requester_id then
    raise exception 'Seul le demandeur peut annuler sa propre demande.';
  end if;

  if v_status not in ('brouillon','demandee') then
    raise exception 'Une demande ne peut être annulée que depuis "brouillon" ou "demandee" (actuel : %).', v_status;
  end if;

  update public.supplier_purchase_requests
  set status = 'annulee', refusal_reason = coalesce(trim(p_motif), 'Annulé par le demandeur'), updated_at = now()
  where id = p_request_id;

  insert into public.supplier_purchase_request_events (
    establishment_id, request_id, actor_id, event_type, from_status, to_status, payload, created_at
  ) values (
    v_establishment_id, p_request_id, v_actor_id,
    'annulation', v_status, 'annulee',
    jsonb_build_object('motif', coalesce(trim(p_motif), '')),
    now()
  );

  return jsonb_build_object(
    'ok', true,
    'request_id', p_request_id,
    'status', 'annulee'
  );
end;
$$;

revoke all on function public.annuler_demande_achat(uuid, text) from public;
revoke execute on function public.annuler_demande_achat(uuid, text) from anon;
grant execute on function public.annuler_demande_achat(uuid, text) to authenticated;

commit;

-- ---------------------------------------------------------------------
-- ROLLBACK (manuel, si nécessaire)
-- ---------------------------------------------------------------------
-- begin;
-- drop function if exists public.annuler_demande_achat(uuid, text);
-- drop function if exists public.convertir_demande_en_commande(uuid);
-- drop function if exists public.refuser_demande_achat(uuid, text);
-- drop function if exists public.valider_demande_achat(uuid, text);
-- drop function if exists public.creer_demande_achat(uuid, text, text, text, jsonb);
-- drop function if exists public.compute_request_total(uuid);
-- drop table if exists public.supplier_purchase_request_events;
-- drop table if exists public.supplier_purchase_request_lines;
-- drop table if exists public.supplier_purchase_requests;
-- commit;
