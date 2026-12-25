-- 0099 — Paiements/contre-écritures : préserver `contestee` + durcir contre_ecrir_paiement.
--
-- DÉFAUTS (revue finale PR #18, prouvés STAGING) :
--   1. enregistrer_paiement_facture (0076) et contre_ecrir_paiement (0076/0098)
--      recalculent le statut en a_payer/partiellement_payee/payee et ÉCRASENT
--      `contestee`. Une contre-écriture (ou un paiement) résout donc implicitement
--      le litige — interdit métier : une contestation ne se résout que par action
--      explicite Manager.
--   2. contre_ecrir_paiement ne verrouillait pas la facture (FOR UPDATE) alors que
--      enregistrer_paiement_facture le fait : deux contre-écritures concurrentes sur
--      des paiements différents de la même facture pouvaient produire un lost-update
--      sur paid_amount/statut. (enregistrer_paiement_facture verrouillait déjà.)
--   3. contre_ecrir_paiement (0098) gardait search_path=public ; on aligne sur
--      pg_catalog,public (cohérent 0097) sans changer la sémantique.
--
-- RÈGLE :
--   - recalculer paid_amount (fait financier) TOUJOURS ;
--   - si la facture est `contestee` : CONSERVER `contestee` (litige non résolu) ;
--   - si la facture est `annulee` : REFUS (0098/0076) ;
--   - résolution de contestation = action explicite Manager (update statut direct,
--     déjà protégé par RLS tenant ; 0097 bloque seulement la transition vers annulee
--     quand solde > 0).
--
-- Additif/révocable (CREATE OR REPLACE). Ne modifie pas 0076/0098 historiques.
-- STAGING d'abord. PRODUCTION : GO distinct requis.

begin;

-- ---------------------------------------------------------------------------
-- A) enregistrer_paiement_facture : préserver contestee
-- ---------------------------------------------------------------------------
create or replace function public.enregistrer_paiement_facture(
  p_invoice_id uuid,
  p_amount numeric,
  p_mode text default 'virement',
  p_payment_date date default current_date,
  p_reference text default null,
  p_notes text default null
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
  v_deja_paye numeric;
  v_soldu numeric;
  v_payment_id uuid;
  v_new_paid numeric;
  v_new_status text;
begin
  if v_uid is null then raise exception 'Authentification requise.'; end if;
  if p_invoice_id is null then raise exception 'Facture requise.'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Montant de paiement invalide.'; end if;
  if p_mode not in ('espece','cheque','virement','carte','traites','autre') then
    raise exception 'Mode de paiement invalide.';
  end if;

  select p.establishment_id, p.role, p.is_active into v_profile
    from public.profiles p where p.id = v_uid limit 1;
  if v_profile is null or v_profile.is_active is not true then
    raise exception 'Profil inactif ou introuvable.';
  end if;
  if v_profile.role not in ('manager','saas_admin') then
    raise exception 'Rôle non autorisé : paiement réservé au Manager.';
  end if;

  select * into v_inv from public.supplier_invoices
   where id = p_invoice_id and establishment_id = v_profile.establishment_id
   for update;
  if v_inv is null then raise exception 'Facture introuvable.'; end if;
  if v_inv.status = 'annulee' then raise exception 'Facture annulée : paiement refusé.'; end if;

  select coalesce(sum(amount),0) into v_deja_paye
    from public.supplier_payments where invoice_id = p_invoice_id;

  v_soldu := greatest(0, v_inv.total - greatest(v_deja_paye, coalesce(v_inv.paid_amount,0)));
  if p_amount > v_soldu then
    raise exception 'Paiement supérieur au solde dû (solde: %, demandé: %). Doublon ou erreur de saisie.', v_soldu, p_amount;
  end if;

  insert into public.supplier_payments
    (establishment_id, supplier_id, invoice_id, payment_date, amount, mode, reference, notes, created_by)
  values
    (v_inv.establishment_id, v_inv.supplier_id, v_inv.id, p_payment_date, p_amount, p_mode, p_reference, p_notes, v_uid)
  returning id into v_payment_id;

  v_new_paid := greatest(v_deja_paye, coalesce(v_inv.paid_amount,0)) + p_amount;
  -- Règle contestation : le paiement enregistre le fait financier mais NE résout
  -- PAS un litige. Une facture contestée reste contestée jusqu'à résolution
  -- explicite par un Manager.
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

  return jsonb_build_object('ok', true, 'payment_id', v_payment_id,
    'deja_paye', v_new_paid,
    'solde_restant', greatest(0, v_inv.total - v_new_paid),
    'status', v_new_status);
end;
$$;

revoke all on function public.enregistrer_paiement_facture(uuid, numeric, text, date, text, text) from public;
revoke execute on function public.enregistrer_paiement_facture(uuid, numeric, text, date, text, text) from anon;
grant execute on function public.enregistrer_paiement_facture(uuid, numeric, text, date, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- B) contre_ecrir_paiement : préserver contestee + verrou facture + search_path
-- ---------------------------------------------------------------------------
create or replace function public.contre_ecrir_paiement(
  p_payment_id uuid,
  p_motif text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_profile record;
  v_orig record;
  v_inv record;
  v_deja_contre_ecrit boolean;
  v_nouveau_id uuid;
  v_total_paye numeric;
  v_new_paid numeric;
  v_new_status text;
begin
  if v_uid is null then raise exception 'Authentification requise.'; end if;
  if p_payment_id is null then raise exception 'Paiement requis.'; end if;
  if btrim(coalesce(p_motif,'')) = '' then raise exception 'Motif de contre-écriture obligatoire.'; end if;

  select p.establishment_id, p.role, p.is_active into v_profile
    from public.profiles p where p.id = v_uid limit 1;
  if v_profile is null or v_profile.is_active is not true then
    raise exception 'Profil inactif ou introuvable.';
  end if;
  if v_profile.role not in ('manager','saas_admin') then
    raise exception 'Rôle non autorisé : correction de paiement réservée au Manager.';
  end if;

  select * into v_orig from public.supplier_payments
   where id = p_payment_id and establishment_id = v_profile.establishment_id
   for update;
  if v_orig is null then raise exception 'Paiement introuvable.'; end if;
  if v_orig.amount <= 0 then raise exception 'Seul un paiement positif se contre-écrit.'; end if;

  -- Garde 0098 : ne jamais réactiver une facture annulée par contre-écriture.
  -- Garde 0099 : verrouiller la facture AVANT tout calcul/mise à jour pour éviter
  -- les lost-updates concurrents sur paid_amount/statut (deux contre-écritures de
  -- paiements différents sur la même facture).
  if v_orig.invoice_id is not null then
    select * into v_inv
      from public.supplier_invoices
     where id = v_orig.invoice_id and establishment_id = v_profile.establishment_id
     for update;
    if v_inv is null then raise exception 'Facture introuvable.'; end if;
    if v_inv.status = 'annulee' then
      raise exception 'Facture annulée : contre-écriture refusée (la facture reste annulée, traçabilité préservée).';
    end if;
  end if;

  select exists(
    select 1 from public.supplier_payments p2 where p2.contre_ecrit_de = p_payment_id
  ) into v_deja_contre_ecrit;
  if v_deja_contre_ecrit then
    raise exception 'Ce paiement a déjà fait l''objet d''une contre-écriture (double correction interdite).';
  end if;

  insert into public.supplier_payments
    (establishment_id, supplier_id, invoice_id, payment_date, amount, mode, reference, notes,
     contre_ecrit_de, motif, created_by)
  values (
    v_orig.establishment_id, v_orig.supplier_id, v_orig.invoice_id, current_date,
    -v_orig.amount, v_orig.mode,
    'CONTRE-' || coalesce(v_orig.reference, ''),
    'Contre-écriture du paiement ' || p_payment_id::text,
    p_payment_id, btrim(p_motif), v_uid
  ) returning id into v_nouveau_id;

  -- Mise à jour atomique de la facture (jamais de suppression du paiement).
  if v_orig.invoice_id is not null then
    v_new_paid := greatest(0, coalesce(v_inv.paid_amount,0) - v_orig.amount);
    -- Règle contestation : la contre-écriture corrige le fait financier mais NE
    -- résout PAS un litige. Une facture contestée reste contestée.
    if v_inv.status = 'contestee' then
      v_new_status := 'contestee';
    elsif v_new_paid <= 0 then
      v_new_status := 'a_payer';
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
  end if;

  select coalesce(sum(amount),0) into v_total_paye
    from public.supplier_payments where invoice_id = v_orig.invoice_id;

  return jsonb_build_object('ok', true, 'contre_ecriture_id', v_nouveau_id,
    'total_paye_facture', v_total_paye, 'motif', btrim(p_motif),
    'status', coalesce(v_new_status, null));
end;
$$;

revoke all on function public.contre_ecrir_paiement(uuid, text) from public;
revoke execute on function public.contre_ecrir_paiement(uuid, text) from anon;
grant execute on function public.contre_ecrir_paiement(uuid, text) to authenticated;

commit;
