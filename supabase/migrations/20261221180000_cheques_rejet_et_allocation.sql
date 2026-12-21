-- AUTO DYALI — Chèques : rejet après encaissement (B) + allocation multi-ventes (C).
--
-- CORRECTIONS OBLIGATOIRES (mission finalisation) :
--   B. Rejet d'un chèque DÉJÀ encaissé : contre-écriture comptable transactionnelle
--      et idempotente — on dé-compte le paiement de la (des) vente(s), on recalcule
--      le solde client, on trace dans `cheque_events`. L'historique initial n'est
--      JAMAIS supprimé ni modifié artificiellement.
--   C. Chèque couvrant PLUSIEURS ventes : allocation explicite chèque → ventes avec
--      montant affecté (table `cheque_allocations`), somme contrôlée ≤ montant du
--      chèque, pas de doublon, encaissement/rejet itérant sur les allocations.
--      Compatibilité conservée avec les chèques une-vente (repli sur `cheques.sale_id`).
--
-- Nouvelles migrations correctives (aucune migration historique modifiée).
-- Idempotente et non destructive. À exécuter APRÈS 20261221170000.

begin;

-- ---------------------------------------------------------------------
-- C. Table d'allocations chèque → ventes (une ligne par vente couverte).
-- ---------------------------------------------------------------------
create table if not exists public.cheque_allocations (
  id                uuid primary key default uuid_generate_v4(),
  establishment_id  uuid not null references public.establishments(id) on delete cascade,
  cheque_id         uuid not null references public.cheques(id) on delete cascade,
  sale_id           uuid not null references public.sales(id) on delete cascade,
  amount            numeric(12,2) not null check (amount > 0),
  created_at        timestamptz not null default now(),
  constraint cheque_allocations_uniq unique (cheque_id, sale_id)   -- pas de doublon
);
create index if not exists cheque_allocations_cheque_idx on public.cheque_allocations (cheque_id);
create index if not exists cheque_allocations_sale_idx on public.cheque_allocations (sale_id);

alter table public.cheque_allocations enable row level security;
drop policy if exists tenant_isolation on public.cheque_allocations;
create policy tenant_isolation on public.cheque_allocations
  using (establishment_id = public.current_establishment_id())
  with check (establishment_id = public.current_establishment_id());

