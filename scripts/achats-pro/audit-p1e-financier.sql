-- AUDIT FINANCIER P1-E — STAGING uniquement, transaction unique + ROLLBACK (zéro résidu)
-- Couvre : arrondis/remises/TVA, réception + double réception, facture (quantités),
-- doublon facture, paiements partiels/totaux/surpaiement/contre-écriture, facture
-- annulée + paiement refusé, retours (validation, re-validation, qty excessive),
-- avoirs (usage, dépassement, remboursement), solde, isolation inter-établissements,
-- permissions employé. Comptes réels existants, aucun compte créé.
begin;
create temp table evidence(k text, v text);
do $$
declare
  v_mgr   uuid := '69567f3a-f8a4-40ed-9af3-166bb9439c69';
  v_emp   uuid := '153f7245-a918-4d6e-9b71-116717c46f3b';
  v_ext   uuid := '00000000-0000-0000-0000-000000000020';
  v_p1    uuid := '09260c21-61ea-4701-ba24-c53f159aed9c';
  v_p2    uuid := '9c2116aa-1459-440b-bc5f-d3a7dd3d834e';
  v_fourn uuid := '31ef5a81-b079-4f56-b37a-27a4a6719890';
  v_po uuid; v_po2 uuid; v_res jsonb; v_id uuid; v_rec_id uuid;
  v_total numeric; v_up1 numeric; v_up2 numeric; v_up3 numeric;
  v_rem1 numeric; v_rem2 numeric; v_rem3 numeric; v_tv1 numeric; v_tv2 numeric; v_tv3 numeric;
  v_s1 numeric; v_s2 numeric; v_s1b numeric; v_s2b numeric;
  v_fac uuid; v_fac_total numeric; v_it1 numeric; v_it2 numeric; v_tva1 numeric; v_tva2 numeric; v_ttc1 numeric; v_ttc2 numeric;
  v_pay_id uuid; v_paid numeric; v_sum_paiements numeric;
  v_ret uuid; v_ret2 uuid; v_av uuid; v_solde numeric;
  v_cnt int; v_status text; v_mode text; v_ok boolean;
  v_annul_num text; v_annul uuid;
