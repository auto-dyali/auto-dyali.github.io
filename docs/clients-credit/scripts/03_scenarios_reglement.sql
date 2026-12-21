-- Scénarios de règlement de crédits (cas A–H) sur schéma simulé.
\set ON_ERROR_STOP on

-- ===== Données de test (UUID hexadécimaux valides) =====
-- véhicules : a1..a4 ; ventes : b1..b9.
insert into public.establishments (id, name) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Établissement Un'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Établissement Deux');

insert into public.profiles (id, establishment_id, role) values
  ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'caissier'),
  ('22222222-2222-2222-2222-222222222222', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'manager'),
  ('33333333-3333-3333-3333-333333333333', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'employee');
insert into auth.users (id) values
  ('11111111-1111-1111-1111-111111111111'),
  ('22222222-2222-2222-2222-222222222222'),
  ('33333333-3333-3333-3333-333333333333');

insert into public.permissions (establishment_id, role, module, can_edit) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'caissier', 'pos', true);

insert into public.clients (id, establishment_id, code, full_name, balance_due) values
  ('c1111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'CLI-1', 'Société Un', 0),
  ('c2222222-2222-2222-2222-222222222222', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'CLI-2', 'Société Deux', 0);

insert into public.vehicles (id, establishment_id, client_id, plate, brand, model) values
  ('a1000000-0000-0000-0000-000000000000', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'c1111111-1111-1111-1111-111111111111', '1-A-1', 'Renault', 'Clio'),
  ('a2000000-0000-0000-0000-000000000000', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'c1111111-1111-1111-1111-111111111111', '2-B-2', 'Dacia', 'Logan'),
  ('a3000000-0000-0000-0000-000000000000', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'c1111111-1111-1111-1111-111111111111', '3-C-3', 'Peugeot', '208'),
  ('a4000000-0000-0000-0000-000000000000', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'c1111111-1111-1111-1111-111111111111', '4-D-4', 'Fiat', 'Panda');

insert into public.sales (id, establishment_id, client_id, vehicle_id, reference, status, total, paid_total, created_at) values
  ('b1000000-0000-0000-0000-000000000000', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'c1111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000000', 'VNT-A1', 'open',   1000, 0,    '2026-12-01 08:00:00+00'),
  ('b2000000-0000-0000-0000-000000000000', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'c1111111-1111-1111-1111-111111111111', 'a2000000-0000-0000-0000-000000000000', 'VNT-B2', 'open',   2000, 0,    '2026-12-02 08:00:00+00'),
  ('b3000000-0000-0000-0000-000000000000', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'c1111111-1111-1111-1111-111111111111', 'a3000000-0000-0000-0000-000000000000', 'VNT-C3', 'open',   3000, 0,    '2026-12-03 08:00:00+00'),
  ('b4000000-0000-0000-0000-000000000000', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'c1111111-1111-1111-1111-111111111111', 'a4000000-0000-0000-0000-000000000000', 'VNT-D4', 'open',   4000, 0,    '2026-12-04 08:00:00+00'),
  ('b5000000-0000-0000-0000-000000000000', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'c1111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000000', 'VNT-A1b','open',   500,  0,    '2026-12-05 08:00:00+00');

-- Vente d'un AUTRE établissement (cas H sécurité).
insert into public.sales (id, establishment_id, client_id, vehicle_id, reference, status, total, paid_total, created_at) values
  ('b9000000-0000-0000-0000-000000000000', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'c2222222-2222-2222-2222-222222222222', null, 'VNT-X', 'open', 700, 0, '2026-12-06 08:00:00+00');

-- Compte caissier E1.
set role authenticated;
set test.uid = '11111111-1111-1111-1111-111111111111';

-- ===== CAS A : une seule voiture, dette 1000, régler 1000 =====
select public.pos_regler_credits_client(
  'c1111111-1111-1111-1111-111111111111',
  '[{"sale_id":"b1000000-0000-0000-0000-000000000000","montant":1000}]'::jsonb,
  'cash', 'cle-a1');
do $$
declare v public.sales%rowtype;
begin
  select * into v from public.sales where id='b1000000-0000-0000-0000-000000000000';
  if v.status <> 'paid' or v.paid_total <> 1000 then
    raise exception 'CAS A : vente attendu paid/1000, obtenu %/%', v.status, v.paid_total;
  end if;
end $$;

-- ===== CAS B : régler uniquement la 2e vente du véhicule 1 (VNT-A1b = 500) =====
select public.pos_regler_credits_client(
  'c1111111-1111-1111-1111-111111111111',
  '[{"sale_id":"b5000000-0000-0000-0000-000000000000","montant":500}]'::jsonb,
  'card', 'cle-b1');
do $$
declare v_total numeric;
begin
  select coalesce(sum(greatest(s.total-s.paid_total,0)),0) into v_total
    from public.sales s where s.vehicle_id='a1000000-0000-0000-0000-000000000000' and s.status in ('open','partial');
  if v_total <> 0 then raise exception 'CAS B : véhicule 1 attendu 0, obtenu %', v_total; end if;
  if (select s.total-s.paid_total from public.sales s where s.id='b2000000-0000-0000-0000-000000000000') <> 2000 then
    raise exception 'CAS B : véhicule 2 modifié à tort';
  end if;
  if (select s.total-s.paid_total from public.sales s where s.id='b3000000-0000-0000-0000-000000000000') <> 3000 then
    raise exception 'CAS B : véhicule 3 modifié à tort';
  end if;
  if (select s.total-s.paid_total from public.sales s where s.id='b4000000-0000-0000-0000-000000000000') <> 4000 then
    raise exception 'CAS B : véhicule 4 modifié à tort';
  end if;
end $$;

-- ===== CAS C : régler uniquement les véhicules 2 et 4 =====
select public.pos_regler_credits_client(
  'c1111111-1111-1111-1111-111111111111',
  '[{"sale_id":"b2000000-0000-0000-0000-000000000000","montant":2000},
    {"sale_id":"b4000000-0000-0000-0000-000000000000","montant":4000}]'::jsonb,
  'transfer', 'cle-c1');
