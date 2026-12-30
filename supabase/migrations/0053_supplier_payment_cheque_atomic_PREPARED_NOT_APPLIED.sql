-- 0053 — Paiement fournisseur par chèque : RPC atomique.
-- PREPARED_NOT_APPLIED — NE PAS APPLIQUER SANS SAUVEGARDE + AUTORISATION (STAGING).
--
-- PÉRIMÈTRE : seul le paiement par chèque fournisseur. Les autres modes continuent
-- d'utiliser `enregistrer_paiement_facture` (0076/0099).
--
-- Garanties atomiques :
--   - un seul paiement fournisseur et un seul chèque central dans la même transaction ;
--   - chèque lié établissement/fournisseur/facture/paiement, direction='emis_fournisseur' ;
--   - aucune data URL persistée : photo privée bucket/path/captured_at uniquement ;
--   - idempotence : même facture + même numéro de chèque émis => retour de l'existant ;
--   - anti-doublon : un numéro de chèque émis ne peut pas être réutilisé pour une autre
--     facture/établissement (index unique partiel en 0054 + contrôle transactionnel) ;
--   - rollback automatique si une étape échoue (aucun paiement orphelin, aucun chèque orphelin) ;
--   - facture contestée conservée contestée (même règle que 0099).
--
-- DÉPENDANCES : 0019 (cheques), 0052 (colonnes chèques méga), 0054 (bucket privé).
--
-- Signature exacte appelée par src/components/suppliers-module.tsx.

begin;

drop function if exists public.registrer_paiement_facture_avec_cheque(uuid, numeric, date, text, text, text, text, text, text, date, date, text, text, text, timestamptz, date, date, text);

