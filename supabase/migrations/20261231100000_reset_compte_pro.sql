-- =====================================================================
-- AUTO DYALI — Réinitialisation individuelle des comptes Pro (Super Admin)
-- Migration 20261231100000_reset_compte_pro.sql
--
-- OBJET
-- -----
-- Permettre au Super Admin de remettre à zéro les données OPÉRATIONNELLES
-- d'UN SEUL établissement Auto Dyali Pro, sélectionné dans la colonne
-- « Actions » de Super Admin › Entreprises, via cinq modes :
--   1. ventes    — uniquement les ventes (et règlements de ventes) ;
--   2. stocks    — uniquement les stocks (quantités et mouvements) ;
--   3. documents — uniquement les documents commerciaux ;
--   4. cheques   — uniquement les chèques et leurs historiques ;
--   5. complet   — complètement le compte opérationnel.
--
-- RÈGLE PRIORITAIRE NON NÉGOCIABLE — ISOLATION ABSOLUE
-- ----------------------------------------------------
-- Chaque suppression est STRICTEMENT filtrée par l'identifiant de
-- l'établissement cible (WHERE establishment_id = v_estab). Aucune requête
-- globale n'existe dans cette migration. Toute table de la liste autorisée
-- qui existerait SANS colonne establishment_id provoque un refus
-- (PERIMETRE_NON_PROUVE) et un rollback complet.
--
-- CONSERVATION OBLIGATOIRE (même en mode complet)
-- ------------------------------------------------
-- Établissement, compte Pro, comptes Managers/Employés (profiles), rôles et
-- permissions, forfait/abonnement, paramètres généraux, catalogue produits
-- (noms, références, codes-barres, prix), catégories, clients, fournisseurs,
-- modèles de documents, journal d'audit administratif.
--
-- CONSERVATION LÉGALE DES DOCUMENTS COMMERCIAUX
-- ----------------------------------------------
-- Les factures (invoices, supplier_invoices) sont des documents légaux
-- (conservation comptable — obligation 10 ans). Elles sont ARCHIVÉES de
-- manière sécurisée dans public.commercial_documents_archive (payload
-- complet en jsonb, rattaché à l'établissement) AVANT d'être supprimées des
-- tables opérationnelles. La remise à zéro opérationnelle est ainsi obtenue
-- sans détruire les documents légalement conservés.
--
-- FICHIERS / STORAGE
-- ------------------
-- Aucune suppression physique d'objet Storage depuis le SQL (aucune policy
-- DELETE sur storage.objects — décision produit 0047/0049). Le registre
-- d'exploitation `establishment_storage_files` de l'établissement cible est
-- retiré par soft delete (deleted_at = now()), ce qui libère le quota ; les
-- chemins concernés sont retournés dans le rapport pour le nettoyage
-- physique via le workflow existant (purge-storage-orphans). Aucun fichier
-- d'un autre établissement n'est jamais référencé ni supprimé.
--
-- SÉCURITÉ
-- --------
-- SECURITY DEFINER, search_path épinglé, double contrôle is_saas_admin(),
-- verrou advisory transactionnel par établissement (anti doubles clics /
-- exécutions simultanées), confirmation par le nom exact de l'établissement,
-- confirmation finale explicite, transaction atomique (tout échec =
-- rollback complet), contrôle de résidus après suppression, journal
-- d'audit complet.
--
-- RLS et triggers de sécurité : JAMAIS désactivés ni contournés.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0. Pré-contrôles (arrêt franc si le schéma de référence est absent)
-- ---------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from information_schema.tables
                  where table_schema='public' and table_name='establishments') then
    raise exception 'ARRÊT reset_compte_pro : table public.establishments absente (0001).';
  end if;
  if not exists (select 1 from information_schema.tables
                  where table_schema='public' and table_name='audit_log') then
    raise exception 'ARRÊT reset_compte_pro : table public.audit_log absente (0001).';
  end if;
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                  where n.nspname='public' and p.proname='is_saas_admin') then
    raise exception 'ARRÊT reset_compte_pro : fonction public.is_saas_admin() absente.';
  end if;
  raise notice 'reset_compte_pro pré-contrôles OK.';
end $$;

