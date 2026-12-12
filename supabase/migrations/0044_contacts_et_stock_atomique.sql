-- AUTO DYALI — 0044 : contacts (colonnes dédiées) + stock atomique
--
-- ⚠ À EXÉCUTER MANUELLEMENT (SQL Editor Supabase) APRÈS GO EXPLICITE.
--   Ce fichier n'est appliqué par aucun workflow de la branche main.
--   Voir l'empreinte SHA-256 fournie avec la demande de GO.
--
-- Objectif : sortir les informations « pro » du champ notes tout en restant
-- 100 % rétro-compatible avec l'application déjà déployée.
--
-- Principes :
--   * uniquement des opérations ADDITIVES et IDEMPOTENTES ;
--   * aucune colonne, ligne ou donnée supprimée ;
--   * les notes existantes sont conservées telles quelles ;
--   * les nouvelles colonnes sont alimentées par backfill puis maintenues
--     automatiquement à chaque écriture de `notes` (l'UI actuelle continue
--     donc de fonctionner sans être modifiée) ;
--   * le stock ne peut plus devenir négatif ni être décrémenté en dessous
--     du disponible, même avec deux ventes simultanées (verrou de ligne) ;
--   * autorisation stricte (NULL = refus), direction NULL/non autorisée
--     rejetée, quantité entière obligatoire, cohérence garantie entre la
--     quantité décomptée du stock et celle enregistrée au journal ;
--   * synchronisation notes → colonnes : la suppression de métadonnées est
--     répercutée, sans écraser une saisie directe si `notes` est inchangée ;
--   * privilèges : exécution réservée à authenticated + service_role,
--     explicitement retirée à PUBLIC et anon.
--
-- Version v3 (fichier local, non commité) — trois corrections issues des
-- précontrôles Production du 2026-12-12 (les tests v2 restent valides) :
--   (1) public.ad_sync_contact_meta() passe en SECURITY DEFINER : le
--       trigger appelle public.ad_notes_meta(), dont l'EXECUTE est retiré
--       à PUBLIC et anon. Sans SECURITY DEFINER, toute écriture faite par
--       un rôle sans droit EXECUTE sur le décodeur échouerait avec
--       « permission denied for function ad_notes_meta » au lieu de
--       synchroniser la fiche. Le trigger ne modifie que NEW/OLD : aucun
--       élargissement de privilège (le contrôle RLS reste effectué par
--       PostgreSQL sur le rôle appelant, hors du trigger).
--   (2) À l'INSERT, une valeur saisie directement dans une colonne dédiée
--       n'est plus écrasée quand la métadonnée correspondante est absente
--       (rien à synchroniser). En UPDATE, la suppression d'une clé reste
--       fidèlement répercutée (colonne mise à NULL) et une saisie directe
--       est préservée tant que `notes` est inchangé.
--   (3) Les deux RPC n'écrivent plus `updated_at` : la colonne
--       `products.updated_at` N'EXISTE PAS sur la base de production
--       (products ne porte que created_at). La version 0012 en place
--       échoue donc à l'appel avec « column updated_at does not exist »
--       (module Devis → Vente cassé). Aucune écriture de cette colonne
--       n'est nécessaire : l'application ne l'utilise pas.
--
begin;

-- ---------------------------------------------------------------------------
-- 1. Colonnes dédiées — clients
-- ---------------------------------------------------------------------------
alter table public.clients add column if not exists client_type text;
alter table public.clients add column if not exists ice text;
alter table public.clients add column if not exists rc text;

-- ---------------------------------------------------------------------------
-- 2. Colonnes dédiées — fournisseurs
-- ---------------------------------------------------------------------------
alter table public.suppliers add column if not exists category text;
alter table public.suppliers add column if not exists ice text;
alter table public.suppliers add column if not exists rc text;
alter table public.suppliers add column if not exists address text;
alter table public.suppliers add column if not exists city text;
alter table public.suppliers add column if not exists payment_terms text;
alter table public.suppliers add column if not exists delivery_delay text;

