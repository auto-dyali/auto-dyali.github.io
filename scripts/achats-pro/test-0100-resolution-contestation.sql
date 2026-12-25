-- TEST 0100 — résolution contestation (STAGING, transaction + ROLLBACK).
begin;
create temp table t(k text, v text);
grant insert, select on t to authenticated;
do $$
declare
  v_mgr uuid := '69567f3a-f8a4-40ed-9af3-166bb9439c69';
  v_emp uuid := '153f7245-a918-4d6e-9b71-116717c46f3b';
  v_ext uuid := '00000000-0000-0000-0000-000000000020';
  v_fourn uuid := '31ef5a81-b079-4f56-b37a-27a4a6719890';
  v_est uuid := 'c4d48b05-4bba-4529-a14b-7ada05e14313';
  v_inv uuid; v_pay uuid; v_status text; v_paid numeric; v_res jsonb; v_cnt int;
begin
  perform set_config('request.jwt.claim.sub', v_mgr::text, true);

  -- A) facture contestée sans paiement => résolution manager => a_payer
  insert into supplier_invoices(establishment_id,supplier_id,number,invoice_date,total,paid_amount,status,created_at)
  values (v_est,v_fourn,'T100-A-'||extract(epoch from now())::bigint,current_date,100,0,'contestee',now())
  returning id into v_inv;
  v_res := public.resoudre_contestation_facture(v_inv, 'litige clos sans paiement');
  select status::text into v_status from supplier_invoices where id=v_inv;
  if v_status <> 'a_payer' then raise exception 'ECHEC A %', v_status; end if;
  select count(*) into v_cnt from supplier_invoice_status_audit where invoice_id=v_inv and old_status='contestee' and new_status='a_payer';
  if v_cnt <> 1 then raise exception 'ECHEC A audit %', v_cnt; end if;
  insert into t values ('A_resolution_sans_paiement', 'OK -> a_payer + audit');

  -- B) facture contestée partiellement payée => partiellement_payee
  insert into supplier_invoices(establishment_id,supplier_id,number,invoice_date,total,paid_amount,status,created_at)
  values (v_est,v_fourn,'T100-B-'||extract(epoch from now())::bigint,current_date,100,0,'a_payer',now())
  returning id into v_inv;
  v_res := public.enregistrer_paiement_facture(v_inv, 40, 'virement', current_date, 'T100B', null);
  update supplier_invoices set status='contestee' where id=v_inv; -- manager direct (autorisé)
  v_res := public.resoudre_contestation_facture(v_inv, 'accord partiel');
  select status::text into v_status from supplier_invoices where id=v_inv;
  if v_status <> 'partiellement_payee' then raise exception 'ECHEC B %', v_status; end if;
  insert into t values ('B_resolution_partielle', 'OK -> partiellement_payee');

  -- C) facture contestée totalement payée => payee
  insert into supplier_invoices(establishment_id,supplier_id,number,invoice_date,total,paid_amount,status,created_at)
  values (v_est,v_fourn,'T100-C-'||extract(epoch from now())::bigint,current_date,100,0,'a_payer',now())
  returning id into v_inv;
  v_res := public.enregistrer_paiement_facture(v_inv, 100, 'virement', current_date, 'T100C', null);
  update supplier_invoices set status='contestee' where id=v_inv;
  v_res := public.resoudre_contestation_facture(v_inv, 'soldé confirmé');
  select status::text into v_status from supplier_invoices where id=v_inv;
  if v_status <> 'payee' then raise exception 'ECHEC C %', v_status; end if;
  insert into t values ('C_resolution_payee', 'OK -> payee');

  -- D) motif absent => refus
  insert into supplier_invoices(establishment_id,supplier_id,number,invoice_date,total,paid_amount,status,created_at)
  values (v_est,v_fourn,'T100-D-'||extract(epoch from now())::bigint,current_date,100,0,'contestee',now())
  returning id into v_inv;
  begin
    v_res := public.resoudre_contestation_facture(v_inv, '   ');
    raise exception 'ECHEC D accepte';
  exception when others then
    if sqlerrm like 'ECHEC D%' then raise; end if;
    insert into t values ('D_motif_absent', 'OK refus: '||sqlerrm);
  end;

  -- E) facture non contestée => refus
  insert into supplier_invoices(establishment_id,supplier_id,number,invoice_date,total,paid_amount,status,created_at)
  values (v_est,v_fourn,'T100-E-'||extract(epoch from now())::bigint,current_date,100,0,'a_payer',now())
  returning id into v_inv;
  begin
    v_res := public.resoudre_contestation_facture(v_inv, 'x');
    raise exception 'ECHEC E accepte';
  exception when others then
    if sqlerrm like 'ECHEC E%' then raise; end if;
    insert into t values ('E_non_contestee', 'OK refus: '||sqlerrm);
  end;

  -- F) facture annulée => refus
  insert into supplier_invoices(establishment_id,supplier_id,number,invoice_date,total,paid_amount,status,created_at)
  values (v_est,v_fourn,'T100-F-'||extract(epoch from now())::bigint,current_date,100,0,'annulee',now())
  returning id into v_inv;
  begin
    v_res := public.resoudre_contestation_facture(v_inv, 'x');
    raise exception 'ECHEC F accepte';
  exception when others then
    if sqlerrm like 'ECHEC F%' then raise; end if;
    insert into t values ('F_annulee', 'OK refus: '||sqlerrm);
  end;

  -- G) employé => refus (RPC)
  insert into supplier_invoices(establishment_id,supplier_id,number,invoice_date,total,paid_amount,status,created_at)
  values (v_est,v_fourn,'T100-G-'||extract(epoch from now())::bigint,current_date,100,0,'contestee',now())
  returning id into v_inv;
  perform set_config('request.jwt.claim.sub', v_emp::text, true);
  begin
    v_res := public.resoudre_contestation_facture(v_inv, 'emp');
    raise exception 'ECHEC G accepte';
  exception when others then
    if sqlerrm like 'ECHEC G%' then raise; end if;
    insert into t values ('G_employe_refuse', 'OK refus: '||sqlerrm);
  end;
  reset role;

  -- H) employé ne peut pas contourner par UPDATE direct (trigger rôle)
  perform set_config('request.jwt.claim.sub', v_emp::text, true);
  begin
    update supplier_invoices set status='a_payer' where id=v_inv;
    raise exception 'ECHEC H accepte';
  exception when others then
    if sqlerrm like 'ECHEC H%' then raise; end if;
    insert into t values ('H_employe_update_direct_refuse', 'OK refus: '||sqlerrm);
  end;
  reset role;

  -- I) autre établissement => refus
  perform set_config('request.jwt.claim.sub', v_ext::text, true);
  begin
    v_res := public.resoudre_contestation_facture(v_inv, 'ext');
    raise exception 'ECHEC I accepte';
  exception when others then
    if sqlerrm like 'ECHEC I%' then raise; end if;
    insert into t values ('I_autre_etablissement', 'OK refus/invisible: '||sqlerrm);
  end;

  -- J) contournement GUC+update direct refusé (manager, contexte API authenticated)
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', v_mgr::text, true);
  begin
    perform set_config('app.resolve_contestation_invoice', v_inv::text, true);
    update supplier_invoices set status='a_payer' where id=v_inv;
    raise exception 'ECHEC J accepte';
  exception when others then
    if sqlerrm like 'ECHEC J%' then raise; end if;
    insert into t values ('J_bypass_guc_refuse', 'OK refus: '||sqlerrm);
  end;
  reset role;

  insert into t values ('RESULTAT', '0100 OK');
end $$;
select * from t order by k;
rollback;
