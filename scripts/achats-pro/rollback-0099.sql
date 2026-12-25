-- Rollback 0099 : restaure enregistrer_paiement_facture (0076) + contre_ecrir_paiement (0098).
-- ATTENTION : ré-ouvre l'écrasement du statut contestee par paiement/contre-écriture.
-- Préférer corriger en avant. Exécuter seulement sur décision explicite.
begin;

-- enregistrer_paiement_facture : version 0076 (écrase contestee) avec search_path public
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
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_profile record;
  v_inv record;
  v_deja_paye numeric;
  v_soldu numeric;
  v_payment_id uuid;
begin
  if v_uid is null then raise exception 'Authentification requise.'; end if;
  if p_invoice_id is null then raise exception 'Facture requise.'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Montant de paiement invalide.'; end if;
  if p_mode not in ('espece','cheque','virement','carte','traites','autre') then
    raise exception 'Mode de paiement invalide.';
  end if;
  select p.establishment_id, p.role, p.is_active into v_profile
    from public.profiles p where p.id = v_uid limit 1;
  if v_profile is null or v_profile.is_active is not true then raise exception 'Profil inactif ou introuvable.'; end if;
  if v_profile.role not in ('manager','saas_admin') then raise exception 'Rôle non autorisé : paiement réservé au Manager.'; end if;
  select * into v_inv from public.supplier_invoices where id = p_invoice_id and establishment_id = v_profile.establishment_id for update;
  if v_inv is null then raise exception 'Facture introuvable.'; end if;
  if v_inv.status = 'annulee' then raise exception 'Facture annulée : paiement refusé.'; end if;
  select coalesce(sum(amount),0) into v_deja_paye from public.supplier_payments where invoice_id = p_invoice_id;
  v_soldu := greatest(0, v_inv.total - greatest(v_deja_paye, coalesce(v_inv.paid_amount,0)));
  if p_amount > v_soldu then raise exception 'Paiement supérieur au solde dû (solde: %, demandé: %). Doublon ou erreur de saisie.', v_soldu, p_amount; end if;
  insert into public.supplier_payments (establishment_id, supplier_id, invoice_id, payment_date, amount, mode, reference, notes, created_by)
  values (v_inv.establishment_id, v_inv.supplier_id, v_inv.id, p_payment_date, p_amount, p_mode, p_reference, p_notes, v_uid)
  returning id into v_payment_id;
  update public.supplier_invoices
     set paid_amount = greatest(v_deja_paye, coalesce(v_inv.paid_amount,0)) + p_amount,
         status = case when greatest(v_deja_paye, coalesce(v_inv.paid_amount,0)) + p_amount >= v_inv.total then 'payee' else 'partiellement_payee' end,
         updated_at = now()
   where id = v_inv.id;
  return jsonb_build_object('ok', true, 'payment_id', v_payment_id,
    'deja_paye', greatest(v_deja_paye, coalesce(v_inv.paid_amount,0)) + p_amount,
    'solde_restant', greatest(0, v_inv.total - (greatest(v_deja_paye, coalesce(v_inv.paid_amount,0)) + p_amount)));
end;
$$;
revoke all on function public.enregistrer_paiement_facture(uuid, numeric, text, date, text, text) from public;
revoke execute on function public.enregistrer_paiement_facture(uuid, numeric, text, date, text, text) from anon;
grant execute on function public.enregistrer_paiement_facture(uuid, numeric, text, date, text, text) to authenticated;

-- contre_ecrir_paiement : version 0098 (garde annulee mais écrase contestee)
-- (reprendre le corps de 0098_contre_ecriture_refuse_facture_annulee.sql si besoin)
commit;
