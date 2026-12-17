-- 0076_supplier_payments_balance_PREPARED_NOT_APPLIED.sql
-- ACHATS PRO: suivi des paiements fournisseurs + solde fournisseur.
-- PREPARED ONLY. Ne pas appliquer sans GO explicite (STAGING d'abord).
-- Dépend de : 0020 (supplier_invoices), 0059 (supplier_credit_notes).
--
-- Objet (décision métier 1.3) :
--   - Paiement partiel ou total d'une facture (date, montant, mode, référence) ;
--   - Plusieurs paiements pour une même facture ;
--   - Historique des règlements ;
--   - Solde restant dû ;
--   - Total facturé / total payé / avoirs utilisés / solde fournisseur ;
--   - Prévention des doubles paiements et des montants > solde dû (RPC + verrou).
-- Additif : aucune table existante n'est modifiée de façon destructive.

begin;

-- ---------------------------------------------------------------------------
-- 1) Table des paiements fournisseurs
-- ---------------------------------------------------------------------------
create table if not exists public.supplier_payments (
  id uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id) on delete cascade,
  supplier_id uuid not null references public.suppliers(id) on delete restrict,
  invoice_id uuid references public.supplier_invoices(id) on delete restrict,
  payment_date date not null default current_date,
  -- Montant > 0 = paiement ; montant < 0 = contre-écriture (correction tracée,
  -- jamais de suppression d'un paiement existant — décision 1.C).
  amount numeric(12,2) not null check (amount <> 0),
  mode text not null default 'virement'
    check (mode in ('espece','cheque','virement','carte','traites','autre')),
  reference text,
  notes text,
  contre_ecrit_de uuid references public.supplier_payments(id) on delete set null,
  motif text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists supplier_payments_contre_ecrit_idx
  on public.supplier_payments(contre_ecrit_de)
  where contre_ecrit_de is not null;

create index if not exists supplier_payments_establishment_idx
  on public.supplier_payments(establishment_id);
create index if not exists supplier_payments_supplier_idx
  on public.supplier_payments(supplier_id);
create index if not exists supplier_payments_invoice_idx
  on public.supplier_payments(invoice_id);

alter table public.supplier_payments enable row level security;

drop policy if exists supplier_payments_tenant on public.supplier_payments;
create policy supplier_payments_tenant on public.supplier_payments
  for all to authenticated
  using (establishment_id = public.current_establishment_id())
  with check (establishment_id = public.current_establishment_id());

revoke all on public.supplier_payments from anon;
grant select, insert on public.supplier_payments to authenticated;
-- update/delete volontairement non accordés : un paiement saisi par erreur se
-- corrige par une CONTRE-ÉCRITURE tracée (RPC contre_ecrir_paiement : montant
-- inverse lié par contre_ecrit_de + motif + auteur), jamais par suppression.

-- ---------------------------------------------------------------------------
-- 2) RPC : enregistrer un paiement (transactionnelle, gardes serveur)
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
  if v_profile is null or v_profile.is_active is not true then
    raise exception 'Profil inactif ou introuvable.';
  end if;
  -- Décision 1.2 (principe) : les opérations financières/stock sont Manager+.
  if v_profile.role not in ('manager','saas_admin') then
    raise exception 'Rôle non autorisé : paiement réservé au Manager.';
  end if;

  select * into v_inv from public.supplier_invoices
   where id = p_invoice_id and establishment_id = v_profile.establishment_id
   for update;
  if v_inv is null then raise exception 'Facture introuvable.'; end if;
  if v_inv.status = 'annulee' then raise exception 'Facture annulée : paiement refusé.'; end if;

  -- Somme des paiements déjà enregistrés (source de vérité : table paiements).
  select coalesce(sum(amount),0) into v_deja_paye
    from public.supplier_payments where invoice_id = p_invoice_id;

  -- Le solde dû = total facture - paiements enregistrés.
  -- paid_amount (saisie historique) est traité comme un paiement initial si
  -- supérieur à la somme des paiements enregistrés (compatibilité ascendante).
  v_soldu := greatest(0, v_inv.total - greatest(v_deja_paye, coalesce(v_inv.paid_amount,0)));
  if p_amount > v_soldu then
    raise exception 'Paiement supérieur au solde dû (solde: %, demandé: %). Doublon ou erreur de saisie.', v_soldu, p_amount;
  end if;

  insert into public.supplier_payments
    (establishment_id, supplier_id, invoice_id, payment_date, amount, mode, reference, notes, created_by)
  values
    (v_inv.establishment_id, v_inv.supplier_id, v_inv.id, p_payment_date, p_amount, p_mode, p_reference, p_notes, v_uid)
  returning id into v_payment_id;

  -- Mise à jour atomique du compteur factures (affichage rapide) + statut.
  update public.supplier_invoices
     set paid_amount = greatest(v_deja_paye, coalesce(paid_amount,0)) + p_amount,
         status = case
           when greatest(v_deja_paye, coalesce(paid_amount,0)) + p_amount >= v_inv.total then 'payee'
           else 'partiellement_payee'
         end,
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

-- ---------------------------------------------------------------------------
-- 2b) RPC : contre-écriture tracée d'un paiement (correction sans suppression)
-- ---------------------------------------------------------------------------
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

-- ---------------------------------------------------------------------------
-- 3) RPC : solde fournisseur (total facturé / payé / avoirs / solde)
-- ---------------------------------------------------------------------------
create or replace function public.get_supplier_balance(p_supplier_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_estab uuid;
  v_facture numeric;
  v_paye numeric;
  v_avoirs numeric;
  v_avoirs_utilises numeric;
begin
  if v_uid is null then raise exception 'Authentification requise.'; end if;
  select establishment_id into v_estab from public.profiles where id = v_uid limit 1;
  if v_estab is null then raise exception 'Établissement introuvable.'; end if;

  select coalesce(sum(total),0) into v_facture
    from public.supplier_invoices
   where supplier_id = p_supplier_id and establishment_id = v_estab
     and status <> 'annulee';

  select coalesce(sum(amount),0) into v_paye
    from public.supplier_payments
   where supplier_id = p_supplier_id and establishment_id = v_estab;

  select coalesce(sum(amount_ttc),0) into v_avoirs
    from public.supplier_credit_notes
   where supplier_id = p_supplier_id and establishment_id = v_estab
     and status in ('valide','utilise_partiellement','utilise_totalement','rembourse');

  select coalesce(sum(amount),0) into v_avoirs_utilises
    from public.supplier_credit_note_usages u
    join public.supplier_credit_notes cn on cn.id = u.credit_note_id
   where cn.supplier_id = p_supplier_id and cn.establishment_id = v_estab
     and u.usage_type = 'utilisation';

  return jsonb_build_object(
    'ok', true,
    'total_facture', v_facture,
    'total_paye', v_paye,
    'avoirs_valides', v_avoirs,
    'avoirs_utilises', v_avoirs_utilises,
    'solde_du', greatest(0, v_facture - v_paye),
    'solde_fournisseur', greatest(0, v_facture - v_paye) - v_avoirs_utilises
  );
end;
$$;

revoke all on function public.get_supplier_balance(uuid) from public;
revoke execute on function public.get_supplier_balance(uuid) from anon;
grant execute on function public.get_supplier_balance(uuid) to authenticated;

commit;

-- Rollback manuel (si besoin) :
-- begin;
-- drop function if exists public.get_supplier_balance(uuid);
-- drop function if exists public.enregistrer_paiement_facture(uuid, numeric, text, date, text, text);
-- drop table if exists public.supplier_payments;
-- commit;
