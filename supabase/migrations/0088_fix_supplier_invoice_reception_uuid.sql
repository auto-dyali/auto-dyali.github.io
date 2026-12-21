-- ACHATS PRO — 0088 : correctif UUID des reception_id dans creer_facture_fournisseur
-- Deux bugs types bloquaient la liaison facture <-> receptions (decision 1.6 / migration 0077) :
--   1) INSERT supplier_invoices.reception_id (colonne uuid) recevait
--      (p_payload->'reception_ids')::jsonb ->> 0 qui est du TEXTE sans cast
--      -> erreur « column reception_id is of type uuid but expression is of type text ».
--      Correctif : nullif(... ->> 0, '')::uuid.
--   2) Boucle de liaison (jsonb_array_elements(...))::uuid : aucun cast jsonb->uuid
--      n'existe en PostgreSQL -> erreur « cannot cast type jsonb to uuid »
--      (bug masque par le bug 1, atteint des que le bug 1 est corrige).
--      Correctif : (jsonb_array_elements(...) #>> '{}')::uuid (extraction scalaire texte puis cast).
-- Aucune modification de donnees. Idempotent (create or replace).
-- Conserve : validations, controles d'etablissement/permissions (_supplier_moderator_context),
-- lignes de facture, associations multiples aux receptions (table de jointure 0077,
-- ON CONFLICT (invoice_id, reception_id) DO NOTHING), regles de montants/TVA, anti-doublon facture.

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
  v_net numeric; v_tva numeric; v_ttc numeric;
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
    v_total_calc := v_total_calc + round(v_pu * (1 - v_rem/100) * (1 + v_tva_pct/100), 2);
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
    v_net := round(v_pu * (1 - v_rem/100), 2);
    v_tva := round(v_net * v_tva_pct/100, 2);
    insert into public.supplier_invoice_items
      (establishment_id, invoice_id, product_id, label, quantity, unit_price, discount_pct, tva_amount, ttc_amount)
    values (v_estab, v_invoice_id, v_product_id, v_label, v_q, v_net, v_rem, v_tva, v_net + v_tva);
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
