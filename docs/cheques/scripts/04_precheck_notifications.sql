-- AUTO DYALI — Diagnostic LECTURE SEULE : notifications internes chèques.
--
-- Vérifie (sans rien modifier) :
--   * présence des tables / colonnes / fonctions / triggers liés aux rappels ;
--   * politiques RLS + permissions (isolation inter-établissements) ;
--   * prévention des doublons (unicité event_key) ;
--   * historique et statuts des notifications ;
--   * que le correctif « arrêt des rappels au dépôt » (20261222120000) est bien
--     présent dans la fonction generate_cheque_reminders.
--
-- Exécution : psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f 04_precheck_notifications.sql
-- (SQL Editor Supabase ou psql). Aucun UPDATE / INSERT / DELETE / DDL.

\echo '=== 1. Tables et colonnes clés ==='
select t.table_name,
       (select count(*) from information_schema.columns c
         where c.table_schema='public' and c.table_name=t.table_name) as nb_colonnes
from information_schema.tables t
where t.table_schema='public' and t.table_name in
      ('cheques','cheque_notifications','cheque_messages','cheque_events','cheque_allocations')
order by t.table_name;

\echo '=== 2. Colonnes indispensables de cheque_notifications ==='
select column_name, data_type, is_nullable
from information_schema.columns
where table_name='cheque_notifications'
  and column_name in ('establishment_id','cheque_id','recipient_user_id','recipient_role',
                      'event_type','event_key','title','body','severity','status','read_at','meta')
order by column_name;

\echo '=== 3. Fonctions de rappels présentes ==='
select p.proname,
       pg_get_function_identity_arguments(p.oid) as args
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public'
  and p.proname in ('generate_cheque_reminders','cheques_echeances_proches','notify_cheque_reminders')
order by p.proname;

\echo '=== 4. CORRECTIF arrêt-rappels-au-dépôt présent ? (depose retiré du filtre) ==='
select case
  when (select prosrc from pg_proc p join pg_namespace n on n.oid=p.pronamespace
         where n.nspname='public' and p.proname='generate_cheque_reminders')
       like '%''en_attente'',''recu'',''a_deposer''%'
   and (select prosrc from pg_proc p join pg_namespace n on n.oid=p.pronamespace
         where n.nspname='public' and p.proname='generate_cheque_reminders')
       not like '%''a_deposer'',''depose''%'
  then 'OK — generate_cheque_reminders exclut bien « depose » (arrêt des rappels au dépôt)'
  else 'DEFECT — le filtre inclut encore « depose » : appliquer la migration 20261222120000'
end as statut_correctif_depose;

\echo '=== 5. Triggers liés aux chèques ==='
select c.relname as table_, t.tgname as trigger_,
       pg_get_triggerdef(t.oid) as definition
from pg_trigger t
join pg_class c on c.oid=t.tgrelid
join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relname ilike '%cheque%' and not t.tgisinternal
order by c.relname, t.tgname;

\echo '=== 6. Politiques RLS (isolation inter-établissements) ==='
select tablename, policyname, cmd
from pg_policies
where schemaname='public' and tablename ilike '%cheque%'
order by tablename, policyname;

\echo '=== 7. RLS activé sur les tables chèques ? ==='
select relname as table_, relrowsecurity as rls_actif
from pg_class
where relname in ('cheques','cheque_notifications','cheque_messages','cheque_events','cheque_allocations')
order by relname;

\echo '=== 8. Permissions (EXECUTE) sur la fonction de rappels ==='
select p.proname,
       (select count(*) from aclexplode(p.proacl) a
         where a.grantee=(select oid from pg_roles where rolname='authenticated')
           and a.privilege_type='EXECUTE') as grant_authenticated,
       (select count(*) from aclexplode(p.proacl) a
         where a.grantee=(select oid from pg_roles where rolname='anon')
           and a.privilege_type='EXECUTE') as grant_anon
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname in ('generate_cheque_reminders','cheques_echeances_proches');

\echo '=== 9. Prévention des doublons : unicité event_key ==='
select conname, contype,
       (select string_agg(att.attname::text, ', ' order by x.ord)
          from unnest(conkey) with ordinality x(k, ord)
          join pg_attribute att on att.attrelid=con.conrelid and att.attnum=x.k) as colonnes
from pg_constraint con
join pg_class c on c.oid=con.conrelid
where c.relname='cheque_notifications'
  and (con.contype='u' or con.contype='p')
order by conname;

\echo '=== 10. Historique et statuts des notifications (lecture seule) ==='
select status, severity, count(*) as nb
from public.cheque_notifications
group by status, severity
order by status, severity;

\echo '=== 11. Chèques « avant dépôt » susceptibles de générer un rappel ==='
select status, count(*) as nb
from public.cheques
where status in ('en_attente','recu','a_deposer')
group by status order by status;

\echo '=== Fin du diagnostic (lecture seule) ==='