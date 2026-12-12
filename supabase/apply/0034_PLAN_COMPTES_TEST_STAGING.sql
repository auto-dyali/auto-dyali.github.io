-- AUTO_D — PLAN de création des 2 comptes de test STAGING (Manager + Employee).
--
-- ⚠ CE FICHIER N'EST PAS UNE MIGRATION AUTO-APPLIQUÉE.
--   Il vit dans `supabase/apply/` (bucket « en attente d'exécution explicite »)
--   et ne sera JAMAIS appliqué par `supabase db push`, ni par le bootstrap
--   local (qui ne rejoue que `supabase/migrations/*.sql`).
--   Il exige un GO EXPLICITE et ne doit JAMAIS être exécuté sur Production.
--
-- ══════════════════════════════════════════════════════════════════════════
-- 1. POURQUOI CES COMPTES
-- ══════════════════════════════════════════════════════════════════════════
--   Les tests IT-01→IT-11 doivent être joués EN CONDITIONS RÉELLES sur
--   Staging, avec le VRAI code applicatif (`retournerVente` de
--   `src/modules/new-pos/services/sales.service.ts`) et une VRAIE session
--   Supabase Auth. Cela exige 2 comptes réels :
--     • un MANAGER  → doit pouvoir rembourser (IT-01→IT-10) ;
--     • un EMPLOYEE → ne doit PAS pouvoir rembourser ni écrire directement
--                     dans les tables de caisse (IT-11).
--   Les deux doivent appartenir au MÊME établissement de test, afin que le
--   contrôle d'établissement (`current_establishment_id()`) soit satisfait
--   et que le contournement IT-11 soit mesuré sur le tenant légitime.
--
-- ══════════════════════════════════════════════════════════════════════════
-- 2. AUCUN SECRET DANS CE FICHIER
-- ══════════════════════════════════════════════════════════════════════════
--   Les mots de passe ne sont JAMAIS écrits ici, ni dans le dépôt, ni dans
--   un rapport. Ils sont fournis par des variables psql définies dans un
--   fichier LOCAL, hors dépôt, en permissions 600 :
--
--     # dans $HOME (hors dépôt, hors Git)
--     umask 077
--     cat > ~/auto_d_test_accounts.local.sql <<'EOF'
--     \set email_manager  'manager.test@<domaine-de-test>'
--     \set email_employee 'employee.test@<domaine-de-test>'
--     \set pwd_manager    '<mot-de-passe-fort-du-manager>'
--     \set pwd_employee   '<mot-de-passe-fort-de-l-employe>'
--     EOF
--
--   Puis les DEUX fichiers sont joués dans la MÊME session psql (les
--   variables psql sont portées par la session) :
--
--     psql "$DATABASE_URL_STAGING" -v ON_ERROR_STOP=1 \
--       -f ~/auto_d_test_accounts.local.sql \
--       -f supabase/apply/0034_PLAN_COMPTES_TEST_STAGING.sql
--
--   La ligne de commande ne contient AUCUN secret ; le mot de passe ne
--   transite que par le canal chiffré TLS vers PostgreSQL.
--
-- ══════════════════════════════════════════════════════════════════════════
-- 3. AUTORISATIONS MINIMALES
-- ══════════════════════════════════════════════════════════════════════════
--   Le rôle du refunds est contrôlé par `profiles.role` (via
--   `public.is_manager()`), PAS par la table `permissions`. Les permissions
--   ne servent qu'à l'affichage et aux garde-fous applicatifs :
--     • MANAGER  → module 'pos' : view/create/edit = OUI, delete = NON
--     • EMPLOYEE → module 'pos' : view = OUI, create/edit/delete = NON
--   Aucun module métier n'est ouvert au compte employee (ni 'clients', ni
--   'crm', ni 'finance', ni 'stock') : le compte ne sert qu'à IT-11.
--
-- ══════════════════════════════════════════════════════════════════════════
-- 4. NETTOYAGE
-- ══════════════════════════════════════════════════════════════════════════
--   Le fichier `supabase/apply/0035_NETTOYAGE_COMPTES_TEST_STAGING.sql`
--   supprime : les 2 profils, les permissions du rôle employee sur
--   l'établissement de test, les 2 auth.users (+ identities), puis
--   l'établissement de test et ses fixtures POS.
--
-- ──────────────────────────────────────────────────────────────────────────

\set ON_ERROR_STOP on

