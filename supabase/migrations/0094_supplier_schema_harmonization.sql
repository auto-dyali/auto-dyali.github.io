-- AUTO DYALI — 0094 : HARMONISATION DU SCHÉMA « FOURNISSEURS & ACHATS »
-- STAGING ↔ PRODUCTION (divergences mesurées le 24/12/2026, voir
-- docs/sessions/achats-pro-v2/CARTOGRAPHIE.md).
--
-- CONTEXT : la migration supplier « 0065 » qui ajoutait
-- purchase_orders.order_kind/source_channel/ordered_by_name n'a JAMAIS été
-- commitée (le fichier 0065 du dépôt est une migration INTERVENTION —
-- collision de numérotation) : ces colonnes n'existent qu'en STAGING (ajout
-- ad hoc). De même, 0072 (supplier_invoice_items) n'a été appliquée qu'en
-- STAGING, et 0044 (colonnes dédiées suppliers) qu'en PRODUCTION.
-- Conséquence en PRODUCTION (4 opérations cassées en puissance, jamais
-- exercées car 0 fournisseur/0 BC en base) :
--   1. creer_commande_directe           (colonnes order_kind/source_channel/
--                                        ordered_by_name absentes)
--   2. creer_commande_directe_depuis_bl (idem)
--   3. creer_facture_fournisseur        (table supplier_invoice_items absente)
--   4. fiche fournisseur — SELECT order_kind de l'UI (colonne absente)
--
-- NATURE : 100 % ADDITIF et IDEMPOTENT (if not exists / create or replace /
-- drop policy if exists / drop trigger if exists). Aucune donnée supprimée,
-- aucune colonne supprimée, aucune règle métier modifiée. Sur la base qui
-- possède déjà un objet, la section correspondante est un no-op ; les
-- définitions recréées sont STRICTEMENT IDENTIQUES aux originals
-- (extraction verbatim de 0072 et 0044) — aucune dérive de fingerprint.
--
-- PÉRIMÈTRE EXCLU (volontaire, hors achats / hors mission) :
--   • colonnes clients de 0044 + trg_clients_ad_meta (module clients) ;
--   • mouvement_stock / decrement_product_stock de 0044 (module STOCK) ;
--   • colonnes orphelines supplier_invoices.direct_order_id et
--     supplier_delivery_notes.direct_order_id (STAGING uniquement, 0
--     référence dans le dépôt — dette documentée, non propagée).
--
-- Dépend : 0001 (purchase_orders, establishments), 0020 (supplier_invoices),
--   0059 (supplier_delivery_notes — non touché ici), products.
-- Préchecks/postchecks/rollback : scripts/achats-pro/{precheck,postcheck,rollback}-0094.sql
--
-- STATUT : PRÉPARÉE — appliquer STAGING d'abord. PRODUCTION : GO distinct requis.

begin;

