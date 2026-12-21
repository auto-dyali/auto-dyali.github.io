-- Scénarios B (rejet après encaissement) + C (chèque multi-ventes).
\set ON_ERROR_STOP on

insert into public.establishments (id,name) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','Etab Un');
insert into public.clients (id,establishment_id,code,full_name,balance_due)
  values ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','CLI-1','Société Un',0);
insert into public.vehicles (id,establishment_id,client_id,plate,brand,model) values
  ('cccccccc-cccc-cccc-cccc-cccccccccccc','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','1-A-1','Renault','Clio'),
  ('dddddddd-dddd-dddd-dddd-dddddddddddd','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','2-B-2','Dacia','Logan');
insert into public.sales (id,establishment_id,client_id,vehicle_id,reference,status,total,paid_total,created_at) values
  ('11111111-aaaa-aaaa-aaaa-aaaaaaaaaaaa','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','cccccccc-cccc-cccc-cccc-cccccccccccc','VNT-M1','open',1000,0,'2026-12-01 08:00:00+00'),
  ('22222222-aaaa-aaaa-aaaa-aaaaaaaaaaaa','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','dddddddd-dddd-dddd-dddd-dddddddddddd','VNT-M2','open',2000,0,'2026-12-02 08:00:00+00');
insert into public.profiles values
  ('33333333-aaaa-aaaa-aaaa-aaaaaaaaaaaa','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','caissier'),
  ('44444444-aaaa-aaaa-aaaa-aaaaaaaaaaaa','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','manager');
