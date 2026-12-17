-- 0077_supplier_invoice_receptions_PREPARED_NOT_APPLIED.sql
-- ACHATS PRO: une facture fournisseur peut couvrir PLUSIEURS réceptions.
-- PREPARED ONLY. Ne pas appliquer sans GO explicite (STAGING d'abord).
-- Dépend de : 0020 (supplier_invoices), 0059 (supplier_receptions),
--             0075 (supplier_invoices.reception_id — lien simple conservé).
--
-- Objet (décision métier 1.6) : relation many-to-many facture <-> réceptions.
--   - Le lien simple reception_id (0075) est CONSERVÉ (rétrocompatibilité) ;
--   - Repeuplé automatiquement depuis reception_id (aucun doublon) ;
--   - La RPC d'attache déduplique et vérifie établissement + fournisseur.

begin;

create table if not exists public.supplier_invoice_receptions (
  id uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id) on delete cascade,
  invoice_id uuid not null references public.supplier_invoices(id) on delete cascade,
  reception_id uuid not null references public.supplier_receptions(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (invoice_id, reception_id)
);

create index if not exists supplier_invoice_receptions_invoice_idx
  on public.supplier_invoice_receptions(invoice_id);
create index if not exists supplier_invoice_receptions_reception_idx
  on public.supplier_invoice_receptions(reception_id);

alter table public.supplier_invoice_receptions enable row level security;

drop policy if exists supplier_invoice_receptions_tenant on public.supplier_invoice_receptions;
create policy supplier_invoice_receptions_tenant on public.supplier_invoice_receptions
  for all to authenticated
  using (establishment_id = public.current_establishment_id())
  with check (establishment_id = public.current_establishment_id());

revoke all on public.supplier_invoice_receptions from anon;
grant select, insert, delete on public.supplier_invoice_receptions to authenticated;

-- Repeuplage depuis le lien simple existant (idempotent, sans doublon).
insert into public.supplier_invoice_receptions (establishment_id, invoice_id, reception_id)
select i.establishment_id, i.id, i.reception_id
  from public.supplier_invoices i
 where i.reception_id is not null
on conflict (invoice_id, reception_id) do nothing;

-- RPC : attacher/détacher des réceptions à une facture (transactionnelle).
create or replace function public.attacher_receptions_a_facture(
  p_invoice_id uuid,
  p_reception_ids uuid[]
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
  v_r record;
  v_ajoutees int := 0;
  v_ignorees int := 0;
begin
  if v_uid is null then raise exception 'Authentification requise.'; end if;
  if p_invoice_id is null then raise exception 'Facture requise.'; end if;

  select p.establishment_id, p.role, p.is_active into v_profile
    from public.profiles p where p.id = v_uid limit 1;
  if v_profile is null or v_profile.is_active is not true then
    raise exception 'Profil inactif ou introuvable.';
  end if;
  if v_profile.role not in ('manager','saas_admin') then
    raise exception 'Rôle non autorisé.';
  end if;

  select * into v_inv from public.supplier_invoices
   where id = p_invoice_id and establishment_id = v_profile.establishment_id
   for update;
  if v_inv is null then raise exception 'Facture introuvable.'; end if;
  if v_inv.status = 'annulee' then raise exception 'Facture annulée : liens verrouillés.'; end if;

  foreach v_r in array coalesce(p_reception_ids, '{}'::uuid[]) loop
    if not exists (
      select 1 from public.supplier_receptions sr
       where sr.id = v_r
         and sr.establishment_id = v_inv.establishment_id
         and (v_inv.supplier_id is null or sr.supplier_id = v_inv.supplier_id)
    ) then
      raise exception 'Réception hors établissement/fournisseur de la facture (refusée).';
    end if;
    insert into public.supplier_invoice_receptions (establishment_id, invoice_id, reception_id)
    values (v_inv.establishment_id, v_inv.id, v_r)
    on conflict (invoice_id, reception_id) do nothing;
    if found then v_ajoutees := v_ajoutees + 1; else v_ignorees := v_ignorees + 1; end if;
  end loop;

  return jsonb_build_object('ok', true, 'ajoutees', v_ajoutees, 'doublons_ignores', v_ignorees);
end;
$$;

revoke all on function public.attacher_receptions_a_facture(uuid, uuid[]) from public;
revoke execute on function public.attacher_receptions_a_facture(uuid, uuid[]) from anon;
grant execute on function public.attacher_receptions_a_facture(uuid, uuid[]) to authenticated;

commit;

-- Rollback manuel (si besoin) :
-- begin;
-- drop function if exists public.attacher_receptions_a_facture(uuid, uuid[]);
-- drop table if exists public.supplier_invoice_receptions;
-- commit;