do $$
begin
  if (select status from public.sales where id='b2000000-0000-0000-0000-000000000000') <> 'paid' then
    raise exception 'CAS C : véhicule 2 non soldé';
  end if;
  if (select status from public.sales where id='b4000000-0000-0000-0000-000000000000') <> 'paid' then
    raise exception 'CAS C : véhicule 4 non soldé';
  end if;
  if (select total-paid_total from public.sales where id='b3000000-0000-0000-0000-000000000000') <> 3000 then
    raise exception 'CAS C : véhicule 3 modifié à tort';
  end if;
end $$;

-- ===== CAS D : paiements partiels successifs (vente 1000 : 300 puis 400) =====
insert into public.sales (id, establishment_id, client_id, vehicle_id, reference, status, total, paid_total, created_at) values
  ('b6000000-0000-0000-0000-000000000000', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'c1111111-1111-1111-1111-111111111111', 'a3000000-0000-0000-0000-000000000000', 'VNT-D-partial', 'open', 1000, 0, '2026-12-07 08:00:00+00');
select public.pos_regler_credits_client(
  'c1111111-1111-1111-1111-111111111111',
  '[{"sale_id":"b6000000-0000-0000-0000-000000000000","montant":300}]'::jsonb,
  'cash', 'cle-d1');
select public.pos_regler_credits_client(
  'c1111111-1111-1111-1111-111111111111',
  '[{"sale_id":"b6000000-0000-0000-0000-000000000000","montant":400}]'::jsonb,
  'mobile', 'cle-d2');
do $$
declare nb int; reste numeric;
begin
  select count(*) into nb from public.payments where sale_id='b6000000-0000-0000-0000-000000000000';
  if nb <> 2 then raise exception 'CAS D : attendu 2 paiements, obtenu %', nb; end if;
  select s.total-s.paid_total into reste from public.sales s where s.id='b6000000-0000-0000-0000-000000000000';
  if reste <> 300 then raise exception 'CAS D : solde final attendu 300, obtenu %', reste; end if;
  if (select count(distinct method) from public.payments where sale_id='b6000000-0000-0000-0000-000000000000') <> 2 then
    raise exception 'CAS D : méthodes non tracées distinctement';
  end if;
