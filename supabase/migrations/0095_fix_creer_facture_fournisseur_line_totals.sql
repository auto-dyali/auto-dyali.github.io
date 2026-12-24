-- AUTO DYALI — 0095 : CORRECTIF FINANCIER creer_facture_fournisseur (quantites)
--
-- PROBLEME (decouvert par smoke fonctionnel STAGING le 24/12/2026, chantier
-- ACHATS PRO V2 — cartographie docs/sessions/achats-pro-v2/CARTOGRAPHIE.md) :
-- le corps actuel (0088, herite de 0079) calculait :
--   1. le TOTAL de la facture sans multiplier par la quantite :
--      round(pu x (1-rem/100) x (1+tva/100), 2) au lieu de
--      round(qty x pu x (1-rem/100) x (1+tva/100), 2) ;
--   2. tva_amount / ttc_amount de chaque ligne supplier_invoice_items sur le
--      prix net UNITAIRE au lieu des montants de LIGNE.
-- Effets : total de facture faux des qu une ligne a Qty > 1 (donc reste a
-- payer, garde « paye > total »), aggregations « suivi produits » fausses.
-- Preuve mesuree : lignes Qty2x50 EUR TVA20 + Qty1x30 EUR rem10 TVA10 ->
-- total facture 89.70 au lieu de 149.70.
--
-- CORRECTIF (corps 0088 conserve a l identique hors calculs) :
--   * total = SUM round(qty x pu x (1-rem/100) x (1+tva/100), 2) — meme
--     convention que creer_bon_commande (0079, CORRECT : il multiplie bien
--     par qty) et compute_request_total (0093) ;
--   * ligne : unit_price = net unitaire round(pu x (1-rem/100), 2) (convention
--     BC conservee), tva_amount/ttc_amount = montants de LIGNE avec arrondi
--     simple par ligne, identite exacte ttc = ht + tva (v_tva := v_ttc - v_ht) ;
--   * garde doublon de numero (unique_violation) et controles role/etablissement/
--     produits inchanges (corps 0088 verbatim).
--
-- NATURE : create or replace fonction seule — aucune table, aucune donnee,
-- aucun changement de signature (uuid, jsonb) ni de privileges.
-- Rollback : scripts/achats-pro/rollback-0095.sql (corps 0088 verbatim).
-- STATUT : PREPAREE — STAGING dabord ; PRODUCTION : GO distinct requis.

begin;

