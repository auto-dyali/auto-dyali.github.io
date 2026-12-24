-- AUTO DYALI — 0096 : purchase_order_items.discount_pct/tva_pct + persistance
-- par les RPC de création BC/CD et par la conversion demande→BC (0093).
--
-- CONTEXTE (mission ACHATS PRO V2, P0-B « recalcul exact des BC avec
-- quantités, remises et TVA ») : purchase_order_items ne stockait que
-- unit_price = net unitaire arrondi (convention BC). La remise était donc
-- perdue et la TVA jamais persistée par ligne : impossible de recalculer
-- exactement le total TTC d'un BC édité (l'édition UI recalculait
-- Σ qté×net = HT, ignorant la TVA — total faux), et le « suivi produits »
-- manquait de données.
--
-- CORRECTIF (additif, idempotent) :
--   A. purchase_order_items += discount_pct, tva_pct (numeric NOT NULL DEFAULT 0,
--      check 0..100) — les lignes existantes reçoivent 0 (comportement inchangé) ;
--   B. creer_bon_commande + creer_commande_directe (corps 0079 verbatim hors
--      patch minimal) : lisent tva_pct du payload, le valident (0..100) et
--      persistent discount_pct/tva_pct sur chaque ligne ;
--   C. convertir_demande_en_commande (corps 0093 courant R3 verbatim hors patch) :
--      persiste discount_pct/tva_pct depuis supplier_purchase_request_lines.
--      TOUTES les corrections 0093 sont conservées (verrous FOR UPDATE,
--      déduplication, arrondi par ligne, ordre_kind omis, garde fournisseur).
--   Le total en-tête n'est PAS changé : il reste le TTC canonique
--   Σ round(qty×pu×(1−rem/100)×(1+tva/100),2) (creer_bon_commande/0079 déjà
--   correct ; convertir via compute_request_total/0093 déjà correct).
--
-- NATURE : 1 colonne additive ×2 + create or replace ×3 (mêmes signatures).
-- Aucune donnée supprimée, aucun contrat RPC modifié (signatures identiques).
-- Rollback : scripts/achats-pro/rollback-0096.sql (corps d'origine verbatim ;
-- les colonnes additives sont CONSERVÉES par choix — les corps d'origine
-- les ignorent, aucun effet ; les supprimer perderait la fidélité saisie).
-- STATUT : PRÉPARÉE — STAGING d'abord ; PRODUCTION : GO distinct requis.

begin;

-- ---------------------------------------------------------------------------
-- A. Colonnes additives
-- ---------------------------------------------------------------------------
alter table public.purchase_order_items add column if not exists discount_pct numeric not null default 0 check (discount_pct >= 0 and discount_pct <= 100);
alter table public.purchase_order_items add column if not exists tva_pct numeric not null default 0 check (tva_pct >= 0 and tva_pct <= 100);

