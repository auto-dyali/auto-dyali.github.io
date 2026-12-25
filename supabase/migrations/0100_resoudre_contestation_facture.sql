-- 0100 — Résolution explicite de contestation facture fournisseur (RPC Manager-only).
--
-- P0 (revue finale PR #18) : aucune résolution serveur explicite/contrôlée.
-- La sortie de `contestee` se faisait par UPDATE direct (UI) => contournable par
-- employé (ACL authenticated + RLS tenant) et sans motif/audit/lock/recalcul.
--
-- Apporte :
--   1. Table d'audit atomique supplier_invoice_status_audit (append-only).
--   2. RPC public.resoudre_contestation_facture(invoice_id, motif) :
--      - auth obligatoire ; rôle serveur manager/saas_admin uniquement ;
--      - établissement vérifié (profil) + facture verrouillée FOR UPDATE ;
--      - facture DOIT être contestee (sinon refus) ; annulée => refus ;
--      - motif obligatoire ;
--      - recalcul solde réel = greatest(paid_amount, Σ paiements) + Σ usages avoirs ;
--      - statut final calculé serveur : payee / partiellement_payee / a_payer
--        (jamais fourni par le client) ;
--      - journalisation atomique dans la même transaction.
--   3. Garde trigger : sortie de `contestee` interdite hors RPC (GUC transactionnel
--      posé par la RPC). Empêche le contournement par UPDATE direct (employé ou
--      manager), sans casser les RPC definer existantes (paiement/contre-écriture
--      qui conservent contestee via 0099 et ne quittent jamais contestee).
--   4. Garde rôle sur changements de statut sensibles (defense-in-depth) : un
--      employé ne peut pas changer le statut d'une facture via UPDATE direct.
--
-- Additif. Ne modifie pas 0097/0098/0099. STAGING d'abord. Prod = GO distinct.

begin;

-- ---------------------------------------------------------------------------
-- 1) Table d'audit (append-only)
-- ---------------------------------------------------------------------------
create table if not exists public.supplier_invoice_status_audit (
  id uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id) on delete cascade,
  invoice_id uuid not null references public.supplier_invoices(id) on delete cascade,
  old_status text not null,
  new_status text not null,
  motif text not null,
  changed_by uuid references auth.users(id) on delete set null,
  changed_at timestamptz not null default now()
);

create index if not exists supplier_invoice_status_audit_invoice_idx
  on public.supplier_invoice_status_audit(invoice_id);
create index if not exists supplier_invoice_status_audit_estab_idx
  on public.supplier_invoice_status_audit(establishment_id);

alter table public.supplier_invoice_status_audit enable row level security;

drop policy if exists supplier_invoice_status_audit_tenant on public.supplier_invoice_status_audit;
create policy supplier_invoice_status_audit_tenant on public.supplier_invoice_status_audit
  for select to authenticated
  using (establishment_id = public.current_establishment_id());

-- pas d'insert/update/delete direct client : insertion uniquement via RPC definer
revoke all on public.supplier_invoice_status_audit from anon, authenticated;
grant select on public.supplier_invoice_status_audit to authenticated;

-- ---------------------------------------------------------------------------
-- 2) Garde : sortie de contestee uniquement via RPC + rôle manager sur changement statut
-- ---------------------------------------------------------------------------
create or replace function public._supplier_invoices_guard_contestation()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_role text;
  v_uid uuid;
  v_allow text;
begin
  if TG_OP <> 'UPDATE' then
    return NEW;
  end if;

  -- changement de statut : réservé manager/saas_admin (defense-in-depth contre
  -- contournement direct par employé). auth.uid() = JWT caller (même en definer).
  if NEW.status is distinct from OLD.status then
    v_uid := auth.uid();
    select p.role into v_role
      from public.profiles p
     where p.id = v_uid and p.is_active is true
     limit 1;
    if v_role not in ('manager','saas_admin') then
      raise exception 'Changement de statut facture réservé au Manager.';
    end if;
  end if;

  -- Sortie de contestee : uniquement via la RPC dédiée (GUC transactionnel posé
  -- par resoudre_contestation_facture) ET contexte SECURITY DEFINER (pas un
  -- UPDATE direct PostgREST). Empêche contournement (employé, manager direct,
  -- ou GUC posé manuellement).
  if OLD.status = 'contestee' and NEW.status is distinct from 'contestee' then
    v_allow := current_setting('app.resolve_contestation_invoice', true);
    if v_allow is distinct from OLD.id::text or current_user in ('authenticated', 'anon') then
      raise exception 'Résolution de contestation interdite hors RPC dédiée (utiliser resoudre_contestation_facture).';
    end if;
  end if;

  return NEW;
