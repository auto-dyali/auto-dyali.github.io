#!/usr/bin/env bash
# Déploiement de l'Edge Function `secure-update-password` sur PRODUCTION.
#
# Garde-fous :
#   - le project-ref cible doit être exactement Production (`nxmsqqoflskfajqrqddw`) ;
#     toute autre valeur est refusée ;
#   - l'authentification Supabase CLI doit être confirmée avant toute action ;
#   - le drapeau --go est OBLIGATOIRE : le déploiement Production exige un GO
#     explicite de l'utilisateur (ne jamais le passer sans autorisation) ;
#   - la présence de la fonction est vérifiée après déploiement.
# Aucun secret n'est lu, stocké ou affiché.
set -euo pipefail

EXPECTED_PROJECT_REF="nxmsqqoflskfajqrqddw"
FUNCTION="secure-update-password"
GO=0

for arg in "$@"; do
  case "$arg" in
    --go) GO=1 ;;
    *) echo "Argument inconnu : $arg" >&2; exit 64 ;;
  esac
done

fail() {
  echo "ERREUR : $1" >&2
  exit 1
}

# 0) GO explicite obligatoire
if [ "$GO" -ne 1 ]; then
  fail "Déploiement Production refusé : passez --go uniquement après GO explicite de l'utilisateur."
fi

# Refus explicite si une autre ref est passé par l'environnement
if [ -n "${SUPABASE_PROJECT_REF:-}" ] && [ "${SUPABASE_PROJECT_REF}" != "${EXPECTED_PROJECT_REF}" ]; then
  fail "SUPABASE_PROJECT_REF='${SUPABASE_PROJECT_REF}' refusé : ce script cible exclusivement Production (${EXPECTED_PROJECT_REF})."
fi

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
  fail "Le project-ref attendu (${EXPECTED_PROJECT_REF}) est introuvable dans la liste des projets Supabase."
fi

echo "Cible de déploiement (Production) : ${EXPECTED_PROJECT_REF}"

# 4) Déploiement de la fonction
# --yes : le GO explicite a été donné (--go) et la cible est verrouillée ci-dessus.
supabase functions deploy "${FUNCTION}" --remote="${EXPECTED_PROJECT_REF}" --yes

# 5) Vérification de la présence de la fonction dans le projet cible
if ! supabase functions list --remote="${EXPECTED_PROJECT_REF}" 2>/dev/null | grep -q "\"slug\":\"${FUNCTION}\""; then
  fail "La fonction ${FUNCTION} est absente de la liste du projet cible (${EXPECTED_PROJECT_REF})."
fi

echo "Déploiement de ${FUNCTION} confirmé sur Production (${EXPECTED_PROJECT_REF})."