-- ─────────────────────────────────── 0. garde-fous (variables + cible) ─────
-- Les variables absentes sont neutralisées en chaîne vide : le contrôle
-- réel est fait en SQL (voir pg_temp.auto_d_assert) afin de produire un
-- message d'erreur explicite et un code de sortie non nul.
\if :{?pwd_manager}
\else
  \set pwd_manager ''
\endif
\if :{?pwd_employee}
\else
  \set pwd_employee ''
\endif
\if :{?email_manager}
\else
  \set email_manager ''
\endif
\if :{?email_employee}
\else
  \set email_employee ''
\endif

create or replace function pg_temp.auto_d_assert(cond boolean, msg text)
returns void language plpgsql as $$
begin
  if cond is not true then
    raise exception '%', msg;
  end if;
end;
$$;

select pg_temp.auto_d_assert(length(:'pwd_manager') > 0,
  'AUTO_D ARRÊT : le mot de passe du manager est absent ou vide (jouez ~/auto_d_test_accounts.local.sql).');
select pg_temp.auto_d_assert(length(:'pwd_employee') > 0,
  'AUTO_D ARRÊT : le mot de passe de l''employé est absent ou vide (jouez ~/auto_d_test_accounts.local.sql).');
select pg_temp.auto_d_assert(length(:'email_manager') > 0,
  'AUTO_D ARRÊT : l''adresse du manager est absente ou vide.');
select pg_temp.auto_d_assert(length(:'email_employee') > 0,
  'AUTO_D ARRÊT : l''adresse de l''employé est absente ou vide.');
select pg_temp.auto_d_assert(:'email_manager' <> :'email_employee',
  'AUTO_D ARRÊT : les adresses manager et employee doivent être différentes.');

\echo ''
\echo '── AUTO_D : précontrôles STAGING (avant création des comptes de test) ──'

do $$
declare
  v_rpc   integer;
  v_stock text;
  v_guard integer;
begin
  -- La cible DOIT être Staging : ce plan ne s'exécute jamais en Production.
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname = 'refund_pos_sale') then
    select count(*) into v_rpc from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = 'refund_pos_sale';
  else
    v_rpc := 0;
  end if;
  if v_rpc = 0 then
    raise exception 'AUTO_D ARRÊT : la RPC refund_pos_sale est absente — la migration B-02 doit être appliquée AVANT (Staging).';
  end if;

  select format_type(a.atttypid, a.atttypmod) into v_stock
    from pg_attribute a
   where a.attrelid = 'public.products'::regclass
     and a.attname = 'stock' and not a.attisdropped;
  if v_stock not like 'numeric%' then
    raise warning 'AUTO_D ATTENTION : products.stock est % (B-03 non appliquée) — IT-08 mesurera une dérive documentée.', v_stock;
  end if;

  select count(*) into v_guard
    from pg_policy
   where polrelid in ('public.sales'::regclass, 'public.payments'::regclass,
                      'public.stock_movements'::regclass)
     and polpermissive = false and polname like '%\_guard';
  if v_guard < 6 then
    raise warning 'AUTO_D ATTENTION : seulement % policy(s) restrictive(s) B-02 présentes (6 attendues) — IT-11 mesurera l''écart.', v_guard;
  end if;

  raise notice 'AUTO_D : précontrôles OK (RPC présente, stock = %, % guards restrictives).', v_stock, v_guard;
end;
$$;

-- ─────────────────────────────────── 1. établissement de test (dédié) ────
\echo ''
\echo '── AUTO_D : établissement de test dédié ──'

insert into public.establishments (id, name, slug, plan, is_active, created_at, updated_at)
select gen_random_uuid(),
       'AUTO D — Test B02/B03',
       'auto-d-test-b02-b03',
       'standard',
       true, now(), now()
 where not exists (select 1 from public.establishments where slug = 'auto-d-test-b02-b03');

-- ─────────────────────────────────── 2. comptes Auth (idempotent) ────────
\echo ''
\echo '── AUTO_D : création des comptes Auth (idempotent) ──'

