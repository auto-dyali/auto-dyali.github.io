#!/usr/bin/env bash
# =============================================================================
# AUTO DYALI — Provisionnement PRODUCTION d'un compte CAISSIER (VERROUILLÉ).
#
# ⚠ SÉCURITÉ — seule chemin de création d'un compte caissier Production :
#   • cible codée en dur (`nxmsqqoflskfajqrqddw`) ; exige --go ET
#     --confirm-project=nxmsqqoflskfajqrqddw ;
#   • informations OBLIGATOIRES fournies par l'opérateur (rien n'est inventé) :
#       C2_PROD_CAISSIER_EMAIL       adresse e-mail du caissier (jamais devinée)
#       C2_PROD_CAISSIER_PASSWORD    mot de passe temporaire (variable d'env ;
#                                    jamais en argument, jamais journalisé :
#                                    toute sortie est masquée)
#       C2_PROD_CAISSIER_NAME        nom complet affiché
#       --establishment-id=<uuid>    établissement cible (un seul par exécution)
#   • refus explicite de l'établissement GV5 (`c396fd8b-5587-4665-829f-875db5f95d1a`,
#     périmètre protégé) et de tout établissement absent/inactif ;
#   • garde : enum `caissier` présent (0070 appliqué), profil existant avec un
#     autre rôle refusé ;
#   • permission STRICTEMENT MINIMALE : module `pos` (view/create/edit),
#     via l'addendum préparé `ADDENDUM-PERMISSIONS-CAISSIER-PREPARED_NOT_APPLIED.sql`
#     (idempotent, hors paquet C2) ; aucun autre module ;
#   • mot de passe : `must_change_password=true` par défaut (le compte temporaire
#     doit être changé à la première connexion ; `--no-force-password-change`
#     pour désactiver explicitement) ;
#   • aucune suppression, aucune donnée commerciale modifiée.
#
# Usage (après GO explicite uniquement) :
#   C2_PROD_CAISSIER_EMAIL='…' C2_PROD_CAISSIER_PASSWORD='…' \
#   C2_PROD_CAISSIER_NAME='…' \
#   supabase/production/chantier-2/c2-prod-caissier-provision.sh --go \
#     --confirm-project=nxmsqqoflskfajqrqddw \
#     --establishment-id=<UUID_ÉTABLISSEMENT>
# =============================================================================
set -euo pipefail

REF="nxmsqqoflskfajqrqddw"   # PRODUCTION — non modifiable
RACINE="$(cd "$(dirname "$0")/../../.." && pwd)"
ADDENDUM="$RACINE/supabase/production/chantier-2/ADDENDUM-PERMISSIONS-CAISSIER-PREPARED_NOT_APPLIED.sql"
ESTAB_GV5_INTERDIT="c396fd8b-5587-4665-829f-875db5f95d1a"   # GV5 VERIFICATION PRODUCTION — périmètre protégé

GO=0
CONFIRM=""
ESTAB=""
FORCE_PWD=1
for arg in "$@"; do
  case "$arg" in
    --go) GO=1 ;;
    --confirm-project=*) CONFIRM="${arg#*=}" ;;
    --establishment-id=*) ESTAB="${arg#*=}" ;;
    --no-force-password-change) FORCE_PWD=0 ;;
    *) echo "Argument inconnu : $arg" >&2; exit 64 ;;
  esac
done
if [ "$GO" -ne 1 ]; then echo "REFUS : le provisionnement exige --go (autorisation explicite)." >&2; exit 2; fi
if [ "$CONFIRM" != "$REF" ]; then echo "REFUS : --confirm-project=$REF obligatoire." >&2; exit 2; fi
if [ -z "${C2_PROD_CAISSIER_EMAIL:-}" ] || [ -z "${C2_PROD_CAISSIER_PASSWORD:-}" ] || [ -z "${C2_PROD_CAISSIER_NAME:-}" ]; then
  echo "REFUS : C2_PROD_CAISSIER_EMAIL / C2_PROD_CAISSIER_PASSWORD / C2_PROD_CAISSIER_NAME obligatoires (rien n'est inventé)." >&2; exit 2
fi
if [ -z "$ESTAB" ]; then echo "REFUS : --establishment-id=<uuid> obligatoire (un seul établissement par exécution)." >&2; exit 2; fi
if [ "$ESTAB" = "$ESTAB_GV5_INTERDIT" ]; then echo "REFUS : établissement GV5 interdit (périmètre protégé)." >&2; exit 2; fi
if [ ! -f "$ADDENDUM" ]; then echo "REFUS : addendum introuvable : $ADDENDUM" >&2; exit 2; fi

