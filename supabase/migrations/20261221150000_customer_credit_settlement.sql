-- AUTO DYALI — Règlement des crédits clients (Gestion Clients + POS).
--
-- Objectif : un SEUL moteur transactionnel de règlement, partagé par la
-- Gestion Clients et le POS, qui règle UN, DEUX, PLUSIEURS ou TOUS les
-- véhicules d'une société, avec règlement partiel ou total, de façon
-- atomique et idempotente.
--
-- Principes :
--   * le solde client `clients.balance_due` est calculé depuis les ventes
--     réellement non soldées (`open` / `partial`) — une seule source de vérité
--     (`pos_synchroniser_solde_client`), jamais deux calculs concurrents ;
--   * chaque règlement est rattaché à une vente précise (allocation explicite) ;
--   * les ventes sont verrouillées (`SELECT … FOR UPDATE`) pendant le règlement ;
--   * un paiement différé non confirmé (`statut = 'en_attente'`, ex. chèque)
--     est tracé dans `payments` mais N'EST PAS compté comme encaissé ;
--   * idempotence par clé : une double validation ne crée jamais deux paiements.
--
-- Migration idempotente et non destructive. À exécuter dans le SQL Editor
-- Supabase (compte propriétaire). Rejouable sans erreur.

begin;

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- 0. Table de suivi d'idempotence des règlements.
--    Une clé = un règlement. Un rejeu de la même clé renvoie le résultat
--    déjà enregistré (aucun second paiement).
-- ---------------------------------------------------------------------
create table if not exists public.client_credit_settlements (
  idempotence_key text primary key,
  establishment_id uuid not null references public.establishments(id) on delete cascade,
  client_id uuid not null references public.clients(id) on delete cascade,
  methode public.payment_method not null,
  allocations jsonb not null,
  resultat jsonb not null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

comment on table public.client_credit_settlements is
  'Journal idempotent des règlements de crédits clients : une clé = un règlement, rejeu = même résultat.';

alter table public.client_credit_settlements enable row level security;

drop policy if exists tenant_isolation on public.client_credit_settlements;
create policy tenant_isolation on public.client_credit_settlements
  using (establishment_id = public.current_establishment_id())
  with check (establishment_id = public.current_establishment_id());

-- ---------------------------------------------------------------------
-- 1. Source de vérité unique du solde client.
--    Recalcule `clients.balance_due` depuis les ventes open/partial du client
--    et met à jour la fiche. Appelé par le règlement et par le frontend.
-- ---------------------------------------------------------------------
create or replace function public.pos_synchroniser_solde_client(p_client_id uuid)
returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  v_est   uuid;
  v_solde numeric(12,2);
begin
  if p_client_id is null then return null; end if;
  select establishment_id into v_est from public.clients where id = p_client_id;
  if v_est is null then return null; end if;

  -- Un utilisateur authentifié ne resynchronise qu'un client de son propre
  -- établissement (les appels internes sans session restent autorisés).
  if auth.uid() is not null
     and v_est is distinct from public.current_establishment_id()
     and not public.is_saas_admin() then
    raise exception 'forbidden_establishment';
  end if;

  select coalesce(sum(greatest(coalesce(s.total, 0) - coalesce(s.paid_total, 0), 0)), 0)
    into v_solde
    from public.sales s
   where s.client_id = p_client_id
     and s.establishment_id = v_est
     and s.status in ('open'::public.sale_status, 'partial'::public.sale_status);

  update public.clients
     set balance_due = coalesce(v_solde, 0)
   where id = p_client_id;

  return coalesce(v_solde, 0);
end;
$$;

comment on function public.pos_synchroniser_solde_client(uuid) IS
  'Recalcule clients.balance_due depuis les ventes open/partial du client (source de vérité unique, idempotent).';

revoke all on function public.pos_synchroniser_solde_client(uuid) from public, anon;
grant execute on function public.pos_synchroniser_solde_client(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 2. Règlement transactionnel et idempotent des crédits d'un client.
--    p_allocations : [{ "sale_id": uuid, "montant": numeric, "statut"?: "encaisse"|"en_attente" }]
--    p_methode     : cash | card | transfer | cheque
--    (« mobile » volontairement absent : l'enum payment_method de Production
--     ne contient pas cette valeur — migration 0011 non appliquée. Le règlement
--     ne propose que des modes réellement supportés par le système existant.)
-- ---------------------------------------------------------------------
create or replace function public.pos_regler_credits_client(
  p_client_id       uuid,
  p_allocations     jsonb,
  p_methode         text,
  p_idempotence_key text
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
    v_statut_regl := coalesce(nullif(v_alloc->>'statut', ''), 'encaisse');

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

  -- Un paiement différé non confirmé (chèque en attente) est tracé dans
  -- `payments` mais n'est PAS compté comme encaissé : le crédit reste dû.
  -- Le détail retourné (`total_encaisse`, `compte_comme_encaisse`) permet à
  -- l'interface d'afficher clairement qu'aucun argent n'est réellement encaissé.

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

comment on function public.pos_regler_credits_client(uuid, jsonb, text, text) IS
  'Règlement transactionnel et idempotent des crédits d''un client : allocation par vente, verrouillage, solde recalculé, paiements différés non comptés.';

revoke all on function public.pos_regler_credits_client(uuid, jsonb, text, text) from public, anon;
grant execute on function public.pos_regler_credits_client(uuid, jsonb, text, text) to authenticated;

-- Index utilitaires (calcul du solde, recherche des règlements).
create index if not exists idx_sales_client_status on public.sales (client_id, status);
create index if not exists idx_client_credit_settlements_client on public.client_credit_settlements (client_id);

commit;