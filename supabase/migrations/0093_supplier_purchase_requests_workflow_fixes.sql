-- AUTO DYALI — 0093 : Corrections du workflow des demandes d'achat fournisseur
-- STATUT : PRÉPARÉE — À APPLIQUER UNIQUEMENT SUR STAGING (autorisation mission).
--          Production : appliquer séparément, après GO explicite.
-- Dépend : 0092 (tables supplier_purchase_requests / _lines / _events, RPC d'origine).
-- Non destructive : create or replace function + 1 nouvelle fonction +
-- drop/create de creer_demande_achat (même signature par types, aucun objet
-- ni donnée supprimé — seul le nom du paramètre p_lines est corrigé en p_lignes).
--
-- CORRECTIONS (défauts vérifiés sur la base STAGING réelle) :
--  1. convertir_demande_en_commande : l'INSERT vers purchase_order_items ciblait
--     9 colonnes avec 10 valeurs ET référencait des colonnes inexistantes
--     (kind, discount_pct, tva_pct — purchase_order_items ne possède que :
--     id, establishment_id, purchase_order_id, product_id, label, quantity,
--     received_quantity, unit_price). La conversion échouait systématiquement.
--  2. convertir_demande_en_commande : ne passait pas le statut de la demande à
--     'convertie' (elle restait 'validee' indéfiniment après conversion).
--  3. refuser_demande_achat : exigeait le statut 'demandee', or AUCUNE fonction
--     ne produisait ce statut (création = 'brouillon', validation = 'brouillon'
--     → 'validee') : le refus était inaccessible. Accepte désormais
--     'brouillon' ou 'demandee'.
--  4. valider_demande_achat : n'acceptait que 'brouillon' et autorisait
--     l'auto-validation par le demandeur (employé). Désormais : 'brouillon' ou
--     'demandee', et Manager/saas_admin uniquement (règle métier P1.1
--     « validation Manager »). L'événement journalise le statut d'origine réel.
--  5. convertir_demande_en_commande : réservé Manager/saas_admin (cohérence
--     avec la validation ; un employé ne convertit pas une demande validée).
--
-- AJOUT :
--  6. soumettre_demande_achat(p_request_id) : transition « brouillon » →
--     « demandee », réservée au demandeur ou à un Manager, avec événement
--     d'audit « soumission ». C'est cette soumission qui rend la demande
--     visible/traitable par le Manager dans le workflow cible.
--  7. convertir_demande_en_commande : erreur claire « un fournisseur est
--     requis » au lieu de la violation NOT NULL brute de
--     purchase_orders.supplier_id (défaut découvert par test réel STAGING).
--  8. affecter_fournisseur_demande(p_request_id, p_supplier_id) : nouvelle
--     RPC d'affectation d'un fournisseur (doit appartenir au même
--     établissement), réservée au demandeur ou au Manager, avec journal
--     d'audit « affectation_fournisseur ». Elle débloque la conversion des
--     demandes créées « sans fournisseur prédéfini ».
--
-- REVUE FINALE AVANT GO PRODUCTION (sections 9 à 12 + modifs in-place) :
--  9. compute_request_total : arrondi PAR LIGNE (convention exacte des
--     creer_bon_commande / creer_commande_directe existants) pour que
--     total de la demande == total du BC au centime ; RÉVOCATION COMPLÈTE
--     de l'EXECUTE (public, anon, authenticated, service_role) pour cette
--     fonction interne sans garde d'établissement (ACL auparavant ouverte :
--     =X / anon=X / authenticated=X / service_role=X) → fuite de totaux
--     inter-établissements via PostgREST. Aucun appel applicatif.
-- 10. annuler_demande_achat : recréée avec VERROU LIGNE (FOR UPDATE),
--     corps métier identique à 0092.
-- 11. CONCURRENCE : SELECT ... FOR UPDATE dans soumettre / valider / refuser
--     / convertir / affecter / annuler — sous READ COMMITTED, l'appel
--     concurrent attend le verrou puis relit l'état validé et échoue sur
--     le garde de statut (au lieu de doubler l'effet : deux BC, événements
--     dupliqués, annulation après conversion).
-- 12. CRÉER : verrou advisoire + DÉDUPLICATION (brouillon identique même
--     demandeur/sujet < 15 s retourné tel quel avec « deduplicated: true »,
--     sans insertion). Signature et schéma inchangés.