create or replace function public.registrer_paiement_facture_avec_cheque(
  p_invoice_id uuid,
  p_amount numeric,
  p_payment_date date,
  p_reference text,
  p_cheque_bank text,
  p_cheque_number text,
  p_cheque_series text,
  p_cheque_holder text,
  p_cheque_beneficiary text,
  p_cheque_issue_date date,
  p_cheque_due_date date,
  p_cheque_status text,
  p_cheque_photo_bucket text,
  p_cheque_photo_path text,
  p_cheque_photo_captured_at timestamptz,
  p_cheque_deposit_planned_date date,
  p_cheque_deposit_actual_date date,
  p_cheque_notes text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_profile record;
  v_inv record;
  v_existing record;
  v_payment_id uuid;
  v_cheque_id uuid;
  v_deja_paye numeric;
  v_solde numeric;
  v_new_paid numeric;
  v_new_status text;
  v_statut text;
  v_final_notes text;
  v_numero text := btrim(coalesce(p_cheque_number, ''));
  v_banque text := btrim(coalesce(p_cheque_bank, ''));
  v_bucket text := nullif(btrim(coalesce(p_cheque_photo_bucket, '')), '');
  v_path text := nullif(btrim(coalesce(p_cheque_photo_path, '')), '');
  v_captured timestamptz := p_cheque_photo_captured_at;
  v_supplier_name text;
begin
  if v_uid is null then raise exception 'Authentification requise.'; end if;
  if p_invoice_id is null then raise exception 'Facture requise.'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Montant de paiement invalide.'; end if;
  if v_numero = '' then raise exception 'Numéro de chèque requis.'; end if;
  if v_banque = '' then raise exception 'Banque requise.'; end if;

  select p.establishment_id, p.role, p.is_active into v_profile
    from public.profiles p where p.id = v_uid limit 1;
  if not found or v_profile.is_active is not true then
    raise exception 'Profil inactif ou introuvable.';
  end if;
  if v_profile.role not in ('manager','saas_admin') then
    raise exception 'Rôle non autorisé : paiement réservé au Manager.';
  end if;
  if v_profile.establishment_id is null then
    raise exception 'Établissement introuvable pour ce profil.';
  end if;

  if (v_bucket is null) <> (v_path is null) then
    raise exception 'Métadonnées photo incomplètes (bucket et chemin obligatoires ensemble).';
  end if;
  if v_path is not null then
    if v_bucket <> 'cheque-docs' then
      raise exception 'Bucket photo non autorisé (attendu: cheque-docs).';
    end if;
    if v_path not like (v_profile.establishment_id::text || '/cheques/%') or position('..' in v_path) > 0 then
      raise exception 'Chemin photo hors du dossier établissement.';
    end if;
    if v_captured is null then
      v_captured := now();
    end if;
  else
    v_captured := null;
  end if;

  select * into v_inv
    from public.supplier_invoices
   where id = p_invoice_id
     and establishment_id = v_profile.establishment_id
   for update;
  if not found then raise exception 'Facture introuvable.'; end if;
  if v_inv.status = 'annulee' then raise exception 'Facture annulée : paiement refusé.'; end if;

  -- Idempotence : un chèque émis existe déjà pour CETTE facture et CE numéro.
  select * into v_existing
    from public.cheques c
   where c.establishment_id = v_inv.establishment_id
     and c.direction = 'emis_fournisseur'
     and c.supplier_invoice_id = v_inv.id
     and lower(btrim(c.number)) = lower(v_numero)
   for update;
  if found then
    return jsonb_build_object(
      'ok', true,
      'already_recorded', true,
      'payment_id', v_existing.supplier_payment_id,
      'cheque_id', v_existing.id,
      'invoice_id', v_inv.id,
      'supplier_id', v_inv.supplier_id,
      'deja_paye', coalesce(v_inv.paid_amount, 0),
      'solde_restant', greatest(0, coalesce(v_inv.total, 0) - coalesce(v_inv.paid_amount, 0)),
      'status', v_inv.status
    );
  end if;

  -- Anti-doublon : le même numéro émis ne peut pas payer une autre facture/établissement.
  if exists (
    select 1 from public.cheques c
     where c.establishment_id = v_inv.establishment_id
       and c.direction = 'emis_fournisseur'
       and lower(btrim(c.number)) = lower(v_numero)
  ) then
    raise exception 'Un chèque émis portant le numéro % existe déjà pour une autre facture de cet établissement.', v_numero;
  end if;

  select coalesce(sum(amount), 0) into v_deja_paye
    from public.supplier_payments
   where invoice_id = p_invoice_id;
  v_solde := greatest(0, v_inv.total - greatest(v_deja_paye, coalesce(v_inv.paid_amount, 0)));
  if p_amount > v_solde then
    raise exception 'Paiement supérieur au solde dû (solde: %, demandé: %). Doublon ou erreur de saisie.', v_solde, p_amount;
  end if;

  -- 1) Paiement fournisseur (même logique que enregistrer_paiement_facture 0099).
  insert into public.supplier_payments
    (establishment_id, supplier_id, invoice_id, payment_date, amount, mode, reference, notes, created_by)
  values
    (v_inv.establishment_id, v_inv.supplier_id, v_inv.id,
     coalesce(p_payment_date, current_date), p_amount, 'cheque',
     coalesce(nullif(btrim(coalesce(p_reference, '')), ''), 'CHQ ' || v_numero),
     coalesce(nullif(btrim(coalesce(p_cheque_notes, '')), ''), 'Paiement par chèque ' || v_numero),
     v_uid)
  returning id into v_payment_id;

  -- 2) Rattachement financier (paid_amount/status) en préservant contestee.
  v_new_paid := greatest(v_deja_paye, coalesce(v_inv.paid_amount, 0)) + p_amount;
  if v_inv.status = 'contestee' then
    v_new_status := 'contestee';
  elsif v_new_paid >= v_inv.total then
    v_new_status := 'payee';
  else
    v_new_status := 'partiellement_payee';
  end if;
  update public.supplier_invoices
     set paid_amount = v_new_paid,
         status = v_new_status,
         updated_at = now()
   where id = v_inv.id;

  -- 3) Chèque central (obligatoire) — même transaction, aucune data URL.
  v_statut := case
    when p_cheque_status in (
      'recu','en_attente','a_deposer','depose','encaisse','rejete','remis_fournisseur','annule',
      'prepare','emis','remis','en_attente_debit','debite'
    ) then p_cheque_status
    else 'en_attente'
  end;

  select s.name into v_supplier_name from public.suppliers s where s.id = v_inv.supplier_id;

  v_final_notes := 'Direction: emis_fournisseur'
    || ' | Fournisseur: ' || coalesce(v_supplier_name, v_inv.supplier_id::text)
    || ' | Facture: ' || v_inv.number
    || ' | Paiement: ' || v_payment_id::text
    || coalesce(' | ' || nullif(btrim(coalesce(p_cheque_notes, '')), ''), '');

  insert into public.cheques
    (establishment_id, supplier_id, supplier_invoice_id, supplier_payment_id, series,
     photo_storage_bucket, photo_storage_path, photo_captured_at,
     bank, number, holder, beneficiary, amount, issue_date, due_date, status,
     image_url, notes, created_by, direction, deposit_planned_date, deposit_actual_date, validated_by)
  values
    (v_inv.establishment_id, v_inv.supplier_id, v_inv.id, v_payment_id,
     nullif(btrim(coalesce(p_cheque_series, '')), ''),
     v_bucket, v_path, v_captured,
     v_banque, v_numero,
     nullif(btrim(coalesce(p_cheque_holder, '')), ''),
     coalesce(nullif(btrim(coalesce(p_cheque_beneficiary, '')), ''), v_supplier_name, ''),
     p_amount, p_cheque_issue_date, p_cheque_due_date, v_statut,
     null, v_final_notes, v_uid,
     'emis_fournisseur', p_cheque_deposit_planned_date, p_cheque_deposit_actual_date, v_uid)
  returning id into v_cheque_id;

  return jsonb_build_object(
    'ok', true,
    'already_recorded', false,
    'payment_id', v_payment_id,
    'cheque_id', v_cheque_id,
    'invoice_id', v_inv.id,
    'supplier_id', v_inv.supplier_id,
    'deja_paye', v_new_paid,
    'solde_restant', greatest(0, v_inv.total - v_new_paid),
    'status', v_new_status
  );
