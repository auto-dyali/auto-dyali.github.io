-- TEST 0099 — contestation préservée + guards (STAGING, transaction + ROLLBACK).
begin;
create temp table t(k text, v text);
do $$
declare
  v_mgr uuid := '69567f3a-f8a4-40ed-9af3-166bb9439c69';
  v_fourn uuid := '31ef5a81-b079-4f56-b37a-27a4a6719890';
  v_est uuid := 'c4d48b05-4bba-4529-a14b-7ada05e14313';
  v_inv uuid; v_pay uuid; v_status text; v_paid numeric; v_res jsonb;
begin
  perform set_config('request.jwt.claim.sub', v_mgr::text, true);

  -- A) facture contestee : paiement augmente paid_amount mais NE résout PAS la contestation
  insert into supplier_invoices(establishment_id,supplier_id,number,invoice_date,total,paid_amount,status,created_at)
  values (v_est,v_fourn,'T99-CON-P-'||extract(epoch from now())::bigint,current_date,100,0,'a_payer',now())
  returning id into v_inv;
  v_res := public.enregistrer_paiement_facture(v_inv, 40, 'virement', current_date, 'T99P1', null);
  -- passer contestee APRES paiement (litige ouvert)
  update supplier_invoices set status='contestee' where id=v_inv;
  v_res := public.enregistrer_paiement_facture(v_inv, 30, 'virement', current_date, 'T99P2', null);
  select status::text, paid_amount into v_status, v_paid from supplier_invoices where id=v_inv;
  if v_status <> 'contestee' then raise exception 'ECHEC A: statut % (attendu contestee)', v_status; end if;
  if v_paid <> 70 then raise exception 'ECHEC A2: paid % (attendu 70)', v_paid; end if;
  insert into t values ('A_paiement_sur_contestee', 'OK statut='||v_status||' paid='||v_paid::text||' (contestation conservée)');

  -- B) contre-écriture sur facture contestee : corrige financier mais conserve contestee
  select id into v_pay from supplier_payments where invoice_id=v_inv and reference='T99P2';
  v_res := public.contre_ecrir_paiement(v_pay, 'erreur saisie');
  select status::text, paid_amount into v_status, v_paid from supplier_invoices where id=v_inv;
  if v_status <> 'contestee' then raise exception 'ECHEC B: statut % (attendu contestee)', v_status; end if;
  if v_paid <> 40 then raise exception 'ECHEC B2: paid % (attendu 40)', v_paid; end if;
  insert into t values ('B_contre_ecriture_sur_contestee', 'OK statut='||v_status||' paid='||v_paid::text||' (contestation conservée)');

  -- C) contre-écriture sur facture ANNULEE => refus (non-régression 0098)
  insert into supplier_invoices(establishment_id,supplier_id,number,invoice_date,total,paid_amount,status,created_at)
  values (v_est,v_fourn,'T99-ANN-'||extract(epoch from now())::bigint,current_date,100,0,'a_payer',now())
  returning id into v_inv;
  update supplier_invoices set status='annulee' where id=v_inv;
  insert into supplier_payments(establishment_id,supplier_id,invoice_id,payment_date,amount,mode,reference,created_by)
  values (v_est,v_fourn,v_inv,current_date,100,'virement','LEG99',v_mgr) returning id into v_pay;
  begin
    v_res := public.contre_ecrir_paiement(v_pay, 'legacy');
    raise exception 'ECHEC C: accepte';
  exception when others then
    if sqlerrm like 'ECHEC C%' then raise; end if;
    insert into t values ('C_annulee_refusee', 'OK: '||sqlerrm);
  end;
  select status::text into v_status from supplier_invoices where id=v_inv;
  if v_status <> 'annulee' then raise exception 'ECHEC C2: reactivée'; end if;

  -- D) facture normale : statuts financiers normaux
  insert into supplier_invoices(establishment_id,supplier_id,number,invoice_date,total,paid_amount,status,created_at)
  values (v_est,v_fourn,'T99-NORM-'||extract(epoch from now())::bigint,current_date,100,0,'a_payer',now())
  returning id into v_inv;
  v_res := public.enregistrer_paiement_facture(v_inv, 30, 'virement', current_date, 'N1', null);
  select status::text into v_status from supplier_invoices where id=v_inv;
  if v_status <> 'partiellement_payee' then raise exception 'ECHEC D1 %', v_status; end if;
  v_res := public.enregistrer_paiement_facture(v_inv, 70, 'virement', current_date, 'N2', null);
  select status::text into v_status from supplier_invoices where id=v_inv;
  if v_status <> 'payee' then raise exception 'ECHEC D2 %', v_status; end if;
  select id into v_pay from supplier_payments where invoice_id=v_inv and reference='N2';
  v_res := public.contre_ecrir_paiement(v_pay, 'remb');
  select status::text, paid_amount into v_status, v_paid from supplier_invoices where id=v_inv;
  if v_status <> 'partiellement_payee' or v_paid <> 30 then raise exception 'ECHEC D3 % %', v_status, v_paid; end if;
  insert into t values ('D_flux_normal', 'OK partiel->payee->partiel apres contre-ecriture');

  -- E) paiement sur facture annulee refusé
  insert into supplier_invoices(establishment_id,supplier_id,number,invoice_date,total,paid_amount,status,created_at)
  values (v_est,v_fourn,'T99-ANN2-'||extract(epoch from now())::bigint,current_date,100,0,'annulee',now())
  returning id into v_inv;
  begin
    v_res := public.enregistrer_paiement_facture(v_inv, 10, 'virement', current_date, 'X', null);
    raise exception 'ECHEC E';
  exception when others then
    if sqlerrm like 'ECHEC E%' then raise; end if;
    insert into t values ('E_paiement_annulee_refuse', 'OK: '||sqlerrm);
  end;

  insert into t values ('RESULTAT', '0099 OK');
end $$;
select * from t order by k;
rollback;
