-- =====================================================================
-- AUTO DYALI — MIGRATION 0044 — POSTCONTRÔLES (LECTURE SEULE)
-- Fichier : ops/postcheck-0044.sql
-- Cible   : projet Supabase nxmsqqoflskfajqrqddw (PRODUCTION)
--
-- ⚠ CE SCRIPT NE CONTIENT AUCUNE ÉCRITURE : uniquement des SELECT.
--   Chaque structure et chaque privilège est vérifié INDIVIDUELLEMENT.
--
-- Format de sortie : section | point | statut | detail
--   PASS = conforme, FAIL = non conforme (migration à corriger ou à
--         restaurer), INFO = état observé.
--
-- Le test de comportement (refus, cohérence stock/journal, idempotence)
-- est dans ops/postcheck-0044-behaviour.sql : il écrit DANS une
-- transaction annulée (ROLLBACK), donc sans aucun effet persistant.
-- =====================================================================

with colonnes_0044(table_name, column_name) as (
  values
    ('clients','client_type'), ('clients','ice'), ('clients','rc'),
    ('suppliers','category'), ('suppliers','ice'), ('suppliers','rc'),
    ('suppliers','address'), ('suppliers','city'),
    ('suppliers','payment_terms'), ('suppliers','delivery_delay')
),
fonctions_0044(nom, types_attendus) as (
  values
    ('ad_notes_meta','text'),
    ('ad_sync_contact_meta',''),
    ('mouvement_stock','uuid,stock_move_dir,numeric,text,uuid,uuid'),
    ('decrement_product_stock','uuid,integer')
),
fonc_0044(nom, oid, types_attendus) as (
  select f.nom, p.oid, f.types_attendus
    from fonctions_0044 f
    join pg_proc p on p.proname = f.nom
    join pg_namespace n on n.oid = p.pronamespace and n.nspname = 'public'
   where coalesce((select string_agg(replace(format_type(t.oid, null), 'public.', ''), ',' order by u.ord)
                     from unnest(p.proargtypes) with ordinality as u(oid, ord)
                     join pg_type t on t.oid = u.oid), '') = f.types_attendus
),
checks as (
  -- 1. COLONNES CRÉÉES (une ligne par colonne)
  select 'COLONNES' as section, c.table_name || '.' || c.column_name as point,
         exists(select 1 from information_schema.columns i
                where i.table_schema='public' and i.table_name=c.table_name and i.column_name=c.column_name) as ok,
         null::text as statut_force,
         case when exists(select 1 from information_schema.columns i
                          where i.table_schema='public' and i.table_name=c.table_name and i.column_name=c.column_name)
              then 'présente (' || (select i.data_type from information_schema.columns i
                                   where i.table_schema='public' and i.table_name=c.table_name
                                     and i.column_name=c.column_name) || ')'
              else 'ABSENTE — 0044 non appliquée ou incomplète' end as detail
  from colonnes_0044 c

  -- 2. CONTRAINTE
  union all
  select 'CONTRAINTE', 'clients.client_type_check',
         exists(select 1 from pg_constraint where conname='clients_client_type_check'
                and conrelid='public.clients'::regclass), null::text,
         case when exists(select 1 from pg_constraint where conname='clients_client_type_check'
                          and conrelid='public.clients'::regclass)
              then pg_get_constraintdef((select oid from pg_constraint where conname='clients_client_type_check'
                                          and conrelid='public.clients'::regclass))
              else 'ABSENTE' end

  -- 3. TRIGGERS ACTIFS
  union all
  select 'TRIGGERS', 'clients.' || t.nom,
         exists(select 1 from pg_trigger tg where tg.tgname=t.nom and tg.tgrelid=t.oid::regclass
                and not tg.tgisinternal and tg.tgenabled <> 'D'), null::text,
         case when exists(select 1 from pg_trigger tg where tg.tgname=t.nom and tg.tgrelid=t.oid::regclass
                          and not tg.tgisinternal and tg.tgenabled <> 'D')
              then 'actif' else 'ABSENT ou désactivé' end
  from (values ('trg_clients_ad_meta','public.clients'),
               ('trg_suppliers_ad_meta','public.suppliers')) as t(nom, oid)

  -- 4. FONCTIONS (présence + signature)
  union all
  select 'FONCTIONS', 'public.' || f.nom,
         exists(select 1 from fonc_0044 where nom = f.nom), null::text,
         case when exists(select 1 from fonc_0044 where nom = f.nom)
              then 'présente (types corrects)'
              else 'ABSENTE ou signature inattendue' end
  from fonctions_0044 f

  -- 5. CORPS DES FONCTIONS (garde de droit, verrou, absence d'updated_at)
  union all
  select 'CORPS DES FONCTIONS', 'mouvement_stock : garde stricte (is not true)',
         exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                where n.nspname='public' and p.proname='mouvement_stock'
                  and p.prosrc ilike '%is not true%'), null::text,
         'NULL ou false doit être refusé'
  union all
  select 'CORPS DES FONCTIONS', 'mouvement_stock : verrou de ligne (FOR UPDATE)',
         exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                where n.nspname='public' and p.proname='mouvement_stock'
                  and p.prosrc ilike '%for update%'), null::text,
         'atomicité de la décrémentation'
  union all
  select 'CORPS DES FONCTIONS', 'mouvement_stock : refus de survente',
         exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                where n.nspname='public' and p.proname='mouvement_stock'
                  and p.prosrc ilike '%Stock insuffisant%'), null::text,
         'la sortie supérieure au stock doit lever une exception'
  union all
  select 'CORPS DES FONCTIONS', 'mouvement_stock : quantité entière obligatoire',
         exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                where n.nspname='public' and p.proname='mouvement_stock'
                  and p.prosrc ilike '%round(p_quantity)%'), null::text,
         'pas d''arrondi masqué'
  union all
  select 'CORPS DES FONCTIONS', 'mouvement_stock : journalisation dans stock_movements',
         exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                where n.nspname='public' and p.proname='mouvement_stock'
                  and p.prosrc ilike '%insert into public.stock_movements%'), null::text,
         'quantité décomptée = quantité journalisée'
  union all
  select 'CORPS DES FONCTIONS', 'mouvement_stock : aucune écriture de products.updated_at',
         not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                    where n.nspname='public' and p.proname='mouvement_stock'
                      and p.prosrc ~ 'updated_at\s*=\s*now\s*\(\s*\)'), null::text,
         'la colonne n''existe pas en Production'
  union all
  select 'CORPS DES FONCTIONS', 'decrement_product_stock : garde stricte (is not true)',
         exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                where n.nspname='public' and p.proname='decrement_product_stock'
                  and p.prosrc ilike '%is not true%'), null::text,
         'NULL ou false doit être refusé'
  union all
  select 'CORPS DES FONCTIONS', 'decrement_product_stock : verrou de ligne (FOR UPDATE)',
         exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                where n.nspname='public' and p.proname='decrement_product_stock'
                  and p.prosrc ilike '%for update%'), null::text,
         'atomicité de la décrémentation'
  union all
  select 'CORPS DES FONCTIONS', 'decrement_product_stock : refus de survente',
         exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                where n.nspname='public' and p.proname='decrement_product_stock'
                  and p.prosrc ilike '%Stock insuffisant%'), null::text,
         'avant : greatest(stock - qty, 0) — la vente était silencieusement tronquée'
  union all
  select 'CORPS DES FONCTIONS', 'decrement_product_stock : aucune écriture de products.updated_at',
         not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                    where n.nspname='public' and p.proname='decrement_product_stock'
                      and p.prosrc ~ 'updated_at\s*=\s*now\s*\(\s*\)'), null::text,
         'corrige le défaut « column updated_at does not exist »'
  union all
  select 'CORPS DES FONCTIONS', 'ad_sync_contact_meta : SECURITY DEFINER',
         exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                where n.nspname='public' and p.proname='ad_sync_contact_meta' and p.prosecdef), null::text,
         'indispensable : ad_notes_meta est sans EXECUTE pour PUBLIC et anon'
  union all
  select 'CORPS DES FONCTIONS', 'ad_sync_contact_meta : notes inchangées = sortie immédiate',
         exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                where n.nspname='public' and p.proname='ad_sync_contact_meta'
                  and p.prosrc ilike '%is not distinct from old.notes%'), null::text,
         'une saisie directe n''est jamais écrasée'
  union all
  select 'CORPS DES FONCTIONS', 'ad_notes_meta : IMMUTABLE',
         exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                where n.nspname='public' and p.proname='ad_notes_meta' and p.provolatile='i'), null::text,
         'décodage sans effet de bord'

  -- 6. PRIVILÈGES EFFECTIFS (une ligne par rôle et par fonction)
  union all
  select 'PRIVILEGES', 'anon EXECUTE sur ' || f.nom,
         NOT has_function_privilege('anon', fn.oid, 'EXECUTE'), null::text,
         case when has_function_privilege('anon', fn.oid, 'EXECUTE')
              then 'OUI — non conforme' else 'non — conforme' end
  from fonctions_0044 f,
       lateral (select oid from fonc_0044 where nom = f.nom) fn
  union all
  select 'PRIVILEGES', 'authenticated EXECUTE sur ' || f.nom,
         has_function_privilege('authenticated', fn.oid, 'EXECUTE'), null::text,
         case when has_function_privilege('authenticated', fn.oid, 'EXECUTE')
              then 'OUI — application autorisée' else 'NON — l''application casserait' end
  from fonctions_0044 f,
       lateral (select oid from fonc_0044 where nom = f.nom) fn
  union all
  select 'PRIVILEGES', 'service_role EXECUTE sur ' || f.nom,
         has_function_privilege('service_role', fn.oid, 'EXECUTE'), null::text,
         case when has_function_privilege('service_role', fn.oid, 'EXECUTE')
              then 'OUI — tâches serveur autorisées' else 'NON' end
  from fonctions_0044 f,
       lateral (select oid from fonc_0044 where nom = f.nom) fn
  union all
  select 'PRIVILEGES', 'PUBLIC EXECUTE sur ' || p.proname,
         not exists(select 1 from lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) g
                    where g.grantee = 0 and g.privilege_type = 'EXECUTE'), null::text,
         case when exists(select 1 from lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) g
                          where g.grantee = 0 and g.privilege_type = 'EXECUTE')
              then 'OUI — PUBLIC peut exécuter' else 'non — PUBLIC exclu' end
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public'
    and p.proname in ('ad_notes_meta','ad_sync_contact_meta','mouvement_stock','decrement_product_stock')

  -- 7. SYNCHRONISATION ET COHÉRENCE DES DONNÉES
  union all
  select 'DONNEES', 'clients renseignés par la synchronisation',
         true, 'INFO',
         'total=' || (select count(*) from public.clients) ||
         ' | renseignés=' || (select count(*) from public.clients c
                                where coalesce(to_jsonb(c)->>'client_type','') <> ''
                                   or coalesce(to_jsonb(c)->>'ice','') <> ''
                                   or coalesce(to_jsonb(c)->>'rc','') <> '')
  union all
  select 'DONNEES', 'fournisseurs renseignés par la synchronisation',
         true, 'INFO',
         'total=' || (select count(*) from public.suppliers) ||
         ' | renseignés=' || (select count(*) from public.suppliers s
                                where coalesce(to_jsonb(s)->>'category','') <> ''
                                   or coalesce(to_jsonb(s)->>'ice','') <> ''
                                   or coalesce(to_jsonb(s)->>'address','') <> '')
  union all
  select 'DONNEES', 'aucun stock négatif',
         (select count(*) from public.products where stock < 0) = 0, null::text,
         'produits négatifs = ' || (select count(*) from public.products where stock < 0)
  union all
  select 'DONNEES', 'mouvements de stock cohérents (quantité > 0)',
         (select count(*) from public.stock_movements where quantity <= 0) = 0, null::text,
         'mouvements invalides = ' || (select count(*) from public.stock_movements where quantity <= 0)
  union all
  select 'DONNEES', 'mouvements de stock rattachés à un établissement',
         (select count(*) from public.stock_movements where establishment_id is null) = 0, null::text,
         'mouvements sans établissement = ' || (select count(*) from public.stock_movements where establishment_id is null)
)
select section, point,
       case when statut_force is not null then statut_force
            when ok then 'PASS' else 'FAIL' end as statut,
       detail
from checks
order by case section
           when 'COLONNES' then 1 when 'CONTRAINTE' then 2 when 'TRIGGERS' then 3
           when 'FONCTIONS' then 4 when 'CORPS DES FONCTIONS' then 5 when 'PRIVILEGES' then 6
           else 7 end,
       point;
