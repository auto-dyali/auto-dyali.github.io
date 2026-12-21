-- AUTO DYALI — Intégration comptable CHÈQUES ↔ Règlements ↔ Ventes (CHANTIER B).
--
-- Objectif : un seul cycle de vie comptable, sans doublon ni double comptation.
--   B.1  Un règlement par chèque (POS ou Gestion Clients) crée le chèque dans le
--        registre CENTRAL `cheques` (statut initial `en_attente`), relié au client,
--        à l'établissement et (si une seule vente) à la vente. Le paiement reste
--        DIFFÉRÉ (non encaissé). Aucune nouvelle vente, aucune sortie de stock.
--   B.2  La confirmation d'encaissement effectif (module CHÈQUES, manager) settle la
--        vente : paiement compté, `sales.paid_total`/statut mis à jour, solde client
--        recalculé (`pos_synchroniser_solde_client`), événement tracé. Transactionnel
--        et idempotent (un chèque déjà encaissé n'écrit jamais deux fois).
--
-- Le trigger `trg_guard_cheque_sensitive_update` (migration 20261221160000) rappelle
-- que seuls manager/saas_admin (ou service_role) peuvent passer un chèque en
-- `encaisse`/`rejete`/`annule`.
--
-- Migration idempotente et non destructive. À exécuter APRÈS
-- 20261221160000_cheques_phase_b_staging_align.sql et 20261221150000.

begin;

-- ---------------------------------------------------------------------
-- B.1 + B.2 : `pos_regler_credits_client` étendu d'un paramètre OPTIONNEL
-- `p_cheque` (jsonb). Backward-compatible : les appels existants (4 paramètres
-- nommés) continuent de fonctionner (p_cheque = NULL). On remplace la fonction
-- (drop de l'ancienne signature + create) pour éviter toute surcharge ambiguë.
-- ---------------------------------------------------------------------
drop function if exists public.pos_regler_credits_client(uuid, jsonb, text, text);

create or replace function public.pos_regler_credits_client(
  p_client_id       uuid,
  p_allocations     jsonb,
  p_methode         text,
  p_idempotence_key text,
  p_cheque          jsonb default null   -- {numero, banque, titulaire, montant, date_emission, echeance}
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
  v_nb_alloc  integer := 0;
  v_sole_sale uuid;
  v_cheque_num text;
begin
  -- Idempotence : verrou consultatif sur la clé, puis rejeu du résultat stocké.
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
  -- Un règlement par chèque exige le détail du chèque (registre central).
  if p_methode = 'cheque' and (p_cheque is null or jsonb_typeof(p_cheque) <> 'object') then
    raise exception 'Règlement par chèque : informations du chèque obligatoires (numero, banque).';
  end if;

  -- Permissions : manager/saas_admin, ou caissier avec droit d'édition POS.
  if v_role is null
     or (v_role not in ('manager','saas_admin')
         and not exists (
           select 1 from public.permissions pe
            where pe.establishment_id = v_est
              and pe.role = v_role and pe.module = 'pos' and pe.can_edit
         )) then
    raise exception 'Permission refusée : règlement de crédit client non autorisé.';
  end if;

  -- Le client doit appartenir à l'établissement courant.
  if not exists (select 1 from public.clients where id = p_client_id and establishment_id = v_est) then
    raise exception 'Client introuvable ou appartient à un autre établissement.';
  end if;

  for v_alloc in select * from jsonb_array_elements(p_allocations) loop
    v_sale_id := nullif(v_alloc->>'sale_id', '')::uuid;
    v_montant := round(coalesce((v_alloc->>'montant')::numeric, 0), 2);
    -- Un règlement par chèque est TOUJOURS différé (non encaissé) jusqu'à la
    -- confirmation d'encaissement effectif dans le module CHÈQUES (B.2).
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

    -- Verrouillage de la vente pendant le règlement (pas de course).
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

    -- Traçabilité : le paiement est toujours enregistré (même différé).
    insert into public.payments
      (establishment_id, sale_id, method, amount, received_by)
    values
      (v_est, v_sale.id, p_methode::public.payment_method, v_montant, auth.uid());

    v_total_regle := v_total_regle + v_montant;
    v_nb_alloc := v_nb_alloc + 1;
    v_sole_sale := v_sale_id;

    -- Un paiement différé non confirmé n'est PAS compté comme encaissé.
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

  -- B.1 : règlement par chèque → création du chèque CENTRAL (registre unique
  -- `cheques`), statut initial `en_attente` (différé, non encaissé). Relié au
  -- client + établissement, et à la vente si une seule vente est réglée.
  -- Anti-doublon par (établissement, numéro). Aucune nouvelle vente, aucun stock.
  if p_methode = 'cheque' then
    v_cheque_num := nullif(p_cheque->>'numero', '');
    if v_cheque_num is null then
      raise exception 'Chèque : numéro obligatoire.';
    end if;
    if not exists (
      select 1 from public.cheques where establishment_id = v_est and number = v_cheque_num
    ) then
      insert into public.cheques
        (establishment_id, client_id, sale_id, bank, number, beneficiary, holder,
         amount, issue_date, due_date, status, created_by)
      values
        (v_est, p_client_id,
         case when v_nb_alloc = 1 then v_sole_sale else null end,
         coalesce(nullif(p_cheque->>'banque', ''), ''),
         v_cheque_num,
         coalesce(nullif(p_cheque->>'titulaire', ''),
                  (select full_name from public.clients where id = p_client_id)),
         nullif(p_cheque->>'titulaire', ''),
         round(coalesce((p_cheque->>'montant')::numeric, v_total_regle), 2),
         nullif(p_cheque->>'date_emission', '')::date,
         nullif(p_cheque->>'echeance', '')::date,
         'en_attente', auth.uid());
    end if;
  end if;

  -- Source de vérité unique : le solde client est recalculé depuis les ventes.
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

  -- Trace d'idempotence (contrainte unique sur la clé).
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
  'Règlement transactionnel et idempotent des crédits d''un client ; un règlement par chèque crée le chèque central (différé, non encaissé).';

revoke all on function public.pos_regler_credits_client(uuid, jsonb, text, text, jsonb) from public, anon;
grant execute on function public.pos_regler_credits_client(uuid, jsonb, text, text, jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- B.2 : confirmation de l'encaissement EFFECTIF d'un chèque (module CHÈQUES).
-- Settle la vente liée : paiement compté, paid_total/statut mis à jour, solde
-- recalculé, événement tracé. Transactionnel + idempotent (déjà encaissé => rejeu).
-- ---------------------------------------------------------------------
create or replace function public.cheques_confirmer_encaissement(p_cheque_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cheque      public.cheques%rowtype;
  v_sale        public.sales%rowtype;
  v_paiement    public.payments%rowtype;
  v_nouveau_paye numeric;
  v_statut      public.sale_status;
  v_solde       numeric;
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
  -- (Le trigger trg_guard_cheque_sensitive_update rappelle cette règle.)
  if coalesce(public.autoplus_current_role()::text, '') not in ('manager','saas_admin') then
    raise exception 'Permission refusée : seul un manager peut confirmer l''encaissement d''un chèque.';
  end if;

  -- Le chèque doit être rattaché à une vente pour un encaissement automatique.
  if v_cheque.sale_id is null then
    raise exception 'Chèque % non rattaché à une vente : encaissement automatique impossible.', v_cheque.number;
  end if;

  select * into v_sale from public.sales where id = v_cheque.sale_id for update;
  if not found then
    raise exception 'Vente liée au chèque % introuvable.', v_cheque.number;
  end if;
  if v_sale.establishment_id is distinct from v_cheque.establishment_id then
    raise exception 'Incohérence d''établissement entre le chèque et la vente.';
  end if;
  if v_sale.status not in ('open'::public.sale_status, 'partial'::public.sale_status) then
    raise exception 'Vente % déjà soldée (statut %).', v_sale.reference, v_sale.status;
  end if;

  -- Paiement différé par chèque correspondant (le plus récent de la vente).
  select * into v_paiement from public.payments
   where sale_id = v_cheque.sale_id and method = 'cheque'::public.payment_method
   order by paid_at desc
   limit 1;
  if not found then
    raise exception 'Aucun paiement par chèque différé trouvé pour la vente %.', v_sale.reference;
  end if;

  -- Encaissement effectif : on compte le paiement sur la vente (plafonné au total).
  v_nouveau_paye := least(coalesce(v_sale.total, 0), coalesce(v_sale.paid_total, 0) + v_paiement.amount);
  v_statut := case
    when v_nouveau_paye >= coalesce(v_sale.total, 0) - 0.001 then 'paid'::public.sale_status
    when v_nouveau_paye > 0 then 'partial'::public.sale_status
    else 'open'::public.sale_status
  end;

  update public.sales
     set paid_total = v_nouveau_paye,
         status     = v_statut
   where id = v_sale.id;

  -- Le chèque passe encaissé (validation tracée) ; le trigger de garde autorise
  -- le manager (auth.uid() = called par un manager).
  update public.cheques
     set status = 'encaisse',
         validated_at = now(),
         validated_by = auth.uid()
   where id = p_cheque_id;

  -- Événement comptable (traçabilité, historique).
  insert into public.cheque_events
    (establishment_id, cheque_id, actor_id, kind, old_status, new_status, motif, meta)
  values
    (v_cheque.establishment_id, p_cheque_id, auth.uid(), 'status_change',
     v_cheque.status, 'encaisse',
     'Encaissement effectif confirmé — vente soldée',
     jsonb_build_object('sale_id', v_sale.id, 'reference', v_sale.reference,
                        'montant', v_paiement.amount, 'paid_total', v_nouveau_paye,
                        'statut', v_statut));

  -- Solde client recalculé (source de vérité unique).
  if v_cheque.client_id is not null then
    v_solde := public.pos_synchroniser_solde_client(v_cheque.client_id);
  end if;

  return jsonb_build_object('ok', true, 'cheque_id', p_cheque_id, 'sale_id', v_sale.id,
    'reference', v_sale.reference, 'montant', v_paiement.amount,
    'paid_total', v_nouveau_paye, 'statut', v_statut, 'solde_client', v_solde);
end;
$$;

comment on function public.cheques_confirmer_encaissement(uuid) IS
  'Confirme l''encaissement effectif d''un chèque : settle la vente liée, recalcule le solde client, trace l''événement. Idempotent et réservé manager/saas_admin.';

revoke all on function public.cheques_confirmer_encaissement(uuid) from public, anon;
grant execute on function public.cheques_confirmer_encaissement(uuid) to authenticated;

commit;