-- ---------------------------------------------------------------------------
-- B. creer_bon_commande (0079 + patch 0096 minimal)
-- ---------------------------------------------------------------------------
create or replace function public.creer_bon_commande(
  p_supplier_id uuid,
  p_payload jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid; v_estab uuid;
  v_fournisseur record;
  v_reference text;
  v_po_id uuid;
  v_l jsonb;
  v_kind text;
  v_product_id uuid;
  v_label text;
  v_q numeric; v_pu numeric; v_rem numeric; v_tva_pct numeric; -- 0096
  v_total numeric;
  v_lines int := 0;
begin
  select out_uid, out_establishment_id into v_uid, v_estab from public._supplier_moderator_context();

  select * into v_fournisseur from public.suppliers
   where id = p_supplier_id and establishment_id = v_estab;
  if v_fournisseur is null then raise exception 'Fournisseur introuvable ou hors établissement.'; end if;

  v_reference := nullif(btrim(coalesce(p_payload->>'reference','')), '');
  if v_reference is null then
    v_reference := 'BC-' || to_char(now(),'YYYY') || '-' || lpad((floor(random()*100000))::int::text, 5, '0');
  end if;

  insert into public.purchase_orders
    (establishment_id, supplier_id, reference, status, ordered_at, expected_at, notes, total_amount, paid_amount, created_by)
  values (
    v_estab, p_supplier_id, v_reference, 'draft'::public.po_status,
    coalesce(nullif(p_payload->>'ordered_at','')::date, current_date),
    nullif(p_payload->>'expected_at','')::date,
    nullif(p_payload->>'notes',''),
    0, 0, v_uid
  ) returning id into v_po_id;

  for v_l in select * from jsonb_array_elements(coalesce(p_payload->'lines','[]'::jsonb))
  loop
    v_kind := coalesce(v_l->>'kind','product');
    v_label := btrim(coalesce(v_l->>'label',''));
    v_q := coalesce((v_l->>'quantity')::numeric, 0);
    v_pu := coalesce((v_l->>'unit_price')::numeric, 0);
    v_rem := coalesce((v_l->>'discount_pct')::numeric, 0);
    v_tva_pct := coalesce((v_l->>'tva_pct')::numeric, 0); -- 0096
    if v_label = '' then raise exception 'Ligne de commande sans désignation.'; end if;
    if v_q <= 0 then raise exception 'Ligne "%": quantité invalide.', v_label; end if;
    if v_pu < 0 or v_rem < 0 or v_rem > 100 or v_tva_pct < 0 or v_tva_pct > 100 then raise exception 'Ligne "%": prix/remise/TVA invalide(s).', v_label; end if; -- 0096
    if v_kind = 'product' then
      v_product_id := nullif(v_l->>'product_id','')::uuid;
      if v_product_id is null then
        raise exception 'Ligne produit "%": produit du catalogue STOCK obligatoire.', v_label;
      end if;
      if not exists (select 1 from public.products pr
                      where pr.id = v_product_id and pr.establishment_id = v_estab) then
        raise exception 'Ligne "%": produit hors catalogue STOCK de l''établissement.', v_label;
      end if;
    elsif v_kind = 'service' then
      v_product_id := null;
    else
      raise exception 'Ligne "%": type invalide (product/service).', v_label;
    end if;
    -- 0096 : discount_pct/tva_pct persistés par ligne (la remise reste incorporée
    -- au net unitaire stocké, convention BC ; la TVA permet le recalcul TTC exact
    -- à l'édition des lignes — voir achats-totaux.ts côté client).
    insert into public.purchase_order_items
      (establishment_id, purchase_order_id, product_id, label, quantity, received_quantity, unit_price, discount_pct, tva_pct)
    values (v_estab, v_po_id, v_product_id, v_label, v_q, 0, round(v_pu * (1 - v_rem/100), 2), v_rem, v_tva_pct);
    v_lines := v_lines + 1;
  end loop;

  v_total := nullif(p_payload->>'total_amount','')::numeric;
  if v_total is null then
    select coalesce(sum(round((l->>'quantity')::numeric * (l->>'unit_price')::numeric * (1 - coalesce((l->>'discount_pct')::numeric,0)/100)
      * (1 + coalesce((l->>'tva_pct')::numeric,0)/100), 2)),0)
      into v_total
      from jsonb_array_elements(coalesce(p_payload->'lines','[]'::jsonb)) l;
  end if;
  update public.purchase_orders set total_amount = coalesce(v_total,0) where id = v_po_id;

  return jsonb_build_object('ok', true, 'id', v_po_id, 'reference', v_reference, 'lines', v_lines, 'total', coalesce(v_total,0));
exception
  when unique_violation then
    raise exception 'Référence % déjà utilisée pour cet établissement.', v_reference;
end;
$$;

revoke all on function public.creer_bon_commande(uuid, jsonb) from public;
revoke execute on function public.creer_bon_commande(uuid, jsonb) from anon;
grant execute on function public.creer_bon_commande(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- C. creer_commande_directe (0079 + patch 0096 minimal)
-- ---------------------------------------------------------------------------
create or replace function public.creer_commande_directe(
  p_supplier_id uuid,
  p_payload jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid; v_estab uuid;
  v_fournisseur record;
  v_reference text;
  v_po_id uuid;
  v_l jsonb;
  v_kind text; v_product_id uuid; v_label text;
  v_q numeric; v_pu numeric; v_rem numeric; v_tva_pct numeric; -- 0096
  v_total numeric;
  v_lines int := 0;
begin
  select out_uid, out_establishment_id into v_uid, v_estab from public._supplier_moderator_context();

  select * into v_fournisseur from public.suppliers
   where id = p_supplier_id and establishment_id = v_estab;
  if v_fournisseur is null then raise exception 'Fournisseur introuvable ou hors établissement.'; end if;

  v_reference := nullif(btrim(coalesce(p_payload->>'reference','')), '');
  if v_reference is null then
    v_reference := 'CD-' || to_char(now(),'YYYY') || '-' || lpad((floor(random()*100000))::int::text, 5, '0');
  end if;

  insert into public.purchase_orders
    (establishment_id, supplier_id, reference, status, order_kind, source_channel, ordered_by_name,
     ordered_at, expected_at, notes, total_amount, paid_amount, created_by)
  values (
    v_estab, p_supplier_id, v_reference, 'draft'::public.po_status,
    'commande_directe',
    coalesce(nullif(p_payload->>'source_channel',''),'telephone'),
    nullif(btrim(coalesce(p_payload->>'ordered_by_name','')),''),
    coalesce(nullif(p_payload->>'ordered_at','')::date, current_date),
    nullif(p_payload->>'expected_at','')::date,
    nullif(p_payload->>'notes',''),
    0, 0, v_uid
  ) returning id into v_po_id;

  for v_l in select * from jsonb_array_elements(coalesce(p_payload->'lines','[]'::jsonb))
  loop
    v_kind := coalesce(v_l->>'kind','product');
    v_label := btrim(coalesce(v_l->>'label',''));
    v_q := coalesce((v_l->>'quantity')::numeric, 0);
    v_pu := coalesce((v_l->>'unit_price')::numeric, 0);
    v_rem := coalesce((v_l->>'discount_pct')::numeric, 0);
    v_tva_pct := coalesce((v_l->>'tva_pct')::numeric, 0); -- 0096
    if v_label = '' then raise exception 'Ligne de commande directe sans désignation.'; end if;
    if v_q <= 0 then raise exception 'Ligne "%": quantité invalide.', v_label; end if;
    if v_pu < 0 or v_rem < 0 or v_rem > 100 or v_tva_pct < 0 or v_tva_pct > 100 then raise exception 'Ligne "%": prix/remise/TVA invalide(s).', v_label; end if; -- 0096
    if v_kind = 'product' then
      v_product_id := nullif(v_l->>'product_id','')::uuid;
      if v_product_id is null then
        raise exception 'Ligne produit "%": produit du catalogue STOCK obligatoire.', v_label;
      end if;
      if not exists (select 1 from public.products pr
                      where pr.id = v_product_id and pr.establishment_id = v_estab) then
        raise exception 'Ligne "%": produit hors catalogue STOCK de l''établissement.', v_label;
      end if;
    elsif v_kind = 'service' then
      v_product_id := null;
    else
      raise exception 'Ligne "%": type invalide (product/service).', v_label;
    end if;
    -- 0096 : discount_pct/tva_pct persistés par ligne (la remise reste incorporée
    -- au net unitaire stocké, convention BC ; la TVA permet le recalcul TTC exact
    -- à l'édition des lignes — voir achats-totaux.ts côté client).
    insert into public.purchase_order_items
      (establishment_id, purchase_order_id, product_id, label, quantity, received_quantity, unit_price, discount_pct, tva_pct)
    values (v_estab, v_po_id, v_product_id, v_label, v_q, 0, round(v_pu * (1 - v_rem/100), 2), v_rem, v_tva_pct);
    v_lines := v_lines + 1;
  end loop;

  v_total := nullif(p_payload->>'total_amount','')::numeric;
  if v_total is null then
    select coalesce(sum(round((l->>'quantity')::numeric * (l->>'unit_price')::numeric * (1 - coalesce((l->>'discount_pct')::numeric,0)/100)
      * (1 + coalesce((l->>'tva_pct')::numeric,0)/100), 2)),0)
      into v_total
      from jsonb_array_elements(coalesce(p_payload->'lines','[]'::jsonb)) l;
  end if;
  update public.purchase_orders set total_amount = coalesce(v_total,0) where id = v_po_id;

  return jsonb_build_object('ok', true, 'id', v_po_id, 'reference', v_reference, 'lines', v_lines, 'total', coalesce(v_total,0));
exception
  when unique_violation then
    raise exception 'Référence % déjà utilisée pour cet établissement.', v_reference;
end;
$$;

revoke all on function public.creer_commande_directe(uuid, jsonb) from public;
revoke execute on function public.creer_commande_directe(uuid, jsonb) from anon;
grant execute on function public.creer_commande_directe(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- D. convertir_demande_en_commande (0093 R3 + patch 0096 minimal)
-- ---------------------------------------------------------------------------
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
  v_total            numeric(12,2);
  v_actor_id         uuid := auth.uid();
  v_actor_role       text;
  v_po_id            uuid;
  v_reference        text;
  v_ref_attempts     int := 0;
begin
  -- 0093-R1 : verrou ligne — DEUX conversions simultanées ne peuvent plus
  -- lire « validee + converted_to_po_id null » toutes les deux : la seconde
  -- attend, relit l'état « convertie » et échoue sur le garde dédié.
  select establishment_id, requester_id, supplier_id, status, total_amount
  into v_establishment_id, v_requester_id, v_supplier_id, v_status, v_total
  from public.supplier_purchase_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'Demande d''achat introuvable.';
  end if;

  if v_establishment_id is distinct from public.current_establishment_id() then
    raise exception 'Accès refusé : demande appartenant à un autre établissement.';
  end if;

  -- 0093 : conversion réservée Manager/saas_admin
  select role into v_actor_role
  from public.profiles
  where id = v_actor_id;

  if v_actor_role is null or v_actor_role not in ('manager','saas_admin') then
    raise exception 'Seul un Manager peut convertir une demande en bon de commande.';
  end if;

  if v_status <> 'validee' then
    raise exception 'Seule une demande validée peut être convertie en commande (actuel : %).', v_status;
  end if;

  -- 0093 : purchase_orders.supplier_id est NOT NULL (contrainte existante du
  -- schéma) alors qu'une demande peut être créée « sans fournisseur prédéfini ».
  -- Découvert par test réel (ERROR 23502 brute). On remplace la violation SQL
  -- par une erreur claire et actionnable ; l'affectation passe par la RPC
  -- affecter_fournisseur_demande (section 8).
  if v_supplier_id is null then
    raise exception 'Un fournisseur est requis pour convertir la demande en bon de commande. Affectez d''abord un fournisseur à la demande.';
  end if;

  -- Empêcher la conversion multiple
  if exists (
    select 1 from public.supplier_purchase_requests r2
    where r2.converted_to_po_id is not null
      and r2.id = p_request_id
  ) then
    raise exception 'Cette demande a déjà été convertie en commande.';
  end if;

  -- 0093-R2 : total du BC recalculé par la fonction UNIQUE compute_request_total
  -- (arrondi par ligne — convention exacte des creer_bon_commande /
  -- creer_commande_directe existants). Garantit : total de la demande ==
  -- total du BC au centime, quelles que soient remise et TVA des lignes.
  select public.compute_request_total(p_request_id) into v_total;

  -- 0093-R2 : référence au format CONVENTIONNEL existant (BC-AAAA-NNNNN,
  -- 5 chiffres comme creer_bon_commande) avec boucle anti-collision sur
  -- UNIQUE (establishment_id, reference) — l'ancienne version 4 chiffres
  -- sans garde pouvait entrer en collision (et échouer brutalement).
  loop
    select 'BC-' || to_char(now(), 'YYYY') || '-' || lpad((floor(random()*100000))::int::text, 5, '0')
    into v_reference;
    if not exists (
      select 1 from public.purchase_orders po
      where po.establishment_id = v_establishment_id
        and po.reference = v_reference
    ) then
      exit;
    end if;
    v_ref_attempts := v_ref_attempts + 1;
    if v_ref_attempts > 10 then
      raise exception 'Référence du bon de commande impossible à générer (collisions répétées). Réessayez.';
    end if;
  end loop;

  -- Commande fournisseur (brouillon ; le flux réception existant prend le relais)
  -- 0093-R3 (correctif Production) : la colonne order_kind N'EXISTE PAS dans
  -- purchase_orders en Production (elle n'existe qu'en Staging : divergence de
  -- schéma héritée de 0092, jamais exercée en Production car 0 BC). Le flux BC
  -- existant creer_bon_commande n'insère PAS order_kind non plus — c'est la
  -- convention Production. On omet donc order_kind : en Staging le défaut de
  -- colonne ('bon_commande') s'applique, en Production la colonne absente n'est
  -- pas renseignée. Statut enum 'draft' explicite conservé (colonne presente
  -- dans les deux schémas).
  insert into public.purchase_orders (
    establishment_id, supplier_id, reference, status, ordered_at,
    expected_at, total_amount, paid_amount, created_by
  ) values (
    v_establishment_id, v_supplier_id, v_reference, 'draft'::public.po_status, now(),
    now() + interval '7 days', v_total, 0, v_actor_id
  ) returning id into v_po_id;

  -- 0093 : INSERT corrigé — purchase_order_items ne possède ni kind,
  -- ni discount_pct, ni tva_pct (vérifié en base STAGING).
  -- 0093-R2 : unit_price du BC = PRIX NET DE REMISE
  -- round(unit_price × (1 − discount_pct/100), 2) — convention EXACTE de
  -- creer_bon_commande / creer_commande_directe. La TVA par ligne n'existe
  -- pas dans le schéma BC (comme dans le flux existant) : elle est portée
  -- par le total_amount TTC de l'en-tête.
  -- 0096 : discount_pct/tva_pct persistés par ligne depuis les lignes de la
  -- demande (fidélité financière + recalcul TTC exact à l'édition des lignes).
  insert into public.purchase_order_items (
    establishment_id, purchase_order_id, product_id, label, quantity,
    received_quantity, unit_price, discount_pct, tva_pct
  )
  select
    establishment_id, v_po_id, product_id, label, quantity,
    0, round(unit_price * (1 - discount_pct / 100), 2), discount_pct, tva_pct
  from public.supplier_purchase_request_lines
  where request_id = p_request_id;

  -- 0093 : marque réellement la demande comme convertie
  update public.supplier_purchase_requests
  set status = 'convertie', converted_to_po_id = v_po_id, updated_at = now()
  where id = p_request_id;

  insert into public.supplier_purchase_request_events (
    establishment_id, request_id, actor_id, event_type, from_status, to_status, payload, created_at
  ) values (
    v_establishment_id, p_request_id, v_actor_id,
    'conversion', 'validee', 'convertie',
    jsonb_build_object('commande_id', v_po_id, 'reference', v_reference),
    now()
  );

  return jsonb_build_object(
    'ok', true,
    'request_id', p_request_id,
    'commande_id', v_po_id,
    'reference', v_reference,
    'status', 'convertie',
    'po_status', 'draft',
    'total_amount', v_total
  );

exception
  -- 0093-R2 : filet final si collision de référence malgré la boucle
  -- (convention creer_bon_commande) — message clair plutôt qu'erreur SQL brute.
  when unique_violation then
    raise exception 'Référence % déjà utilisée pour cet établissement. Réessayez la conversion.', v_reference;
end;
$$;

revoke all on function public.convertir_demande_en_commande(uuid) from public;
revoke execute on function public.convertir_demande_en_commande(uuid) from anon;
grant execute on function public.convertir_demande_en_commande(uuid) to authenticated;

commit;