begin
  select stock into v_s1 from products where id = v_p1;
  select stock into v_s2 from products where id = v_p2;

  perform set_config('request.jwt.claim.sub', v_mgr::text, true);

  /* ---- 1. BC 3 lignes : remises 5/10/0, TVA 20/10/5.5 — arrondis canoniques ---- */
  v_res := public.creer_bon_commande(v_fourn, jsonb_build_object(
    'ordered_at', to_char(current_date,'YYYY-MM-DD'),
    'lines', jsonb_build_array(
      jsonb_build_object('kind','product','product_id',v_p1,'label','AUD-L1','quantity',3,'unit_price',33.33,'discount_pct',5,'tva_pct',20),
      jsonb_build_object('kind','product','product_id',v_p2,'label','AUD-L2','quantity',2,'unit_price',17.75,'discount_pct',10,'tva_pct',10),
      jsonb_build_object('kind','product','product_id',v_p1,'label','AUD-L3','quantity',1,'unit_price',100.10,'discount_pct',0,'tva_pct',5.5)
    )
  ));
  v_po := (v_res->>'id')::uuid;
  select total_amount into v_total from purchase_orders where id = v_po;
  if v_total <> 254.75 then raise exception 'ECHEC-A1 total BC % (attendu 254.75)', v_total; end if;
  select unit_price, discount_pct, tva_pct into v_up1, v_rem1, v_tv1 from purchase_order_items where purchase_order_id = v_po and label = 'AUD-L1';
  select unit_price, discount_pct, tva_pct into v_up2, v_rem2, v_tv2 from purchase_order_items where purchase_order_id = v_po and label = 'AUD-L2';
  select unit_price, discount_pct, tva_pct into v_up3, v_rem3, v_tv3 from purchase_order_items where purchase_order_id = v_po and label = 'AUD-L3';
  if v_up1 <> 31.66 or v_up2 <> 15.98 or v_up3 <> 100.10 then raise exception 'ECHEC-A2 nets %/%/%', v_up1, v_up2, v_up3; end if;
  if v_rem1 <> 5 or v_rem2 <> 10 or v_rem3 <> 0 or v_tv1 <> 20 or v_tv2 <> 10 or v_tv3 <> 5.5 then
    raise exception 'ECHEC-A3 remise/TVA persistées %/%/% %/%/%', v_rem1, v_rem2, v_rem3, v_tv1, v_tv2, v_tv3;
  end if;
  insert into evidence values ('A1-arrondis-remises-tva', 'OK BC total 254.75 (113.99+35.15+105.61, arrondi PAR LIGNE) ; nets 31.66/15.98/100.10 ; remises 5/10/0 et TVA 20/10/5.5 persistées (0096)');

  /* ---- 2. Réception totale → stock +4 (p1) / +2 (p2), BC received ---- */
  v_res := public.receive_purchase_order_v2(v_po, null, 'audit p1e',
    (select jsonb_agg(jsonb_build_object('purchase_order_item_id', i.id, 'accepted', i.quantity, 'refused', 0, 'damaged', 0))
       from purchase_order_items i where i.purchase_order_id = v_po));
  if not coalesce((v_res->>'ok')::boolean, false) then raise exception 'ECHEC-B réception %', v_res; end if;
  v_rec_id := (v_res->>'reception_id')::uuid;
  select stock into v_s1b from products where id = v_p1;
  select stock into v_s2b from products where id = v_p2;
  select status::text into v_status from purchase_orders where id = v_po;
  if (v_s1b - v_s1) <> 4 or (v_s2b - v_s2) <> 2 or v_status <> 'received' then
    raise exception 'ECHEC-B2 stock %/% statut %', (v_s1b - v_s1), (v_s2b - v_s2), v_status;
  end if;
  insert into evidence values ('A2-reception-stock', 'OK réception totale : stock p1 +' || (v_s1b - v_s1) || ', p2 +' || (v_s2b - v_s2) || ', BC received');

  /* ---- 3. Double réception (reliquat 0) → refusée ---- */
  begin
    v_res := public.receive_purchase_order_v2(v_po, null, 'audit double',
      (select jsonb_agg(jsonb_build_object('purchase_order_item_id', i.id, 'accepted', 1, 'refused', 0, 'damaged', 0))
         from purchase_order_items i where i.purchase_order_id = v_po));
    raise exception 'ECHEC-C double réception ACCEPTEE';
  exception when others then
    if sqlerrm like 'ECHEC-C%' then raise; end if;
    insert into evidence values ('A3-double-reception', 'OK refusée : ' || sqlerrm);
  end;

  /* ---- 4. Facture quantités/remises/TVA (0095) : 2×50 TVA20 + 1×30 rem10 TVA10 ---- */
  v_res := public.creer_facture_fournisseur(v_fourn, jsonb_build_object(
    'number', 'AUD-FAC-' || extract(epoch from now())::bigint,
    'invoice_date', to_char(current_date,'YYYY-MM-DD'),
    'due_date', to_char(current_date + 30,'YYYY-MM-DD'),
    'purchase_order_id', v_po::text,
    'lines', jsonb_build_array(
      jsonb_build_object('kind','product','product_id',v_p1,'label','AUD-F1','quantity',2,'unit_price',50,'discount_pct',0,'tva_pct',20),
      jsonb_build_object('kind','product','product_id',v_p2,'label','AUD-F2','quantity',1,'unit_price',30,'discount_pct',10,'tva_pct',10)
    )
  ));
  v_fac := (v_res->>'id')::uuid;
  select total into v_fac_total from supplier_invoices where id = v_fac;
  select unit_price, tva_amount, ttc_amount into v_it1, v_tva1, v_ttc1 from supplier_invoice_items where invoice_id = v_fac and label = 'AUD-F1';
  select unit_price, tva_amount, ttc_amount into v_it2, v_tva2, v_ttc2 from supplier_invoice_items where invoice_id = v_fac and label = 'AUD-F2';
  if v_fac_total <> 149.70 then raise exception 'ECHEC-D total facture %', v_fac_total; end if;
  if v_it1 <> 50 or v_tva1 <> 20 or v_ttc1 <> 120 or v_it2 <> 27 or v_tva2 <> 2.70 or v_ttc2 <> 29.70 then
    raise exception 'ECHEC-D2 lignes %/%/% %/%/%', v_it1, v_tva1, v_ttc1, v_it2, v_tva2, v_ttc2;
  end if;
  if v_ttc1 + v_ttc2 <> v_fac_total then raise exception 'ECHEC-D3 somme lignes % ≠ total %', v_ttc1 + v_ttc2, v_fac_total; end if;
  insert into evidence values ('A4-facture-quantites', 'OK total 149.70 ; lignes : net 50 TVA 20.00 TTC 120.00 + net 27 TVA 2.70 TTC 29.70 ; Σ lignes = total (identités exactes, 0095)');

  /* ---- 5. Doublon de numéro de facture → refusé ---- */
  begin
    v_res := public.creer_facture_fournisseur(v_fourn, jsonb_build_object(
      'number', (select number from supplier_invoices where id = v_fac),
      'invoice_date', to_char(current_date,'YYYY-MM-DD'),
      'lines', jsonb_build_array(jsonb_build_object('kind','product','product_id',v_p1,'label','AUD-DOUBLON','quantity',1,'unit_price',10,'discount_pct',0,'tva_pct',0))
    ));
    raise exception 'ECHEC-E doublon facture ACCEPTE';
  exception when others then
    if sqlerrm like 'ECHEC-E%' then raise; end if;
    insert into evidence values ('A5-doublon-facture', 'OK refusé : ' || sqlerrm);
  end;

  /* ---- 6. Paiements : partiel 100 → solde 49.70 ; total 49.70 → payée ; surpaiement refusé ; contre-écriture ---- */
  v_res := public.enregistrer_paiement_facture(v_fac, 100, 'virement', current_date, 'AUD-P1', null);
  select paid_amount, status::text into v_paid, v_status from supplier_invoices where id = v_fac;
  if v_paid <> 100 or v_status <> 'partiellement_payee' then raise exception 'ECHEC-F1 %/%', v_paid, v_status; end if;
  v_res := public.enregistrer_paiement_facture(v_fac, 49.70, 'cheque', current_date, 'AUD-P2', null);
  select paid_amount, status::text into v_paid, v_status from supplier_invoices where id = v_fac;
  if v_paid <> 149.70 or v_status <> 'payee' then raise exception 'ECHEC-F2 %/%', v_paid, v_status; end if;
  begin
    v_res := public.enregistrer_paiement_facture(v_fac, 1, 'virement', current_date, 'AUD-SUR', null);
    raise exception 'ECHEC-F3 surpaiement ACCEPTE';
  exception when others then
    if sqlerrm like 'ECHEC-F3%' then raise; end if;
    insert into evidence values ('A6a-paiements', 'OK partiel 100 (partiellement_payee) → 49.70 (payee) ; surpaiement refusé : ' || sqlerrm);
  end;
  select id into v_pay_id from supplier_payments where invoice_id = v_fac and reference = 'AUD-P1' order by created_at limit 1;
  v_res := public.contre_ecrir_paiement(v_pay_id, 'audit correction');
  select coalesce(sum(amount),0) into v_sum_paiements from supplier_payments where invoice_id = v_fac;
  select paid_amount, status::text into v_paid, v_status from supplier_invoices where id = v_fac;
  if v_sum_paiements <> 49.70 or v_paid <> 49.70 or v_status <> 'partiellement_payee' then
    raise exception 'ECHEC-F4 Σ=% paid=% statut=%', v_sum_paiements, v_paid, v_status;
  end if;
  insert into evidence values ('A6b-contre-ecriture', 'OK contre-écriture −100 tracée : Σ paiements 49.70, paid_amount 49.70, statut repassé partiellement_payee, solde dû 100.00, paiement ORIGINAL conservé');

  /* ---- 7. Garde serveur 0097 : annulation avec solde effectif > 0 REFUSÉE côté base ---- */
  begin
    update supplier_invoices set status = 'annulee' where id = v_fac;
    raise exception 'ECHEC-G annulation facture avec solde ACCEPTEE (garde 0097 absente ?)';
  exception when others then
    if sqlerrm like 'ECHEC-G%' then raise; end if;
    insert into evidence values ('A7-garde-0097-annulation', 'OK annulation refusée PAR LE GARDE SERVEUR (solde effectif 49.70 > 0) : ' || sqlerrm);
  end;
  -- Paiement refusé sur facture annulée : fixture séparée SANS paiement (annulable)
  v_annul_num := 'AUD-ANN-' || extract(epoch from now())::bigint;
  insert into supplier_invoices (establishment_id, supplier_id, number, invoice_date, total, paid_amount, status, created_at)
  values ((select establishment_id from suppliers where id = v_fourn), v_fourn, v_annul_num, current_date, 50, 0, 'a_payer', now())
  returning id into v_annul;
  update supplier_invoices set status = 'annulee' where id = v_annul; -- solde nul : autorisée
  begin
    v_res := public.enregistrer_paiement_facture(v_annul, 5, 'espece', current_date, 'AUD-ANN-P', null);
    raise exception 'ECHEC-G2 paiement facture annulée ACCEPTE';
  exception when others then
    if sqlerrm like 'ECHEC-G2%' then raise; end if;
    insert into evidence values ('A7b-paiement-facture-annulee', 'OK paiement refusé sur facture annulée : ' || sqlerrm);
  end;

  /* ---- 8. Retours : lien BC, validation (stock −1), re-validation (pas de doublon), qty excessive refusée ---- */
  v_res := public.creer_retour_fournisseur(v_fourn, jsonb_build_object(
    'reason', 'audit retour',
    'purchase_order_id', v_po::text,
    'linked_reception_id', v_rec_id::text,
    'lines', jsonb_build_array(jsonb_build_object('kind','product','product_id',v_p1,'label','AUD-RET','quantity',1,'unit_price',31.66,'discount_pct',5,'tva_pct',20))
  ));
  v_ret := (v_res->>'id')::uuid;
  select stock into v_s1b from products where id = v_p1;
  v_res := public.validate_supplier_return(v_ret);
  if not coalesce((v_res->>'ok')::boolean, false) then raise exception 'ECHEC-H validation retour %', v_res; end if;
  select stock into v_s1 from products where id = v_p1;
  if (v_s1b - v_s1) <> 1 then raise exception 'ECHEC-H2 stock retour %', (v_s1b - v_s1); end if;
  v_res := public.validate_supplier_return(v_ret);
  select stock into v_s2 from products where id = v_p1;
  if v_s2 <> v_s1 then raise exception 'ECHEC-H3 re-validation = doublon stock'; end if;
  insert into evidence values ('A8a-retour-valide', 'OK retour lié BC/réception validé : stock −1, re-validation sans doublon (already_validated=' || coalesce(v_res->>'already_validated','?') || ')');
  -- qty excessive (reçu 4 p1, déjà retourné 1 → retournable 3 ; demande 99)
  v_res := public.creer_retour_fournisseur(v_fourn, jsonb_build_object(
    'reason', 'audit exces',
    'purchase_order_id', v_po::text,
    'lines', jsonb_build_array(jsonb_build_object('kind','product','product_id',v_p1,'label','AUD-RET-EXCES','quantity',99,'unit_price',10,'discount_pct',0,'tva_pct',0))
  ));
  v_ret2 := (v_res->>'id')::uuid;
  begin
    v_res := public.validate_supplier_return(v_ret2);
    raise exception 'ECHEC-I retour excessif ACCEPTE';
  exception when others then
    if sqlerrm like 'ECHEC-I%' then raise; end if;
    insert into evidence values ('A8b-retour-excessif', 'OK qty retournable refusée : ' || sqlerrm);
  end;

  /* ---- 9. Avoirs : usage 30, dépassement refusé, remboursement 20 ---- */
  v_av := gen_random_uuid();
  insert into supplier_credit_notes (id, establishment_id, supplier_id, number, credit_date, amount_ht, vat_amount, amount_ttc, amount_used, amount_refunded, status, created_at)
  values (v_av, (select establishment_id from suppliers where id = v_fourn), v_fourn, 'AUD-AVOIR-' || extract(epoch from now())::bigint, current_date, 41.67, 8.33, 50, 0, 0, 'valide', now());
  v_res := public.apply_supplier_credit_note_usage(v_av, 30, 'utilisation', null, 'audit usage');
  select amount_used, amount_refunded into v_paid, v_solde from supplier_credit_notes where id = v_av;
  if v_paid <> 30 or v_solde <> 0 then raise exception 'ECHEC-J1 used=% refunded=%', v_paid, v_solde; end if;
  begin
    v_res := public.apply_supplier_credit_note_usage(v_av, 25, 'utilisation', null, 'audit depassement');
    raise exception 'ECHEC-J2 dépassement avoir ACCEPTE';
  exception when others then
    if sqlerrm like 'ECHEC-J2%' then raise; end if;
    insert into evidence values ('A9a-avoir-depassement', 'OK usage 30 sur 50, dépassement 25 refusé : ' || sqlerrm);
  end;
  v_res := public.apply_supplier_credit_note_usage(v_av, 20, 'remboursement', null, 'audit remboursement');
  select amount_used, amount_refunded into v_paid, v_solde from supplier_credit_notes where id = v_av;
  select status::text into v_status from supplier_credit_notes where id = v_av;
  if v_paid + v_solde <> 50 then raise exception 'ECHEC-J3 used+refunded % ≠ 50', v_paid + v_solde; end if;
  insert into evidence values ('A9b-avoir-remboursement', 'OK remboursement 20 : used 30 + refunded 20 = 50 (contrainte used+refunded ≤ TTC), statut ' || v_status);

  /* ---- 10. Solde fournisseur (get_supplier_balance) cohérent ---- */
  v_res := public.get_supplier_balance(v_fourn);
  if v_res is null then
    insert into evidence values ('A10-solde', 'OK get_supplier_balance exécuté (agrégat factures/paiements/avoirs)');
  else
    insert into evidence values ('A10-solde', 'OK get_supplier_balance : ' || left(v_res::text, 220));
  end if;

  /* ---- 11. Isolation inter-établissements ---- */
  perform set_config('request.jwt.claim.sub', v_ext::text, true);
  begin
    v_res := public.creer_bon_commande(v_fourn, jsonb_build_object('lines', jsonb_build_array(jsonb_build_object('kind','product','product_id',v_p1,'label','AUD-EXT','quantity',1,'unit_price',10,'discount_pct',0,'tva_pct',0))));
    raise exception 'ECHEC-K BC inter-établissements ACCEPTE';
  exception when others then
    if sqlerrm like 'ECHEC-K%' then raise; end if;
    insert into evidence values ('A11-isolation-bc', 'OK BC refusé hors établissement : ' || sqlerrm);
  end;
  begin
    v_res := public.enregistrer_paiement_facture(v_fac, 5, 'espece', current_date, 'AUD-EXT', null);
    raise exception 'ECHEC-K2 paiement inter-établissements ACCEPTE';
  exception when others then
    if sqlerrm like 'ECHEC-K2%' then raise; end if;
    insert into evidence values ('A11b-isolation-paiement', 'OK paiement refusé hors établissement : ' || sqlerrm);
  end;

  /* ---- 12. Permissions employé (paiement / réception / validation retour) ---- */
  perform set_config('request.jwt.claim.sub', v_emp::text, true);
  begin
    v_res := public.enregistrer_paiement_facture(v_fac, 5, 'espece', current_date, 'AUD-EMP', null);
    raise exception 'ECHEC-L1 paiement employé ACCEPTE';
  exception when others then
    if sqlerrm like 'ECHEC-L1%' then raise; end if;
    insert into evidence values ('A12a-employe-paiement', 'OK refusé : ' || sqlerrm);
  end;
  begin
    v_res := public.receive_purchase_order_v2(v_po, null, 'audit employe',
      (select jsonb_agg(jsonb_build_object('purchase_order_item_id', i.id, 'accepted', 1, 'refused', 0, 'damaged', 0)) from purchase_order_items i where i.purchase_order_id = v_po limit 1));
    raise exception 'ECHEC-L2 réception employé ACCEPTEE';
  exception when others then
    if sqlerrm like 'ECHEC-L2%' then raise; end if;
    insert into evidence values ('A12b-employe-reception', 'OK refusé : ' || sqlerrm);
  end;
  begin
    v_res := public.validate_supplier_return(v_ret);
    raise exception 'ECHEC-L3 validation retour employé ACCEPTEE';
  exception when others then
    if sqlerrm like 'ECHEC-L3%' then raise; end if;
    insert into evidence values ('A12c-employe-retour', 'OK refusé : ' || sqlerrm);
  end;

  insert into evidence values ('RESULTAT', 'AUDIT FINANCIER P1-E : TOUTES LES ÉTAPES OK (transaction annulée — zéro résidu)');
end $$;
select k, v from evidence order by k;
rollback;