create or replace function public.creer_facture_fournisseur(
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
  v_number text;
  v_invoice_id uuid;
  v_l jsonb;
  v_kind text; v_product_id uuid; v_label text;
  v_q numeric; v_pu numeric; v_rem numeric; v_tva_pct numeric;
  v_net numeric; v_ht numeric; v_tva numeric; v_ttc numeric;
  v_total_calc numeric := 0;
  v_total numeric;
  v_paid numeric;
  v_lines int := 0;
  v_r uuid;
  v_receptions int := 0;
  v_first_reception uuid := null;
begin
  select out_uid, out_establishment_id into v_uid, v_estab from public._supplier_moderator_context();

  select * into v_fournisseur from public.suppliers
   where id = p_supplier_id and establishment_id = v_estab;
  if v_fournisseur is null then raise exception 'Fournisseur introuvable ou hors établissement.'; end if;

  v_number := btrim(coalesce(p_payload->>'number',''));
  if v_number = '' then raise exception 'Numéro de facture requis.'; end if;

  -- Totaux calculés depuis les lignes (source de vérité).
  for v_l in select * from jsonb_array_elements(coalesce(p_payload->'lines','[]'::jsonb))
  loop
    v_q := coalesce((v_l->>'quantity')::numeric, 0);
    v_pu := coalesce((v_l->>'unit_price')::numeric, 0);
    v_rem := coalesce((v_l->>'discount_pct')::numeric, 0);
    v_tva_pct := coalesce((v_l->>'tva_pct')::numeric, 0);
    -- 0095 : LE TOTAL DE LA FACTURE MULTIPLIE PAR LA QUANTITE (le corps 0088
    -- oubliait v_q : total faux des qu une ligne a Qty > 1).
    v_total_calc := v_total_calc + round(v_q * v_pu * (1 - v_rem/100) * (1 + v_tva_pct/100), 2);
  end loop;

  v_total := coalesce(nullif(p_payload->>'total','')::numeric, v_total_calc);
  v_paid := coalesce(nullif(p_payload->>'paid_amount','')::numeric, 0);
  if v_paid < 0 then raise exception 'Montant payé négatif interdit.'; end if;
  if v_paid > v_total then raise exception 'Montant payé (%, > total facturé (%). Doublon de paiement ?', v_paid, v_total; end if;

  insert into public.supplier_invoices
    (establishment_id, supplier_id, purchase_order_id, delivery_note_id, reception_id,
     number, invoice_date, due_date, total, paid_amount, status, notes, created_by)
  values (
    v_estab, p_supplier_id,
    nullif(p_payload->>'purchase_order_id','')::uuid,
    nullif(p_payload->>'delivery_note_id','')::uuid,
    nullif((p_payload->'reception_ids')::jsonb ->> 0, '')::uuid,
    v_number,
    coalesce(nullif(p_payload->>'invoice_date','')::date, current_date),
    nullif(p_payload->>'due_date','')::date,
    v_total, v_paid,
    coalesce(nullif(p_payload->>'status',''),'a_payer'),
    nullif(p_payload->>'notes',''),
    v_uid
  ) returning id into v_invoice_id;

  -- Correction du lien entête sur les lignes (invoice_id provisoire null).
  update public.supplier_invoice_items set invoice_id = v_invoice_id where invoice_id is null;

  -- (les lignes sont insertées APRÈS l'entête dans la boucle dédiée ci-dessous)
  for v_l in select * from jsonb_array_elements(coalesce(p_payload->'lines','[]'::jsonb))
  loop
    v_kind := coalesce(v_l->>'kind','product');
    v_label := btrim(coalesce(v_l->>'label',''));
    v_q := coalesce((v_l->>'quantity')::numeric, 0);
    v_pu := coalesce((v_l->>'unit_price')::numeric, 0);
    v_rem := coalesce((v_l->>'discount_pct')::numeric, 0);
    v_tva_pct := coalesce((v_l->>'tva_pct')::numeric, 0);
    if v_label = '' then raise exception 'Ligne facture sans désignation.'; end if;
    if v_q <= 0 then raise exception 'Ligne "%": quantité invalide.', v_label; end if;
    if v_pu < 0 or v_rem < 0 or v_rem > 100 or v_tva_pct < 0 or v_tva_pct > 100 then
      raise exception 'Ligne "%": prix/remise/TVA invalide(s).', v_label;
    end if;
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
    -- 0095 : tva_amount/ttc_amount sont des montants DE LIGNE (x quantite) et
    -- non unitaires (le corps 0088 les calculait sur le prix NET UNITAIRE :
    -- aggregations suivi produits et reste a payer faux des qu Qty > 1).
    -- Convention canonique (creer_bon_commande / compute_request_total 0093) :
    -- arrondi SIMPLE par ligne ; unit_price reste le net UNITAIRE (convention BC) ;
    -- v_tva := v_ttc - v_ht -> identite exacte ttc = ht + tva, sans double arrondi.
    v_net := round(v_pu * (1 - v_rem/100), 2);
    v_ht := round(v_q * v_pu * (1 - v_rem/100), 2);
    v_ttc := round(v_q * v_pu * (1 - v_rem/100) * (1 + v_tva_pct/100), 2);
    v_tva := v_ttc - v_ht;
    insert into public.supplier_invoice_items
      (establishment_id, invoice_id, product_id, label, quantity, unit_price, discount_pct, tva_amount, ttc_amount)
    values (v_estab, v_invoice_id, v_product_id, v_label, v_q, v_net, v_rem, v_tva, v_ttc);
    v_lines := v_lines + 1;
  end loop;

  -- Réceptions liées (multiple, décision 1.6) : table de jointure 0077.
  for v_r in select (jsonb_array_elements(coalesce(p_payload->'reception_ids','[]'::jsonb)) #>> '{}')::uuid
  loop
    if not exists (
      select 1 from public.supplier_receptions sr
       where sr.id = v_r and sr.establishment_id = v_estab
         and (select supplier_id from public.supplier_invoices where id = v_invoice_id) is not null
         and sr.supplier_id = (select supplier_id from public.supplier_invoices where id = v_invoice_id)
    ) then
      raise exception 'Réception % hors établissement/fournisseur de la facture.', v_r;
    end if;
    insert into public.supplier_invoice_receptions (establishment_id, invoice_id, reception_id)
    values (v_estab, v_invoice_id, v_r)
    on conflict (invoice_id, reception_id) do nothing;
    v_receptions := v_receptions + 1;
    if v_first_reception is null then v_first_reception := v_r; end if;
  end loop;
  if v_first_reception is not null then
    update public.supplier_invoices set reception_id = v_first_reception where id = v_invoice_id;
  end if;

  return jsonb_build_object('ok', true, 'id', v_invoice_id, 'number', v_number,
    'lines', v_lines, 'receptions', v_receptions, 'total', v_total);
exception
  when unique_violation then
    raise exception 'Doublon facture : ce numéro existe déjà pour cet établissement.';
end;
$$;


revoke all on function public.creer_facture_fournisseur(uuid, jsonb) from public;
revoke execute on function public.creer_facture_fournisseur(uuid, jsonb) from anon;
grant execute on function public.creer_facture_fournisseur(uuid, jsonb) to authenticated;

commit;