-- ---------------------------------------------------------------------
-- 1. Archive sécurisée des documents commerciaux légaux
-- ---------------------------------------------------------------------
create table if not exists public.commercial_documents_archive (
  id                uuid primary key default gen_random_uuid(),
  establishment_id  uuid not null references public.establishments(id) on delete cascade,
  doc_type          text not null check (doc_type in ('invoice','supplier_invoice')),
  doc_id            uuid not null,
  payload           jsonb not null,
  reset_mode        text not null,
  archived_at       timestamptz not null default now(),
  archived_by       uuid,
  unique (doc_type, doc_id)
);

comment on table public.commercial_documents_archive is
  'Archive sécurisée des factures légales (clients et fournisseurs) supprimées par une réinitialisation de compte Pro : conservation légale sans donnée opérationnelle. Lecture réservée au Super Admin.';

create index if not exists commercial_documents_archive_estab_idx
  on public.commercial_documents_archive (establishment_id, doc_type);

alter table public.commercial_documents_archive enable row level security;

drop policy if exists commercial_documents_archive_saas_admin on public.commercial_documents_archive;
create policy commercial_documents_archive_saas_admin
  on public.commercial_documents_archive
  for select
  using (public.is_saas_admin());

-- Moindre privilège : aucun accès anon/authenticated/service_role par défaut.
-- Lecture uniquement pour authenticated ; RLS (is_saas_admin) filtre les lignes.
-- Les insertions d'archivage sont effectuées par la fonction SECURITY DEFINER (owner postgres).
revoke all on table public.commercial_documents_archive from public;
revoke all on table public.commercial_documents_archive from anon;
revoke all on table public.commercial_documents_archive from authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'revoke all on table public.commercial_documents_archive from service_role';
  end if;
end $$;
grant select on table public.commercial_documents_archive to authenticated;

