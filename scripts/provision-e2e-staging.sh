#!/usr/bin/env bash
# =============================================================================
# AUTO DYALI — Provisionnement des comptes E2E sur STAGING (yocufscgninxiihwiepa)
# MISSION CHÈQUES MÉGA PRO §4/§2 — exécuté le 30/12/2026 sur accès STAGING
# autorisé (rôle postgres via ~/.pgpass, même canal que psql-write-staging.sh).
#
# CE QUE FAIT CE SCRIPT :
#   • crée 2 établissements de test (« E2E-TEST-AUTO-DYALI » + « E2E-TEST-ISO »)
#     avec abonnement gold (feature « cheques » activée pour gold/silver),
#     2 produits en stock, 1 fournisseur + 1 facture à payer ;
#   • crée 3 comptes d'authentification STAGING (manager, caissier, manager2
#     du second établissement) via auth.users + auth.identities (bcrypt pgcrypto,
#     motif documenté GoTrue) + profiles + permissions (pos/cheques/suppliers) ;
#   • écrit .env.playwright.local (GITIGNORED — .gitignore `.env.*`) avec les
#     identifiants ; AUCUN mot de passe n'est affiché, versionné ou loggé ;
#   • ne touche JAMAIS à la Production (refus explicite si REF ≠ STAGING).
#
# RÉVOCATION : voir docs/cheques/demande-provisionnement-e2e-staging-2026-12-30.md §6
#   (suppression des comptes auth + données E2E traçables par préfixe).
#
# Usage : bash scripts/provision-e2e-staging.sh
# Idempotence : les e-mails sont uniques (contrainte auth.users) — un second
#   run échoue proprement ; révoquer d'abord (§6) ou changer de suffixe.
# =============================================================================
set -euo pipefail

REF="yocufscgninxiihwiepa"   # STAGING — non modifiable
PROD_REF="nxmsqqoflskfajqrqddw"
POOLER_HOST="aws-0-eu-west-1.pooler.supabase.com"
POOLER_PORT="5432"
DOMAIN_TEST="autodyali-e2e.test"

if [ "$REF" = "$PROD_REF" ]; then echo "REFUS : production interdite." >&2; exit 2; fi

PGPASSFILE="${PGPASSFILE:-$HOME/.pgpass}"
LIGNE_PGPASS="$(grep -E "^[^:]*:[^:]*:[^:]*:postgres\.${REF}:" "$PGPASSFILE" | head -1)"
[ -n "$LIGNE_PGPASS" ] || { echo "REFUS : aucune entrée pgpass pour postgres.$REF." >&2; exit 2; }
PASSWORD="$(printf '%s' "$LIGNE_PGPASS" | sed -E 's/^[^:]*:[^:]*:[^:]*:[^:]*://')"
[ -n "$PASSWORD" ] || { echo "REFUS : mot de passe pgpass vide." >&2; exit 2; }

# Vérification .gitignore AVANT d'écrire les identifiants.
if ! git check-ignore -q .env.playwright.local; then
  echo "REFUS : .env.playwright.local n'est pas ignoré par git — arrêt." >&2
  exit 2
fi

TMPDIR_E2E="$(mktemp -d /private/var/folders/rc/5y3hwpmx3356vmp7kjm1nnb80000gn/T/opencode/e2e-provision.XXXXXX)"
trap 'rm -rf "$TMPDIR_E2E"' EXIT

# Mots de passe aléatoires — jamais affichés (uniquement écrits dans le SQL
# temporaire puis .env.playwright.local, fichier gitignore 600).
PW_MGR="$(openssl rand -hex 12)"
PW_CAI="$(openssl rand -hex 12)"
PW_MGR2="$(openssl rand -hex 12)"
SUFFIXE="$(date -u +%y%m%d%H%M%S)"

SQL_FILE="$TMPDIR_E2E/provision.sql"
cat > "$SQL_FILE" <<SQL
-- Provisionnement E2E STAGING (suffixe $SUFFIXE) — transaction unique.
begin;

do \$\$
declare
  v_est_a   uuid := gen_random_uuid();
  v_est_b   uuid := gen_random_uuid();
  v_uid_mgr uuid := gen_random_uuid();
  v_uid_cai uuid := gen_random_uuid();
  v_uid_m2  uuid := gen_random_uuid();
  v_sup     uuid;
  v_fac     uuid;