insert into auth.users (
  id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select gen_random_uuid(),
       'authenticated', 'authenticated',
       :'email_manager',
       crypt(:'pwd_manager', gen_salt('bf')),
       now(),
       '{"provider":"email","providers":["email"],"role":"authenticated"}'::jsonb,
       '{"role":"manager"}'::jsonb,
       now(), now()
 where not exists (select 1 from auth.users where email = :'email_manager');

insert into auth.users (
  id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select gen_random_uuid(),
       'authenticated', 'authenticated',
       :'email_employee',
       crypt(:'pwd_employee', gen_salt('bf')),
       now(),
       '{"provider":"email","providers":["email"],"role":"authenticated"}'::jsonb,
       '{"role":"employee"}'::jsonb,
       now(), now()
 where not exists (select 1 from auth.users where email = :'email_employee');

-- Identités « email » (indispensables pour signInWithPassword).
insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at, email)
select u.id, u.id,
       jsonb_build_object('sub', u.id::text, 'email', u.email,
                          'email_verified', true, 'phone_verified', false),
       'email', now(), now(), now(), u.email
  from auth.users u
 where u.email in (:'email_manager', :'email_employee')
   and not exists (select 1 from auth.identities i
                    where i.user_id = u.id and i.provider = 'email');

-- ─────────────────────────────────── 3. profils applicatifs ──────────────
\echo ''
\echo '── AUTO_D : profils et rôles ──'

insert into public.profiles (id, full_name, establishment_id, role, is_active, must_change_password, created_at)
select u.id,
       'AUTO D — Manager de test',
       e.id,
       'manager'::public.user_role,
       true, false, now()
  from auth.users u
  cross join (select id from public.establishments where slug = 'auto-d-test-b02-b03' limit 1) e
 where u.email = :'email_manager'
   and not exists (select 1 from public.profiles p where p.id = u.id);

insert into public.profiles (id, full_name, establishment_id, role, is_active, must_change_password, created_at)
select u.id,
       'AUTO D — Employé de test',
       e.id,
       'employee'::public.user_role,
       true, false, now()
  from auth.users u
  cross join (select id from public.establishments where slug = 'auto-d-test-b02-b03' limit 1) e
 where u.email = :'email_employee'
   and not exists (select 1 from public.profiles p where p.id = u.id);

-- Si les profils existaient déjà : on réaligne rôle / établissement.
update public.profiles p
   set establishment_id = e.id,
       role = 'manager'::public.user_role,
       is_active = true,
       must_change_password = false,
       full_name = 'AUTO D — Manager de test'
  from auth.users u, public.establishments e
 where u.email = :'email_manager'
   and p.id = u.id
   and e.slug = 'auto-d-test-b02-b03';

update public.profiles p
   set establishment_id = e.id,
       role = 'employee'::public.user_role,
       is_active = true,
       must_change_password = false,
       full_name = 'AUTO D — Employé de test'
  from auth.users u, public.establishments e
 where u.email = :'email_employee'
   and p.id = u.id
   and e.slug = 'auto-d-test-b02-b03';

-- ─────────────────────────────────── 4. permissions minimales ────────────
\echo ''
\echo '── AUTO_D : permissions minimales (module pos uniquement) ──'

insert into public.permissions (establishment_id, role, module, can_view, can_create, can_edit, can_delete)
select e.id, v.role::public.user_role, v.module, v.can_view, v.can_create, v.can_edit, v.can_delete
  from public.establishments e
 cross join (values
     ('manager'::public.user_role, 'pos',      true,  true,  true,  false),
     ('manager'::public.user_role, 'dashboard', true, false, false, false),
     ('employee'::public.user_role, 'pos',      true,  false, false, false),
     ('employee'::public.user_role, 'dashboard', true, false, false, false)
   ) as v(role, module, can_view, can_create, can_edit, can_delete)
 where e.slug = 'auto-d-test-b02-b03'
on conflict (establishment_id, role, module) do update
   set can_view   = excluded.can_view,
       can_create = excluded.can_create,
       can_edit   = excluded.can_edit,
       can_delete = excluded.can_delete;

-- ─────────────────────────────────── 5. vérification (sans secret) ───────
\echo ''
\echo '── AUTO_D : vérification (aucun secret affiché) ──'

select p.role::text as role,
       p.is_active,
       p.must_change_password,
       (p.establishment_id is not null) as rattache,
       (u.email is not null) as auth_user_present,
       (select count(*) from auth.identities i where i.user_id = u.id and i.provider = 'email') as identites_email
  from public.profiles p
  join auth.users u on u.id = p.id
 where p.establishment_id = (select id from public.establishments where slug = 'auto-d-test-b02-b03')
 order by p.role;

select r.role::text as role, r.module, r.can_view, r.can_create, r.can_edit, r.can_delete
  from public.permissions r
  join public.establishments e on e.id = r.establishment_id
 where e.slug = 'auto-d-test-b02-b03'
 order by r.role, r.module;

\echo ''
\echo '✓ AUTO_D : les 2 comptes de test Staging sont prêts.'
\echo '  Rappel : les mots de passe ne doivent jamais être écrits dans un'
\echo '  rapport, un ticket, un commit ou une capture d''écran.'
\echo ''
