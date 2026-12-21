-- Scénarios d'intégration règlement ↔ chèques ↔ ventes (B.1, B.2, garde, idempotence).
\set ON_ERROR_STOP on

insert into public.establishments (id,name) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','Etab Un');
insert into public.clients (id,establishment_id,code,full_name,balance_due)
  values ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','CLI-1','Société Un',0);
insert into public.vehicles (id,establishment_id,client_id,plate,brand,model)
  values ('cccccccc-cccc-cccc-cccc-cccccccccccc','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','1-A-1','Renault','Clio');
insert into public.sales (id,establishment_id,client_id,vehicle_id,reference,status,total,paid_total,created_at) values
  ('dddddddd-dddd-dddd-dddd-dddddddddddd','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','cccccccc-cccc-cccc-cccc-cccccccccccc','VNT-TEST-1','open',1000,0,'2026-12-01 08:00:00+00');
insert into public.profiles values
  ('11111111-1111-1111-1111-111111111111','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','caissier'),
  ('22222222-2222-2222-2222-222222222222','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','manager');
insert into auth.users values ('11111111-1111-1111-1111-111111111111'),('22222222-2222-2222-2222-222222222222');
insert into public.permissions (establishment_id,role,module,can_edit) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','caissier','pos',true);

-- ===== B.1 : règlement par chèque (caissier) → chèque central différé =====
set role authenticated;
set test.uid = '11111111-1111-1111-1111-111111111111';
select public.pos_regler_credits_client(
  'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
  '[{"sale_id":"dddddddd-dddd-dddd-dddd-dddddddddddd","montant":1000}]'::jsonb,
  'cheque', 'integ-cle-1',
  '{"numero":"CHQ-T1","banque":"Banque X","titulaire":"Société Un","montant":1000,"date_emission":"2026-12-21","echeance":"2027-01-21"}'::jsonb
);
do $$
declare v public.sales%rowtype; c public.cheques%rowtype; nb_pay integer;
begin
  -- La vente reste OUVERTE (chèque différé, non encaissé).
  select * into v from public.sales where id='dddddddd-dddd-dddd-dddd-dddddddddddd';
  if v.status <> 'open' or v.paid_total <> 0 then
    raise exception 'B.1 : vente attendu open/0, obtenu %/%', v.status, v.paid_total;
  end if;
  -- Le chèque central est créé (en_attente, rattaché à la vente + client).
  select * into c from public.cheques where number='CHQ-T1';
  if c.id is null then raise exception 'B.1 : chèque central non créé'; end if;
  if c.status <> 'en_attente' then raise exception 'B.1 : chèque attendu en_attente, obtenu %', c.status; end if;
  if c.sale_id is distinct from 'dddddddd-dddd-dddd-dddd-dddddddddddd' then raise exception 'B.1 : chèque non relié à la vente'; end if;
  if c.client_id is distinct from 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb' then raise exception 'B.1 : chèque non relié au client'; end if;
  if c.amount <> 1000 then raise exception 'B.1 : montant chèque %', c.amount; end if;
  -- Le paiement différé est tracé (method cheque).
  select count(*) into nb_pay from public.payments where sale_id='dddddddd-dddd-dddd-dddd-dddddddddddd' and method='cheque' and amount=1000;
  if nb_pay <> 1 then raise exception 'B.1 : paiement différé non tracé'; end if;
  raise notice 'OK B.1 : chèque central créé (différé), vente intacte';
end $$;

-- Anti-doublon : rejeu du même règlement (même clé) ne recrée rien.
select public.pos_regler_credits_client(
  'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
  '[{"sale_id":"dddddddd-dddd-dddd-dddd-dddddddddddd","montant":1000}]'::jsonb,
  'cheque', 'integ-cle-1',
  '{"numero":"CHQ-T1","banque":"Banque X","montant":1000}'::jsonb
);
do $$ declare n int; begin
  select count(*) into n from public.cheques where number='CHQ-T1';
  if n <> 1 then raise exception 'B.1 rejeu : % chèques (attendu 1)', n; end if;
  raise notice 'OK B.1 rejeu : idempotent, un seul chèque';
end $$;
reset role;