-- ---------------------------------------------------------------------------
-- 3. Contrainte douce sur le type de client
--    NOT VALID : ne bloque pas les lignes éventuellement atypiques déjà
--    présentes, mais protège toutes les écritures nouvelles.
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'clients_client_type_check'
      and conrelid = 'public.clients'::regclass
  ) then
    alter table public.clients
      add constraint clients_client_type_check
      check (
        client_type is null
        or client_type in ('particulier', 'entreprise', 'flotte', 'professionnel', 'occasionnel')
      ) not valid;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Lecture robuste des métadonnées historiques `[[AD]]{json}[[/AD]]`
--    Toute note invalide retourne un objet vide : aucune erreur possible.
-- ---------------------------------------------------------------------------
create or replace function public.ad_notes_meta(p_notes text)
returns jsonb
language plpgsql
immutable
set search_path = pg_catalog, public
as $$
declare
  v_fin integer;
begin
  if p_notes is null or left(p_notes, 6) <> '[[AD]]' then
    return '{}'::jsonb;
  end if;
  v_fin := position('[[/AD]]' in p_notes);
  if v_fin = 0 then
    return '{}'::jsonb;
  end if;
  begin
    return substring(p_notes from 7 for v_fin - 7)::jsonb;
  exception when others then
    return '{}'::jsonb;
  end;
end;
$$;

comment on function public.ad_notes_meta(text) is
  'Décode le bloc de métadonnées [[AD]]{json}[[/AD]] de la colonne notes. Retourne {} si absent ou invalide.';