-- ---------------------------------------------------------------------
-- 2. Plan interne (lecture seule) — partagé par l'aperçu et la réinit.
--    Retourne : tables existantes/absentes, comptages ciblés établissement,
--    montants, compteurs de conservation, bloqueurs éventuels.
--    NE ÉCRIT JAMAIS.
-- ---------------------------------------------------------------------
create or replace function public._admin_reset_compte_pro_plan(
  p_establishment_id uuid,
  p_mode            text
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_mode text := coalesce(p_mode, '');
  v_tables text[];
  v_t text;
  v_existe boolean;
  v_colonne integer;
  v_n bigint;
  v_lignes jsonb := '{}'::jsonb;
  v_absentes jsonb := '{}'::jsonb;
  v_bloqueurs jsonb := '[]'::jsonb;
  v_montants jsonb := '{}'::jsonb;
  v_liens jsonb := '{}'::jsonb;
  v_conserves jsonb := '{}'::jsonb;
  v_count bigint;
begin
  -- Listes ordonnées (ordre de suppression respectant les FK RESTRICT).
  -- Mode ventes : les factures légales et les interventions qui référencent
  -- les ventes (FK RESTRICT) sont supprimées STRICTEMENT dans la mesure où
  -- leur sale_id appartient aux ventes de l'établissement cible ; les
  -- factures sont archivées avant suppression (conservation légale).
  if v_mode = 'ventes' then
    v_tables := array['cheque_allocations','client_credit_settlements',
                      'invoices','interventions','payments','sale_items','sales'];
  elsif v_mode = 'stocks' then
    v_tables := array['stock_movements','inventory_counts','product_lots'];
  elsif v_mode = 'documents' then
    v_tables := array[
      'supplier_invoice_status_audit','supplier_invoice_items','supplier_invoice_receptions',
      'supplier_payments','supplier_credit_note_usages','supplier_credit_notes',
      'supplier_return_items','supplier_returns','supplier_delivery_note_items',
      'supplier_delivery_notes','supplier_reception_items','supplier_receptions',
      'supplier_documents','supplier_audit_events','supplier_purchase_request_events',
      'supplier_purchase_request_lines','supplier_purchase_requests',
      'supplier_invoices','invoices','purchase_order_items','purchase_orders',
      'quote_items','quotes','print_jobs'];
  elsif v_mode = 'cheques' then
    v_tables := array['cheque_allocations','cheque_messages','cheque_notifications',
                      'cheque_events','cheques'];
  elsif v_mode = 'complet' then
    v_tables := array[
      'cheque_allocations','cheque_messages','cheque_notifications','cheque_events','cheques',
      'client_credit_settlements',
      'supplier_invoice_status_audit','supplier_invoice_items','supplier_invoice_receptions',
      'supplier_payments','supplier_credit_note_usages','supplier_credit_notes',
      'supplier_return_items','supplier_returns','supplier_delivery_note_items',
      'supplier_delivery_notes','supplier_reception_items','supplier_receptions',
      'supplier_documents','supplier_audit_events','supplier_purchase_request_events',
      'supplier_purchase_request_lines','supplier_purchase_requests',
      'supplier_invoices','invoices','purchase_order_items','purchase_orders',
      'quote_items','quotes','print_jobs',
      'intervention_daily_counters','intervention_time_events','intervention_items','interventions',
      'work_order_tasks','work_orders',
      'payments','sale_items','sales',
      'stock_movements','inventory_counts','product_lots',
      'cash_sessions','expenses','appointments','maintenance_reminders','attendance',
      'client_notifications'];
  else
    raise exception 'MODE_INVALIDE: %', v_mode;
  end if;

  -- Comptage strictement ciblé établissement ; refus si une table de la
  -- liste existe sans colonne establishment_id (périmètre non prouvable).
  foreach v_t in array v_tables loop
    v_existe := to_regclass('public.' || v_t) is not null;
    if not v_existe then
      v_absentes := v_absentes || jsonb_build_object(v_t, 'absente');
      continue;
    end if;
    select count(*) into v_colonne
      from information_schema.columns
     where table_schema='public' and table_name=v_t and column_name='establishment_id';
    if v_colonne = 0 then
      raise exception 'PERIMETRE_NON_PROUVE: table % sans colonne establishment_id', v_t;
    end if;
    execute format('select count(*) from public.%I where establishment_id = $1', v_t)
      into v_n using p_establishment_id;
    v_lignes := v_lignes || jsonb_build_object(v_t, v_n);
  end loop;

  -- Comptages dédiés du mode ventes : périmètre exact des factures légales
  -- et interventions qui référencent les ventes de l'établissement cible
  -- (suppression ciblée + archivage légal des factures).
  if v_mode = 'ventes' then
    if to_regclass('public.invoices') is not null then
      execute $q$ select count(*) from public.invoices i
                   where i.establishment_id = $1
                     and i.sale_id in (select s.id from public.sales s
                                        where s.establishment_id = $1) $q$
        into v_count using p_establishment_id;
      v_liens := v_liens || jsonb_build_object('factures_lien_ventes', v_count);
    end if;
    if to_regclass('public.interventions') is not null then
      execute $q$ select count(*) from public.interventions iv
                   where iv.establishment_id = $1
                     and iv.sale_id in (select s.id from public.sales s
                                        where s.establishment_id = $1) $q$
        into v_count using p_establishment_id;
      v_liens := v_liens || jsonb_build_object('interventions_lien_ventes', v_count);
    end if;
  end if;

  -- Garde-fou relation croisée / incohérence : toute ligne du périmètre cible
  -- qui référence un parent appartenant à un AUTRE établissement prouve une
  -- incohérence de données. On REFUSE (pas de suppression aveugle).
  if to_regclass('public.sale_items') is not null and to_regclass('public.sales') is not null then
    execute $q$ select count(*) from public.sale_items si
                 join public.sales s on s.id = si.sale_id
                where si.establishment_id = $1 and s.establishment_id <> $1 $q$
      into v_count using p_establishment_id;
    if v_count > 0 then
      v_bloqueurs := v_bloqueurs || jsonb_build_object('code','RELATION_CROISEE','detail',
        format('Incohérence détectée : %s ligne(s) de vente de l''établissement cible référencent des ventes d''un autre établissement. Opération refusée.', v_count));
    end if;
  end if;
  if to_regclass('public.payments') is not null and to_regclass('public.sales') is not null then
    execute $q$ select count(*) from public.payments p
                 join public.sales s on s.id = p.sale_id
                where p.establishment_id = $1 and s.establishment_id <> $1 $q$
      into v_count using p_establishment_id;
    if v_count > 0 then
      v_bloqueurs := v_bloqueurs || jsonb_build_object('code','RELATION_CROISEE','detail',
        format('Incohérence détectée : %s paiement(s) de l''établissement cible référencent des ventes d''un autre établissement. Opération refusée.', v_count));
    end if;
  end if;
  if to_regclass('public.invoices') is not null and to_regclass('public.sales') is not null then
    execute $q$ select count(*) from public.invoices i
                 join public.sales s on s.id = i.sale_id
                where i.establishment_id = $1 and s.establishment_id <> $1 $q$
      into v_count using p_establishment_id;
    if v_count > 0 then
      v_bloqueurs := v_bloqueurs || jsonb_build_object('code','RELATION_CROISEE','detail',
        format('Incohérence détectée : %s facture(s) de l''établissement cible référencent des ventes d''un autre établissement. Opération refusée.', v_count));
    end if;
  end if;
  if to_regclass('public.cheque_allocations') is not null and to_regclass('public.cheques') is not null then
    execute $q$ select count(*) from public.cheque_allocations a
                 join public.cheques c on c.id = a.cheque_id
                where a.establishment_id = $1 and c.establishment_id <> $1 $q$
      into v_count using p_establishment_id;
    if v_count > 0 then
      v_bloqueurs := v_bloqueurs || jsonb_build_object('code','RELATION_CROISEE','detail',
        format('Incohérence détectée : allocation(s) de chèque croisant des établissements. Opération refusée.', v_count));
    end if;
  end if;

  -- Montants concernés (même périmètre que l'opération finale).
  if v_mode in ('ventes','complet') then
    if to_regclass('public.sales') is not null then
      execute 'select coalesce(sum(total),0) from public.sales where establishment_id = $1'
        into v_count using p_establishment_id;
      v_montants := v_montants || jsonb_build_object('ca_ventes', v_count);
    end if;
    if to_regclass('public.payments') is not null then
      execute 'select coalesce(sum(amount),0) from public.payments where establishment_id = $1'
        into v_count using p_establishment_id;
      v_montants := v_montants || jsonb_build_object('reglements', v_count);
    end if;
  end if;
  if v_mode in ('cheques','complet') then
    if to_regclass('public.cheques') is not null then
      execute 'select coalesce(sum(amount),0) from public.cheques where establishment_id = $1'
        into v_count using p_establishment_id;
      v_montants := v_montants || jsonb_build_object('montant_cheques', v_count);
    end if;
  end if;
  if v_mode = 'documents' then
    if to_regclass('public.invoices') is not null then
      execute 'select coalesce(sum(total),0) from public.invoices where establishment_id = $1'
        into v_count using p_establishment_id;
      v_montants := v_montants || jsonb_build_object('montant_factures', v_count);
    end if;
  end if;

  -- Preuves de conservation (compteurs avant opération).
  if to_regclass('public.products') is not null then
    execute 'select count(*) from public.products where establishment_id = $1'
      into v_count using p_establishment_id;
    v_conserves := v_conserves || jsonb_build_object('produits', v_count);
  end if;
  if to_regclass('public.clients') is not null then
    execute 'select count(*) from public.clients where establishment_id = $1'
      into v_count using p_establishment_id;
    v_conserves := v_conserves || jsonb_build_object('clients', v_count);
  end if;
  if to_regclass('public.suppliers') is not null then
    execute 'select count(*) from public.suppliers where establishment_id = $1'
      into v_count using p_establishment_id;
    v_conserves := v_conserves || jsonb_build_object('fournisseurs', v_count);
  end if;
  if to_regclass('public.profiles') is not null then
    execute 'select count(*) from public.profiles where establishment_id = $1'
      into v_count using p_establishment_id;
    v_conserves := v_conserves || jsonb_build_object('comptes_utilisateurs', v_count);
  end if;
  if to_regclass('public.subscriptions') is not null then
    execute 'select count(*) from public.subscriptions where establishment_id = $1'
      into v_count using p_establishment_id;
    v_conserves := v_conserves || jsonb_build_object('abonnements', v_count);
  end if;
  if to_regclass('public.permissions') is not null then
    execute 'select count(*) from public.permissions where establishment_id = $1'
      into v_count using p_establishment_id;
    v_conserves := v_conserves || jsonb_build_object('permissions', v_count);
  end if;

  return jsonb_build_object(
    'mode', v_mode,
    'tables', v_tables,
    'lignes', v_lignes,
    'tables_absentes', v_absentes,
    'montants', v_montants,
    'liens', v_liens,
    'bloqueurs', v_bloqueurs,
    'conserves', v_conserves
  );
end;
$$;

revoke all on function public._admin_reset_compte_pro_plan(uuid, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 3. Aperçu (lecture seule) — compteurs serveur pour la prévisualisation
-- ---------------------------------------------------------------------
create or replace function public.admin_reset_establishment_preview(
  p_establishment_id uuid,
  p_mode            text
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_mode text := coalesce(p_mode, '');
  v_est public.establishments%rowtype;
  v_plan jsonb;
  v_lignes jsonb;
  v_fichiers bigint := 0;
begin
  if coalesce(public.is_saas_admin(), false) is not true then
    raise exception 'ACCES_REFUSE: réinitialisation réservée au Super Admin.';
  end if;

  if v_mode not in ('ventes','stocks','documents','cheques','complet') then
    raise exception 'MODE_INVALIDE: %', v_mode;
  end if;

  select * into v_est from public.establishments where id = p_establishment_id;
  if not found then
    raise exception 'ETABLISSEMENT_INTROUVABLE: identifiant inconnu ou falsifié.';
  end if;

  v_plan := public._admin_reset_compte_pro_plan(v_est.id, v_mode);
  v_lignes := coalesce(v_plan->'lignes', '{}'::jsonb);

  -- Fichiers du registre (périmètre par mode), strictement cet établissement.
  if v_mode in ('documents','cheques','complet')
     and to_regclass('public.establishment_storage_files') is not null then
    if v_mode = 'complet' then
      execute $q$select count(*) from public.establishment_storage_files
                  where establishment_id = $1 and deleted_at is null$q$
        into v_fichiers using v_est.id;
    else
      execute $q$select count(*) from public.establishment_storage_files
                  where establishment_id = $1 and deleted_at is null
                    and category = any(string_to_array($2, ','))$q$
        into v_fichiers using v_est.id,
          case v_mode when 'documents' then 'devis,factures,fournisseurs' else 'cheques' end;
    end if;
  end if;

  return jsonb_build_object(
    'ok', true,
    'etablissement', jsonb_build_object('id', v_est.id, 'name', v_est.name, 'slug', v_est.slug),
    'mode', v_mode,
    'compteurs', jsonb_build_object(
      'ventes', coalesce((v_lignes->>'sales')::bigint, 0),
      'lignes_ventes', coalesce((v_lignes->>'sale_items')::bigint, 0),
      'documents', coalesce((v_lignes->>'invoices')::bigint, 0)
                   + coalesce((v_lignes->>'quotes')::bigint, 0)
                   + coalesce((v_lignes->>'purchase_orders')::bigint, 0)
                   + coalesce((v_lignes->>'supplier_invoices')::bigint, 0)
                   + coalesce((v_lignes->>'supplier_delivery_notes')::bigint, 0)
                   + coalesce((v_lignes->>'supplier_credit_notes')::bigint, 0)
                   + coalesce((v_lignes->>'supplier_returns')::bigint, 0),
      'cheques', coalesce((v_lignes->>'cheques')::bigint, 0),
      'mouvements_stock', coalesce((v_lignes->>'stock_movements')::bigint, 0),
      'fichiers', v_fichiers,
      'factures_lien_ventes', coalesce((v_plan->'liens'->>'factures_lien_ventes')::bigint, 0),
      'interventions_lien_ventes', coalesce((v_plan->'liens'->>'interventions_lien_ventes')::bigint, 0)
    ),
    'lignes', v_lignes,
    'liens', coalesce(v_plan->'liens', '{}'::jsonb),
    'tables_absentes', coalesce(v_plan->'tables_absentes', '{}'::jsonb),
    'montants', coalesce(v_plan->'montants', '{}'::jsonb),
    'bloque', jsonb_array_length(coalesce(v_plan->'bloqueurs','[]'::jsonb)) > 0,
    'bloqueurs', coalesce(v_plan->'bloqueurs','[]'::jsonb),
    'conserves', jsonb_build_array(
      'L''établissement et son compte Auto Dyali Pro',
      'Les comptes Managers et Employés',
      'Les rôles et permissions',
      'Le forfait et l''abonnement',
      'Les paramètres généraux',
      'Le catalogue produits (noms, références, codes-barres, prix)',
      'Les catégories',
      'Les clients et les fournisseurs',
      'Les modèles et paramètres des documents',
      'Le journal d''audit administratif'
    ),
    'avertissements', jsonb_build_array(
      'Aucun autre établissement ne sera concerné : chaque suppression est filtrée par l''identifiant unique de cet établissement.',
      case when v_mode in ('documents','complet')
        then 'Les factures (documents légaux) sont archivées de manière sécurisée avant suppression, pour la conservation légale.'
        else 'Cette opération est irréversible et atomique : tout échec entraîne une annulation complète (rollback).'
      end,
      'Les fichiers Storage physiques ne sont pas supprimés par le SQL : leur registre de l''établissement est retiré (quota libéré) et le nettoyage physique suit le workflow existant d''audit des orphelins.'
    )
  );
end;
$$;

revoke all on function public.admin_reset_establishment_preview(uuid, text) from public, anon;
grant execute on function public.admin_reset_establishment_preview(uuid, text) to authenticated;

comment on function public.admin_reset_establishment_preview(uuid, text) is
  'Aperçu LECTURE SEULE de la réinitialisation opérationnelle d''un établissement (compteurs serveur, même périmètre que l''opération finale). Super Admin uniquement.';

-- ---------------------------------------------------------------------
-- 4. Réinitialisation (atomique) — suppression strictement ciblée
-- ---------------------------------------------------------------------
create or replace function public.admin_reset_establishment(
  p_establishment_id uuid,
  p_mode            text,
  p_confirm_name    text,
  p_final_confirm   boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_mode text := coalesce(p_mode, '');
  v_est public.establishments%rowtype;
  v_actor uuid := auth.uid();
  v_actor_name text;
  v_plan jsonb;
  v_tables text[];
  v_t text;
  v_n bigint;
  v_supprime bigint;
  v_avant jsonb := '{}'::jsonb;
  v_apres jsonb := '{}'::jsonb;
  v_suppressions jsonb := '{}'::jsonb;
  v_archives bigint := 0;
  v_fichiers bigint := 0;
  v_conserves_avant jsonb := '{}'::jsonb;
  v_conserves_apres jsonb := '{}'::jsonb;
  v_residu jsonb := '{}'::jsonb;
  v_restaurable text;
begin
  -- 1) Autorisation : Super Admin exclusivement (Managers/Employés/anonymes refusés).
  if coalesce(public.is_saas_admin(), false) is not true then
    raise exception 'ACCES_REFUSE: réinitialisation réservée au Super Admin.';
  end if;

  -- 2) Mode valide.
  if v_mode not in ('ventes','stocks','documents','cheques','complet') then
    raise exception 'MODE_INVALIDE: %', v_mode;
  end if;

  -- 3) Confirmation finale explicite.
  if coalesce(p_final_confirm, false) is not true then
    raise exception 'CONFIRMATION_FINALE_REQUISE.';
  end if;

  -- 4) Verrou anti doubles exécutions / exécutions simultanées
  --    (transactionnel : libéré automatiquement au commit/rollback).
  perform pg_advisory_xact_lock(hashtext('reset_compte_pro:' || p_establishment_id::text));

  -- 5) Établissement cible validé côté serveur (jamais confiance au frontend).
  select * into v_est from public.establishments where id = p_establishment_id;
  if not found then
    raise exception 'ETABLISSEMENT_INTROUVABLE: identifiant inconnu ou falsifié.';
  end if;

  -- 6) Confirmation par le nom exact de l'établissement.
  if btrim(coalesce(p_confirm_name, '')) is distinct from v_est.name then
    raise exception 'NOM_DE_CONFIRMATION_INCORRECT: saisissez le nom exact « % ».', v_est.name;
  end if;

  v_actor_name := (select full_name from public.profiles where id = v_actor);

  -- 7) Plan serveur (comptages + bloqueurs), même périmètre que l'aperçu.
  v_plan := public._admin_reset_compte_pro_plan(v_est.id, v_mode);
  if jsonb_array_length(coalesce(v_plan->'bloqueurs','[]'::jsonb)) > 0 then
    raise exception 'PERIMETRE_NON_PROUVE: %', (v_plan->'bloqueurs'->0->>'detail');
  end if;
  v_avant := coalesce(v_plan->'lignes', '{}'::jsonb);
  v_conserves_avant := coalesce(v_plan->'conserves', '{}'::jsonb);
  v_tables := array(select jsonb_array_elements_text(coalesce(v_plan->'tables','[]'::jsonb)));

  -- 8) Archivage sécurisé des documents légaux AVANT suppression.
  --    Mode ventes : seules les factures référencant les ventes cibles sont
  --    archivées puis retirées (périmètre prouvé sale_id par sale_id).
  if v_mode in ('documents','complet','ventes') then
    if to_regclass('public.invoices') is not null
       and jsonb_exists(v_avant, 'invoices') and (v_avant->>'invoices')::bigint > 0 then
      if v_mode = 'ventes' then
        insert into public.commercial_documents_archive
          (establishment_id, doc_type, doc_id, payload, reset_mode, archived_by)
        select v_est.id, 'invoice', i.id, to_jsonb(i), v_mode, v_actor
          from public.invoices i
         where i.establishment_id = v_est.id
           and i.sale_id in (select s.id from public.sales s
                              where s.establishment_id = v_est.id)
        on conflict (doc_type, doc_id) do nothing;
      else
        insert into public.commercial_documents_archive
          (establishment_id, doc_type, doc_id, payload, reset_mode, archived_by)
        select v_est.id, 'invoice', i.id, to_jsonb(i), v_mode, v_actor
          from public.invoices i
         where i.establishment_id = v_est.id
        on conflict (doc_type, doc_id) do nothing;
      end if;
      get diagnostics v_n = row_count;
      v_archives := v_archives + v_n;
    end if;
    if to_regclass('public.supplier_invoices') is not null
       and jsonb_exists(v_avant, 'supplier_invoices') and (v_avant->>'supplier_invoices')::bigint > 0 then
      insert into public.commercial_documents_archive
        (establishment_id, doc_type, doc_id, payload, reset_mode, archived_by)
      select v_est.id, 'supplier_invoice', si.id, to_jsonb(si), v_mode, v_actor
        from public.supplier_invoices si
       where si.establishment_id = v_est.id
      on conflict (doc_type, doc_id) do nothing;
      get diagnostics v_n = row_count;
      v_archives := v_archives + v_n;
    end if;
  end if;

  -- 9) Suppressions — CHAQUE requête est filtrée par establishment_id.
  --    L'ordre du plan respecte les contraintes de clés étrangères
  --    (RESTRICT traités avant leur parent ; cascades tenant-scoped).
  foreach v_t in array v_tables loop
    continue when to_regclass('public.' || v_t) is null; -- table absente : ignorée
    if v_mode = 'ventes' and (v_t = 'invoices' or v_t = 'interventions') then
      -- Périmètre strictement prouvé : uniquement les lignes qui référencent
      -- les ventes de l'établissement cible (FK RESTRICT de ces tables vers
      -- sales). Toute ligne de cette table rattachée à un AUTRE établissement
      -- (donnée incohérente) sera détectée par le contrôle de résidus.
      execute format(
        'delete from public.%I where establishment_id = $1 and sale_id in (select s.id from public.sales s where s.establishment_id = $1)',
        v_t
      ) using v_est.id;
    else
      execute format('delete from public.%I where establishment_id = $1', v_t)
        using v_est.id;
    end if;
    get diagnostics v_supprime = row_count;
    if v_supprime > 0 then
      v_suppressions := v_suppressions || jsonb_build_object(v_t, v_supprime);
    end if;
  end loop;

  -- 10) Remise à zéro des compteurs opérationnels ciblés.
  if v_mode in ('stocks','complet') and to_regclass('public.products') is not null then
    execute 'update public.products set stock = 0 where establishment_id = $1' using v_est.id;
  end if;
  if v_mode in ('ventes','complet') and to_regclass('public.clients') is not null then
    -- Créances opérationnelles : toutes les ventes étant supprimées, les
    -- soldes clients de CET établissement reviennent à zéro.
    execute 'update public.clients set balance_due = 0 where establishment_id = $1' using v_est.id;
  end if;
  if v_mode = 'complet' and to_regclass('public.suppliers') is not null then
    execute 'update public.suppliers set balance_due = 0 where establishment_id = $1' using v_est.id;
  end if;

  -- 11) Registre des fichiers : soft delete ciblé (quota libéré, traçabilité).
  if v_mode in ('documents','cheques','complet')
     and to_regclass('public.establishment_storage_files') is not null then
    if v_mode = 'complet' then
      execute $q$ update public.establishment_storage_files
                    set deleted_at = now()
                  where establishment_id = $1 and deleted_at is null $q$
        using v_est.id;
    else
      v_restaurable := case v_mode when 'documents' then 'devis,factures,fournisseurs'
                                   else 'cheques' end;
      execute $q$ update public.establishment_storage_files
                    set deleted_at = now()
                  where establishment_id = $1 and deleted_at is null
                    and category = any(string_to_array($2, ',')) $q$
        using v_est.id, v_restaurable;
    end if;
    get diagnostics v_fichiers = row_count;
  end if;

  -- 12) Contrôle de résidus : preuve que le périmètre est entièrement vidé.
  --     Tout résidu = échec = rollback complet de la transaction.
  foreach v_t in array v_tables loop
    continue when to_regclass('public.' || v_t) is null;
    execute format('select count(*) from public.%I where establishment_id = $1', v_t)
      into v_n using v_est.id;
    if v_n > 0 then
      v_residu := v_residu || jsonb_build_object(v_t, v_n);
    end if;
  end loop;
  if v_residu <> '{}'::jsonb then
    raise exception 'RESIDUS_DETECTION: suppression incomplète % — rollback.', v_residu::text;
  end if;

  -- 13) Compteurs APRÈS (même périmètre) + preuves de conservation.
  v_plan := public._admin_reset_compte_pro_plan(v_est.id, v_mode);
  v_apres := coalesce(v_plan->'lignes', '{}'::jsonb);
  v_conserves_apres := coalesce(v_plan->'conserves', '{}'::jsonb);

  -- 14) Journal d'audit administratif (conservé, jamais supprimé).
  insert into public.audit_log (establishment_id, actor_id, action, entity, entity_id, payload_json)
  values (
    v_est.id, v_actor, 'reset_establishment_operations', 'establishment', v_est.id,
    jsonb_build_object(
      'super_admin', jsonb_build_object('id', v_actor, 'full_name', v_actor_name),
      'etablissement_id', v_est.id,
      'etablissement_nom', v_est.name,
      'type_reinitialisation', v_mode,
      'date', now(),
      'avant', v_avant,
      'suppressions', v_suppressions,
      'apres', v_apres,
      'documents_archivees', v_archives,
      'fichiers_registre_retires', v_fichiers,
      'conserves_avant', v_conserves_avant,
      'conserves_apres', v_conserves_apres,
      'resultat', 'ok'
    )
  );

  return jsonb_build_object(
    'ok', true,
    'mode', v_mode,
    'etablissement', jsonb_build_object('id', v_est.id, 'name', v_est.name),
    'avant', v_avant,
    'suppressions', v_suppressions,
    'apres', v_apres,
    'documents_archivees', v_archives,
    'fichiers_registre_retires', v_fichiers,
    'stock_remis_a_zero', v_mode in ('stocks','complet'),
    'conserves_avant', v_conserves_avant,
    'conserves_apres', v_conserves_apres,
    'executed_at', now(),
    'executed_by', v_actor
  );
