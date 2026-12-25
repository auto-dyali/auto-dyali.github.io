-- 0098 — contre_ecrir_paiement : refuser sur facture fournisseur ANNULEE.
--
-- DÉFAUT (revue finale PR #18, prouvé STAGING) :
--   contre_ecrir_paiement (0076, SECURITY DEFINER) ne vérifiait pas le statut
--   de la facture. Sur une facture annulée portant un paiement historique
--   (état legacy pré-0097, ou insertion directe), la contre-écriture remettait
--   paid_amount et RÉACTIVAIT le statut vers a_payer/partiellement_payee/payee,
--   écrasant l'annulation — incohérence financière/traçabilité. Asymétrie avec
--   enregistrer_paiement_facture qui refuse déjà « Facture annulée : paiement refusé ».
--
-- CORRECTION : garde explicite — facture annulée => refus (comme enregistrement).
-- Le reste de la logique 0076 est conservé à l'identique.
-- Additif/révocable (CREATE OR REPLACE). Aucun changement de schéma/donnée/ACL/RLS.
-- STAGING d'abord. PRODUCTION : GO distinct requis.

begin;

create or replace function public.contre_ecrir_paiement(
  p_payment_id uuid,
  p_motif text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_profile record;
  v_orig record;
  v_inv_status text;
  v_deja_contre_ecrit boolean;
  v_nouveau_id uuid;
  v_total_paye numeric;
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
  if v_orig.invoice_id is not null then
    select status::text into v_inv_status
      from public.supplier_invoices
     where id = v_orig.invoice_id and establishment_id = v_profile.establishment_id;
    if v_inv_status = 'annulee' then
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
    update public.supplier_invoices
       set paid_amount = greatest(0, coalesce(paid_amount,0) - v_orig.amount),
           status = case
             when greatest(0, coalesce(paid_amount,0) - v_orig.amount) <= 0 then 'a_payer'
             when greatest(0, coalesce(paid_amount,0) - v_orig.amount) >= total then 'payee'
             else 'partiellement_payee'
           end,
           updated_at = now()
     where id = v_orig.invoice_id;
  end if;

  select coalesce(sum(amount),0) into v_total_paye
    from public.supplier_payments where invoice_id = v_orig.invoice_id;

  return jsonb_build_object('ok', true, 'contre_ecriture_id', v_nouveau_id,
    'total_paye_facture', v_total_paye, 'motif', btrim(p_motif));
end;
$$;

revoke all on function public.contre_ecrir_paiement(uuid, text) from public;
revoke execute on function public.contre_ecrir_paiement(uuid, text) from anon;
grant execute on function public.contre_ecrir_paiement(uuid, text) to authenticated;

commit;
