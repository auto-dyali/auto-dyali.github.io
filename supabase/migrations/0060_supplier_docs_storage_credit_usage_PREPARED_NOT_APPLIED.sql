-- 0060_supplier_docs_storage_credit_usage_PREPARED_NOT_APPLIED.sql
-- Documents fournisseurs (Storage) + usage/remboursement avoirs (transactionnel)
-- PREPARED ONLY. Ne pas appliquer sans GO explicite.
-- Correctif: séparation utilisé/remboursé, contrôle facture même fournisseur/établissement, grants docs.
begin;

-- ---------------------------------------------------------------------------
-- 1) Métadonnées documents fournisseurs (BL / retours / avoirs)
-- ---------------------------------------------------------------------------
create table if not exists public.supplier_documents (
  id uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id) on delete cascade,
  supplier_id uuid not null references public.suppliers(id) on delete cascade,
  document_type text not null check (document_type in ('bon_livraison','retour','avoir','facture','autre')),
  related_id uuid,
  file_name text not null,
  storage_bucket text not null default 'supplier-docs',
  storage_path text not null,
  mime_type text,
  size_bytes bigint,
  uploaded_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (storage_bucket, storage_path)
);
create index if not exists supplier_documents_establishment_id_idx on public.supplier_documents(establishment_id);
create index if not exists supplier_documents_supplier_id_idx on public.supplier_documents(supplier_id);
create index if not exists supplier_documents_related_id_idx on public.supplier_documents(related_id);

alter table public.supplier_documents enable row level security;
drop policy if exists supplier_documents_tenant on public.supplier_documents;
create policy supplier_documents_tenant on public.supplier_documents
  for all to authenticated
  using (establishment_id = public.current_establishment_id())
  with check (establishment_id = public.current_establishment_id());

revoke all on public.supplier_documents from anon;
grant select, insert, update, delete on public.supplier_documents to authenticated;

-- ---------------------------------------------------------------------------
-- 2) Bucket Storage privé (préparé)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('supplier-docs', 'supplier-docs', false)
on conflict (id) do nothing;

-- Politiques Storage (chemin: {establishment_id}/...)
drop policy if exists supplier_docs_select on storage.objects;
create policy supplier_docs_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'supplier-docs'
    and (storage.foldername(name))[1] = public.current_establishment_id()::text
  );

drop policy if exists supplier_docs_insert on storage.objects;
create policy supplier_docs_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'supplier-docs'
    and (storage.foldername(name))[1] = public.current_establishment_id()::text
  );

drop policy if exists supplier_docs_delete on storage.objects;
create policy supplier_docs_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'supplier-docs'
    and (storage.foldername(name))[1] = public.current_establishment_id()::text
  );

-- ---------------------------------------------------------------------------
-- 3) Colonnes montants avoir (séparation utilisé / remboursé) - non destructif
-- ---------------------------------------------------------------------------
alter table public.supplier_credit_notes
  add column if not exists amount_refunded numeric not null default 0 check (amount_refunded >= 0);

do $$ begin
  if not exists (
    select 1 from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname='public' and t.relname='supplier_credit_notes' and c.conname='supplier_credit_notes_consumed_le_ttc'
  ) then
    alter table public.supplier_credit_notes
      add constraint supplier_credit_notes_consumed_le_ttc check ((coalesce(amount_used,0) + coalesce(amount_refunded,0)) <= amount_ttc);
  end if;
end $$;

-- Étendre le statut pour le cas mixte soldé (utilisation + remboursement) sans mentir.
do $$ begin
  if exists (
    select 1 from pg_constraint c join pg_class t on t.oid=c.conrelid join pg_namespace n on n.oid=t.relnamespace
    where n.nspname='public' and t.relname='supplier_credit_notes' and c.conname='supplier_credit_notes_status_check'
  ) then
    alter table public.supplier_credit_notes drop constraint supplier_credit_notes_status_check;
  end if;
  alter table public.supplier_credit_notes add constraint supplier_credit_notes_status_check
    check (status in ('en_attente','recu','valide','utilise_partiellement','utilise_totalement','rembourse','solde','conteste','annule'));
end $$;

