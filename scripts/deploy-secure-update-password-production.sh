#!/usr/bin/env bash
# Déploiement de l'Edge Function `secure-update-password` sur PRODUCTION.
#
# Garde-fous :
#   - le project-ref cible doit être exactement Production (`nxmsqqoflskfajqrqddw`) ;
#     toute autre valeur est refusée ;
#   - l'authentification Supabase CLI doit être confirmée avant toute action ;
#   - la présence de la fonction est vérifiée après déploiement.
# Aucun secret n'est lu, stocké ou affiché.
set -euo pipefail

EXPECTED_PROJECT_REF="nxmsqqoflskfajqrqddw"
FUNCTION="secure-update-password"

fail() {
  echo "ERREUR : $1" >&2
  exit 1
}

# 1) CLI Supabase disponible
if ! command -v supabase >/dev/null 2>&1; then
  fail "Supabase CLI indisponible. Installez-la puis lancez 'supabase login'."
fi

# 2) Authentification confirmée (qui am I / projects list)
if ! supabase whoami >/dev/null 2>&1; then
  fail "Non authentifié auprès de Supabase. Lancez 'supabase login' d'abord."
fi

# 3) Le projet cible doit être Production
PROJECTS="$(supabase projects list 2>/dev/null || true)"
if ! grep -q "${EXPECTED_PROJECT_REF}" <<<"$PROJECTS"; then
  echo "ERREUR : le project-ref attendu (${EXPECTED_PROJECT_REF}) est introuvable dans la liste des projets Supabase." >&2
  echo "Liste visible (refs uniquement) :" >&2
  grep -oE "^[a-z0-9-]+" <<<"$PROJECTS" | sort -u | sed 's/^/  /' >&2 || true
  exit 1
fi

echo "Cible de déploiement (Production) : ${EXPECTED_PROJECT_REF}"

# 4) Déploiement de la fonction
supabase functions deploy "${FUNCTION}" --project-ref "${EXPECTED_PROJECT_REF}"

# 5) Vérification de la présence de la fonction dans le projet cible
if ! supabase functions list --project-ref "${EXPECTED_PROJECT_REF}" 2>/dev/null | grep -q "${FUNCTION}"; then
  fail "La fonction ${FUNCTION} est absente de la liste du projet cible (${EXPECTED_PROJECT_REF})."
fi

echo "Déploiement de ${FUNCTION} confirmé sur Production (${EXPECTED_PROJECT_REF})."
