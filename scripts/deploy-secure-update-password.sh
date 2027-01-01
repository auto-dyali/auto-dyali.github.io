#!/usr/bin/env bash
# Déploiement de l'Edge Function `secure-update-password` sur STAGING.
#
# Garde-fous :
#   - le project-ref cible doit être exactement Staging (`yocufscgninxiihwiepa`) ;
#     toute autre valeur est refusée ;
#   - l'authentification Supabase CLI doit être confirmée avant toute action ;
#   - la présence de la fonction est vérifiée après déploiement.
# Aucun secret n'est requis pour ce déploiement (SUPABASE_URL /
# SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY sont injectés automatiquement
# dans l'Edge Runtime).
set -euo pipefail

EXPECTED_PROJECT_REF="yocufscgninxiihwiepa"
FUNCTION="secure-update-password"

fail() {
  echo "ERREUR : $1" >&2
  exit 1
}

# Refus explicite si une autre ref est passé par l'environnement
if [ -n "${SUPABASE_PROJECT_REF:-}" ] && [ "${SUPABASE_PROJECT_REF}" != "${EXPECTED_PROJECT_REF}" ]; then
  fail "SUPABASE_PROJECT_REF='${SUPABASE_PROJECT_REF}' refusé : ce script cible exclusivement Staging (${EXPECTED_PROJECT_REF})."
fi

# 1) CLI Supabase disponible
if ! command -v supabase >/dev/null 2>&1; then
  fail "Supabase CLI indisponible. Installez-la puis lancez 'supabase login'."
fi

# 2) Authentification confirmée
if ! supabase whoami >/dev/null 2>&1; then
  fail "Non authentifié auprès de Supabase. Lancez 'supabase login' d'abord."
fi

# 3) Le projet cible doit être Staging
PROJECTS="$(supabase projects list 2>/dev/null || true)"
if ! grep -q "${EXPECTED_PROJECT_REF}" <<<"$PROJECTS"; then
  fail "Le project-ref Staging attendu (${EXPECTED_PROJECT_REF}) est introuvable dans la liste des projets Supabase."
fi

echo "Cible de déploiement (Staging) : ${EXPECTED_PROJECT_REF}"
echo "Déploiement de la fonction ${FUNCTION} (project-ref ${EXPECTED_PROJECT_REF})…"
# --yes : la cible est verrouillée ci-dessus sur Staging ; requis par la CLI en mode non interactif.
supabase functions deploy "${FUNCTION}" --remote="${EXPECTED_PROJECT_REF}" --yes

echo "Vérification de la présence de la fonction…"
if ! supabase functions list --remote="${EXPECTED_PROJECT_REF}" 2>/dev/null | grep -q "\"slug\":\"${FUNCTION}\""; then
  fail "${FUNCTION} absente de la liste du projet Staging (${EXPECTED_PROJECT_REF})."
fi
echo "Déploiement terminé (Staging ${EXPECTED_PROJECT_REF})."