end;
$$;

comment on function public._supplier_invoices_guard_contestation() is
  'Garde 0100 : changement de statut facture réservé manager/saas_admin ; sortie de contestee uniquement via RPC resoudre_contestation_facture (GUC transactionnel). SECURITY INVOKER, RLS préservée.';

drop trigger if exists trg_supplier_invoices_guard_contestation on public.supplier_invoices;
create trigger trg_supplier_invoices_guard_contestation
  before update on public.supplier_invoices
  for each row execute function public._supplier_invoices_guard_contestation();

-- ---------------------------------------------------------------------------
-- 3) RPC dédiée
-- ---------------------------------------------------------------------------
create or replace function public.resoudre_contestation_facture(
  p_invoice_id uuid,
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
  v_inv record;
  v_paiements numeric;
  v_avoirs numeric;
  v_solde numeric;
  v_new_status text;
begin
  if v_uid is null then raise exception 'Authentification requise.'; end if;
  if p_invoice_id is null then raise exception 'Facture requise.'; end if;
  if btrim(coalesce(p_motif,'')) = '' then raise exception 'Motif de résolution obligatoire.'; end if;

  select p.establishment_id, p.role, p.is_active into v_profile
    from public.profiles p where p.id = v_uid limit 1;
  if v_profile is null or v_profile.is_active is not true then
    raise exception 'Profil inactif ou introuvable.';
  end if;
  if v_profile.role not in ('manager','saas_admin') then
    raise exception 'Rôle non autorisé : résolution de contestation réservée au Manager.';
  end if;

  select * into v_inv
    from public.supplier_invoices
   where id = p_invoice_id and establishment_id = v_profile.establishment_id
   for update;
  if v_inv is null then raise exception 'Facture introuvable.'; end if;
  if v_inv.status = 'annulee' then raise exception 'Facture annulée : résolution impossible.'; end if;
  if v_inv.status <> 'contestee' then
    raise exception 'La facture n''est pas contestée (statut actuel: %).', v_inv.status;
  end if;

  select coalesce(sum(amount), 0) into v_paiements
    from public.supplier_payments
   where invoice_id = v_inv.id;

  select coalesce(sum(amount), 0) into v_avoirs
    from public.supplier_credit_note_usages
   where supplier_invoice_id = v_inv.id;

  v_solde := greatest(coalesce(v_inv.total,0) - greatest(coalesce(v_inv.paid_amount,0), v_paiements) - v_avoirs, 0);

  if v_solde <= 0 then
    v_new_status := 'payee';
  elsif greatest(coalesce(v_inv.paid_amount,0), v_paiements) + v_avoirs > 0 then
    v_new_status := 'partiellement_payee';
  else
    v_new_status := 'a_payer';
  end if;

  -- Autoriser la sortie de contestee pour CETTE facture uniquement (transaction locale).
  perform set_config('app.resolve_contestation_invoice', v_inv.id::text, true);

  update public.supplier_invoices
     set status = v_new_status,
         updated_at = now()
   where id = v_inv.id;

  insert into public.supplier_invoice_status_audit
    (establishment_id, invoice_id, old_status, new_status, motif, changed_by, changed_at)
  values
    (v_inv.establishment_id, v_inv.id, 'contestee', v_new_status, btrim(p_motif), v_uid, now());

  return jsonb_build_object(
    'ok', true,
    'invoice_id', v_inv.id,
    'old_status', 'contestee',
    'new_status', v_new_status,
    'solde', v_solde
  );
end;
$$;

revoke all on function public.resoudre_contestation_facture(uuid, text) from public;
revoke execute on function public.resoudre_contestation_facture(uuid, text) from anon;
grant execute on function public.resoudre_contestation_facture(uuid, text) to authenticated;

commit;
