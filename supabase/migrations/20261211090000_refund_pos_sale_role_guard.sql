-- AUTO_D — B-02 : contrôle de rôle SERVEUR du remboursement POS.
--
-- PROBLÈME (constaté sur Staging `yocufscgninxiihwiepa` et reproduit en local) :
--   les tables du parcours de retour ne portent qu'une policy PERMISSIVE
--   « tenant_isolation » (ALL) filtrée sur l'établissement :
--       sales, sale_items, payments, stock_movements, products
--   → tout membre authentifié de l'établissement (rôle « employee » compris)
--     peut écrire directement via l'API REST : marquer une vente « refunded »,
--     insérer un paiement négatif, forger un mouvement de stock, supprimer une
--     trace de caisse. Le contrôle de rôle n'existait QUE dans l'interface.
--
-- CORRECTION (3 volets) :
--   1. `refund_pos_sale(...)` : RPC SECURITY DEFINER, atomique, qui refuse
--      explicitement tout rôle autre que manager / saas_admin (42501) et
--      journalise le motif dans audit_log ;
--   2. policies RESTRICTIVES qui ferment l'écriture « façon remboursement »
--      pour les non-managers (les policies restrictives sont ETées avec les
--      policies permissives) :
--        • payments        : montant négatif réservé au manager ;
--        • sales           : passage au statut « refunded » réservé au manager ;
--        • stock_movements : mouvements « RET- » (retour) réservés au manager ;
--        • payments/sales/stock_movements : suppression réservée au manager
--          (effacement de la trace de caisse) ;
--   3. aucune régression des flux métier existants : les règlements positifs
--      (encaissement d'un reste dû, règlement client), les réceptions de stock,
--      les cancellations de devis et la création de ventes via les RPC
--      POS (SECURITY DEFINER) restent ouverts aux rôles opérationnels.
--
-- ROLLBACK : supabase/rollbacks/auto-d/20261211090000_refund_pos_sale_role_guard.sql
--
-- IMPORTANT : ce fichier est une MIGRATION. Elle n'est PAS appliquée par
-- AUTO_D sans GO explicite ; elle est vérifiée localement (instance
-- PostgreSQL locale migrée) et préparée pour Staging.

\set ON_ERROR_STOP on

/* ------------------------------------------------------------------ 1. RPC */
create or replace function public.refund_pos_sale(
  p_sale_id uuid,
  p_motif   text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sale      public.sales%rowtype;
  v_actor     uuid := auth.uid();
  v_estab     uuid;
  v_motif     text;
  v_remb      numeric(12,2);
  v_articles  integer := 0;
  v_quantites numeric(12,2) := 0;
  v_derive    numeric(12,2) := 0;
  v_ligne     record;
  v_delta     numeric(12,2);
  v_type_stock text;
begin
  /* 1) Qui peut rembourser ? — contrôle serveur, pas contrôle d'interface. */
  if not (public.is_manager() or public.is_saas_admin()) then
    raise exception 'Remboursement réservé au rôle manager (rôle actuel : %).',
      coalesce(public.autoplus_current_role()::text, 'inconnu')
      using errcode = '42501';
  end if;
  if public.must_change_password() then
    raise exception 'Changement de mot de passe obligatoire avant toute opération.'
      using errcode = '42501';
  end if;

  /* 2) Vente visée : verrou pessimiste (anti double-remboursement concurrent). */
  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found then
    raise exception 'Vente introuvable : %', p_sale_id using errcode = 'P0002';
  end if;
  if not public.is_saas_admin()
     and v_sale.establishment_id is distinct from public.current_establishment_id() then
    raise exception 'Vente absente de votre établissement.' using errcode = '42501';
  end if;
  if v_sale.status in ('refunded', 'cancelled') then
    raise exception 'Vente déjà %s.',
      case when v_sale.status = 'refunded' then 'remboursée' else 'annulée' end
      using errcode = 'P0001';
  end if;

  v_estab := v_sale.establishment_id;

  /* 3) Motif normalisé (miroir exact de `motifNormalise` du moteur pur). */
  v_motif := btrim(regexp_replace(coalesce(p_motif, ''), '\s+', ' ', 'g'));
  if v_motif = '' then
    v_motif := 'Non précisé';
  elsif length(v_motif) > 240 then
    v_motif := left(v_motif, 239) || '…';
  end if;

  /* 4) Réintégration du stock : mouvement d'abord (jamais de stock sans trace),
     puis mise à jour du stock réel. Une prestation (product_id null) ne
     touche jamais au stock. */
  --
  -- B-03 : le delta appliqué au compteur physique dépend du TYPE réel de
  -- `products.stock` :
  --   • `numeric`  → le compteur sait représenter une fraction : on applique
  --     la quantité EXACTE (dérive nulle, cycle vente→retour parfaitement
  --     réversible) ;
  --   • `integer`  → le compteur est incapable de représenter une fraction :
  --     on applique la quantité ARRONDIE et on journalise l'écart résiduel
  --     (`derive_stock`) pour que la dérive soit mesurée, pas silencieuse.
  -- La fonction est donc correcte AVANT et APRÈS la migration B-03
  -- (supabase/apply/0033_PLAN_B03_PRODUCTS_STOCK_NUMERIC.sql).
  select format_type(a.atttypid, a.atttypmod)
    into v_type_stock
    from pg_attribute a
   where a.attrelid = 'public.products'::regclass
     and a.attname = 'stock'
     and not a.attisdropped;

  for v_ligne in
    select product_id, sum(quantity) as qte
      from public.sale_items
     where sale_id = p_sale_id
       and product_id is not null
     group by product_id
  loop
    if v_ligne.qte is null or v_ligne.qte <= 0 then
      continue; -- ligne vide : aucune unité fantôme
    end if;
    v_articles  := v_articles + 1;
    v_quantites := v_quantites + v_ligne.qte;

    if v_type_stock like 'numeric%' then
      v_delta := v_ligne.qte;           -- compteur exact
    else
      v_delta := round(v_ligne.qte);    -- compteur entier : arrondi au plus proche
    end if;
    v_derive := v_derive + (v_ligne.qte - v_delta);

    insert into public.stock_movements
      (establishment_id, product_id, direction, quantity, reference, actor_id)
    values
      (v_estab, v_ligne.product_id, 'in', v_ligne.qte, 'RET-' || v_sale.reference, v_actor);

    update public.products
       set stock = stock + v_delta
     where id = v_ligne.product_id
       and establishment_id = v_estab;
    if not found then
      raise exception 'Produit introuvable : %', v_ligne.product_id using errcode = 'P0002';
    end if;
  end loop;

  /* 5) Remboursement de l'ENCAISSÉ (jamais du total théorique). */
  v_remb := greatest(coalesce(v_sale.paid_total, 0), 0);
  if v_remb > 0 then
    insert into public.payments
      (establishment_id, sale_id, method, amount, received_by)
    values
      (v_estab, p_sale_id, 'cash', -v_remb, v_actor);
  end if;

  /* 6) Vente marquée remboursée (dernière étape). */
  update public.sales
     set status = 'refunded',
         paid_total = 0
   where id = p_sale_id;

  /* 7) Journalisation du motif (F-02) : la traçabilité survit à la vente. */
  insert into public.audit_log
    (establishment_id, actor_id, action, entity, entity_id, payload_json)
  values
    (v_estab, v_actor, 'pos_sale_refund', 'sale', p_sale_id,
     jsonb_build_object(
       'source', 'new_pos',
       'reference', v_sale.reference,
       'motif', v_motif,
       'articles', v_articles,
       'quantites', v_quantites,
       'remboursement', v_remb,
       'derive_stock', v_derive,
       'controle_role', 'refund_pos_sale'
     ));

  return jsonb_build_object(
    'ok', true,
    'motif', v_motif,
    'articles', v_articles,
    'quantites', v_quantites,
    'remboursement', v_remb,
    'derive_stock', v_derive,
    'type_stock', v_type_stock
  );
end;
$$;

-- Privilèges d'exécution : le remboursement n'est accessible qu'à un
-- utilisateur AUTHENTIFIÉ (rôle applicatif vérifié dans le corps de la
-- fonction). Les privilèges par défaut de Supabase accordent `EXECUTE` à
-- `anon` et `service_role` sur TOUTE fonction créée : il faut donc les
-- révoquer EXPLICITEMENT, un simple `REVOKE … FROM public` ne suffit pas
-- (constaté sur Staging le 11/12/2026 : ACL
-- `{postgres,anon,authenticated,service_role}` après le premier revoke).
revoke all on function public.refund_pos_sale(uuid, text) from public;
revoke all on function public.refund_pos_sale(uuid, text) from anon;
revoke all on function public.refund_pos_sale(uuid, text) from service_role;
grant execute on function public.refund_pos_sale(uuid, text) to authenticated;

/* --------------------------------------------------- 2. garde-fous RLS */
-- Policies RESTRICTIVES : elles s'ajoutent (ET logique) aux policies
-- permissives existantes. Un manager / saas_admin n'est jamais bloqué.

drop policy if exists payments_refund_guard on public.payments;
create policy payments_refund_guard on public.payments
  as restrictive for insert
  with check (amount >= 0 or public.is_manager() or public.is_saas_admin());

drop policy if exists payments_delete_guard on public.payments;
create policy payments_delete_guard on public.payments
  as restrictive for delete
  using (public.is_manager() or public.is_saas_admin());

drop policy if exists sales_refund_guard on public.sales;
create policy sales_refund_guard on public.sales
  as restrictive for update
  using (true)
  with check (status <> 'refunded' or public.is_manager() or public.is_saas_admin());

drop policy if exists sales_delete_guard on public.sales;
create policy sales_delete_guard on public.sales
  as restrictive for delete
  using (public.is_manager() or public.is_saas_admin());

drop policy if exists stock_movements_refund_guard on public.stock_movements;
create policy stock_movements_refund_guard on public.stock_movements
  as restrictive for insert
  with check (
    (reference is null or reference not like 'RET-%')
    or public.is_manager() or public.is_saas_admin()
  );

drop policy if exists stock_movements_delete_guard on public.stock_movements;
create policy stock_movements_delete_guard on public.stock_movements
  as restrictive for delete
  using (public.is_manager() or public.is_saas_admin());

comment on function public.refund_pos_sale(uuid, text) is
  'AUTO_D B-02 : remboursement POS atomique, réservé au rôle manager/saas_admin, motif persisté dans audit_log.';