-- ---------------------------------------------------------------------------
-- 5. Synchronisation notes → colonnes dédiées
--    - à l'insertion : remplit les colonnes encore nulles ;
--    - à la mise à jour des notes : reflète fidèlement les métadonnées ;
--    - si les notes ne sont pas modifiées, les colonnes sont préservées.
--    SECURITY DEFINER : le trigger décode toujours via ad_notes_meta(),
--    quel que soit le rôle appelant (ad_notes_meta est sans EXECUTE pour
--    PUBLIC et anon). Aucune donnée n'est lue : seul le texte de la ligne
--    en cours d'écriture est décodé.
-- ---------------------------------------------------------------------------
create or replace function public.ad_sync_contact_meta()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  m jsonb;
begin
  -- notes inchangées → sortie immédiate : une saisie directe dans les
  -- colonnes dédiées n'est jamais écrasée.
  if tg_op = 'UPDATE' and new.notes is not distinct from old.notes then
    return new;
  end if;

  m := public.ad_notes_meta(new.notes);

  -- POINT 4 — notes modifiées (INSERT ou UPDATE) → les colonnes suivent
  -- fidèlement les métadonnées : présent → valeur, absent/vidé → NULL
  -- (suppression synchronisée).
  -- À l'INSERT, une valeur saisie directement est conservée quand la
  -- métadonnée correspondante est absente (il n'y a rien à synchroniser).
  if tg_table_name = 'clients' then
    if tg_op = 'INSERT' then
      new.client_type := coalesce(nullif(m->>'type', ''), new.client_type);
      new.ice         := coalesce(nullif(m->>'ice', ''), new.ice);
      new.rc          := coalesce(nullif(m->>'rc', ''), new.rc);
    else
      new.client_type := nullif(m->>'type', '');
      new.ice         := nullif(m->>'ice', '');
      new.rc          := nullif(m->>'rc', '');
    end if;
  elsif tg_table_name = 'suppliers' then
    if tg_op = 'INSERT' then
      new.category       := coalesce(nullif(m->>'categorie', ''), new.category);
      new.ice            := coalesce(nullif(m->>'ice', ''), new.ice);
      new.rc             := coalesce(nullif(m->>'rc', ''), new.rc);
      new.address        := coalesce(nullif(m->>'adresse', ''), new.address);
      new.city           := coalesce(nullif(m->>'ville', ''), new.city);
      new.payment_terms  := coalesce(nullif(m->>'conditions', ''), new.payment_terms);
      new.delivery_delay := coalesce(nullif(m->>'delai', ''), new.delivery_delay);
    else
      new.category       := nullif(m->>'categorie', '');
      new.ice            := nullif(m->>'ice', '');
      new.rc             := nullif(m->>'rc', '');
      new.address        := nullif(m->>'adresse', '');
      new.city           := nullif(m->>'ville', '');
      new.payment_terms  := nullif(m->>'conditions', '');
      new.delivery_delay := nullif(m->>'delai', '');
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_clients_ad_meta on public.clients;
create trigger trg_clients_ad_meta
  before insert or update on public.clients
  for each row execute function public.ad_sync_contact_meta();

drop trigger if exists trg_suppliers_ad_meta on public.suppliers;
create trigger trg_suppliers_ad_meta
  before insert or update on public.suppliers
  for each row execute function public.ad_sync_contact_meta();

-- ---------------------------------------------------------------------------
-- 6. Backfill des fiches existantes (sans toucher à `notes`)
-- ---------------------------------------------------------------------------
update public.clients c
set client_type = coalesce(nullif(public.ad_notes_meta(c.notes)->>'type', ''), c.client_type),
    ice         = coalesce(nullif(public.ad_notes_meta(c.notes)->>'ice', ''), c.ice),
    rc          = coalesce(nullif(public.ad_notes_meta(c.notes)->>'rc', ''), c.rc)
where public.ad_notes_meta(c.notes) <> '{}'::jsonb;

update public.suppliers s
set category       = coalesce(nullif(public.ad_notes_meta(s.notes)->>'categorie', ''), s.category),
    ice            = coalesce(nullif(public.ad_notes_meta(s.notes)->>'ice', ''), s.ice),
    rc             = coalesce(nullif(public.ad_notes_meta(s.notes)->>'rc', ''), s.rc),
    address        = coalesce(nullif(public.ad_notes_meta(s.notes)->>'adresse', ''), s.address),
    city           = coalesce(nullif(public.ad_notes_meta(s.notes)->>'ville', ''), s.city),
    payment_terms  = coalesce(nullif(public.ad_notes_meta(s.notes)->>'conditions', ''), s.payment_terms),
    delivery_delay = coalesce(nullif(public.ad_notes_meta(s.notes)->>'delai', ''), s.delivery_delay)
where public.ad_notes_meta(s.notes) <> '{}'::jsonb;

-- ---------------------------------------------------------------------------
-- 7. Stock atomique : un seul point d'écriture, verrouillé et journalisé
--    Retourne le stock résultant. Refuse toute sortie supérieure au stock.
-- ---------------------------------------------------------------------------
create or replace function public.mouvement_stock(
  p_product_id uuid,
  p_direction public.stock_move_dir,
  p_quantity numeric,
  p_reference text default null,
  p_lot_id uuid default null,
  p_related_work_order uuid default null
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_est   uuid := public.current_establishment_id();
  v_stock integer;
  v_delta integer;
begin
  -- POINT 1 — Autorisation stricte : NULL ou false = refus.
  -- `is not true` traite NULL comme un refus : aucun contournement possible.
  if public.is_manager() is not true and public.is_saas_admin() is not true then
    raise exception 'Accès refusé : réservé aux managers.' using errcode = '42501';
  end if;

  -- POINT 3 — Direction : NULL ou valeur non autorisée = rejet explicite.
  if p_direction is null or p_direction not in ('in', 'out') then
    raise exception 'Direction non supportée ici : %', coalesce(p_direction::text, 'NULL') using errcode = '22023';
  end if;

  -- POINT 2 — Quantité : strictement positive et ENTIÈRE. Le stock est un
  -- compteur d'unités : la quantité décomptée doit être exactement celle
  -- journalisée dans stock_movements (aucun arrondi masqué).
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Quantité invalide : %', coalesce(p_quantity::text, 'NULL') using errcode = '22023';
  end if;
  if p_quantity <> round(p_quantity) then
    raise exception 'Quantité invalide : doit être un nombre entier (%).', p_quantity using errcode = '22023';
  end if;

  v_delta := round(p_quantity)::integer;

  -- Verrou de ligne : deux ventes simultanées ne peuvent pas lire le même
  -- stock puis le décrémenter toutes les deux.
  select stock
    into v_stock
    from public.products
   where id = p_product_id
     and establishment_id = v_est
   for update;

  if not found then
    raise exception 'Produit introuvable dans votre établissement.' using errcode = 'P0002';
  end if;

  if p_direction = 'out' and v_stock < v_delta then
    raise exception 'Stock insuffisant : demandé %, disponible %.', p_quantity, v_stock
      using errcode = 'P0001';
  end if;

  -- POINT 2 / 6 — Écriture du stock sous verrou de ligne, puis journal.
  --   `products.updated_at` n'existe PAS sur la base de production
  --   (products ne porte que created_at) : aucune écriture de cette
  --   colonne ici, sinon la RPC lèverait « column updated_at does not
  --   exist » — c'est exactement le défaut de la version 0012 en place.
  update public.products
     set stock = case
                   when p_direction = 'in' then v_stock + v_delta
                   else v_stock - v_delta
                 end
   where id = p_product_id
   returning stock into v_stock;

  insert into public.stock_movements
    (establishment_id, product_id, lot_id, direction, quantity, reference, related_work_order, actor_id)
  values
    (v_est, p_product_id, p_lot_id, p_direction, v_delta, p_reference, p_related_work_order, auth.uid());

  return v_stock;
end;
$$;

comment on function public.mouvement_stock(uuid, public.stock_move_dir, numeric, text, uuid, uuid) is
  'Écriture de stock atomique et journalisée. Refuse une sortie supérieure au stock disponible.';

-- ---------------------------------------------------------------------------
-- 8. Ancienne RPC conservée (compatibilité du code déployé), mais désormais
--    atomique et refusant la survente (avant : greatest(stock - qty, 0)).
--    Aucune ligne de mouvement ajoutée ici : l'appelant journalise déjà.
-- ---------------------------------------------------------------------------
create or replace function public.decrement_product_stock(
  p_product_id uuid,
  p_quantity integer
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_est   uuid := public.current_establishment_id();
  v_stock integer;
begin
  -- POINT 1 — Autorisation stricte : NULL ou false = refus.
  if public.is_manager() is not true and public.is_saas_admin() is not true then
    raise exception 'Accès refusé : réservé aux managers.' using errcode = '42501';
  end if;

  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Quantité invalide : %', p_quantity using errcode = '22023';
  end if;

  select stock
    into v_stock
    from public.products
   where id = p_product_id
     and establishment_id = v_est
   for update;

  if not found then
    raise exception 'Produit introuvable dans votre établissement.' using errcode = 'P0002';
  end if;

  if v_stock < p_quantity then
    raise exception 'Stock insuffisant : demandé %, disponible %.', p_quantity, v_stock
      using errcode = 'P0001';
  end if;

  -- Même correction que pour mouvement_stock : `products.updated_at`
  -- n'existe pas en production, son écriture ferait échouer la RPC.
  update public.products
     set stock = v_stock - p_quantity
   where id = p_product_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 9. Droits : jamais d'exécution publique, seulement aux utilisateurs connectés
-- ---------------------------------------------------------------------------
-- POINT 5 — Aucune exécution pour PUBLIC ni pour anon (anon hérite de
-- PUBLIC, le revoke explicite garantit l'intention même si l'héritage
-- change). Les droits de l'application (authenticated) et des tâches
-- serveur (service_role, jamais exposé côté navigateur) sont préservés.
revoke all on function public.ad_notes_meta(text) from public;
revoke execute on function public.ad_notes_meta(text) from anon;
revoke all on function public.ad_sync_contact_meta() from public;
revoke execute on function public.ad_sync_contact_meta() from anon;
revoke all on function public.mouvement_stock(uuid, public.stock_move_dir, numeric, text, uuid, uuid) from public;
revoke execute on function public.mouvement_stock(uuid, public.stock_move_dir, numeric, text, uuid, uuid) from anon;
revoke all on function public.decrement_product_stock(uuid, integer) from public;
revoke execute on function public.decrement_product_stock(uuid, integer) from anon;

grant execute on function public.ad_notes_meta(text) to authenticated;
grant execute on function public.ad_notes_meta(text) to service_role;
grant execute on function public.ad_sync_contact_meta() to authenticated;
grant execute on function public.ad_sync_contact_meta() to service_role;
grant execute on function public.mouvement_stock(uuid, public.stock_move_dir, numeric, text, uuid, uuid) to authenticated;
grant execute on function public.mouvement_stock(uuid, public.stock_move_dir, numeric, text, uuid, uuid) to service_role;
grant execute on function public.decrement_product_stock(uuid, integer) to authenticated;
grant execute on function public.decrement_product_stock(uuid, integer) to service_role;

commit;