begin
  -- Établissements de test (plan gold : feature « cheques » activée).
  insert into public.establishments
    (id, name, slug, currency, timezone, plan, is_active, created_at, updated_at, storage_used_bytes)
  values
    (v_est_a, 'E2E-TEST-AUTO-DYALI', 'e2e-test-auto-dyali-$SUFFIXE', 'MAD', 'Africa/Casablanca', 'gold', true, now(), now(), 0),
    (v_est_b, 'E2E-TEST-ISO', 'e2e-test-iso-$SUFFIXE', 'MAD', 'Africa/Casablanca', 'gold', true, now(), now(), 0);

  -- Abonnements actifs (current_establishment_id() exige une souscription en vigueur).
  insert into public.subscriptions (establishment_id, plan_code, status, started_at, created_at, updated_at)
  values (v_est_a, 'gold', 'active', now(), now(), now()),
         (v_est_b, 'gold', 'active', now(), now(), now());

  -- Produits en stock (scénarios POS + anti-doublon stock >= 2).
  -- Contrainte products_category_check : slugs uniquement (ex. 'piece').
  insert into public.products
    (establishment_id, sku, name, category, unit, purchase_price, sale_price, tax_rate, min_stock, is_active, created_at, stock)
  values
    (v_est_a, 'E2E-PROD-1-$SUFFIXE', 'Produit E2E Test 1', 'piece', 'unité', 50, 100, 0, 0, true, now(), 10),
    (v_est_a, 'E2E-PROD-2-$SUFFIXE', 'Produit E2E Test 2', 'piece', 'unité', 60, 250, 0, 0, true, now(), 10);

  -- Fournisseur + facture avec solde dû (scénario paiement fournisseur).
  insert into public.suppliers (establishment_id, name, created_at)
  values (v_est_a, 'E2E Fournisseur Test SARL', now())
  returning id into v_sup;
  insert into public.supplier_invoices
    (establishment_id, supplier_id, number, invoice_date, due_date, total, paid_amount, status, created_at, updated_at)
  values (v_est_a, v_sup, 'E2E-FAC-$SUFFIXE', current_date, current_date + 30, 500, 0, 'a_payer', now(), now())
  returning id into v_fac;

  -- Comptes d'authentification STAGING (bcrypt pgcrypto — motif GoTrue documenté).
  -- IMPORTANT (diagnostics réels du 30/12/2026, GoTrue v2.201.0) :
  --   1. instance_id DOIT valoir '00000000-0000-0000-0000-000000000000'
  --      (uuid.Nil) : la recherche GoTrue filtre `instance_id = uuid.Nil`
  --      (NULL ⇒ utilisateur introuvable ⇒ 400).
  --   2. Les colonnes texte « tokens » (confirmation_token, recovery_token,
  --      email_change_token_new, email_change, reauthentication_token) DOIVENT
  --      valoir '' (chaîne vide) et NON NULL : le struct GoTrue les scanne en
  --      string non nullable (NULL ⇒ « Database error querying schema » 500).
  insert into auth.users
    (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
     confirmation_token, recovery_token, email_change_token_new, email_change,
     reauthentication_token, raw_app_meta_data, raw_user_meta_data, is_sso_user, created_at, updated_at)
  values
    (v_uid_mgr, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'e2e.manager@$DOMAIN_TEST',
     crypt('$PW_MGR', gen_salt('bf', 10)), now(), '', '', '', '', '',
     '{"provider": "email", "providers": ["email"]}', '{"fonction": "manager", "full_name": "E2E Manager Test", "email_verified": true}', false, now(), now()),
    (v_uid_cai, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'e2e.caissier@$DOMAIN_TEST',
     crypt('$PW_CAI', gen_salt('bf', 10)), now(), '', '', '', '', '',
     '{"provider": "email", "providers": ["email"]}', '{"fonction": "caissier", "full_name": "E2E Caissier Test", "email_verified": true}', false, now(), now()),
    (v_uid_m2, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'e2e.manager2@$DOMAIN_TEST',
     crypt('$PW_MGR2', gen_salt('bf', 10)), now(), '', '', '', '', '',
     '{"provider": "email", "providers": ["email"]}', '{"fonction": "manager", "full_name": "E2E Manager2 Test", "email_verified": true}', false, now(), now());

  -- NOTE : auth.identities.email est une colonne GENERATED (dérivée de
  -- identity_data->>'email') — elle ne doit PAS être fournie à l'insert.
  insert into auth.identities (id, provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values
    (gen_random_uuid(), v_uid_mgr::text, v_uid_mgr,
     jsonb_build_object('sub', v_uid_mgr::text, 'email', 'e2e.manager@$DOMAIN_TEST', 'email_verified', true), 'email', null, now(), now()),
    (gen_random_uuid(), v_uid_cai::text, v_uid_cai,
     jsonb_build_object('sub', v_uid_cai::text, 'email', 'e2e.caissier@$DOMAIN_TEST', 'email_verified', true), 'email', null, now(), now()),
    (gen_random_uuid(), v_uid_m2::text, v_uid_m2,
     jsonb_build_object('sub', v_uid_m2::text, 'email', 'e2e.manager2@$DOMAIN_TEST', 'email_verified', true), 'email', null, now(), now());

  -- Profils applicatifs.
  insert into public.profiles (id, full_name, establishment_id, role, is_active, created_at, must_change_password)
  values
    (v_uid_mgr, 'E2E Manager Test', v_est_a, 'manager', true, now(), false),
    (v_uid_cai, 'E2E Caissier Test', v_est_a, 'caissier', true, now(), false),
    (v_uid_m2, 'E2E Manager2 Test', v_est_b, 'manager', true, now(), false);

  -- Permissions modules (my_permissions lit cette table).
  insert into public.permissions (id, establishment_id, role, module, can_view, can_create, can_edit, can_delete)
  values
    (gen_random_uuid(), v_est_a, 'caissier', 'dashboard',  true, true, true, true),
    (gen_random_uuid(), v_est_a, 'caissier', 'pos',        true, true, true, false),
    (gen_random_uuid(), v_est_a, 'caissier', 'cheques',    true, true, true, false),
    (gen_random_uuid(), v_est_a, 'caissier', 'clients',    true, true, true, false),
    (gen_random_uuid(), v_est_a, 'caissier', 'stock',      true, true, true, false),
    (gen_random_uuid(), v_est_a, 'caissier', 'suppliers',  true, true, false, false),
    (gen_random_uuid(), v_est_a, 'manager',  'dashboard',  true, true, true, true),
    (gen_random_uuid(), v_est_a, 'manager',  'pos',        true, true, true, true),
    (gen_random_uuid(), v_est_a, 'manager',  'cheques',    true, true, true, true),
    (gen_random_uuid(), v_est_a, 'manager',  'clients',    true, true, true, true),
    (gen_random_uuid(), v_est_a, 'manager',  'stock',      true, true, true, true),
    (gen_random_uuid(), v_est_a, 'manager',  'suppliers',  true, true, true, true),
    (gen_random_uuid(), v_est_b, 'manager',  'dashboard',  true, true, true, true),
    (gen_random_uuid(), v_est_b, 'manager',  'cheques',    true, true, true, true);

  raise notice 'E2E provisioning OK — est_a=% est_b=%', v_est_a, v_est_b;
end \$\$;

commit;
SQL

echo "▸ Provisionnement E2E STAGING ($REF) — suffixe $SUFFIXE"
set +e
# SÉCURITÉ : psql REJOUE la requête en cas d'erreur — on masque donc TOUS les
# mots de passe (pgpass + 3 E2E) dans la sortie, y compris les messages d'erreur.
PGPASSWORD="$PASSWORD" psql \
  --host="$POOLER_HOST" --port="$POOLER_PORT" --dbname=postgres \
  --username="postgres.$REF" --no-password --set=ON_ERROR_STOP=1 \
  --file="$SQL_FILE" 2>&1 \
  | sed -e "s/$PASSWORD/***/g" -e "s/$PW_MGR/***/g" -e "s/$PW_CAI/***/g" -e "s/$PW_MGR2/***/g"
PSQL_RC=${PIPESTATUS[0]}
set -e
if [ "$PSQL_RC" -ne 0 ]; then
  echo "REFUS : provisioning échoué (code $PSQL_RC) — transaction annulée côté base, aucun .env écrit." >&2
  shred -u "$SQL_FILE" 2>/dev/null || rm -f "$SQL_FILE"
  exit "$PSQL_RC"
fi

# Écriture des identifiants dans .env.playwright.local (gitignore, chmod 600).
cat > .env.playwright.local <<ENV
# Comptes E2E STAGING — générés le $SUFFIXE par scripts/provision-e2e-staging.sh.
# NE JAMAIS versionner (gitignore \`.env.*\`). Révocation : docs §6.
E2E_BASE_URL=http://localhost:3100
E2E_MANAGER_EMAIL=e2e.manager@$DOMAIN_TEST
E2E_MANAGER_PASSWORD=$PW_MGR
E2E_CAISSIER_EMAIL=e2e.caissier@$DOMAIN_TEST
E2E_CAISSIER_PASSWORD=$PW_CAI
E2E_MANAGER2_EMAIL=e2e.manager2@$DOMAIN_TEST
E2E_MANAGER2_PASSWORD=$PW_MGR2
ENV
chmod 600 .env.playwright.local

# Suppression immédiate du SQL temporaire (contient les mots de passe en clair).
shred -u "$SQL_FILE" 2>/dev/null || rm -f "$SQL_FILE"

echo "▸ Identifiants écrits dans .env.playwright.local (chmod 600, gitignore vérifié)."
echo "▸ Contrôles (sans secrets) :"
PGPASSWORD="$PASSWORD" psql \
  --host="$POOLER_HOST" --port="$POOLER_PORT" --dbname=postgres \
  --username="postgres.$REF" --no-password --tuples-only --set=ON_ERROR_STOP=1 --file=- <<SQL 2>&1 | sed -e "s/$PASSWORD/***/g"
select 'COMPTE', u.email, p.role::text, e.name
  from auth.users u
  join public.profiles p on p.id = u.id
  join public.establishments e on e.id = p.establishment_id
 where u.email like 'e2e.%@$DOMAIN_TEST' order by u.email;
select 'ETABLISSEMENT', name, plan, is_active::text from public.establishments where name like 'E2E-TEST%' order by name;
select 'PRODUIT', sku, stock::text from public.products where sku like 'E2E-PROD%' order by sku;
select 'FACTURE', number, total::text, status from public.supplier_invoices where number like 'E2E-FAC%' order by number;
SQL
echo "▸ Terminé. E2E réels : voir docs/cheques/demande-provisionnement-e2e-staging-2026-12-30.md §4 (commande d'exécution)."