-- ---------------------------------------------------------------------
-- B. Rejet après encaissement : contre-écriture transactionnelle + idempotente.
--    Passe un chèque `encaisse` en `rejete` et ANNULE la comptabilisation
--    (dé-compte les paiements des ventes couvertes), recalcule le solde client.
--    Réservé manager/saas_admin (le trigger de garde le rappelle aussi).
-- ---------------------------------------------------------------------
create or replace function public.cheques_rejeter_apres_encaissement(p_cheque_id uuid, p_motif text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cheque   public.cheques%rowtype;
  v_alloc    record;
  v_sale     public.sales%rowtype;
  v_nouveau_paye numeric;
  v_statut   public.sale_status;
  v_solde    numeric;
  v_total_annule numeric := 0;
  v_nb       integer := 0;
begin
  select * into v_cheque from public.cheques where id = p_cheque_id for update;
  if not found then
    raise exception 'Chèque introuvable.';
  end if;

  -- Idempotence : un chèque non encaissé (ou déjà rejeté/annulé) n'a rien à contre-écrire.
  if v_cheque.status <> 'encaisse' then
    return jsonb_build_object('ok', true, 'idempotent', true, 'cheque_id', p_cheque_id,
      'message', 'Chèque non encaissé (statut '||v_cheque.status||') — aucune contre-écriture.');
  end if;

  -- Autorisation : seul manager/saas_admin rejette un chèque encaissé.
  if coalesce(public.autoplus_current_role()::text, '') not in ('manager','saas_admin') then
    raise exception 'Permission refusée : seul un manager peut rejeter un chèque encaissé.';
  end if;

  -- Contre-écriture : pour chaque vente couverte (allocations, sinon sale_id),
  -- on dé-compte le paiement chèque différé et on recalcule statut/paid_total.
  if exists (select 1 from public.cheque_allocations where cheque_id = p_cheque_id) then
    for v_alloc in
      select a.sale_id, a.amount from public.cheque_allocations a
       where a.cheque_id = p_cheque_id
    loop
      select * into v_sale from public.sales where id = v_alloc.sale_id for update;
      if found and v_sale.status in ('paid'::public.sale_status,'partial'::public.sale_status,'open'::public.sale_status) then
        v_nouveau_paye := greatest(0, coalesce(v_sale.paid_total,0) - v_alloc.amount);
        v_statut := case
          when v_nouveau_paye >= coalesce(v_sale.total,0) - 0.001 then 'paid'::public.sale_status
          when v_nouveau_paye > 0 then 'partial'::public.sale_status
          else 'open'::public.sale_status
        end;
        update public.sales set paid_total = v_nouveau_paye, status = v_statut where id = v_sale.id;
        v_total_annule := v_total_annule + v_alloc.amount;
        v_nb := v_nb + 1;
      end if;
    end loop;
  elsif v_cheque.sale_id is not null then
    -- Repli chèques une-vente (compatibilité avec les chèques existants).
    select * into v_sale from public.sales where id = v_cheque.sale_id for update;
    if found then
      select amount into v_alloc from public.payments
       where sale_id = v_cheque.sale_id and method = 'cheque'::public.payment_method
       order by paid_at desc limit 1;
      v_nouveau_paye := greatest(0, coalesce(v_sale.paid_total,0) - coalesce(v_alloc, v_cheque.amount));
      v_statut := case
        when v_nouveau_paye >= coalesce(v_sale.total,0) - 0.001 then 'paid'::public.sale_status
        when v_nouveau_paye > 0 then 'partial'::public.sale_status
        else 'open'::public.sale_status
      end;
      update public.sales set paid_total = v_nouveau_paye, status = v_statut where id = v_sale.id;
      v_total_annule := coalesce(v_alloc, v_cheque.amount);
      v_nb := 1;
    end if;
  end if;

  -- Le chèque passe `rejete` (validated conservé pour traçabilité de l'encaissement
  -- initial ; l'historique n'est PAS supprimé).
  update public.cheques set status = 'rejete' where id = p_cheque_id;

  -- Traçabilité comptable (jamais de suppression de l'historique initial).
  insert into public.cheque_events
    (establishment_id, cheque_id, actor_id, kind, old_status, new_status, motif, meta)
  values
    (v_cheque.establishment_id, p_cheque_id, auth.uid(), 'status_change', 'encaisse', 'rejete',
     coalesce(p_motif, 'Rejet après encaissement — contre-écriture comptable'),
     jsonb_build_object('contre_ecriture', true, 'montant_annule', v_total_annule,
                        'ventes_recalculees', v_nb));

  -- Solde client recalculé (source de vérité unique).
  if v_cheque.client_id is not null then
    v_solde := public.pos_synchroniser_solde_client(v_cheque.client_id);
  end if;

  return jsonb_build_object('ok', true, 'cheque_id', p_cheque_id, 'statut', 'rejete',
    'montant_annule', v_total_annule, 'ventes_recalculees', v_nb, 'solde_client', v_solde);
end;
$$;

comment on function public.cheques_rejeter_apres_encaissement(uuid, text) IS
  'Rejet AFTER encaissement : contre-écriture transactionnelle et idempotente (dé-compte les ventes couvertes, recalcule le solde, trace dans cheque_events). Réservé manager/saas_admin.';

revoke all on function public.cheques_rejeter_apres_encaissement(uuid, text) from public, anon;
grant execute on function public.cheques_rejeter_apres_encaissement(uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- C. `cheques_confirmer_encaissement` mis à jour : encaisse via les ALLOCATIONS
--    (multi-ventes) avec repli sur `cheques.sale_id` (compat chèques une-vente).
--    Idempotent (déjà encaissé => rejeu), transactionnel, réservé manager.
-- ---------------------------------------------------------------------
create or replace function public.cheques_confirmer_encaissement(p_cheque_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cheque      public.cheques%rowtype;
  v_alloc       record;
  v_sale        public.sales%rowtype;
  v_paiement    public.payments%rowtype;
  v_nouveau_paye numeric;
  v_statut      public.sale_status;
  v_solde       numeric;
  v_total_compte numeric := 0;
  v_nb          integer := 0;
  v_has_alloc   boolean;
begin
  select * into v_cheque from public.cheques where id = p_cheque_id for update;
  if not found then
    raise exception 'Chèque introuvable.';
  end if;

  -- Idempotence : un chèque déjà encaissé n'écrit JAMAIS un second paiement.
  if v_cheque.status = 'encaisse' then
    return jsonb_build_object('ok', true, 'idempotent', true, 'cheque_id', p_cheque_id,
      'message', 'Chèque déjà encaissé — aucune écriture dupliquée.');
  end if;

  -- Autorisation : seul manager/saas_admin confirme un encaissement effectif.
  if coalesce(public.autoplus_current_role()::text, '') not in ('manager','saas_admin') then
    raise exception 'Permission refusée : seul un manager peut confirmer l''encaissement d''un chèque.';
  end if;

  select exists(select 1 from public.cheque_allocations where cheque_id = p_cheque_id) into v_has_alloc;

  -- CAS C (multi-ventes) : on encaisse chaque allocation via son paiement différé.
  if v_has_alloc then
    for v_alloc in
      select a.sale_id, a.amount from public.cheque_allocations a
       where a.cheque_id = p_cheque_id
       order by a.created_at
    loop
      select * into v_sale from public.sales where id = v_alloc.sale_id for update;
      if not found then continue; end if;
      if v_sale.establishment_id is distinct from v_cheque.establishment_id then continue; end if;
      if v_sale.status not in ('open'::public.sale_status,'partial'::public.sale_status) then continue; end if;
      select * into v_paiement from public.payments
       where sale_id = v_alloc.sale_id and method = 'cheque'::public.payment_method
       order by paid_at desc limit 1;
      if not found then continue; end if;
      v_nouveau_paye := least(coalesce(v_sale.total,0), coalesce(v_sale.paid_total,0) + v_alloc.amount);
      v_statut := case
        when v_nouveau_paye >= coalesce(v_sale.total,0) - 0.001 then 'paid'::public.sale_status
        when v_nouveau_paye > 0 then 'partial'::public.sale_status
        else 'open'::public.sale_status
      end;
      update public.sales set paid_total = v_nouveau_paye, status = v_statut where id = v_sale.id;
      v_total_compte := v_total_compte + v_alloc.amount;
      v_nb := v_nb + 1;
    end loop;
  else
    -- CAS une-vente (compatibilité) : le chèque doit être rattaché à une vente.
    if v_cheque.sale_id is null then
      raise exception 'Chèque % sans allocation ni vente : encaissement impossible.', v_cheque.number;
    end if;
    select * into v_sale from public.sales where id = v_cheque.sale_id for update;
    if not found then
      raise exception 'Vente liée au chèque % introuvable.', v_cheque.number;
    end if;
    if v_sale.establishment_id is distinct from v_cheque.establishment_id then
      raise exception 'Incohérence d''établissement entre le chèque et la vente.';
    end if;
    if v_sale.status not in ('open'::public.sale_status,'partial'::public.sale_status) then
      raise exception 'Vente % déjà soldée (statut %).', v_sale.reference, v_sale.status;
    end if;
    select * into v_paiement from public.payments
     where sale_id = v_cheque.sale_id and method = 'cheque'::public.payment_method
     order by paid_at desc limit 1;
    if not found then
      raise exception 'Aucun paiement par chèque différé trouvé pour la vente %.', v_sale.reference;
    end if;
    v_nouveau_paye := least(coalesce(v_sale.total,0), coalesce(v_sale.paid_total,0) + v_paiement.amount);
    v_statut := case
      when v_nouveau_paye >= coalesce(v_sale.total,0) - 0.001 then 'paid'::public.sale_status
      when v_nouveau_paye > 0 then 'partial'::public.sale_status
      else 'open'::public.sale_status
    end;
    update public.sales set paid_total = v_nouveau_paye, status = v_statut where id = v_sale.id;
    v_total_compte := v_paiement.amount;
    v_nb := 1;
  end if;

  if v_nb = 0 then
    raise exception 'Aucune vente couverte par ce chèque n''a pu être encaissée (ventes déjà soldées ou absents).';
  end if;

  -- Le chèque passe encaissé (validation tracée) ; trigger de garde : manager requis.
  update public.cheques
     set status = 'encaisse', validated_at = now(), validated_by = auth.uid()
   where id = p_cheque_id;

  insert into public.cheque_events
    (establishment_id, cheque_id, actor_id, kind, old_status, new_status, motif, meta)
  values
    (v_cheque.establishment_id, p_cheque_id, auth.uid(), 'status_change',
     v_cheque.status, 'encaisse', 'Encaissement effectif confirmé',
     jsonb_build_object('montant_compte', v_total_compte, 'ventes_soldees', v_nb));

  if v_cheque.client_id is not null then
    v_solde := public.pos_synchroniser_solde_client(v_cheque.client_id);
  end if;

  return jsonb_build_object('ok', true, 'cheque_id', p_cheque_id, 'montant_compte', v_total_compte,
    'ventes_soldees', v_nb, 'solde_client', v_solde);
end;
$$;

-- ---------------------------------------------------------------------
-- C. `pos_regler_credits_client` : un règlement par chèque crée désormais les
--    ALLOCATIONS (une par vente réglée) en plus du chèque central. Backward-
--    compatible (paramètre optionnel p_cheque conservé). Recréée (CREATE OR
--    REPLACE) — signature identique à 20261221170000 (5 paramètres).
-- ---------------------------------------------------------------------
create or replace function public.pos_regler_credits_client(
  p_client_id       uuid,
  p_allocations     jsonb,
  p_methode         text,
  p_idempotence_key text,
  p_cheque          jsonb default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_est        uuid := public.current_establishment_id();
  v_role       public.user_role := public.autoplus_current_role();
  v_alloc      jsonb;
  v_sale_id    uuid;
  v_montant    numeric;
  v_statut_regl text;
  v_sale       public.sales%rowtype;
  v_reste      numeric;
  v_nouveau_paye numeric;
  v_nouveau_statut public.sale_status;
  v_total_regle  numeric := 0;
  v_total_compte numeric := 0;
  v_resultat  jsonb := '[]'::jsonb;
  v_solde     numeric;
  v_existant  public.client_credit_settlements%rowtype;
  v_cheque_id uuid;
  v_cheque_num text;
begin
  if p_idempotence_key is not null and p_idempotence_key <> '' then
    perform pg_advisory_xact_lock(hashtext(p_idempotence_key));
    select * into v_existant from public.client_credit_settlements
     where idempotence_key = p_idempotence_key;
    if found then
      return v_existant.resultat;
    end if;
  end if;

  if v_est is null then
    raise exception 'Établissement introuvable pour cet utilisateur.';
  end if;
  if p_client_id is null then
    raise exception 'Client obligatoire pour un règlement de crédit.';
  end if;
  if p_methode is null or p_methode not in ('cash','card','transfer','cheque') then
    raise exception 'Mode de règlement invalide : %.', coalesce(p_methode, '(vide)');
  end if;
  if jsonb_typeof(coalesce(p_allocations, '[]'::jsonb)) <> 'array' then
    raise exception 'p_allocations doit être un tableau JSON.';
  end if;
  if jsonb_array_length(coalesce(p_allocations, '[]'::jsonb)) = 0 then
    raise exception 'Aucune allocation de règlement fournie.';
  end if;
  if p_methode = 'cheque' and (p_cheque is null or jsonb_typeof(p_cheque) <> 'object') then
    raise exception 'Règlement par chèque : informations du chèque obligatoires (numero, banque).';
  end if;

  if v_role is null
     or (v_role not in ('manager','saas_admin')
         and not exists (
           select 1 from public.permissions pe
            where pe.establishment_id = v_est
              and pe.role = v_role and pe.module = 'pos' and pe.can_edit
         )) then
    raise exception 'Permission refusée : règlement de crédit client non autorisé.';
  end if;

  if not exists (select 1 from public.clients where id = p_client_id and establishment_id = v_est) then
    raise exception 'Client introuvable ou appartient à un autre établissement.';
  end if;

  for v_alloc in select * from jsonb_array_elements(p_allocations) loop
    v_sale_id := nullif(v_alloc->>'sale_id', '')::uuid;
    v_montant := round(coalesce((v_alloc->>'montant')::numeric, 0), 2);
    v_statut_regl := case when p_methode = 'cheque' then 'en_attente'
                          else coalesce(nullif(v_alloc->>'statut', ''), 'encaisse') end;

    if v_sale_id is null then
      raise exception 'Allocation invalide : sale_id manquant.';
    end if;
    if v_montant <= 0 then
      raise exception 'Montant de règlement invalide (nul ou négatif) pour la vente %.', v_sale_id;
    end if;
    if v_statut_regl not in ('encaisse','en_attente') then
      raise exception 'Statut de règlement invalide : %.', v_statut_regl;
    end if;

    select * into v_sale from public.sales where id = v_sale_id for update;
    if not found then
      raise exception 'Vente % introuvable.', v_sale_id;
    end if;
    if v_sale.establishment_id is distinct from v_est then
      raise exception 'Vente % appartient à un autre établissement.', v_sale.reference;
    end if;
    if v_sale.client_id is distinct from p_client_id then
      raise exception 'Vente % ne appartient pas au client %.', v_sale.reference, p_client_id;
    end if;
    if v_sale.status not in ('open'::public.sale_status, 'partial'::public.sale_status) then
      raise exception 'Vente % déjà soldée (statut %).', v_sale.reference, v_sale.status;
    end if;

    v_reste := round(coalesce(v_sale.total, 0) - coalesce(v_sale.paid_total, 0), 2);
    if v_montant > v_reste + 0.001 then
      raise exception 'Montant % supérieur au reste dû % sur la vente %.', v_montant, v_reste, v_sale.reference;
    end if;

    insert into public.payments
      (establishment_id, sale_id, method, amount, received_by)
    values
      (v_est, v_sale.id, p_methode::public.payment_method, v_montant, auth.uid());

    v_total_regle := v_total_regle + v_montant;

    if v_statut_regl <> 'en_attente' then
      v_total_compte := v_total_compte + v_montant;
    end if;

    v_nouveau_paye := round(
      coalesce(v_sale.paid_total, 0)
      + case when v_statut_regl <> 'en_attente' then v_montant else 0 end, 2);

    v_nouveau_statut := case
      when v_nouveau_paye >= coalesce(v_sale.total, 0) - 0.001 then 'paid'::public.sale_status
      when v_nouveau_paye > 0 then 'partial'::public.sale_status
      else 'open'::public.sale_status
    end;

    update public.sales
       set paid_total = v_nouveau_paye,
           status     = v_nouveau_statut
     where id = v_sale.id;

    v_resultat := v_resultat || jsonb_build_object(
      'sale_id',              v_sale.id,
      'reference',            v_sale.reference,
      'vehicle_id',           v_sale.vehicle_id,
      'montant',              v_montant,
      'statut_reglement',     v_statut_regl,
      'compte_comme_encaisse', (v_statut_regl <> 'en_attente'),
      'paye_avant',           coalesce(v_sale.paid_total, 0),
      'paye_apres',           v_nouveau_paye,
      'total',                coalesce(v_sale.total, 0),
      'reste_apres',          round(coalesce(v_sale.total, 0) - v_nouveau_paye, 2),
      'nouveau_statut',       v_nouveau_statut
    );
  end loop;

  -- B.1/C : règlement par chèque → chèque central (créé APRÈS la boucle pour
  -- rattacher les allocations) — statut `en_attente` (différé, non encaissé).
  if p_methode = 'cheque' then
    v_cheque_num := nullif(p_cheque->>'numero', '');
    if v_cheque_num is null then
      raise exception 'Chèque : numéro obligatoire.';
    end if;
    -- Contrôle C : la somme des allocations ne doit jamais dépasser le montant du chèque.
    if nullif(p_cheque->>'montant', '') is not null
       and (p_cheque->>'montant')::numeric < v_total_regle - 0.001 then
      raise exception 'Montant du chèque (%) insuffisant au regard de la somme des règlements (%).',
        (p_cheque->>'montant')::numeric, v_total_regle;
    end if;
    -- Anti-doublon par (établissement, numéro) : réutilise un chèque existant.
    select id into v_cheque_id from public.cheques
     where establishment_id = v_est and number = v_cheque_num
     limit 1;
    if v_cheque_id is null then
      insert into public.cheques
        (establishment_id, client_id, sale_id, bank, number, beneficiary, holder,
         amount, issue_date, due_date, status, created_by)
      values
        (v_est, p_client_id,
         case when jsonb_array_length(p_allocations) = 1
              then (p_allocations->0->>'sale_id')::uuid else null end,
         coalesce(nullif(p_cheque->>'banque', ''), ''),
         v_cheque_num,
         coalesce(nullif(p_cheque->>'titulaire', ''),
                  (select full_name from public.clients where id = p_client_id)),
         nullif(p_cheque->>'titulaire', ''),
         round(coalesce((p_cheque->>'montant')::numeric, v_total_regle), 2),
         nullif(p_cheque->>'date_emission', '')::date,
         nullif(p_cheque->>'echeance', '')::date,
         'en_attente', auth.uid())
      returning id into v_cheque_id;
    end if;
    -- (Re)créer les allocations maintenant que le chèque existe.
    for v_alloc in select * from jsonb_array_elements(p_allocations) loop
      insert into public.cheque_allocations (establishment_id, cheque_id, sale_id, amount)
      values (v_est, v_cheque_id, nullif(v_alloc->>'sale_id','')::uuid,
              round(coalesce((v_alloc->>'montant')::numeric, 0), 2))
      on conflict (cheque_id, sale_id) do nothing;
    end loop;
  end if;

  v_solde := public.pos_synchroniser_solde_client(p_client_id);

  v_resultat := jsonb_build_object(
    'ok',              true,
    'client_id',       p_client_id,
    'methode',         p_methode,
    'idempotence_key', p_idempotence_key,
    'total_regle',     v_total_regle,
    'total_encaisse',  v_total_compte,
    'solde_client',    v_solde,
    'reglements',      v_resultat
  );

  if p_idempotence_key is not null and p_idempotence_key <> '' then
    insert into public.client_credit_settlements
      (idempotence_key, establishment_id, client_id, methode, allocations, resultat, created_by)
    values
      (p_idempotence_key, v_est, p_client_id, p_methode::public.payment_method,
       p_allocations, v_resultat, auth.uid())
    on conflict (idempotence_key) do nothing;
  end if;

  return v_resultat;
end;
$$;

comment on function public.pos_regler_credits_client(uuid, jsonb, text, text, jsonb) IS
  'Règlement transactionnel/idempotent des crédits ; chèque → registre central + allocations multi-ventes (différé, non encaissé).';

revoke all on function public.pos_regler_credits_client(uuid, jsonb, text, text, jsonb) from public, anon;
grant execute on function public.pos_regler_credits_client(uuid, jsonb, text, text, jsonb) to authenticated;

grant select, insert, update on public.cheque_allocations to authenticated;

commit;