end;
$$;

revoke all on function public.registrer_paiement_facture_avec_cheque(uuid, numeric, date, text, text, text, text, text, text, date, date, text, text, text, timestamptz, date, date, text) from public;
revoke execute on function public.registrer_paiement_facture_avec_cheque(uuid, numeric, date, text, text, text, text, text, text, date, date, text, text, text, timestamptz, date, date, text) from anon;
grant execute on function public.registrer_paiement_facture_avec_cheque(uuid, numeric, date, text, text, text, text, text, text, date, date, text, text, text, timestamptz, date, date, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Complément POS : vente + chèque central dans UNE SEULE transaction.
--
-- Problème corrigé : l'ancien flux créait la vente via create_pos_sale_v2 puis
-- tentait d'insérer le chèque central depuis le navigateur. En cas d'échec
-- (RLS, doublon de numéro, coupure réseau), la vente restait enregistrée sans
-- chèque central alors que le POS pouvait afficher un succès partiel.
--
-- Solution : enveloppes atomiques qui appellent la RPC de vente existante PUIS
-- insèrent le(s) chèque(s) central(aux) dans la même transaction PostgreSQL.
-- Toute exception (numéro dupliqué, photo hors dossier, validation) annule
-- l'ensemble : aucune vente, aucun paiement, aucun mouvement de stock orphelin.
-- Le helper interne insère uniquement des chèques reçus clients (direction
-- recu_client) rattachés à la vente créée, avec photo privée bucket/path.
-- ---------------------------------------------------------------------------

create or replace function public._cheques_pos_inserer(
  p_sale_id uuid,
  p_establishment_id uuid,
  p_client_id uuid,
  p_payments jsonb
) returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_pay jsonb;
  v_chq jsonb;
  v_num text;
  v_bank text;
  v_bucket text;
  v_path text;
  v_captured timestamptz;
  v_statut text;
  v_montant numeric;
  v_client_name text;
  v_nb integer := 0;
begin
  if p_sale_id is null or p_establishment_id is null then
    raise exception 'Vente ou établissement manquant pour le chèque central.';
  end if;
  select cl.full_name into v_client_name
    from public.clients cl
   where cl.id = p_client_id
     and cl.establishment_id = p_establishment_id;

  for v_pay in select * from jsonb_array_elements(coalesce(p_payments, '[]'::jsonb)) loop
    if lower(coalesce(v_pay->>'method', '')) <> 'cheque' then
      continue;
    end if;
    v_chq := v_pay->'cheque';
    if v_chq is null or jsonb_typeof(v_chq) <> 'object' then
      raise exception 'Règlement par chèque : détails du chèque obligatoires (banque, numéro).';
    end if;
    v_num := btrim(coalesce(v_chq->>'numero', ''));
    v_bank := btrim(coalesce(v_chq->>'banque', ''));
    if v_num = '' or v_bank = '' then
      raise exception 'Règlement par chèque : banque et numéro obligatoires.';
    end if;
    v_montant := coalesce((v_pay->>'amount')::numeric, 0);
    if v_montant <= 0 then
      raise exception 'Règlement par chèque : montant invalide.';
    end if;
    if exists (
      select 1 from public.cheques c
       where c.establishment_id = p_establishment_id
         and lower(btrim(c.number)) = lower(v_num)
    ) then
      raise exception 'Un chèque portant le numéro % existe déjà pour cet établissement.', v_num;
    end if;
    v_bucket := nullif(btrim(coalesce(v_chq->>'photoStorageBucket', '')), '');
    v_path := nullif(btrim(coalesce(v_chq->>'photoStoragePath', '')), '');
    if (v_bucket is null) <> (v_path is null) then
      raise exception 'Métadonnées photo du chèque incomplètes (bucket et chemin obligatoires ensemble).';
    end if;
    if v_path is not null then
      if v_bucket <> 'cheque-docs' then
        raise exception 'Bucket photo non autorisé (attendu: cheque-docs).';
      end if;
      if v_path not like (p_establishment_id::text || '/cheques/%') or position('..' in v_path) > 0 then
        raise exception 'Chemin photo hors du dossier établissement.';
      end if;
      v_captured := nullif(btrim(coalesce(v_chq->>'photoCapturedAt', '')), '')::timestamptz;
      if v_captured is null then
        v_captured := now();
      end if;
    else
      v_captured := null;
    end if;

    v_statut := case
      when v_chq->>'statut' in ('encaisse','recu','a_deposer') then v_chq->>'statut'
      else 'en_attente'
    end;

    insert into public.cheques
      (establishment_id, client_id, sale_id, bank, number, holder, beneficiary, amount,
       issue_date, received_date, due_date, deposit_planned_date, status, image_url,
       notes, created_by, direction, series, photo_storage_bucket, photo_storage_path,
       photo_captured_at)
    values
      (p_establishment_id, p_client_id, p_sale_id, v_bank, v_num,
       nullif(btrim(coalesce(v_chq->>'titulaire', '')), ''),
       coalesce(nullif(btrim(coalesce(v_chq->>'beneficiaire', '')), ''), v_client_name, ''),
       v_montant,
       nullif(btrim(coalesce(v_chq->>'date', '')), '')::date,
       current_date,
       nullif(btrim(coalesce(v_chq->>'echeance', '')), '')::date,
       nullif(btrim(coalesce(v_chq->>'depotPrevu', '')), '')::date,
       v_statut,
       null,
       nullif(btrim(coalesce(v_chq->>'observations', '')), ''),
       auth.uid(),
       'recu_client',
       nullif(btrim(coalesce(v_chq->>'serie', '')), ''),
       v_bucket, v_path, v_captured);
    v_nb := v_nb + 1;
  end loop;
  return v_nb;
end;
$$;

revoke all on function public._cheques_pos_inserer(uuid, uuid, uuid, jsonb) from public;
revoke execute on function public._cheques_pos_inserer(uuid, uuid, uuid, jsonb) from anon, authenticated;

create or replace function public.create_pos_sale_v2_avec_cheques(
  p_reference text,
  p_client_id uuid,
  p_vehicle_id uuid,
  p_work_order_id uuid,
  p_items jsonb,
  p_payments jsonb
) returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_est uuid := public.current_establishment_id();
  v_sale uuid;
  v_nb integer;
begin
  if v_est is null then
    raise exception 'Établissement introuvable pour cet utilisateur.';
  end if;
  if jsonb_typeof(coalesce(p_payments, '[]'::jsonb)) <> 'array' then
    raise exception 'Paiements invalides.';
  end if;
  -- Vente + lignes + règlements + stock : RPC existante (même transaction).
  v_sale := public.create_pos_sale_v2(
    p_reference, p_client_id, p_vehicle_id, p_work_order_id, p_items, p_payments
  );
  -- Chèques centraux : toute erreur annule aussi la vente ci-dessus.
  v_nb := public._cheques_pos_inserer(v_sale, v_est, p_client_id, p_payments);
  if v_nb < 1 then
    raise exception 'Aucun chèque à enregistrer pour cette vente.';
  end if;
  return v_sale;
end;
$$;

revoke all on function public.create_pos_sale_v2_avec_cheques(text, uuid, uuid, uuid, jsonb, jsonb) from public;
revoke execute on function public.create_pos_sale_v2_avec_cheques(text, uuid, uuid, uuid, jsonb, jsonb) from anon;
grant execute on function public.create_pos_sale_v2_avec_cheques(text, uuid, uuid, uuid, jsonb, jsonb) to authenticated;

create or replace function public.pos_checkout_intervention_avec_cheques(
  p_intervention_id uuid,
  p_reference text,
  p_payments jsonb
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_res jsonb;
  v_sale uuid;
  v_sale_row record;
  v_nb integer;
begin
  v_res := public.pos_checkout_intervention(p_intervention_id, p_reference, p_payments);
  if v_res is null or coalesce((v_res->>'ok')::boolean, false) is not true then
    raise exception 'Encaissement intervention non confirmé.';
  end if;
  -- Rejeu idempotent : la vente existe déjà, ne jamais ajouter de doublon.
  if coalesce((v_res->>'idempotent')::boolean, false) is true then
    return v_res;
  end if;
  v_sale := nullif(v_res->>'sale_id', '')::uuid;
  if v_sale is null then
    raise exception 'Vente intervention introuvable après encaissement.';
  end if;
  select s.id, s.establishment_id, s.client_id into v_sale_row
    from public.sales s where s.id = v_sale;
  if not found then
    raise exception 'Vente intervention introuvable après encaissement.';
  end if;
  v_nb := public._cheques_pos_inserer(v_sale, v_sale_row.establishment_id, v_sale_row.client_id, p_payments);
  if v_nb < 1 then
    raise exception 'Aucun chèque à enregistrer pour cet encaissement.';
  end if;
  return v_res;
end;
$$;

revoke all on function public.pos_checkout_intervention_avec_cheques(uuid, text, jsonb) from public;
revoke execute on function public.pos_checkout_intervention_avec_cheques(uuid, text, jsonb) from anon;
grant execute on function public.pos_checkout_intervention_avec_cheques(uuid, text, jsonb) to authenticated;

commit;

-- Rollback (préparé, non exécuté) :
-- begin;
-- drop function if exists public.pos_checkout_intervention_avec_cheques(uuid, text, jsonb);
-- drop function if exists public.create_pos_sale_v2_avec_cheques(text, uuid, uuid, uuid, jsonb, jsonb);
-- drop function if exists public._cheques_pos_inserer(uuid, uuid, uuid, jsonb);
-- drop function if exists public.registrer_paiement_facture_avec_cheque(uuid, numeric, date, text, text, text, text, text, text, date, date, text, text, text, timestamptz, date, date, text);
-- commit;
