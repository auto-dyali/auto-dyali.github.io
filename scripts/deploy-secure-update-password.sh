#!/usr/bin/env bash
# Déploiement de l'Edge Function `secure-update-password` sur Staging.
# Prérequis : Supabase CLI authentifié (`supabase login`) avec la session
# Staging `yocufscgninxiihwiepa`. Aucun secret n'est requis pour ce
# déploiement (SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY
# sont injectés automatiquement dans l'Edge Runtime).
set -euo pipefail

PROJECT_REF="${SUPABASE_PROJECT_REF:-yocufscgninxiihwiepa}"
FUNCTION="secure-update-password"

if ! command -v supabase >/dev/null 2>&1; then
  echo "ERREUR : Supabase CLI indisponible. Installez-la puis lancez 'supabase login'." >&2
  exit 1
fi

echo "Déploiement de la fonction ${FUNCTION} (project-ref ${PROJECT_REF})…"
supabase functions deploy "${FUNCTION}" --project-ref "${PROJECT_REF}"

echo "Vérification de la présence de la fonction…"
supabase functions list --project-ref "${PROJECT_REF}" | grep -E "${FUNCTION}" || {
  echo "ERREUR : ${FUNCTION} absente de la liste." >&2
  exit 1
}
echo "Déploiement terminé (staging)."
