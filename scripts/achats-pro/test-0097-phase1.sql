-- TEST 0097 PHASE 1 — STAGING, transaction unique + ROLLBACK (zéro résidu).
-- Gardes serveur sous RÔLE APPLICATIF (SET LOCAL ROLE authenticated + claim JWT)
-- et sous rôle postgres : annulation sans paiement, annulation avec paiement
-- partiel/totale, contre-écriture → solde réel, avoirs liés, suppression,
-- paiement sur facture annulée, isolation inter-établissements.
begin;
create temp table evidence(k text, v text);
-- Les tentatives sous RÔLE APPLICATIF (SET LOCAL ROLE authenticated) écrivent
-- aussi dans la table temporaire de preuves : droit accordé pour la DURÉE de la
-- session (la table et le droit disparaissent au ROLLBACK — zéro effet permanent).
grant insert, select on evidence to authenticated;
do $$
declare
  v_mgr   uuid := '69567f3a-f8a4-40ed-9af3-166bb9439c69';
  v_ext   uuid := '00000000-0000-0000-0000-000000000020';
  v_fourn uuid := '31ef5a81-b079-4f56-b37a-27a4a6719890';
  v_est   uuid := 'c4d48b05-4bba-4529-a14b-7ada05e14313';
  v_stamp bigint := extract(epoch from now())::bigint;
  v_a uuid; v_b uuid; v_c uuid; v_d uuid; v_av uuid;
  v_res jsonb; v_status text; v_paid numeric; v_nb int;
  v_fac record;