end $$;

-- ===== CAS E : règlement global (tous les crédits restants) =====
-- Reste actuel : VNT-C3 (3000) + reste VNT-D-partial (300) = 3300.
select public.pos_regler_credits_client(
  'c1111111-1111-1111-1111-111111111111',
  '[{"sale_id":"b3000000-0000-0000-0000-000000000000","montant":3000},
    {"sale_id":"b6000000-0000-0000-0000-000000000000","montant":300}]'::jsonb,
  'cash', 'cle-e1');
do $$
declare reste numeric;
begin
  select coalesce(sum(greatest(s.total-s.paid_total,0)),0) into reste
    from public.sales s
   where s.client_id='c1111111-1111-1111-1111-111111111111' and s.status in ('open','partial');
  if reste <> 0 then raise exception 'CAS E : crédit restant attendu 0, obtenu %', reste; end if;
end $$;

-- ===== CAS F : plusieurs ventes sur un même véhicule, sélection individuelle =====
do $$
begin
  if (select status from public.sales where id='b1000000-0000-0000-0000-000000000000') <> 'paid' then
    raise exception 'CAS F : VNT-A1 non soldée';
  end if;
  if (select status from public.sales where id='b5000000-0000-0000-0000-000000000000') <> 'paid' then
    raise exception 'CAS F : VNT-A1b non soldée';
  end if;
end $$;

-- ===== CAS G : liaison POS — aucune nouvelle vente créée par le règlement =====
do $$
declare nb_sales int;
begin
  select count(*) into nb_sales from public.sales
   where client_id='c1111111-1111-1111-1111-111111111111';
  if nb_sales <> 6 then raise exception 'CAS G : nombre de ventes modifié (%)', nb_sales; end if;
end $$;

-- ===== CAS H : sécurité =====

-- H1. Idempotence : rejeu de la même clé => même résultat, pas de second paiement.
do $$
declare nb int; res jsonb;
begin
  res := public.pos_regler_credits_client(
    'c1111111-1111-1111-1111-111111111111',
    '[{"sale_id":"b3000000-0000-0000-0000-000000000000","montant":3000}]'::jsonb,
    'cash', 'cle-e1');
  select count(*) into nb from public.payments where sale_id='b3000000-0000-0000-0000-000000000000' and amount=3000;
  if nb <> 1 then raise exception 'CAS H1 : rejeu a créé un doublon de paiement'; end if;
  -- Le rejeu renvoie le résultat stocké du premier appel (ok).
  if (res->>'ok')::boolean <> true then raise exception 'CAS H1 : rejeu sans résultat ok'; end if;
end $$;

-- H2. Montant supérieur au solde => refus (vente ouverte dédiée).
insert into public.sales (id, establishment_id, client_id, vehicle_id, reference, status, total, paid_total, created_at) values
  ('b8000000-0000-0000-0000-000000000000', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'c1111111-1111-1111-1111-111111111111', 'a4000000-0000-0000-0000-000000000000', 'VNT-depassement', 'open', 400, 0, '2026-12-09 08:00:00+00');
do $$
begin
  begin
    perform public.pos_regler_credits_client(
      'c1111111-1111-1111-1111-111111111111',
      '[{"sale_id":"b8000000-0000-0000-0000-000000000000","montant":99999}]'::jsonb,
      'cash', 'cle-h2');
    raise exception 'CAS H2 : le dépassement n''a pas été refusé';
  exception
    when others then
      if sqlerrm not like '%supérieur au reste%' then
        raise exception 'CAS H2 : erreur inattendue %', sqlerrm;
      end if;
  end;
  if (select paid_total from public.sales where id='b8000000-0000-0000-0000-000000000000') <> 0 then
    raise exception 'CAS H2 : la vente refusée a été modifiée';
  end if;
