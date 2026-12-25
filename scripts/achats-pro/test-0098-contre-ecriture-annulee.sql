-- TEST 0098 — contre_ecrir_paiement refuse sur facture annulée (STAGING, rollback).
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
  -- Cas legacy simulé : facture annulée + paiement historique présent
  insert into supplier_invoices(establishment_id,supplier_id,number,invoice_date,total,paid_amount,status,created_at)
  values (v_est,v_fourn,'T98-ANN-'||extract(epoch from now())::bigint,current_date,100,0,'a_payer',now())
  returning id into v_inv;
  update supplier_invoices set status='annulee' where id=v_inv; -- sans paiement => autorisé (0097)
  insert into supplier_payments(establishment_id,supplier_id,invoice_id,payment_date,amount,mode,reference,created_by)
  values (v_est,v_fourn,v_inv,current_date,100,'virement','LEGACY98',v_mgr) returning id into v_pay;

  begin
    v_res := public.contre_ecrir_paiement(v_pay, 'test legacy annulee');
    raise exception 'ECHEC: contre-ecriture acceptee sur facture annulee';
  exception when others then
    if sqlerrm like 'ECHEC:%' then raise; end if;
    insert into t values ('contre_ecriture_refusee', 'OK: ' || sqlerrm);
  end;

  select status::text, paid_amount::text into v_status, v_paid from supplier_invoices where id=v_inv;
  insert into t values ('statut_inchange', v_status);
  insert into t values ('paid_amount_inchange', v_paid);
  if v_status <> 'annulee' then raise exception 'ECHEC: statut réactivé'; end if;
  insert into t values ('RESULTAT', '0098 OK — facture annulée non réactivée');
end $$;
select * from t order by k;
rollback;