end;
$$;

revoke all on function public.admin_reset_establishment(uuid, text, text, boolean) from public, anon;
grant execute on function public.admin_reset_establishment(uuid, text, text, boolean) to authenticated;

comment on function public.admin_reset_establishment(uuid, text, text, boolean) is
  'Réinitialise les données opérationnelles d''UN SEUL établissement (modes : ventes|stocks|documents|cheques|complet). Isolation absolue : chaque suppression est filtrée par establishment_id. Super Admin uniquement, confirmation par nom exact + confirmation finale, atomique (rollback complet en cas d''échec), journalisée. Les factures légales sont archivées avant suppression.';

-- ---------------------------------------------------------------------
-- 15. Vérification finale (lecture seule)
-- ---------------------------------------------------------------------
do $$
declare v_fonctions integer;
begin
  select count(*) into v_fonctions
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname in ('admin_reset_establishment_preview','admin_reset_establishment',
                       '_admin_reset_compte_pro_plan');
  if v_fonctions <> 3 then
    raise exception 'reset_compte_pro : création incomplète (%)', v_fonctions;
  end if;
  raise notice 'reset_compte_pro : 3 fonctions créées, archive légale prête.';
end $$;

-- =====================================================================
-- RETOUR ARRIÈRE (préparé, à exécuter manuellement si nécessaire) :
--
-- drop function if exists public.admin_reset_establishment(uuid, text, text, boolean);
-- drop function if exists public.admin_reset_establishment_preview(uuid, text);
-- drop function if exists public._admin_reset_compte_pro_plan(uuid, text);
-- drop table if exists public.commercial_documents_archive;
-- (Aucune donnée existante n'est altérée par la migration elle-même.)
-- =====================================================================
-- FIN 20261231100000_reset_compte_pro.sql