end $$;

-- H3. Vente d'un autre établissement => refus.
do $$
begin
  begin
    perform public.pos_regler_credits_client(
      'c1111111-1111-1111-1111-111111111111',
      '[{"sale_id":"b9000000-0000-0000-0000-000000000000","montant":100}]'::jsonb,
      'cash', 'cle-h3');
    raise exception 'CAS H3 : la vente d''un autre établissement a été acceptée';
  exception
    when others then
      if sqlerrm not like '%autre établissement%' and sqlerrm not like '%appartient pas au client%' then
        raise exception 'CAS H3 : erreur inattendue %', sqlerrm;
      end if;
  end;
end $$;

-- H4. Paiement différé non confirmé (chèque en_attente) => tracé, crédit NON soldé.
insert into public.sales (id, establishment_id, client_id, vehicle_id, reference, status, total, paid_total, created_at) values
  ('b7000000-0000-0000-0000-000000000000', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'c1111111-1111-1111-1111-111111111111', 'a2000000-0000-0000-0000-000000000000', 'VNT-cheque', 'open', 800, 0, '2026-12-08 08:00:00+00');
do $$
declare res jsonb; nb int;
begin
  res := public.pos_regler_credits_client(
    'c1111111-1111-1111-1111-111111111111',
    '[{"sale_id":"b7000000-0000-0000-0000-000000000000","montant":800,"statut":"en_attente"}]'::jsonb,
    'cheque', 'cle-h4');
  if (res->>'total_encaisse')::numeric <> 0 then
    raise exception 'CAS H4 : total encaissé attendu 0, obtenu %', res->>'total_encaisse';
  end if;
  if (res->'reglements'->0->>'compte_comme_encaisse')::boolean <> false then
    raise exception 'CAS H4 : le chèque différé a été compté comme encaissé';
  end if;
  if (select status from public.sales where id='b7000000-0000-0000-0000-000000000000') <> 'open' then
    raise exception 'CAS H4 : la vente au chèque différé a été soldée à tort';
  end if;
  if (select paid_total from public.sales where id='b7000000-0000-0000-0000-000000000000') <> 0 then
    raise exception 'CAS H4 : paid_total modifié par un chèque différé';
  end if;
  select count(*) into nb from public.payments
   where sale_id='b7000000-0000-0000-0000-000000000000' and method='cheque' and amount=800;
  if nb <> 1 then raise exception 'CAS H4 : paiement chèque non tracé'; end if;
end $$;

-- H5. Utilisateur sans permission de caisse => refus.
set test.uid = '33333333-3333-3333-3333-333333333333';
do $$
begin
  begin
    perform public.pos_regler_credits_client(
      'c1111111-1111-1111-1111-111111111111',
      '[{"sale_id":"b7000000-0000-0000-0000-000000000000","montant":100}]'::jsonb,
      'cash', 'cle-h5');
    raise exception 'CAS H5 : un utilisateur sans permission a réussi';
  exception
    when others then
      if sqlerrm not like '%Permission refusée%' then
        raise exception 'CAS H5 : erreur inattendue %', sqlerrm;
      end if;
  end;
end $$;
reset role;

-- ===== Vérification finale : solde client = reste des ventes non soldées =====
-- Restent ouvertes : VNT-cheque (800, différé) + VNT-depassement (400, refusé H2) = 1200.
do $$
declare solde numeric; reste numeric;
begin
  select balance_due into solde from public.clients where id='c1111111-1111-1111-1111-111111111111';
  select coalesce(sum(greatest(s.total-s.paid_total,0)),0) into reste
    from public.sales s
   where s.client_id='c1111111-1111-1111-1111-111111111111' and s.status in ('open','partial');
  if solde <> reste then
    raise exception 'Solde client (%) ≠ reste des ventes (%)', solde, reste;
  end if;
  if solde <> 1200 then raise exception 'Solde client final attendu 1200, obtenu %', solde; end if;
end $$;

select 'OK — tous les scénarios de règlement (A–H) sont passés' as resultat;