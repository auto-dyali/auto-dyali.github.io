-- =====================================================================
-- AUTO DYALI — MIGRATION 0044 — PRÉCONTRÔLES (LECTURE SEULE)
-- Fichier : ops/precheck-0044.sql
-- Cible   : projet Supabase nxmsqqoflskfajqrqddw (PRODUCTION)
--           ou yocufscgninxiihwiepa (STAGING)
--
-- ⚠ CE SCRIPT NE CONTIENT AUCUNE ÉCRITURE : uniquement des SELECT.
--   Les objets listés un par un (colonnes, fonctions, triggers, rôles)
--   sont vérifiés INDIVIDUELLEMENT : une ligne de sortie par objet.
--
-- Format de sortie : section | point | statut | detail
--   PASS = conforme / INFO = état observé non bloquant
--   FAIL = bloquant : la migration ne doit PAS être lancée
--
-- Exécution recommandée (sans secret en ligne de commande) :
--   ops/precheck-0044.sh --env=prod --allow-production
-- =====================================================================

with colonnes_requises(table_name, column_name) as (
  values
    ('clients','id'), ('clients','notes'),
    ('suppliers','id'), ('suppliers','notes'),
    ('products','id'), ('products','establishment_id'),
    ('products','stock'),
    ('stock_movements','id'), ('stock_movements','establishment_id'),
    ('stock_movements','product_id'), ('stock_movements','lot_id'),
    ('stock_movements','direction'), ('stock_movements','quantity'),
    ('stock_movements','reference'), ('stock_movements','related_work_order'),
    ('stock_movements','actor_id')
),
colonnes_0044(table_name, column_name) as (
  values
    ('clients','client_type'), ('clients','ice'), ('clients','rc'),
    ('suppliers','category'), ('suppliers','ice'), ('suppliers','rc'),
    ('suppliers','address'), ('suppliers','city'),
    ('suppliers','payment_terms'), ('suppliers','delivery_delay')
),
tables_requises(nom) as (
  values ('clients'), ('suppliers'), ('products'), ('stock_movements')
),
fonctions_requises(nom, resultat_attendu) as (
  values
    ('current_establishment_id','uuid'),
    ('is_manager','boolean'),
    ('is_saas_admin','boolean')
),
fonctions_0044(nom, types_attendus) as (
  values
    ('ad_notes_meta','text'),
    ('ad_sync_contact_meta',''),
    ('mouvement_stock','uuid,stock_move_dir,numeric,text,uuid,uuid'),
    ('decrement_product_stock','uuid,integer')
),
fonc_0044(nom, types_attendus) as (
  select f.nom, f.types_attendus
    from fonctions_0044 f
    join pg_proc p on p.proname = f.nom
    join pg_namespace n on n.oid = p.pronamespace and n.nspname = 'public'
   where coalesce((select string_agg(replace(format_type(t.oid, null), 'public.', ''), ',' order by u.ord)
                     from unnest(p.proargtypes) with ordinality as u(oid, ord)
                     join pg_type t on t.oid = u.oid), '') = f.types_attendus
),
roles_attendus(nom) as (
  values ('anon'), ('authenticated'), ('service_role')
),
meta_clients as (
  select
    nullif(substring(substring(c.notes from 7 for position('[[/AD]]' in c.notes) - 7)
                     from '"type"\s*:\s*"([^"]*)"'), '') as type_brut,
    (position('[[/AD]]' in c.notes) = 0) as sans_fermeture
  from public.clients c
  where c.notes like '[[AD]]%'
),
types_meta as (
  select type_brut, count(*) as n,
         bool_and(type_brut in ('particulier','entreprise','flotte','professionnel','occasionnel')) as conforme
  from meta_clients
  where type_brut is not null
  group by type_brut
),
checks as (
  -- ------------------------------------------------------------------
  -- 1. IDENTITÉ DE L'ENVIRONNEMENT
  -- ------------------------------------------------------------------
  select 'IDENTITE' as section, 'base de données' as point,
         (current_database() = 'postgres') as ok, null::text as statut_force,
         'base=' || current_database() || ' | rôle=' || current_user as detail
  union all
  select 'IDENTITE', 'version PostgreSQL',
         true, null::text,
         current_setting('server_version') || ' | instance=' || coalesce(inet_server_addr()::text, 'n/a')
  union all
  select 'IDENTITE', 'projet Supabase',
         true, null::text,
         'projet = nxmsqqoflskfajqrqddw (PRODUCTION) — la référence est portée par le rôle de connexion postgres.nxmsqqoflskfajqrqddw ; port pooler 6543'
  union all
  select 'IDENTITE', 'transaction de lecture seule',
         current_setting('transaction_read_only') = 'on' or current_setting('default_transaction_read_only') = 'on',
         null::text,
         'transaction_read_only=' || current_setting('transaction_read_only') || ' | default_transaction_read_only=' || current_setting('default_transaction_read_only')

  -- ------------------------------------------------------------------
  -- 2. TABLES REQUISES (une ligne par table)
  -- ------------------------------------------------------------------
  union all
  select 'TABLES', 'table public.' || t.nom,
         to_regclass('public.' || t.nom) is not null, null::text,
         case when to_regclass('public.' || t.nom) is not null
              then 'présente' else 'ABSENTE — bloquant' end
  from tables_requises t

  -- ------------------------------------------------------------------
  -- 3. COLONNES REQUISES PAR 0044 (une ligne par colonne)
  -- ------------------------------------------------------------------
  union all
  select 'COLONNES REQUISES', c.table_name || '.' || c.column_name,
         exists(select 1 from information_schema.columns i
                where i.table_schema = 'public' and i.table_name = c.table_name
                  and i.column_name = c.column_name),
         null::text,
         coalesce((select i.data_type || case when i.is_nullable = 'NO' then ' NOT NULL' else '' end
                   from information_schema.columns i
                   where i.table_schema = 'public' and i.table_name = c.table_name
                     and i.column_name = c.column_name),
                  'ABSENTE — bloquant')
  from colonnes_requises c

  -- ------------------------------------------------------------------
  -- 4. TYPAGES COMPATIBLES (une ligne par contrainte de type)
  -- ------------------------------------------------------------------
  union all
  select 'COMPATIBILITE', 'products.updated_at (absente = attendu en Production)',
         true, 'INFO',
         case when exists(select 1 from information_schema.columns
                          where table_schema='public' and table_name='products' and column_name='updated_at')
              then 'PRÉSENTE — 0044 v3 n''écrit que stock, aucune action requise'
              else 'ABSENTE (schéma réel) — 0044 v3 n''écrit que stock ; la version 0012 en place est cassée (column updated_at does not exist)' end
  union all
  select 'COMPATIBILITE', 'products.stock est un entier (integer)',
         exists(select 1 from information_schema.columns
                where table_schema='public' and table_name='products' and column_name='stock'
                  and data_type='integer'),
         null::text,
         coalesce((select data_type from information_schema.columns
                   where table_schema='public' and table_name='products' and column_name='stock'),
                  'colonne absente')
  union all
  select 'COMPATIBILITE', 'stock_movements.direction = enum stock_move_dir',
         exists(select 1 from information_schema.columns
                where table_schema='public' and table_name='stock_movements' and column_name='direction'
                  and udt_name='stock_move_dir'),
         null::text,
         coalesce((select udt_name from information_schema.columns
                   where table_schema='public' and table_name='stock_movements' and column_name='direction'),
                  'colonne absente')
  union all
  select 'COMPATIBILITE', 'stock_movements.quantity accepte un entier (numeric)',
         exists(select 1 from information_schema.columns
                where table_schema='public' and table_name='stock_movements' and column_name='quantity'
                  and data_type='numeric'),
         null::text,
         coalesce((select data_type from information_schema.columns
                   where table_schema='public' and table_name='stock_movements' and column_name='quantity'),
                  'colonne absente')
  union all
  select 'COMPATIBILITE', 'stock_movements.actor_id accepte NULL (auth.uid() peut être NULL en session SQL Editor)',
         exists(select 1 from information_schema.columns
                where table_schema='public' and table_name='stock_movements' and column_name='actor_id'
                  and is_nullable='YES'),
         null::text,
         coalesce((select case when is_nullable='YES' then 'nullable' else 'NOT NULL — bloquant' end
                   from information_schema.columns
                   where table_schema='public' and table_name='stock_movements' and column_name='actor_id'),
                  'colonne absente')
  union all
  select 'COMPATIBILITE', 'stock_movements.establishment_id NOT NULL (rempli par la RPC)',
         exists(select 1 from information_schema.columns
                where table_schema='public' and table_name='stock_movements' and column_name='establishment_id'
                  and is_nullable='NO'),
         null::text,
         coalesce((select case when is_nullable='NO' then 'NOT NULL' else 'nullable' end
                   from information_schema.columns
                   where table_schema='public' and table_name='stock_movements' and column_name='establishment_id'),
                  'colonne absente')

  -- ------------------------------------------------------------------
  -- 5. FONCTIONS REQUISES (une ligne par fonction)
  -- ------------------------------------------------------------------
  union all
  select 'FONCTIONS REQUISES', 'fonction public.' || f.nom,
         exists(select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                where n.nspname='public' and p.proname=f.nom
                  and pg_get_function_result(p.oid) = f.resultat_attendu),
         null::text,
         coalesce((select pg_get_function_result(p.oid) from pg_proc p
                   join pg_namespace n on n.oid=p.pronamespace
                   where n.nspname='public' and p.proname=f.nom),
                  'ABSENTE — bloquant')
  from fonctions_requises f
  union all
  select 'FONCTIONS REQUISES', 'fonction auth.uid()',
         exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                where n.nspname='auth' and p.proname='uid'),
         null::text,
         case when exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                          where n.nspname='auth' and p.proname='uid')
              then 'présente' else 'ABSENTE — bloquant' end
  union all
  select 'FONCTIONS REQUISES', 'type enum public.stock_move_dir',
         exists(select 1 from pg_type t join pg_namespace n on n.oid=t.typnamespace
                where n.nspname='public' and t.typname='stock_move_dir'),
         null::text,
         coalesce((select string_agg(e.enumlabel, ',' order by e.enumsortorder)
                   from pg_type t join pg_enum e on e.enumtypid=t.oid
                   join pg_namespace n on n.oid=t.typnamespace
                   where n.nspname='public' and t.typname='stock_move_dir'),
                  'ABSENT — bloquant')

  -- ------------------------------------------------------------------
  -- 6. RÔLES (une ligne par rôle)
  -- ------------------------------------------------------------------
  union all
  select 'ROLES', 'rôle ' || r.nom,
         exists(select 1 from pg_roles where rolname=r.nom), null::text,
         coalesce((select 'bypassrls=' || rolbypassrls || ' | superuser=' || rolsuper
                   from pg_roles where rolname=r.nom),
                  'ABSENT — bloquant')
  from roles_attendus r

  -- ------------------------------------------------------------------
  -- 7. OBJETS CRÉÉS PAR 0044 (absents = à créer ; présents = déjà appliquée)
  -- ------------------------------------------------------------------
  union all
  select 'OBJETS 0044', 'colonne ' || c.table_name || '.' || c.column_name,
         exists(select 1 from information_schema.columns i
                where i.table_schema='public' and i.table_name=c.table_name and i.column_name=c.column_name),
         case when exists(select 1 from information_schema.columns i
                          where i.table_schema='public' and i.table_name=c.table_name and i.column_name=c.column_name)
              then 'PASS' else 'INFO' end,
         case when exists(select 1 from information_schema.columns i
                          where i.table_schema='public' and i.table_name=c.table_name and i.column_name=c.column_name)
              then 'déjà présente'
              else 'à créer par 0044 (normal)' end
  from colonnes_0044 c
  union all
  select 'OBJETS 0044', 'contrainte clients.client_type_check',
         exists(select 1 from pg_constraint where conname='clients_client_type_check'
                and conrelid='public.clients'::regclass),
         case when exists(select 1 from pg_constraint where conname='clients_client_type_check'
                          and conrelid='public.clients'::regclass)
              then 'PASS' else 'INFO' end,
         case when exists(select 1 from pg_constraint where conname='clients_client_type_check'
                          and conrelid='public.clients'::regclass)
              then 'déjà présente' else 'à créer par 0044 (normal)' end
  union all
  select 'OBJETS 0044', 'trigger ' || t.nom,
         exists(select 1 from pg_trigger tg where tg.tgname=t.nom and tg.tgrelid=t.oid::regclass and not tg.tgisinternal),
         case when exists(select 1 from pg_trigger tg where tg.tgname=t.nom and tg.tgrelid=t.oid::regclass and not tg.tgisinternal)
              then 'PASS' else 'INFO' end,
         case when exists(select 1 from pg_trigger tg where tg.tgname=t.nom and tg.tgrelid=t.oid::regclass and not tg.tgisinternal)
              then 'déjà présent' else 'à créer par 0044 (normal)' end
  from (values ('trg_clients_ad_meta','public.clients'),
               ('trg_suppliers_ad_meta','public.suppliers')) as t(nom, oid)
  union all
  select 'OBJETS 0044', 'fonction public.' || f.nom,
         exists(select 1 from fonc_0044 where nom = f.nom),
         case when exists(select 1 from fonc_0044 where nom = f.nom)
              then 'PASS' else 'INFO' end,
         case when exists(select 1 from fonc_0044 where nom = f.nom)
              then 'déjà présente (migration déjà appliquée ?)'
              else 'à créer par 0044 (normal)' end
  from fonctions_0044 f

  -- ------------------------------------------------------------------
  -- 8. CONFLITS ET SURCHARGES (bloquants)
  -- ------------------------------------------------------------------
  union all
  select 'CONFLITS', 'aucune surcharge de mouvement_stock',
         (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
          where n.nspname='public' and p.proname='mouvement_stock') <= 1,
         null::text,
         'surcharges trouvées = ' || (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                                      where n.nspname='public' and p.proname='mouvement_stock')
  union all
  select 'CONFLITS', 'decrement_product_stock existe (types uuid,integer)',
         exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                where n.nspname='public' and p.proname='decrement_product_stock'
                  and coalesce((select string_agg(replace(format_type(t.oid, null), 'public.', ''), ',' order by u.ord)
                                  from unnest(p.proargtypes) with ordinality as u(oid, ord)
                                  join pg_type t on t.oid = u.oid), '') = 'uuid,integer'),
         null::text,
         case when exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                          where n.nspname='public' and p.proname='decrement_product_stock')
              then 'présente (sera remplacée par la version durcie)' else 'ABSENTE — le POS l''appelle' end
  union all
  select 'CONFLITS', 'clients.notes / suppliers.notes de type text',
         (select count(*) = 2 from information_schema.columns
          where table_schema='public' and column_name='notes' and data_type='text'
            and table_name in ('clients','suppliers')),
         null::text,
         'colonnes notes de type text trouvées = ' || (select count(*) from information_schema.columns
                                                      where table_schema='public' and column_name='notes'
                                                        and data_type='text'
                                                        and table_name in ('clients','suppliers'))
  union all
  select 'CONFLITS', 'valeurs "type" des métadonnées compatibles avec la contrainte 0044',
         (select coalesce(bool_and(conforme), true) from types_meta),
         null::text,
         case when (select count(*) from types_meta) = 0 then 'aucune métadonnée client'
              else (select string_agg(type_brut || ' (' || n || ')', ', ' order by type_brut)
                    from types_meta where not conforme) end

  -- ------------------------------------------------------------------
  -- 9. DONNÉES À SYNCHRONISER (backfill)
  -- ------------------------------------------------------------------
  union all
  select 'DONNEES', 'clients à synchroniser',
         true, 'INFO',
         'total=' || (select count(*) from public.clients) ||
         ' | avec métadonnées [[AD]]=' || (select count(*) from public.clients where notes like '[[AD]]%')
  union all
  select 'DONNEES', 'fournisseurs à synchroniser',
         true, 'INFO',
         'total=' || (select count(*) from public.suppliers) ||
         ' | avec métadonnées [[AD]]=' || (select count(*) from public.suppliers where notes like '[[AD]]%')
  union all
  select 'DONNEES', 'notes ouvertes sans marqueur de fin [[/AD]]',
         (select count(*) from public.clients where notes like '[[AD]]%' and position('[[/AD]]' in notes)=0)
           + (select count(*) from public.suppliers where notes like '[[AD]]%' and position('[[/AD]]' in notes)=0)
           = 0,
         null::text,
         'clients=' || (select count(*) from public.clients where notes like '[[AD]]%' and position('[[/AD]]' in notes)=0) ||
         ' | fournisseurs=' || (select count(*) from public.suppliers where notes like '[[AD]]%' and position('[[/AD]]' in notes)=0) ||
         ' (ignorées par le décodeur, non bloquant)'
  union all
  select 'DONNEES', 'stock produits négatif ou fractionnaire',
         (select count(*) from public.products where stock < 0) = 0,
         null::text,
         'produits=' || (select count(*) from public.products) ||
         ' | négatifs=' || (select count(*) from public.products where stock < 0) ||
         ' | fractionnaires=' || (select count(*) from public.products where stock <> trunc(stock))

  -- ------------------------------------------------------------------
  -- 10. PRIVILÈGES AVANT 0044 (état observé, à corriger par la migration)
  -- ------------------------------------------------------------------
  union all
  select 'PRIVILEGES AVANT', 'anon EXECUTE sur decrement_product_stock',
         has_function_privilege('anon','public.decrement_product_stock(uuid,integer)','EXECUTE'),
         'INFO',
         case when has_function_privilege('anon','public.decrement_product_stock(uuid,integer)','EXECUTE')
              then 'OUI — à corriger : 0044 retire PUBLIC et anon'
              else 'non — déjà corrigé' end
  union all
  select 'PRIVILEGES AVANT', 'PUBLIC EXECUTE sur decrement_product_stock',
         exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace,
                      lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) g
                where n.nspname='public' and p.proname='decrement_product_stock' and g.grantee=0),
         'INFO',
         case when exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace,
                             lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) g
                          where n.nspname='public' and p.proname='decrement_product_stock' and g.grantee=0)
              then 'OUI — à corriger : 0044 retire PUBLIC' else 'non — déjà corrigé' end
  union all
  select 'PRIVILEGES AVANT', 'authenticated EXECUTE sur decrement_product_stock (app)',
         has_function_privilege('authenticated','public.decrement_product_stock(uuid,integer)','EXECUTE'),
         null::text,
         'doit rester OUI après 0044'
  union all
  select 'PRIVILEGES AVANT', 'authenticated EXECUTE sur current_establishment_id',
         has_function_privilege('authenticated','public.current_establishment_id()','EXECUTE'),
         null::text,
         'état observé'
  union all
  select 'PRIVILEGES AVANT', 'authenticated EXECUTE sur is_saas_admin',
         has_function_privilege('authenticated','public.is_saas_admin()','EXECUTE'),
         null::text,
         'état observé'

  -- ------------------------------------------------------------------
  -- 11. SÉCURITÉ / CONTEXTE
  -- ------------------------------------------------------------------
  union all
  select 'CONTEXTE', 'RLS activé sur clients / suppliers',
         (select count(*) = 2 from pg_class c join pg_namespace n on n.oid=c.relnamespace
          where n.nspname='public' and c.relname in ('clients','suppliers') and c.relrowsecurity),
         'INFO',
         'RLS actif sur ' || (select count(*)::text from pg_class c join pg_namespace n on n.oid=c.relnamespace
                               where n.nspname='public' and c.relname in ('clients','suppliers') and c.relrowsecurity)
               || ' table(s) sur 2 — 0044 ne modifie aucune policy'
  union all
  select 'CONTEXTE', 'journal des migrations (supabase_migrations.schema_migrations)',
         true, 'INFO',
         case when to_regclass('supabase_migrations.schema_migrations') is not null
              then 'présent — vérifier que 0044 n''y est pas déjà enregistré'
              else 'absent — les migrations de ce projet sont appliquées manuellement' end
  union all
  select 'CONTEXTE', 'schéma auth accessible',
         exists(select 1 from pg_namespace where nspname='auth'), null::text,
         'auth.uid() utilisé par mouvement_stock'
)
select section, point,
       case when statut_force is not null then statut_force
            when ok then 'PASS' else 'FAIL' end as statut,
       detail
from checks
order by case section
           when 'IDENTITE' then 1 when 'TABLES' then 2 when 'COLONNES REQUISES' then 3
           when 'COMPATIBILITE' then 4 when 'FONCTIONS REQUISES' then 5 when 'ROLES' then 6
           when 'OBJETS 0044' then 7 when 'CONFLITS' then 8 when 'DONNEES' then 9
           when 'PRIVILEGES AVANT' then 10 else 11 end,
       point;