if [ -d "/Library/PostgreSQL/18/bin" ]; then export PATH="/Library/PostgreSQL/18/bin:$PATH"; fi
PGPASSFILE="${PGPASSFILE:-$HOME/.pgpass}"
LIGNE="$(grep -E "^[^:]*:[^:]*:[^:]*:postgres\.${REF}:" "$PGPASSFILE" | head -1)"
if [ -z "$LIGNE" ]; then echo "REFUS : aucune entrée pgpass pour postgres.${REF}." >&2; exit 2; fi
PGPW="$(printf '%s' "$LIGNE" | sed -E 's/^[^:]*:[^:]*:[^:]*:[^:]*://')"
if [ -z "$PGPW" ]; then echo "REFUS : mot de passe PostgreSQL vide." >&2; exit 2; fi

PSQL=(psql --host=aws-0-eu-west-1.pooler.supabase.com --port=5432 --dbname=postgres
      --username="postgres.${REF}" --no-password --no-psqlrc --set=ON_ERROR_STOP=1)

echo "== PROVISIONNEMENT CAISSIER — PRODUCTION ($REF) =="
echo "email : $C2_PROD_CAISSIER_EMAIL"
echo "établissement : $ESTAB"
echo

# ---- 1) Pré-contrôles lecture seule ------------------------------------------
PRE="$(PGPASSWORD="$PGPW" "${PSQL[@]}" -At -c "
select 'enum='||exists(select 1 from pg_enum e join pg_type t on t.oid=e.enumtypid where t.typname='user_role' and e.enumlabel='caissier'),
       'etab='||exists(select 1 from public.establishments where id='$ESTAB'::uuid and coalesce(is_active,true)),
       'profil_autre_role='||exists(select 1 from public.profiles p join auth.users u on u.id=p.id where u.email='$C2_PROD_CAISSIER_EMAIL' and p.role<>'caissier'::public.user_role),
       'compte_existant='||exists(select 1 from auth.users where email='$C2_PROD_CAISSIER_EMAIL')")"
echo "pré-check : $PRE"
case "$PRE" in
  *"enum=f"*) echo "REFUS : enum caissier absent (0070 non appliqué)." >&2; exit 2 ;;
  *"etab=f"*) echo "REFUS : établissement absent ou inactif." >&2; exit 2 ;;
  *"profil_autre_role=t"*) echo "REFUS : un profil avec un autre rôle existe déjà pour cet e-mail." >&2; exit 2 ;;
esac

# ---- 2) Compte Auth + profil (transaction unique, idempotent) -----------------
PGPASSWORD="$PGPW" "${PSQL[@]}" \
  --set=email="$C2_PROD_CAISSIER_EMAIL" --set=pwd="$C2_PROD_CAISSIER_PASSWORD" \
  --set=nom="$C2_PROD_CAISSIER_NAME" --set=estab="$ESTAB" --set=force_pwd="$FORCE_PWD" \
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
       jsonb_build_object('full_name', :'nom'),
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
select u.id, :'nom', :'estab'::uuid,
       'caissier'::public.user_role, true, (:'force_pwd'::int = 1),
       :'email', 'caissier', now()
  from auth.users u
 where u.email = :'email'
on conflict (id) do update
  set establishment_id = excluded.establishment_id,
      role = 'caissier'::public.user_role,
      is_active = true,
      must_change_password = (:'force_pwd'::int = 1),
      login_id = excluded.login_id,
      fonction = 'caissier';

commit;
SQL

# ---- 3) Permission minimale `pos` (addendum préparé, idempotent) --------------
PGPASSWORD="$PGPW" "${PSQL[@]}" -v establishment_id="$ESTAB" -f "$ADDENDUM" 2>&1 | sed -e "s/$PGPW/***/g"

# ---- 4) Vérification lecture seule --------------------------------------------
PGPASSWORD="$PGPW" "${PSQL[@]}" -At -c "
select 'PROFILE|' || p.id || '|' || p.role || '|' || p.establishment_id || '|active=' || p.is_active || '|must_change=' || p.must_change_password
  from public.profiles p
 where p.id = (select id from auth.users where email = '$C2_PROD_CAISSIER_EMAIL');" 2>&1 | sed -e "s/$PGPW/***/g"
PGPASSWORD="$PGPW" "${PSQL[@]}" -At -c "
select 'PERMISSION_POS|can_view=' || can_view || '|can_create=' || can_create || '|can_edit=' || can_edit || '|can_delete=' || can_delete
  from public.permissions
 where establishment_id = '$ESTAB'::uuid and role = 'caissier'::public.user_role and module = 'pos';" 2>&1 | sed -e "s/$PGPW/***/g"

echo
echo "== PROVISIONNEMENT CAISSIER TERMINÉ (Production, établissement unique) =="