insert into auth.users values ('33333333-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),('44444444-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
insert into public.permissions (establishment_id,role,module,can_edit) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','caissier','pos',true);

-- ===== C : chèque couvrant DEUX ventes (1000 + 2000 = 3000) =====
set role authenticated;
set test.uid = '33333333-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
select public.pos_regler_credits_client(
  'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
  '[{"sale_id":"11111111-aaaa-aaaa-aaaa-aaaaaaaaaaaa","montant":1000},{"sale_id":"22222222-aaaa-aaaa-aaaa-aaaaaaaaaaaa","montant":2000}]'::jsonb,
  'cheque', 'rejet-cle-1',
  '{"numero":"CHQ-M1","banque":"Banque Y","titulaire":"Société Un","montant":3000,"echeance":"2027-01-31"}'::jsonb
);
do $$
declare c public.cheques%rowtype; nb_alloc int; v1 public.sales%rowtype; v2 public.sales%rowtype;
begin
  select * into c from public.cheques where number='CHQ-M1';
  if c.id is null then raise exception 'C : chèque non créé'; end if;
  if c.status <> 'en_attente' then raise exception 'C : chèque attendu en_attente'; end if;
  if c.amount <> 3000 then raise exception 'C : montant chèque %', c.amount; end if;
  select count(*) into nb_alloc from public.cheque_allocations where cheque_id=c.id;
  if nb_alloc <> 2 then raise exception 'C : % allocations (attendu 2)', nb_alloc; end if;
  -- Les ventes restent ouvertes (différé, non encaissé).
  select * into v1 from public.sales where id='11111111-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  select * into v2 from public.sales where id='22222222-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  if v1.status <> 'open' or v1.paid_total <> 0 or v2.status <> 'open' or v2.paid_total <> 0 then
    raise exception 'C : ventes doivent rester ouvertes (différé)';
  end if;
  raise notice 'OK C : chèque multi-ventes créé, 2 allocations, ventes intactes (différé)';
end $$;

-- ===== C : contrôle dépassement (montant chèque < somme allocations) => refus =====
do $$
begin
  begin
    perform public.pos_regler_credits_client(
      'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      '[{"sale_id":"11111111-aaaa-aaaa-aaaa-aaaaaaaaaaaa","montant":1000}]'::jsonb,
      'cheque', 'rejet-cle-depassement',
      '{"numero":"CHQ-DEP","banque":"Banque Z","montant":100}'::jsonb);
    raise exception 'C dépassement FAIL : allocation > montant chèque acceptée';
  exception when others then
    if sqlerrm like '%C dépassement FAIL%' then raise; end if;
    if sqlerrm like '%insuffisant%' then raise notice 'OK C : dépassement du montant du chèque refusé';
    else raise; end if;
  end;
end $$;

-- ===== C : encaissement confirmé (manager) → les DEUX ventes soldées =====
set test.uid = '44444444-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
do $$
declare c uuid; res jsonb; v1 public.sales%rowtype; v2 public.sales%rowtype; solde numeric;
begin
  select id into c from public.cheques where number='CHQ-M1';
  res := public.cheques_confirmer_encaissement(c);
  if (res->>'ok')::boolean <> true then raise exception 'C encaissement non ok'; end if;
  if (res->>'ventes_soldees')::int <> 2 then raise exception 'C : ventes soldées % (attendu 2)', res->>'ventes_soldees'; end if;
  select * into v1 from public.sales where id='11111111-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  select * into v2 from public.sales where id='22222222-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  if v1.status <> 'paid' or v1.paid_total <> 1000 then raise exception 'C : VNT-M1 attendu paid/1000, obtenu %/%', v1.status, v1.paid_total; end if;
  if v2.status <> 'paid' or v2.paid_total <> 2000 then raise exception 'C : VNT-M2 attendu paid/2000, obtenu %/%', v2.status, v2.paid_total; end if;
  select balance_due into solde from public.clients where id='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  if solde <> 0 then raise exception 'C : solde client attendu 0, obtenu %', solde; end if;
  raise notice 'OK C : encaissement multi-ventes → 2 ventes soldées, solde 0';
end $$;

-- ===== B : rejet APRÈS encaissement → contre-écriture (ventes de nouveau dues) =====
do $$
declare c uuid; res jsonb; v1 public.sales%rowtype; v2 public.sales%rowtype; solde numeric; nb_ev int;
begin
  select id into c from public.cheques where number='CHQ-M1';
  res := public.cheques_rejeter_apres_encaissement(c, 'Rejet bancaire');
  if (res->>'ok')::boolean <> true then raise exception 'B : rejet non ok'; end if;
  if (res->>'montant_annule')::numeric <> 3000 then raise exception 'B : montant annulé % (attendu 3000)', res->>'montant_annule'; end if;
  select * into v1 from public.sales where id='11111111-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  select * into v2 from public.sales where id='22222222-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  if v1.paid_total <> 0 or v1.status <> 'open' then raise exception 'B : VNT-M1 non dé-soldée (%/%)', v1.paid_total, v1.status; end if;
  if v2.paid_total <> 0 or v2.status <> 'open' then raise exception 'B : VNT-M2 non dé-soldée (%/%)', v2.paid_total, v2.status; end if;
  select balance_due into solde from public.clients where id='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  if solde <> 3000 then raise exception 'B : solde client attendu 3000 (recrédité), obtenu %', solde; end if;
  if (select status from public.cheques where id=c) <> 'rejete' then raise exception 'B : chèque non rejeté'; end if;
  -- Historique conservé (encaissement + rejet tracés).
  select count(*) into nb_ev from public.cheque_events where cheque_id=c;
  if nb_ev < 2 then raise exception 'B : historique incomplet (% événements)', nb_ev; end if;
  raise notice 'OK B : rejet après encaissement → contre-écriture, solde 3000, historique conservé';
end $$;

-- ===== B : idempotence (rejeu du rejet => pas de double contre-écriture) =====
do $$
declare c uuid; res jsonb; solde numeric;
begin
  select id into c from public.cheques where number='CHQ-M1';
  res := public.cheques_rejeter_apres_encaissement(c, 'rejeu');
  if (res->>'idempotent')::boolean <> true then raise exception 'B idempotence FAIL'; end if;
  select balance_due into solde from public.clients where id='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  if solde <> 3000 then raise exception 'B idempotence : solde modifié (%)', solde; end if;
  raise notice 'OK B : rejeu du rejet idempotent (solde inchangé 3000)';
end $$;

-- ===== B : caissier ne peut pas rejeter un chèque encaissé =====
-- (réencaisser d'abord pour avoir un chèque encaissé, puis tentative caissier)
set test.uid = '44444444-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
do $$ declare c uuid; begin select id into c from public.cheques where number='CHQ-M1';
  perform public.cheques_confirmer_encaissement(c); end $$;  -- ré-encaisse (mais déjà... non, rejeté => réencaissable)
set test.uid = '33333333-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
do $$
declare c uuid;
begin
  select id into c from public.cheques where number='CHQ-M1';
  begin
    perform public.cheques_rejeter_apres_encaissement(c, 'tentative caissier');
    raise exception 'B garde FAIL : caissier a pu rejeter un chèque encaissé';
  exception when others then
    if sqlerrm like '%B garde FAIL%' then raise; end if;
    if sqlerrm like '%Permission refusée%' then raise notice 'OK B : caissier refusé sur rejet après encaissement';
    else raise; end if;
  end;
end $$;
reset role;

select 'OK — scénarios B (rejet après encaissement) + C (multi-ventes) passés' as resultat;