-- ---------------------------------------------------------------------------
-- 4) RPC utilisation/remboursement d'avoir (transactionnel, anti-dépassement)
-- ---------------------------------------------------------------------------
create or replace function public.apply_supplier_credit_note_usage(
  p_credit_note_id uuid,
  p_amount numeric,
  p_usage_type text default 'utilisation',
  p_supplier_invoice_id uuid default null,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_profile record;
  v_cn record;
  v_inv record;
  v_used numeric := 0;
  v_refunded numeric := 0;
  v_remaining numeric := 0;
begin
  if v_uid is null then raise exception 'Authentification requise.'; end if;
  if p_credit_note_id is null then raise exception 'Avoir requis.'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Montant invalide.'; end if;
  if p_usage_type not in ('utilisation','remboursement') then raise exception 'Type invalide.'; end if;

  select p.establishment_id, p.role, p.is_active into v_profile
    from public.profiles p where p.id = v_uid limit 1;
  if v_profile is null or v_profile.is_active is not true then raise exception 'Profil inactif ou introuvable.'; end if;
  if v_profile.role not in ('manager','saas_admin') then raise exception 'Rôle non autorisé.'; end if;

  select * into v_cn from public.supplier_credit_notes
   where id = p_credit_note_id and establishment_id = v_profile.establishment_id
   for update;
  if v_cn is null then raise exception 'Avoir introuvable.'; end if;
  if v_cn.status in ('conteste','annule','en_attente','recu') then
    raise exception 'Avoir non utilisable dans son statut actuel (validation requise).';
  end if;

  if p_supplier_invoice_id is not null then
    select * into v_inv
      from public.supplier_invoices si
     where si.id = p_supplier_invoice_id
       and si.establishment_id = v_profile.establishment_id
     for share;
    if v_inv is null then
      raise exception 'Facture fournisseur introuvable pour cet établissement.';
    end if;
    if v_inv.supplier_id is distinct from v_cn.supplier_id then
      raise exception 'Facture d''un autre fournisseur refusée pour cet avoir.';
    end if;
  end if;

  -- solde restant calculé depuis l'historique (source de vérité)
  select
    coalesce(sum(case when u.usage_type='utilisation' then u.amount else 0 end),0),
    coalesce(sum(case when u.usage_type='remboursement' then u.amount else 0 end),0)
    into v_used, v_refunded
    from public.supplier_credit_note_usages u
   where u.credit_note_id = v_cn.id and u.establishment_id = v_cn.establishment_id;

  v_remaining := greatest(0, coalesce(v_cn.amount_ttc,0) - (v_used + v_refunded));
  if p_amount > v_remaining then
    raise exception 'Dépassement du solde d''avoir (solde restant: %).', v_remaining;
  end if;

  insert into public.supplier_credit_note_usages (
    establishment_id, credit_note_id, supplier_invoice_id, amount, usage_type, note, created_by
  ) values (
    v_cn.establishment_id, v_cn.id, p_supplier_invoice_id, p_amount, p_usage_type, p_note, v_uid
  );

  -- recalcul atomique (séparation utilisé / remboursé)
  select
    coalesce(sum(case when u.usage_type='utilisation' then u.amount else 0 end),0),
    coalesce(sum(case when u.usage_type='remboursement' then u.amount else 0 end),0)
    into v_used, v_refunded
    from public.supplier_credit_note_usages u
   where u.credit_note_id = v_cn.id and u.establishment_id = v_cn.establishment_id;

  v_remaining := greatest(0, coalesce(v_cn.amount_ttc,0) - (v_used + v_refunded));

  update public.supplier_credit_notes cn
     set amount_used = v_used,
         amount_refunded = v_refunded,
         status = case
           when cn.status in ('conteste','annule') then cn.status
           -- solde entièrement remboursé (aucune utilisation)
           when (v_used + v_refunded) >= coalesce(cn.amount_ttc,0) and v_refunded > 0 and v_used = 0 then 'rembourse'
           -- solde entièrement utilisé (aucun remboursement)
           when (v_used + v_refunded) >= coalesce(cn.amount_ttc,0) and v_used > 0 and v_refunded = 0 then 'utilise_totalement'
           -- solde entièrement consommé par un mix utilisation + remboursement
           when (v_used + v_refunded) >= coalesce(cn.amount_ttc,0) and v_used > 0 and v_refunded > 0 then 'solde'
           when (v_used + v_refunded) > 0 then 'utilise_partiellement'
           else 'valide'
         end
   where cn.id = v_cn.id;

  return jsonb_build_object('ok', true, 'amount_used', v_used, 'amount_refunded', v_refunded, 'remaining', v_remaining);
end;
$$;

revoke all on function public.apply_supplier_credit_note_usage(uuid, numeric, text, uuid, text) from public;
revoke execute on function public.apply_supplier_credit_note_usage(uuid, numeric, text, uuid, text) from anon;
revoke execute on function public.apply_supplier_credit_note_usage(uuid, numeric, text, uuid, text) from authenticated;
revoke execute on function public.apply_supplier_credit_note_usage(uuid, numeric, text, uuid, text) from service_role;
grant execute on function public.apply_supplier_credit_note_usage(uuid, numeric, text, uuid, text) to authenticated;

-- Trigger tenant-safety documents (si fonction déjà créée par 0059)
drop trigger if exists trg_supplier_documents_tenant on public.supplier_documents;
do $$ begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='enforce_supplier_tenant_integrity') then
    create trigger trg_supplier_documents_tenant before insert or update on public.supplier_documents for each row execute function public.enforce_supplier_tenant_integrity();
  end if;
end $$;

commit;
