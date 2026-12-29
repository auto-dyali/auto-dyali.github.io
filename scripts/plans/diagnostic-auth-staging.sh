#!/usr/bin/env bash
# ===========================================================================
# AUTO DYALI — Sonde HTTP GoTrue STAGING (lecture seule, aucun secret affiché)
# scripts/plans/diagnostic-auth-staging.sh
# ===========================================================================
# Prérequis : NEXT_PUBLIC_SUPABASE_URL et NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
# définis dans l'environnement (ou passer un fichier .env en 1er argument).
# La clé PUBLISHABLE est publique et n'est jamais affichée par ce script.
#
# Contrôles :
#   1. GET /auth/v1/health   -> HTTP 200 attendu (GoTrue vivant)
#   2. GET /auth/v1/settings -> HTTP 200 attendu
#   3. POST /auth/v1/token   -> compte fictif, HTTP 400 invalid_credentials
#      attendu (aucune création de compte, aucune donnée modifiée)
#
# En cas d'erreur HTTP 5xx ou « Database error querying schema » :
#   relever les logs Supabase Dashboard > Logs > Auth (horodatage,
#   request_id) et les transmettre à l'administrateur du projet.
#   Ne jamais modifier manuellement les tables auth.* ni inventer de secret.
# ===========================================================================
set -euo pipefail

if [[ $# -ge 1 && -f "$1" ]]; then
  # Charger uniquement les deux variables utiles, sans les afficher.
  URL="$(grep -E '^NEXT_PUBLIC_SUPABASE_URL=' "$1" | head -1 | cut -d= -f2- | tr -d '"'"'"'')"
  KEY="$(grep -E '^NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=' "$1" | head -1 | cut -d= -f2- | tr -d '"'"'"'')"
else
  URL="${NEXT_PUBLIC_SUPABASE_URL:-}"
  KEY="${NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:-}"
fi

if [[ -z "$URL" || -z "$KEY" ]]; then
  echo "ERREUR: NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY absents." >&2
  echo "Usage: $0 [chemin/vers/.env]" >&2
  exit 2
fi

if [[ "$URL" != *"yocufscgninxiihwiepa"* ]]; then
  echo "REFUS: ce diagnostic est reserve au STAGING yocufscgninxiihwiepa (URL=$URL)." >&2
  exit 3
fi

pass=0; fail=0
check() { # nom attendu code corps
  local nom="$1" attendu="$2" code="$3" corps="$4"
  if [[ "$code" == "$attendu" ]]; then
    echo "PASS $nom (HTTP $code)"
    pass=$((pass+1))
  else
    echo "FAIL $nom (HTTP $code, attendu $attendu)"
    fail=$((fail+1))
  fi
  echo "$corps" | head -c 300 | sed "s/${KEY}/***/g"; echo
}

tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT

code="$(curl -sS -m 25 -o "$tmp" -w '%{http_code}' -H "apikey: $KEY" "$URL/auth/v1/health" || echo 000)"
check "gotrue_health" "200" "$code" "$(cat "$tmp")"

code="$(curl -sS -m 25 -o "$tmp" -w '%{http_code}' -H "apikey: $KEY" "$URL/auth/v1/settings" || echo 000)"
check "gotrue_settings" "200" "$code" "$(cat "$tmp")"

code="$(curl -sS -m 25 -o "$tmp" -w '%{http_code}' -X POST \
  -H "apikey: $KEY" -H "Content-Type: application/json" \
  -d '{"email":"diagnostic-inexistant@example.invalid","password":"MotDePasseFictif-12345!"}' \
  "$URL/auth/v1/token?grant_type=password" || echo 000)"
check "gotrue_token_base" "400" "$code" "$(cat "$tmp")"

echo "RESULTAT: ${pass} PASS / ${fail} FAIL"
exit $(( fail > 0 ? 1 : 0 ))