-- ---------------------------------------------------------------------------
-- A. purchase_orders : order_kind / source_channel / ordered_by_name
--    (définitions canoniques relevées en STAGING : text NOT NULL DEFAULT
--    'bon_commande'::text / text NULL / text NULL — référencées par
--    creer_commande_directe (0079), l'UI suppliers-module et 0092/0093).
-- ---------------------------------------------------------------------------
alter table public.purchase_orders add column if not exists order_kind text not null default 'bon_commande';
alter table public.purchase_orders add column if not exists source_channel text;
alter table public.purchase_orders add column if not exists ordered_by_name text;

-- ---------------------------------------------------------------------------
-- B. supplier_invoice_items — extraction VERBATIM de 0072
--    (lignes produits facture : qty, prix, discount_pct, tva_amount,
--    ttc_amount + RLS tenant + grants). Référencée par
--    creer_facture_fournisseur (0079/0088) et le suivi produits de l'UI.
-- ---------------------------------------------------------------------------
create table if not exists public.supplier_invoice_items (
  id uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id) on delete cascade,
  invoice_id uuid not null references public.supplier_invoices(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  label text not null,
  quantity numeric not null check (quantity >= 0),
  unit_price numeric not null check (unit_price >= 0),
  discount_pct numeric not null default 0 check (discount_pct >= 0 and discount_pct <= 100),
  tva_amount numeric not null default 0 check (tva_amount >= 0),
  ttc_amount numeric not null default 0 check (ttc_amount >= 0),
  created_at timestamptz not null default now()
);

create index if not exists supplier_invoice_items_invoice_idx on public.supplier_invoice_items(invoice_id);
create index if not exists supplier_invoice_items_product_idx on public.supplier_invoice_items(product_id);

alter table public.supplier_invoice_items enable row level security;
drop policy if exists supplier_invoice_items_tenant on public.supplier_invoice_items;
create policy supplier_invoice_items_tenant on public.supplier_invoice_items
  for all to authenticated
  using (establishment_id = public.current_establishment_id())
  with check (establishment_id = public.current_establishment_id());

revoke all on public.supplier_invoice_items from anon;
grant select, insert, update, delete on public.supplier_invoice_items to authenticated;

-- ---------------------------------------------------------------------------
-- C. suppliers : colonnes dédiées — extraction VERBATIM de 0044 (§2)
--    (catégorie, ICE, RC, adresse, ville, conditions de paiement, délai).
--    Déjà présentes en PRODUCTION ; créées ici en STAGING.
-- ---------------------------------------------------------------------------
alter table public.suppliers add column if not exists category text;
alter table public.suppliers add column if not exists ice text;
alter table public.suppliers add column if not exists rc text;
alter table public.suppliers add column if not exists address text;
alter table public.suppliers add column if not exists city text;
alter table public.suppliers add column if not exists payment_terms text;
alter table public.suppliers add column if not exists delivery_delay text;

-- ---------------------------------------------------------------------------
-- D. Métadonnées notes → colonnes : fonctions + trigger SUPPLIERS +
--    backfill — extraits VERBATIM de 0044 (§4, §5 suppliers, §6 suppliers).
--    ad_sync_contact_meta contient la branche 'clients' (corps identique à
--    PRODUCTION pour éviter toute dérive de fingerprint) ; sur STAGING cette
--    branche est inerte (trg_clients_ad_meta non créé — module clients hors
--    périmètre) et le plpgsql ne planifie les instructions SQL que à
--    l'exécution de la branche.
-- ---------------------------------------------------------------------------
create or replace function public.ad_notes_meta(p_notes text)
returns jsonb
language plpgsql
immutable
set search_path = pg_catalog, public
as $$
declare
  v_fin integer;
begin
  if p_notes is null or left(p_notes, 6) <> '[[AD]]' then
    return '{}'::jsonb;
  end if;
  v_fin := position('[[/AD]]' in p_notes);
  if v_fin = 0 then
    return '{}'::jsonb;
  end if;
  begin
    return substring(p_notes from 7 for v_fin - 7)::jsonb;
  exception when others then
    return '{}'::jsonb;
  end;
end;
$$;

comment on function public.ad_notes_meta(text) is
  'Décode le bloc de métadonnées [[AD]]{json}[[/AD]] de la colonne notes. Retourne {} si absent ou invalide.';

create or replace function public.ad_sync_contact_meta()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  m jsonb;
begin
  -- notes inchangées → sortie immédiate : une saisie directe dans les
  -- colonnes dédiées n'est jamais écrasée.
  if tg_op = 'UPDATE' and new.notes is not distinct from old.notes then
    return new;
  end if;

  m := public.ad_notes_meta(new.notes);

  -- POINT 4 — notes modifiées (INSERT ou UPDATE) → les colonnes suivent
  -- fidèlement les métadonnées : présent → valeur, absent/vidé → NULL
  -- (suppression synchronisée).
  -- À l'INSERT, une valeur saisie directement est conservée quand la
  -- métadonnée correspondante est absente (il n'y a rien à synchroniser).
  if tg_table_name = 'clients' then
    if tg_op = 'INSERT' then
      new.client_type := coalesce(nullif(m->>'type', ''), new.client_type);
      new.ice         := coalesce(nullif(m->>'ice', ''), new.ice);
      new.rc          := coalesce(nullif(m->>'rc', ''), new.rc);
    else
      new.client_type := nullif(m->>'type', '');
      new.ice         := nullif(m->>'ice', '');
      new.rc          := nullif(m->>'rc', '');
    end if;
  elsif tg_table_name = 'suppliers' then
    if tg_op = 'INSERT' then
      new.category       := coalesce(nullif(m->>'categorie', ''), new.category);
      new.ice            := coalesce(nullif(m->>'ice', ''), new.ice);
      new.rc             := coalesce(nullif(m->>'rc', ''), new.rc);
      new.address        := coalesce(nullif(m->>'adresse', ''), new.address);
      new.city           := coalesce(nullif(m->>'ville', ''), new.city);
      new.payment_terms  := coalesce(nullif(m->>'conditions', ''), new.payment_terms);
      new.delivery_delay := coalesce(nullif(m->>'delai', ''), new.delivery_delay);
    else
      new.category       := nullif(m->>'categorie', '');
      new.ice            := nullif(m->>'ice', '');
      new.rc             := nullif(m->>'rc', '');
      new.address        := nullif(m->>'adresse', '');
      new.city           := nullif(m->>'ville', '');
      new.payment_terms  := nullif(m->>'conditions', '');
      new.delivery_delay := nullif(m->>'delai', '');
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_suppliers_ad_meta on public.suppliers;
create trigger trg_suppliers_ad_meta
  before insert or update on public.suppliers
  for each row execute function public.ad_sync_contact_meta();

update public.suppliers s
set category       = coalesce(nullif(public.ad_notes_meta(s.notes)->>'categorie', ''), s.category),
    ice            = coalesce(nullif(public.ad_notes_meta(s.notes)->>'ice', ''), s.ice),
    rc             = coalesce(nullif(public.ad_notes_meta(s.notes)->>'rc', ''), s.rc),
    address        = coalesce(nullif(public.ad_notes_meta(s.notes)->>'adresse', ''), s.address),
    city           = coalesce(nullif(public.ad_notes_meta(s.notes)->>'ville', ''), s.city),
    payment_terms  = coalesce(nullif(public.ad_notes_meta(s.notes)->>'conditions', ''), s.payment_terms),
    delivery_delay = coalesce(nullif(public.ad_notes_meta(s.notes)->>'delai', ''), s.delivery_delay)
where public.ad_notes_meta(s.notes) <> '{}'::jsonb;

-- ---------------------------------------------------------------------------
-- E. Droits des deux fonctions — extraction VERBATIM de 0044 (§9, lignes
--    ad_notes_meta / ad_sync_contact_meta uniquement) : jamais d'exécution
--    publique ; authenticated et service_role conservés.
-- ---------------------------------------------------------------------------
revoke all on function public.ad_notes_meta(text) from public;
revoke execute on function public.ad_notes_meta(text) from anon;
revoke all on function public.ad_sync_contact_meta() from public;
revoke execute on function public.ad_sync_contact_meta() from anon;
grant execute on function public.ad_notes_meta(text) to authenticated;
grant execute on function public.ad_notes_meta(text) to service_role;
grant execute on function public.ad_sync_contact_meta() to authenticated;
grant execute on function public.ad_sync_contact_meta() to service_role;

commit;