-- ===== B.2 : un CAISSIER ne peut pas confirmer l'encaissement =====
set role authenticated;
set test.uid = '11111111-1111-1111-1111-111111111111';
do $$
declare cheque_id uuid;
begin
  select id into cheque_id from public.cheques where number='CHQ-T1';
  begin
    perform public.cheques_confirmer_encaissement(cheque_id);
    raise exception 'B.2 garde-fou FAIL : le caissier a pu encaisser';
  exception when others then
    if sqlerrm like '%B.2 garde-fou FAIL%' then raise; end if;
    if sqlerrm like '%Permission refusée%' or sqlerrm like '%ne peut pas passer un chèque%' then
      raise notice 'OK B.2 : caissier refusé sur encaissement';
    else raise; end if;
  end;
end $$;
reset role;

-- ===== B.2 : un MANAGER confirme l'encaissement → vente soldée + solde =====
set role authenticated;
set test.uid = '22222222-2222-2222-2222-222222222222';
do $$
declare v_cid uuid; res jsonb; v public.sales%rowtype; solde numeric; nb_ev int;
begin
  select id into v_cid from public.cheques where number='CHQ-T1';
  res := public.cheques_confirmer_encaissement(v_cid);
  if (res->>'ok')::boolean <> true then raise exception 'B.2 : encaissement non ok'; end if;
  -- Vente soldée.
  select * into v from public.sales where id='dddddddd-dddd-dddd-dddd-dddddddddddd';
  if v.status <> 'paid' or v.paid_total <> 1000 then raise exception 'B.2 : vente attendu paid/1000, obtenu %/%', v.status, v.paid_total; end if;
  -- Chèque encaissé + validation tracée.
  if (select status from public.cheques where id=v_cid) <> 'encaisse' then raise exception 'B.2 : chèque non encaissé'; end if;
  if (select validated_by from public.cheques where id=v_cid) is null then raise exception 'B.2 : validated_by non tracé'; end if;
  -- Événement comptable tracé.
  select count(*) into nb_ev from public.cheque_events ce where ce.cheque_id = v_cid and ce.kind='status_change' and ce.new_status='encaisse';
  if nb_ev <> 1 then raise exception 'B.2 : événement comptable absent'; end if;
  -- Solde client recalculé (plus de vente ouverte → 0).
  select balance_due into solde from public.clients where id='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  if solde <> 0 then raise exception 'B.2 : solde client attendu 0, obtenu %', solde; end if;
  raise notice 'OK B.2 : encaissement confirmé → vente soldée, solde 0, événement tracé';
end $$;

-- ===== B.2 idempotence : rejeu => pas de second paiement / vente inchangée =====
do $$
declare cheque_id uuid; v public.sales%rowtype; nb_pay int;
begin
  select id into cheque_id from public.cheques where number='CHQ-T1';
  perform public.cheques_confirmer_encaissement(cheque_id); -- rejeu
  select * into v from public.sales where id='dddddddd-dddd-dddd-dddd-dddddddddddd';
  if v.paid_total <> 1000 then raise exception 'B.2 rejeu : paid_total modifié (%)', v.paid_total; end if;
  select count(*) into nb_pay from public.payments where sale_id='dddddddd-dddd-dddd-dddd-dddddddddddd';
  if nb_pay <> 1 then raise exception 'B.2 rejeu : % paiements (attendu 1)', nb_pay; end if;
  raise notice 'OK B.2 rejeu : idempotent, aucun doublon';
end $$;
reset role;

-- ===== Rétrocompatibilité : appel 4 paramètres (sans chèque) toujours valide =====
insert into public.sales (id,establishment_id,client_id,vehicle_id,reference,status,total,paid_total,created_at) values
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',null,'VNT-TEST-2','open',500,0,'2026-12-02 08:00:00+00');
set role authenticated;
set test.uid = '11111111-1111-1111-1111-111111111111';
do $$
declare res jsonb;
begin
  -- Appel SANS p_cheque (signature 4 paramètres d'origine) : cash, encaissé.
  res := public.pos_regler_credits_client(
    'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
    '[{"sale_id":"eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee","montant":500}]'::jsonb,
    'cash', 'integ-cle-2'
  );
  if (res->>'ok')::boolean <> true then raise exception 'Rétrocompat : règlement cash non ok'; end if;
  if (select status from public.sales where id='eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee') <> 'paid' then
    raise exception 'Rétrocompat : vente cash non soldée';
  end if;
  raise notice 'OK rétrocompatibilité : appel 4 paramètres (cash) fonctionne';
end $$;
reset role;

select 'OK — tous les scénarios d''intégration (B.1, B.2, garde, idempotence, rétrocompat) sont passés' as resultat;