begin
  perform set_config('request.jwt.claim.sub', v_mgr::text, true);

  -- Fixtures : 4 factures (100 each) + 1 avoir
  insert into public.supplier_invoices (establishment_id, supplier_id, number, invoice_date, total, paid_amount, status, created_at)
  values (v_est, v_fourn, 'T97-A-' || v_stamp, current_date, 100, 0, 'a_payer', now()) returning id into v_a;
  insert into public.supplier_invoices (establishment_id, supplier_id, number, invoice_date, total, paid_amount, status, created_at)
  values (v_est, v_fourn, 'T97-B-' || v_stamp, current_date, 100, 0, 'a_payer', now()) returning id into v_b;
  insert into public.supplier_invoices (establishment_id, supplier_id, number, invoice_date, total, paid_amount, status, created_at)
  values (v_est, v_fourn, 'T97-C-' || v_stamp, current_date, 100, 0, 'a_payer', now()) returning id into v_c;
  insert into public.supplier_invoices (establishment_id, supplier_id, number, invoice_date, total, paid_amount, status, created_at)
  values (v_est, v_fourn, 'T97-D-' || v_stamp, current_date, 100, 0, 'a_payer', now()) returning id into v_d;
  v_av := gen_random_uuid();
  insert into public.supplier_credit_notes (id, establishment_id, supplier_id, number, credit_date, amount_ht, vat_amount, amount_ttc, amount_used, amount_refunded, status, created_at)
  values (v_av, v_est, v_fourn, 'T97-AV-' || v_stamp, current_date, 41.67, 8.33, 50, 0, 0, 'valide', now());

  /* ---- 1. Facture SANS paiement : annulation selon les règles métier ---- */
  update public.supplier_invoices set status = 'annulee' where id = v_a;
  select status into v_status from supplier_invoices where id = v_a;
  if v_status <> 'annulee' then raise exception 'ECHEC-1 %', v_status; end if;
  insert into evidence values ('T1-annulation-sans-paiement', 'OK facture sans paiement : annulation ACCORDÉE (règles métier)');

  -- 1bis. Paiement refusé sur facture annulée
  begin
    v_res := public.enregistrer_paiement_facture(v_a, 5, 'espece', current_date, 'T97-EMP', null);
    raise exception 'ECHEC-1b paiement facture annulée ACCEPTE';
  exception when others then
    if sqlerrm like 'ECHEC-1b%' then raise; end if;
    insert into evidence values ('T1b-paiement-annulee', 'OK paiement refusé sur facture annulée : ' || sqlerrm);
  end;

  /* ---- 2. Paiement partiel 50 → annulation INTERDITE (rôle applicatif) ---- */
  v_res := public.enregistrer_paiement_facture(v_b, 50, 'virement', current_date, 'T97-PB', null);
  select paid_amount, status::text into v_paid, v_status from supplier_invoices where id = v_b;
  if v_paid <> 50 or v_status <> 'partiellement_payee' then raise exception 'ECHEC-2 %/%', v_paid, v_status; end if;

  set local role authenticated;
  perform set_config('request.jwt.claim.sub', v_mgr::text, true);
  begin
    update public.supplier_invoices set status = 'annulee' where id = v_b;
    raise exception 'ECHEC-2b annulation facture partiellement payée ACCEPTEE (rôle applicatif)';
  exception when others then
    if sqlerrm like 'ECHEC-2b%' then raise; end if;
    if sqlerrm not like '%Annulation refusée%' then
      raise exception 'ECHEC-2c erreur inattendue (pas le garde) : %', sqlerrm;
    end if;
    insert into evidence values ('T2-annulation-partiel-interdit', 'OK rôle applicatif (authenticated) : annulation refusée PAR LE GARDE SERVEUR : ' || sqlerrm);
  end;
  reset role;

  /* ---- 3. Contre-écriture intégrale → solde réel nul → annulation ACCORDÉE ---- */
  select id into v_fac from public.supplier_payments where invoice_id = v_b and reference = 'T97-PB';
  v_res := public.contre_ecrir_paiement(v_fac.id, 'garde 0097 test solde nul');
  select paid_amount into v_paid from supplier_invoices where id = v_b;
  if v_paid <> 0 then raise exception 'ECHEC-3 paid après contre-écriture = %', v_paid; end if;
  update public.supplier_invoices set status = 'annulee' where id = v_b;
  select status into v_status from supplier_invoices where id = v_b;
  if v_status <> 'annulee' then raise exception 'ECHEC-3b %', v_status; end if;
  insert into evidence values ('T3-contre-ecriture-solde-nul', 'OK contre-écriture −50 : paid_amount 0, annulation ACCORDÉE (le garde suit le solde RÉEL)');

  /* ---- 4. Facture TOTALEMENT payée → annulation INTERDITE (applicative + postgres) ---- */
  v_res := public.enregistrer_paiement_facture(v_c, 100, 'virement', current_date, 'T97-PC', null);
  select paid_amount, status::text into v_paid, v_status from supplier_invoices where id = v_c;
  if v_paid <> 100 or v_status <> 'payee' then raise exception 'ECHEC-4 %/%', v_paid, v_status; end if;

  set local role authenticated;
  perform set_config('request.jwt.claim.sub', v_mgr::text, true);
  begin
    update public.supplier_invoices set status = 'annulee' where id = v_c;
    raise exception 'ECHEC-4b annulation facture payée ACCEPTEE (applicative)';
  exception when others then
    if sqlerrm like 'ECHEC-4b%' then raise; end if;
    insert into evidence values ('T4a-annulation-payee-interdite-app', 'OK rôle applicatif : ' || sqlerrm);
  end;
  begin
    delete from public.supplier_invoices where id = v_c;
    raise exception 'ECHEC-4c suppression facture payée ACCEPTEE (applicative)';
  exception when others then
    if sqlerrm like 'ECHEC-4c%' then raise; end if;
    insert into evidence values ('T4b-suppression-payee-interdite-app', 'OK rôle applicatif : ' || sqlerrm);
  end;
  reset role;
  begin
    update public.supplier_invoices set status = 'annulee' where id = v_c;
    raise exception 'ECHEC-4d annulation facture payée ACCEPTEE (postgres)';
  exception when others then
    if sqlerrm like 'ECHEC-4d%' then raise; end if;
    insert into evidence values ('T4c-annulation-payee-interdite-postgres', 'OK rôle postgres (superuser) : le garde SERVEUR agit AUSSI : ' || sqlerrm);
  end;

  /* ---- 5. Avoir utilisé lié à la facture (règlement) → annulation INTERDITE ---- */
  v_res := public.apply_supplier_credit_note_usage(v_av, 30, 'utilisation', v_d, 'garde 0097 test avoir');
  begin
    update public.supplier_invoices set status = 'annulee' where id = v_d;
    raise exception 'ECHEC-5 annulation facture avec avoir utilisé ACCEPTEE';
  exception when others then
    if sqlerrm like 'ECHEC-5%' then raise; end if;
    insert into evidence values ('T5-annulation-avoir-interdite', 'OK usage avoir 30 lié à la facture : annulation refusée : ' || sqlerrm);
  end;
  -- Suppression de la facture avec avoir utilisé → interdite aussi
  begin
    delete from public.supplier_invoices where id = v_d;
    raise exception 'ECHEC-5b suppression facture avec avoir ACCEPTEE';
  exception when others then
    if sqlerrm like 'ECHEC-5b%' then raise; end if;
    insert into evidence values ('T5b-suppression-avoir-interdite', 'OK suppression refusée : ' || sqlerrm);
  end;

  /* ---- 6. Isolation inter-établissements ---- */
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', v_ext::text, true);
  update public.supplier_invoices set status = 'annulee' where id = v_a;
  get diagnostics v_nb = row_count;
  select status into v_status from supplier_invoices where id = v_a;
  reset role;
  if v_nb <> 0 or v_status <> 'annulee' then
    raise exception 'ECHEC-6 isolation : rows=% statut=%', v_nb, v_status;
  end if;
  insert into evidence values ('T6-isolation', 'OK rôle d''un AUTRE établissement : 0 ligne modifiée (RLS — facture invisible), aucune fuite du message du garde');

  /* ---- 7. Zéro résidu dans la transaction (vérification avant ROLLBACK) ---- */
  select count(*) into v_nb from supplier_invoices where number like 'T97-%';
  if v_nb <> 4 then raise exception 'ECHEC-7 fixtures % (attendu 4, toutes annulées/valides mais présentes)', v_nb; end if;
  insert into evidence values ('T7-residu-interne', 'OK 4 factures fixture présentes dans la transaction (supprimées par le ROLLBACK final)');

  insert into evidence values ('RESULTAT-P1', 'TEST 0097 PHASE 1 : TOUTES LES ÉTAPES OK (transaction annulée — zéro résidu)');
end $$;
select k, v from evidence order by k;
rollback;
