-- AUTO DYALI — 0097 : GARDE SERVEUR (POSTGRESQL) DE L'ANNULATION DES FACTURES
-- FOURNISSEUR ET DE LA TRAÇABILITÉ (suppression).
--
-- PROBLÈME (revue finale P1 — correction bloquante) :
--   L'interdiction « d'annuler une facture comportant des paiements » ne
--   reposaitQUE que sur le frontend (garde UI de suppliers-module.tsx).
--   Audit complet des chemins de modification de supplier_invoices :
--   ACL réelles vérifiées (STAGING) : authenticated=arwdDxtm sur
--   supplier_invoices (UPDATE **et DELETE accordés**) + RLS tenant →
--   le chemin exact d'annulation malgré paiements = UPDATE direct
--   PostgREST/SQL (status='annulee') ou DELETE — sans aucune vérification
--   serveur. Côté fonctions :
--   - enregistrer_paiement_facture (0076) : positions a_payer /
--     partiellement_payee / payee JAMAIS 'annulee' ; verrouille la facture
--     FOR UPDATE (la concurrence paiement/annulation est donc déjà sérialisée
--     au niveau ligne) ;
--   - contre_ecrir_paiement (0076) : idem (jamais 'annulee') ; verrouille le
--     paiement original ;
--   - creer_facture_fournisseur (0079/0088/0095) : INSERT uniquement ;
--   - attacher_receptions_a_facture (0077) : reception_id uniquement ;
--   - trigger existant trg_supplier_invoices_tenant : intégrité
--     établissement uniquement.
--   Aucun contrôle serveur n'existait pour l'annulation/détérioration.
--
-- CORRECTION (déclencheur BEFORE UPDATE OR DELETE, SECURITY INVOKER) :
--   1. ANNULATION (transition vers 'annulee') BLOQUÉE si le solde effectif > 0 :
--        solde_effectif = greatest(coalesce(paid_amount,0), Σ supplier_payments.amount)
--                          + Σ supplier_credit_note_usages.amount (règlements avoirs) ;
--      le solde suit le réel : les contre-écritures (montants négatifs) le
--      réduisent — facture intégralement contre-écrite (solde nul) = annulable ;
--      avoirs utilisés liés à la facture = règlement → annulation bloquée.
--   2. SUPPRESSION (DELETE) BLOQUÉE si le solde effectif > 0 : un document
--      financier avec paiements/règlements n'est JAMAIS supprimé silencieusement
--      (traçabilité ; les paiements historiques et contre-écritures sont préservés
--      — le garde ne les modifie jamais). Une facture sans aucun règlement
--      reste supprimable (aucun historique financier à préserver ; l'UI ne
--      supprime jamais de facture de toute façon).
--   SECURITY INVOKER : les lectures du garde s'exécutent avec les privilèges de
--   l'appelant → RLS tenant préservée (aucune fuite inter-établissements ; une
--   facture d'un autre établissement est simplement invisible).
--   Le garde s'applique QUEL QUE SOIT le rôle et le chemin (PostgREST, SQL
--   direct, RPC) — y compris postgres (les déclencheurs s'exécutent toujours).
--
-- NATURE : additive + révocable (drop trigger/fonction). Aucun changement de
-- schéma, de donnée, d'ACL, de RLS ou de fonction existante.
-- Préchecks/postchecks : scripts/achats-pro/{precheck,postcheck}-0097.sql
-- Rollback : scripts/achats-pro/rollback-0097.sql
-- Tests : scripts/achats-pro/test-0097-guard-annulation.sql (STAGING)
-- STATUT : PRÉPARÉE — STAGING d'abord. PRODUCTION : GO distinct requis.

begin;

create or replace function public._supplier_invoices_guard_annulation()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_paiements numeric;
  v_avoirs    numeric;
  v_solde     numeric;
begin
  -- Solde effectif de la facture : greatest(paid_amount, Σ paiements enregistrés)
  -- + Σ usages d'avoirs liés (règlements). Suit les contre-écritures (négatifs).
  select coalesce(sum(amount), 0) into v_paiements
    from public.supplier_payments
   where invoice_id = OLD.id;

  select coalesce(sum(amount), 0) into v_avoirs
    from public.supplier_credit_note_usages
   where supplier_invoice_id = OLD.id;

  v_solde := greatest(coalesce(OLD.paid_amount, 0), v_paiements) + v_avoirs;

  if TG_OP = 'DELETE' then
    if v_solde > 0 then
      raise exception 'Suppression interdite : la facture % comporte des paiements/règlements (% MAD — paiements % + avoirs %). Document financier traçable : régularisez (contre-écritures / avoirs) puis utilisez le statut « annulee » — aucune suppression silencieuse.',
        OLD.number, v_solde, v_paiements, v_avoirs;
    end if;
    return OLD;
  end if;

  -- Annulation : seule la TRANSITION vers « annulee » est gardée.
  if NEW.status = 'annulee' and OLD.status is distinct from NEW.status then
    if v_solde > 0 then
      raise exception 'Annulation refusée : la facture % comporte des paiements/règlements (% MAD — paiements % + avoirs %). Contre-écrire les paiements ou solder les avoirs (solde nul), puis annuler. Traçabilité comptable — garde serveur 0097.',
        OLD.number, v_solde, v_paiements, v_avoirs;
    end if;
  end if;

  return NEW;
end;
$$;

comment on function public._supplier_invoices_guard_annulation() is
  'Garde serveur 0097 : annulation (« annulee ») et suppression bloquées si solde effectif > 0 (greatest(paid_amount, Σ paiements) + Σ usages avoirs). SECURITY INVOKER : RLS tenant préservée. Les paiements/contre-écritures ne sont jamais modifiés par le garde.';

drop trigger if exists trg_supplier_invoices_guard_annulation on public.supplier_invoices;
create trigger trg_supplier_invoices_guard_annulation
  before update or delete on public.supplier_invoices
  for each row execute function public._supplier_invoices_guard_annulation();

commit;
