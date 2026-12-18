#!/usr/bin/env bash
# =============================================================================
# CHANTIER 2 — SETUP DONNÉES DE TEST STAGING : CAISSIER E2E DÉDIÉ
#
# ⚠ STAGING UNIQUEMENT (référence codée en dur, Production refusée).
#   • crée (ou met à jour) un compte Auth + profil `caissier` dédié ;
#   • accorde la permission `pos` (view/create/edit) au rôle `caissier` sur
#     l'établissement de test — permission nécessaire pour que la RPC
#     pos_checkout_intervention et l'AUTO POS fonctionnent réellement ;
#   • aucun secret affiché : mot de passe lu dans la variable
#     C2_E2E_CAISSIER_PASSWORD (jamais passée en argument ni journalisée) ;
#   • mot de passe PostgreSQL lu dans ~/.pgpass, jamais affiché ;
#   • exige --go.
#
# Ce script n'est PAS une migration : il prépare uniquement des données de test
# réversibles sur Staging. L'équivalent Production (permissions caissier) est
# un addendum séparé, jamais exécuté par ce script.
#
# Usage :
#   C2_E2E_CAISSIER_PASSWORD='…' supabase/staging/chantier-2/e2e-caissier-setup.sh --go
# =============================================================================
set -euo pipefail

REF="yocufscgninxiihwiepa"   # STAGING — non modifiable
EMAIL="${C2_E2E_CAISSIER_EMAIL:-e2e.caissier.c2@staging.autodyali.test}"
ESTAB="c4d48b05-4bba-4529-a14b-7ada05e14313"

GO=0
for arg in "$@"; do
  case "$arg" in
    --go) GO=1 ;;
    *) echo "Argument inconnu : $arg" >&2; exit 64 ;;
  esac
done
if [ "$GO" -ne 1 ]; then
  echo "REFUS : exiger --go (données de test Staging)." >&2
  exit 2
fi
if [ -z "${C2_E2E_CAISSIER_PASSWORD:-}" ]; then
  echo "REFUS : variable C2_E2E_CAISSIER_PASSWORD requise (jamais en argument)." >&2
  exit 2
fi

if [ -d "/Library/PostgreSQL/18/bin" ]; then
  export PATH="/Library/PostgreSQL/18/bin:$PATH"
fi

PGPASSFILE="${PGPASSFILE:-$HOME/.pgpass}"
if [ ! -f "$PGPASSFILE" ]; then echo "REFUS : $PGPASSFILE introuvable." >&2; exit 2; fi
LIGNE="$(grep -E "^[^:]*:[^:]*:[^:]*:postgres\.${REF}:" "$PGPASSFILE" | head -1)"
if [ -z "$LIGNE" ]; then
  echo "REFUS : aucune entrée pgpass pour postgres.${REF}." >&2
  exit 2
fi
PGPW="$(printf '%s' "$LIGNE" | sed -E 's/^[^:]*:[^:]*:[^:]*:[^:]*://')"
if [ -z "$PGPW" ]; then echo "REFUS : mot de passe PostgreSQL vide." >&2; exit 2; fi

echo "== SETUP CAISSIER E2E — STAGING ($REF) =="
echo "compte : $EMAIL"
echo "établissement : $ESTAB"
echo

PGPASSWORD="$PGPW" psql \
  --host="aws-0-eu-west-1.pooler.supabase.com" --port=5432 --dbname=postgres \
  --username="postgres.${REF}" --no-password --no-psqlrc \
  --set=ON_ERROR_STOP=1 \
  --set=email="$EMAIL" --set=pwd="$C2_E2E_CAISSIER_PASSWORD" --set=estab="$ESTAB" \
  --file=- <<'SQL' 2>&1 | sed -e "s/$PGPW/***/g"
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data,
  confirmation_token, recovery_token, email_change, email_change_token_new,
  email_change_token_current, reauthentication_token, phone_change, phone_change_token,
  created_at, updated_at
)
select gen_random_uuid(),
       '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated',
       :'email',
       crypt(:'pwd', gen_salt('bf')),
       now(),
       '{"provider":"email","providers":["email"]}'::jsonb,
       '{"full_name":"E2E Caissier C2"}'::jsonb,
       '', '', '', '', '', '', '', '',
       now(), now()
 where not exists (select 1 from auth.users where email = :'email');

-- Mise à jour déterministe si le compte existe déjà (idempotent).
update auth.users
   set encrypted_password = crypt(:'pwd', gen_salt('bf')),
       email_confirmed_at = coalesce(email_confirmed_at, now()),
       updated_at = now(),
       confirmation_token = '',
       recovery_token = '',
       email_change = '',
       email_change_token_new = '',
       email_change_token_current = '',
       reauthentication_token = '',
       phone_change = '',
       phone_change_token = ''
 where email = :'email';

insert into auth.identities (
  provider_id, user_id, identity_data, provider,
  last_sign_in_at, created_at, updated_at
)
select u.id, u.id,
       jsonb_build_object('sub', u.id::text, 'email', u.email,
                          'email_verified', true, 'phone_verified', false),
       'email', now(), now(), now()
  from auth.users u
 where u.email = :'email'
   and not exists (select 1 from auth.identities i
                   where i.user_id = u.id and i.provider = 'email');

insert into public.profiles (
  id, full_name, establishment_id, role, is_active, must_change_password,
  login_id, fonction, created_at
)
select u.id, 'E2E Caissier C2', :'estab'::uuid,
       'caissier'::public.user_role, true, false,
       :'email', 'caissier', now()
  from auth.users u
 where u.email = :'email'
on conflict (id) do update
  set establishment_id = excluded.establishment_id,
      role = 'caissier'::public.user_role,
      is_active = true,
      must_change_password = false,
      login_id = excluded.login_id,
      fonction = 'caissier';

-- Permission AUTO POS pour le rôle caissier (établissement de test uniquement).
insert into public.permissions (
  establishment_id, role, module, can_view, can_create, can_edit, can_delete
)
values (:'estab'::uuid, 'caissier'::public.user_role, 'pos', true, true, true, false)
on conflict (establishment_id, role, module) do update
  set can_view = true, can_create = true, can_edit = true, can_delete = false;

commit;

select 'PROFILE|' || p.id || '|' || p.role || '|' || p.establishment_id || '|' || p.is_active
  from public.profiles p
 where p.id = (select id from auth.users where email = :'email');

select 'PERMISSION_POS|' || can_view || '|' || can_create || '|' || can_edit || '|' || can_delete
  from public.permissions
 where establishment_id = :'estab'::uuid and role = 'caissier' and module = 'pos';
SQL

echo
echo "== SETUP CAISSIER E2E TERMINÉ (STAGING uniquement) =="