begin;

-- ---------------------------------------------------------------------
-- 1. NOUVELLE RPC : soumettre une demande (brouillon → demandee)
-- ---------------------------------------------------------------------
create or replace function public.soumettre_demande_achat(
  p_request_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_establishment_id uuid;
  v_requester_id     uuid;
  v_status           text;
  v_actor_id         uuid := auth.uid();
  v_actor_role       text;
begin
  -- 0093-R1 : verrou ligne — sérialise les actions concurrentes sur la même
  -- demande (le second appel relit l'état validé et échoue sur les gardes).
  select establishment_id, requester_id, status
  into v_establishment_id, v_requester_id, v_status
  from public.supplier_purchase_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'Demande d''achat introuvable.';
  end if;

  if v_establishment_id is distinct from public.current_establishment_id() then
    raise exception 'Accès refusé : demande appartenant à un autre établissement.';
  end if;

  select role into v_actor_role
  from public.profiles
  where id = v_actor_id;

  -- Le demandeur lui-même ou un Manager/saas_admin peut soumettre
  if v_actor_id <> v_requester_id and (v_actor_role is null or v_actor_role not in ('manager','saas_admin')) then
    raise exception 'Seul le demandeur ou un Manager peut soumettre cette demande.';
  end if;

  if v_status <> 'brouillon' then
    raise exception 'Une demande ne peut être soumise que depuis l''état "brouillon" (actuel : %).', v_status;
  end if;

  update public.supplier_purchase_requests
  set status = 'demandee', updated_at = now()
  where id = p_request_id;

  insert into public.supplier_purchase_request_events (
    establishment_id, request_id, actor_id, event_type, from_status, to_status, payload, created_at
  ) values (
    v_establishment_id, p_request_id, v_actor_id,
    'soumission', 'brouillon', 'demandee',
    '{}'::jsonb,
    now()
  );

  return jsonb_build_object(
    'ok', true,
    'request_id', p_request_id,
    'status', 'demandee'
  );
end;
$$;

revoke all on function public.soumettre_demande_achat(uuid) from public;
revoke execute on function public.soumettre_demande_achat(uuid) from anon;
grant execute on function public.soumettre_demande_achat(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 2. VALIDATION : brouillon OU demandee, Manager/saas_admin uniquement
-- ---------------------------------------------------------------------
create or replace function public.valider_demande_achat(
  p_request_id uuid,
  p_motif      text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_establishment_id uuid;
  v_status           text;
  v_actor_id         uuid := auth.uid();
  v_actor_role       text;
begin
  -- 0093-R1 : verrou ligne (valider ET refuser — motif identique)
  select establishment_id, status
  into v_establishment_id, v_status
  from public.supplier_purchase_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'Demande d''achat introuvable.';
  end if;

  if v_establishment_id is distinct from public.current_establishment_id() then
    raise exception 'Accès refusé : demande appartenant à un autre établissement.';
  end if;

  select role into v_actor_role
  from public.profiles
  where id = v_actor_id;

  -- 0093 : validation réservée Manager/saas_admin (pas d'auto-validation par un employé)
  if v_actor_role is null or v_actor_role not in ('manager','saas_admin') then
    raise exception 'Seul un Manager peut valider une demande d''achat.';
  end if;

  -- 0093 : accepté depuis 'brouillon' (validation directe par le Manager)
  --        ou 'demandee' (après soumission)
  if v_status not in ('brouillon','demandee') then
    raise exception 'Une demande ne peut être validée que depuis "brouillon" ou "demandee" (actuel : %).', v_status;
  end if;

  update public.supplier_purchase_requests
  set status = 'validee', validated_by = v_actor_id, validated_at = now(), updated_at = now()
  where id = p_request_id;

  insert into public.supplier_purchase_request_events (
    establishment_id, request_id, actor_id, event_type, from_status, to_status, payload, created_at
  ) values (
    v_establishment_id, p_request_id, v_actor_id,
    'validation', v_status, 'validee',
    jsonb_build_object('motif', coalesce(p_motif, '')),
    now()
  );

  return jsonb_build_object(
    'ok', true,
    'request_id', p_request_id,
    'status', 'validee'
  );
end;
$$;

revoke all on function public.valider_demande_achat(uuid, text) from public;
revoke execute on function public.valider_demande_achat(uuid, text) from anon;
grant execute on function public.valider_demande_achat(uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- 3. REFUS : brouillon OU demandee, Manager/saas_admin, motif obligatoire
-- ---------------------------------------------------------------------
create or replace function public.refuser_demande_achat(
  p_request_id uuid,
  p_motif      text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_establishment_id uuid;
  v_status           text;
  v_actor_id         uuid := auth.uid();
  v_actor_role       text;
begin
  -- 0093-R1 : verrou ligne (valider ET refuser — motif identique)
  select establishment_id, status
  into v_establishment_id, v_status
  from public.supplier_purchase_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'Demande d''achat introuvable.';
  end if;

  if v_establishment_id is distinct from public.current_establishment_id() then
    raise exception 'Accès refusé : demande appartenant à un autre établissement.';
  end if;

  select role into v_actor_role
  from public.profiles
  where id = v_actor_id;

  if v_actor_role is null or v_actor_role not in ('manager','saas_admin') then
    raise exception 'Seul un Manager peut refuser une demande d''achat.';
  end if;

  -- 0093 : 'demandee' seul était exigé alors qu'aucune soumission n'existait ;
  --        le refus fonctionne désormais depuis 'brouillon' ou 'demandee'.
  if v_status not in ('brouillon','demandee') then
    raise exception 'Une demande ne peut être refusée que depuis "brouillon" ou "demandee" (actuel : %).', v_status;
  end if;

  if p_motif is null or trim(p_motif) = '' then
    raise exception 'Un motif de refus est obligatoire.';
  end if;

  update public.supplier_purchase_requests
  set status = 'refusee', refusal_reason = trim(p_motif), updated_at = now()
  where id = p_request_id;

  insert into public.supplier_purchase_request_events (
    establishment_id, request_id, actor_id, event_type, from_status, to_status, payload, created_at
  ) values (
    v_establishment_id, p_request_id, v_actor_id,
    'refus', v_status, 'refusee',
    jsonb_build_object('motif', trim(p_motif)),
    now()
  );

  return jsonb_build_object(
    'ok', true,
    'request_id', p_request_id,
    'status', 'refusee'
  );
end;
$$;

revoke all on function public.refuser_demande_achat(uuid, text) from public;
revoke execute on function public.refuser_demande_achat(uuid, text) from anon;
grant execute on function public.refuser_demande_achat(uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- 4. CONVERSION EN BON DE COMMANDE : INSERT corrigé + statut 'convertie'
--    + réservé Manager/saas_admin
-- ---------------------------------------------------------------------
create or replace function public.convertir_demande_en_commande(
  p_request_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_establishment_id uuid;
  v_requester_id     uuid;
  v_supplier_id      uuid;
  v_status           text;
  v_total            numeric(12,2);
  v_actor_id         uuid := auth.uid();
  v_actor_role       text;
  v_po_id            uuid;
  v_reference        text;
  v_ref_attempts     int := 0;
begin
  -- 0093-R1 : verrou ligne — DEUX conversions simultanées ne peuvent plus
  -- lire « validee + converted_to_po_id null » toutes les deux : la seconde
  -- attend, relit l'état « convertie » et échoue sur le garde dédié.
  select establishment_id, requester_id, supplier_id, status, total_amount
  into v_establishment_id, v_requester_id, v_supplier_id, v_status, v_total
  from public.supplier_purchase_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'Demande d''achat introuvable.';
  end if;

  if v_establishment_id is distinct from public.current_establishment_id() then
    raise exception 'Accès refusé : demande appartenant à un autre établissement.';
  end if;

  -- 0093 : conversion réservée Manager/saas_admin
  select role into v_actor_role
  from public.profiles
  where id = v_actor_id;

  if v_actor_role is null or v_actor_role not in ('manager','saas_admin') then
    raise exception 'Seul un Manager peut convertir une demande en bon de commande.';
  end if;

  if v_status <> 'validee' then
    raise exception 'Seule une demande validée peut être convertie en commande (actuel : %).', v_status;
  end if;

  -- 0093 : purchase_orders.supplier_id est NOT NULL (contrainte existante du
  -- schéma) alors qu'une demande peut être créée « sans fournisseur prédéfini ».
  -- Découvert par test réel (ERROR 23502 brute). On remplace la violation SQL
  -- par une erreur claire et actionnable ; l'affectation passe par la RPC
  -- affecter_fournisseur_demande (section 8).
  if v_supplier_id is null then
    raise exception 'Un fournisseur est requis pour convertir la demande en bon de commande. Affectez d''abord un fournisseur à la demande.';
  end if;

  -- Empêcher la conversion multiple
  if exists (
    select 1 from public.supplier_purchase_requests r2
    where r2.converted_to_po_id is not null
      and r2.id = p_request_id
  ) then
    raise exception 'Cette demande a déjà été convertie en commande.';
  end if;

  -- 0093-R2 : total du BC recalculé par la fonction UNIQUE compute_request_total
  -- (arrondi par ligne — convention exacte des creer_bon_commande /
  -- creer_commande_directe existants). Garantit : total de la demande ==
  -- total du BC au centime, quelles que soient remise et TVA des lignes.
  select public.compute_request_total(p_request_id) into v_total;

  -- 0093-R2 : référence au format CONVENTIONNEL existant (BC-AAAA-NNNNN,
  -- 5 chiffres comme creer_bon_commande) avec boucle anti-collision sur
  -- UNIQUE (establishment_id, reference) — l'ancienne version 4 chiffres
  -- sans garde pouvait entrer en collision (et échouer brutalement).
  loop
    select 'BC-' || to_char(now(), 'YYYY') || '-' || lpad((floor(random()*100000))::int::text, 5, '0')
    into v_reference;
    if not exists (
      select 1 from public.purchase_orders po
      where po.establishment_id = v_establishment_id
        and po.reference = v_reference
    ) then
      exit;
    end if;
    v_ref_attempts := v_ref_attempts + 1;
    if v_ref_attempts > 10 then
      raise exception 'Référence du bon de commande impossible à générer (collisions répétées). Réessayez.';
    end if;
  end loop;

  -- Commande fournisseur (brouillon ; le flux réception existant prend le relais)
  -- 0093-R3 (correctif Production) : la colonne order_kind N'EXISTE PAS dans
  -- purchase_orders en Production (elle n'existe qu'en Staging : divergence de
  -- schéma héritée de 0092, jamais exercée en Production car 0 BC). Le flux BC
  -- existant creer_bon_commande n'insère PAS order_kind non plus — c'est la
  -- convention Production. On omet donc order_kind : en Staging le défaut de
  -- colonne ('bon_commande') s'applique, en Production la colonne absente n'est
  -- pas renseignée. Statut enum 'draft' explicite conservé (colonne presente
  -- dans les deux schémas).
  insert into public.purchase_orders (
    establishment_id, supplier_id, reference, status, ordered_at,
    expected_at, total_amount, paid_amount, created_by
  ) values (
    v_establishment_id, v_supplier_id, v_reference, 'draft'::public.po_status, now(),
    now() + interval '7 days', v_total, 0, v_actor_id
  ) returning id into v_po_id;

  -- 0093 : INSERT corrigé — purchase_order_items ne possède ni kind,
  -- ni discount_pct, ni tva_pct (vérifié en base STAGING).
  -- 0093-R2 : unit_price du BC = PRIX NET DE REMISE
  -- round(unit_price × (1 − discount_pct/100), 2) — convention EXACTE de
  -- creer_bon_commande / creer_commande_directe. La TVA par ligne n'existe
  -- pas dans le schéma BC (comme dans le flux existant) : elle est portée
  -- par le total_amount TTC de l'en-tête.
  insert into public.purchase_order_items (
    establishment_id, purchase_order_id, product_id, label, quantity,
    received_quantity, unit_price
  )
  select
    establishment_id, v_po_id, product_id, label, quantity,
    0, round(unit_price * (1 - discount_pct / 100), 2)
  from public.supplier_purchase_request_lines
  where request_id = p_request_id;

  -- 0093 : marque réellement la demande comme convertie
  update public.supplier_purchase_requests
  set status = 'convertie', converted_to_po_id = v_po_id, updated_at = now()
  where id = p_request_id;

  insert into public.supplier_purchase_request_events (
    establishment_id, request_id, actor_id, event_type, from_status, to_status, payload, created_at
  ) values (
    v_establishment_id, p_request_id, v_actor_id,
    'conversion', 'validee', 'convertie',
    jsonb_build_object('commande_id', v_po_id, 'reference', v_reference),
    now()
  );

  return jsonb_build_object(
    'ok', true,
    'request_id', p_request_id,
    'commande_id', v_po_id,
    'reference', v_reference,
    'status', 'convertie',
    'po_status', 'draft',
    'total_amount', v_total
  );

exception
  -- 0093-R2 : filet final si collision de référence malgré la boucle
  -- (convention creer_bon_commande) — message clair plutôt qu'erreur SQL brute.
  when unique_violation then
    raise exception 'Référence % déjà utilisée pour cet établissement. Réessayez la conversion.', v_reference;
end;
$$;

revoke all on function public.convertir_demande_en_commande(uuid) from public;
revoke execute on function public.convertir_demande_en_commande(uuid) from anon;
grant execute on function public.convertir_demande_en_commande(uuid) to authenticated;

-- annuler_demande_achat : inchangé (déjà correct en base).
-- creer_demande_achat : recréé en section 7 (correctif de dérive de schema).


-- ---------------------------------------------------------------------
-- 7. CORRECTIF BUG 0092 : nom de paramètre de creer_demande_achat
--    (vérifié en base STAGING : la version déployée est IDENTIQUE au fichier
--    0092 du dépôt — ce n'est pas une dérive, c'est le fichier 0092 lui-même
--    qui est incohérent : il déclare le paramètre « p_lines » alors que le
--    corps de la fonction, l'appel PostgREST du module UI (p_lignes) et la
--    documentation utilisent « p_lignes ») :
--      ERROR 42703: column "p_lignes" does not exist
--    → creer_demande_achat échouait à CHAQUE exécution, et l'appel UI avec
--      p_lignes était impossible (paramètre introuvable côté PostgREST).
--    Correction : DROP puis recréation avec le paramètre « p_lignes ».
--    Corps inchangé. Le DROP est indispensable : PostgreSQL interdit de
--    renommer un paramètre d'entrée via CREATE OR REPLACE FUNCTION
--    (erreur « cannot change name of input parameter »). La signature par
--    TYPES étant identique (uuid, text, text, text, jsonb), aucun autre
--    objet n'est affecté : seule la fonction est remplacée, aucune donnée.
--    Le fichier 0092 n'est pas modifié (migration historique déjà appliquée
--    sur STAGING et Production) ; une installation fraîche obtient la version
--    corrigée car 0093 s'applique après 0092.
--    Aucun appelant de « p_lines » n'existe dans le dépôt (vérifié : seul
--    suppliers-module.tsx utilise p_lines, pour d'autres RPC existantes).
-- ---------------------------------------------------------------------
drop function if exists public.creer_demande_achat(uuid, text, text, text, jsonb);

create or replace function public.creer_demande_achat(
  p_supplier_id    uuid,
  p_subject        text,
  p_urgency        text,
  p_notes          text,
  p_lignes         jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_establishment_id uuid;
  v_request_id       uuid;
  v_request_key      text;
  v_requester_id     uuid := auth.uid();
  v_total            numeric(12,2) := 0;
  v_line             record;
  v_existing_id      uuid;
  v_existing_key     text;
  v_existing_total   numeric(12,2);
begin
  -- Récupérer l'établissement de l'acteur courant
  select establishment_id into v_establishment_id
  from public.profiles
  where id = v_requester_id;

  if v_establishment_id is null then
    raise exception 'Utilisateur non rattaché à un établissement.';
  end if;

  -- Urgence par défaut si non fournie
  if p_urgency is null or trim(p_urgency) = '' then
    p_urgency := 'normale';
  end if;

  -- 0093-R4 : verrou advisoire transactionnel — sérialise les créations
  -- concurrentes identiques (même établissement + demandeur + sujet) :
  -- impossible que deux double-clics simultaneous passent tous les deux
  -- le contrôle de déduplication ci-dessous.
  perform pg_advisory_xact_lock(
    hashtext(v_establishment_id::text || coalesce(p_subject, '') || v_requester_id::text)
  );

  -- 0093-R4 : DÉDUPLICATION réelle — une demande « brouillon » identique
  -- (même demandeur + même sujet) créée il y a moins de 15 secondes est
  -- RETOURNÉE (idempotence), sans double insertion. Aucune modification
  -- de signature ni de schéma. Conséquence assumée : deux créations
  -- rigoureusement identiques en moins de 15 secondes sont fusionnées
  -- (cas réel : double-clic / multi-onglets) ; l'indicateur
  -- « deduplicated: true » permet à l'UI d'en informer l'utilisateur.
  select r.id, r.request_key, r.total_amount
  into v_existing_id, v_existing_key, v_existing_total
  from public.supplier_purchase_requests r
  where r.establishment_id = v_establishment_id
    and r.requester_id = v_requester_id
    and r.subject = p_subject
    and r.status = 'brouillon'
    and r.created_at > now() - interval '15 seconds'
  order by r.created_at desc
  limit 1;

  if v_existing_id is not null then
    return jsonb_build_object(
      'ok', true,
      'request_id', v_existing_id,
      'request_key', v_existing_key,
      'status', 'brouillon',
      'total_amount', v_existing_total,
      'deduplicated', true
    );
  end if;

  -- Clé d'idempotence : hash aléatoire unique (la désambiguïsation métier
  -- est assurée par la déduplication ci-dessus ; request_key n'est qu'une
  -- référence d'affichage, elle ne doit JAMAIS entrer en collision —
  -- l'ancienne formule basée sur extract(epoch) secondes pouvait heurter la
  -- contrainte UNIQUE request_key pour deux créations dans la même seconde
  -- après sortie de la fenêtre de dedup).
  select md5(v_establishment_id::text || p_subject || v_requester_id::text || gen_random_uuid()::text || clock_timestamp()::text)
  into v_request_key;

  -- Créer l'en-tête de la demande (brouillon par défaut)
  insert into public.supplier_purchase_requests (
    establishment_id, requester_id, supplier_id, request_key,
    status, subject, urgency, notes, total_amount, created_at, updated_at
  ) values (
    v_establishment_id, v_requester_id, p_supplier_id, v_request_key,
    'brouillon', p_subject, p_urgency, p_notes, 0, now(), now()
  ) returning id into v_request_id;

  -- Insérer les lignes
  for v_line in
    select
      (elem->>'label')::text as label,
      (elem->>'kind')::text as kind,
      (elem->>'product_id')::uuid as product_id,
      (elem->>'quantity')::numeric as quantity,
      (elem->>'unit_price')::numeric as unit_price,
      (elem->>'discount_pct')::numeric as discount_pct,
      (elem->>'tva_pct')::numeric as tva_pct
    from jsonb_array_elements(p_lignes) as elem
  loop
    if v_line.label is null or trim(v_line.label) = '' then
      continue;
    end if;

    if v_line.product_id is not null then
      -- Vérifier que le produit appartient à l'établissement
      if not exists (
        select 1 from public.products
        where id = v_line.product_id
          and establishment_id = v_establishment_id
      ) then
        raise exception 'Produit % introuvable ou hors établissement.', v_line.product_id;
      end if;
    end if;

    insert into public.supplier_purchase_request_lines (
      establishment_id, request_id, product_id, kind, label,
      quantity, unit_price, discount_pct, tva_pct
    ) values (
      v_establishment_id, v_request_id, v_line.product_id,
      coalesce(v_line.kind, 'product'), v_line.label,
      coalesce(v_line.quantity, 1), coalesce(v_line.unit_price, 0),
      coalesce(v_line.discount_pct, 0), coalesce(v_line.tva_pct, 0)
    );
  end loop;

  -- Recalculer le total
  select public.compute_request_total(v_request_id) into v_total;

  update public.supplier_purchase_requests
  set total_amount = v_total, updated_at = now()
  where id = v_request_id;

  -- Événement de création
  insert into public.supplier_purchase_request_events (
    establishment_id, request_id, actor_id, event_type, from_status, to_status, payload, created_at
  ) values (
    v_establishment_id, v_request_id, v_requester_id,
    'creation', null, 'brouillon',
    jsonb_build_object('subject', p_subject, 'urgency', p_urgency, 'total_amount', v_total),
    now()
  );

  return jsonb_build_object(
    'ok', true,
    'request_id', v_request_id,
    'request_key', v_request_key,
    'status', 'brouillon',
    'total_amount', v_total
  );
end;
$$;

revoke all on function public.creer_demande_achat(uuid, text, text, text, jsonb) from public;
revoke execute on function public.creer_demande_achat(uuid, text, text, text, jsonb) from anon;
grant execute on function public.creer_demande_achat(uuid, text, text, text, jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- 8. NOUVELLE RPC : affecter un fournisseur à une demande
--    (découverte par test réel : une demande créée « sans fournisseur
--    prédéfini » ne peut pas être convertie en BC car purchase_orders
--    .supplier_id est NOT NULL. Cette RPC permet d'affecter un
--    fournisseur avant conversion, avec vérification qu'il appartient
--    au même établissement, et journalisation de l'affectation.)
-- ---------------------------------------------------------------------
create or replace function public.affecter_fournisseur_demande(
  p_request_id   uuid,
  p_supplier_id  uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_establishment_id uuid;
  v_requester_id     uuid;
  v_status           text;
  v_old_supplier_id  uuid;
  v_actor_id         uuid := auth.uid();
  v_actor_role       text;
  v_supplier_name    text;
begin
  -- 0093-R1 : verrou ligne
  select establishment_id, requester_id, status, supplier_id
  into v_establishment_id, v_requester_id, v_status, v_old_supplier_id
  from public.supplier_purchase_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'Demande d''achat introuvable.';
  end if;

  if v_establishment_id is distinct from public.current_establishment_id() then
    raise exception 'Accès refusé : demande appartenant à un autre établissement.';
  end if;

  select role into v_actor_role
  from public.profiles
  where id = v_actor_id;

  -- Le demandeur lui-même ou un Manager/saas_admin
  if v_actor_id <> v_requester_id and (v_actor_role is null or v_actor_role not in ('manager','saas_admin')) then
    raise exception 'Seul le demandeur ou un Manager peut affecter un fournisseur.';
  end if;

  -- Affectation possible tant que la demande n'est pas finalisée
  if v_status not in ('brouillon','demandee','validee') then
    raise exception 'Le fournisseur ne peut être affecté que depuis "brouillon", "demandee" ou "validee" (actuel : %).', v_status;
  end if;

  if p_supplier_id is null then
    raise exception 'Un fournisseur est obligatoire.';
  end if;

  -- Le fournisseur doit exister et appartenir au même établissement
  select name into v_supplier_name
  from public.suppliers
  where id = p_supplier_id
    and establishment_id = v_establishment_id;

  if v_supplier_name is null then
    raise exception 'Fournisseur introuvable ou hors établissement.';
  end if;

  update public.supplier_purchase_requests
  set supplier_id = p_supplier_id, updated_at = now()
  where id = p_request_id;

  insert into public.supplier_purchase_request_events (
    establishment_id, request_id, actor_id, event_type, from_status, to_status, payload, created_at
  ) values (
    v_establishment_id, p_request_id, v_actor_id,
    'affectation_fournisseur', v_status, v_status,
    jsonb_build_object(
      'supplier_id', p_supplier_id,
      'supplier_name', v_supplier_name,
      'ancien_supplier_id', v_old_supplier_id
    ),
    now()
  );

  return jsonb_build_object(
    'ok', true,
    'request_id', p_request_id,
    'supplier_id', p_supplier_id,
    'supplier_name', v_supplier_name
  );
end;
$$;

revoke all on function public.affecter_fournisseur_demande(uuid, uuid) from public;
revoke execute on function public.affecter_fournisseur_demande(uuid, uuid) from anon;
grant execute on function public.affecter_fournisseur_demande(uuid, uuid) to authenticated;


-- ---------------------------------------------------------------------
-- 9. compute_request_total : arrondi PAR LIGNE (convention exacte de
--    creer_bon_commande / creer_commande_directe : sum(round(ligne, 2)))
--    au lieu d'arrondir la somme globale — ce qui pouvait produire un
--    écart d'un centime entre le total de la demande et le total du BC.
--    NB : cette fonction n'est appelée qu'en interne (creer_demande_achat,
--    convertir_demande_en_commande). Aucun appel PostgREST côté UI ni côté
--    application (vérifié : rg compute_request_total src supabase). On
--    révoque donc TOUT accès externe : l'ACL actuelle était
--    « =X/postgres, anon=X, authenticated=X, service_role=X » — n'importe
--    quel appelant authentifié pouvait lire le total de n'importe quelle
--    demande d'un autre établissement via PostgREST (fonction SECURITY
--    DEFINER sans garde d'établissement).
-- ---------------------------------------------------------------------
create or replace function public.compute_request_total(p_request_id uuid)
returns numeric(12,2)
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(sum(round(
    quantity * unit_price * (1 - discount_pct / 100) * (1 + tva_pct / 100), 2
  )), 0)::numeric(12,2)
  from public.supplier_purchase_request_lines
  where request_id = p_request_id;
$$;

revoke all on function public.compute_request_total(uuid) from public;
revoke execute on function public.compute_request_total(uuid) from anon;
revoke execute on function public.compute_request_total(uuid) from authenticated;
revoke execute on function public.compute_request_total(uuid) from service_role;

-- ---------------------------------------------------------------------
-- 10. annuler_demande_achat : recréée avec VERROU LIGNE (corps métier
--     strictement identique à 0092 — seule l'instruction FOR UPDATE change).
--     Empêche l'annulation concurrente d'une demande en cours de
--     conversion (sinon : statut « annulee » posé sur une demande déjà
--     convertie, ou double événement journalisé).
-- ---------------------------------------------------------------------
create or replace function public.annuler_demande_achat(
  p_request_id uuid,
  p_motif      text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_establishment_id uuid;
  v_requester_id     uuid;
  v_status           text;
  v_actor_id         uuid := auth.uid();
begin
  -- 0093-R1 : verrou ligne (cf. soumettre/valider/refuser/convertir)
  select establishment_id, requester_id, status
  into v_establishment_id, v_requester_id, v_status
  from public.supplier_purchase_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'Demande d''achat introuvable.';
  end if;

  if v_establishment_id is distinct from public.current_establishment_id() then
    raise exception 'Accès refusé : demande appartenant à un autre établissement.';
  end if;

  if v_actor_id <> v_requester_id then
    raise exception 'Seul le demandeur peut annuler sa propre demande.';
  end if;

  if v_status not in ('brouillon','demandee') then
    raise exception 'Une demande ne peut être annulée que depuis "brouillon" ou "demandee" (actuel : %).', v_status;
  end if;

  update public.supplier_purchase_requests
  set status = 'annulee', refusal_reason = coalesce(trim(p_motif), 'Annulé par le demandeur'), updated_at = now()
  where id = p_request_id;

  insert into public.supplier_purchase_request_events (
    establishment_id, request_id, actor_id, event_type, from_status, to_status, payload, created_at
  ) values (
    v_establishment_id, p_request_id, v_actor_id,
    'annulation', v_status, 'annulee',
    jsonb_build_object('motif', coalesce(trim(p_motif), '')),
    now()
  );

  return jsonb_build_object(
    'ok', true,
    'request_id', p_request_id,
    'status', 'annulee'
  );
end;
$$;

revoke all on function public.annuler_demande_achat(uuid, text) from public;
revoke execute on function public.annuler_demande_achat(uuid, text) from anon;
grant execute on function public.annuler_demande_achat(uuid, text) to authenticated;


commit;

-- ---------------------------------------------------------------------
-- VÉRIFICATIONS POST-APPLICATION (à exécuter séparément, lecture seule) :
--
--   select proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--   where n.nspname = 'public' and proname = 'soumettre_demande_achat';
--
--   select proname, (prosrc like '%discount_pct%') as contient_bug
--   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--   where n.nspname = 'public'
--     and proname in ('convertir_demande_en_commande','valider_demande_achat',
--                     'refuser_demande_achat');
--   -- attendu : contient_bug = false pour convertir_demande_en_commande
--
-- ROLLBACK (manuel, si nécessaire) :
-- begin;
-- drop function if exists public.convertir_demande_en_commande(uuid);
-- drop function if exists public.refuser_demande_achat(uuid, text);
-- drop function if exists public.valider_demande_achat(uuid, text);
-- drop function if exists public.soumettre_demande_achat(uuid);
-- commit;
-- puis réappliquer la version 0092 des fonctions d'origine si retour arrière requis.
