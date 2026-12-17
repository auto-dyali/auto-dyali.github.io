#!/bin/bash
# =============================================================================
# CAMPAGNE E2E ACHATS PRO — STAGING (Playwright)
# Exécute les tests E2E contre le serveur dev local connecté à Supabase STAGING.
# NE JAMAIS afficher les secrets dans les logs.
# S'arrête à la première erreur (set -euo pipefail).
# =============================================================================

set -euo pipefail

: "${SUPABASE_URL:?ERREUR: SUPABASE_URL non définie}"
: "${SUPABASE_ANON_KEY:?ERREUR: SUPABASE_ANON_KEY non définie}"
: "${E2E_MANAGER_EMAIL:?ERREUR: E2E_MANAGER_EMAIL non définie}"
: "${E2E_MANAGER_PASSWORD:?ERREUR: E2E_MANAGER_PASSWORD non définie}"

PLAYWRIGHT_BASE_URL="${PLAYWRIGHT_BASE_URL:-http://localhost:3214}"

PROJECT_REF_EXPECTED="yocufscgninxiihwiepa"
PROJECT_REF_FORBIDDEN="nxmsqqoflskfajqrqddw"

echo "=== CAMPAGNE E2E ACHATS PRO — STAGING ==="
echo "Base URL : $PLAYWRIGHT_BASE_URL"
echo ""

# --- Contrôle bloquant : cible STAGING exclusive ------------------------------
if [[ "$SUPABASE_URL" == *"$PROJECT_REF_FORBIDDEN"* ]]; then
  echo "ERREUR BLOQUANTE: référence PRODUCTION $PROJECT_REF_FORBIDDEN détectée dans SUPABASE_URL. Refus catégorique."
  exit 1
fi
if [[ "$SUPABASE_URL" != *"$PROJECT_REF_EXPECTED"* ]]; then
  echo "ERREUR BLOQUANTE: SUPABASE_URL ne cible pas le projet STAGING $PROJECT_REF_EXPECTED."
  exit 1
fi
echo "Cible STAGING vérifiée : $PROJECT_REF_EXPECTED"

# --- Vérification de la présence des specs E2E ----------------------------------
for spec in \
  tests/e2e/achats-staging-continuous.spec.ts \
  tests/e2e/achats-staging-tail.spec.ts \
  tests/e2e/achats-staging-full.spec.ts; do
  if [ ! -f "$spec" ]; then
    echo "ERREUR BLOQUANTE: spec E2E introuvable : $spec"
    exit 1
  fi
done
echo "Specs E2E : OK (continuous, tail, full)"

# --- Vérification que le serveur dev est accessible ---
echo "Vérification du serveur dev ($PLAYWRIGHT_BASE_URL)..."
if ! curl -sf "$PLAYWRIGHT_BASE_URL/" >/dev/null 2>&1; then
  echo "ERREUR: Serveur dev inaccessible sur $PLAYWRIGHT_BASE_URL."
  echo "Lancez : npx next dev --webpack --port 3214"
  exit 1
fi
echo "Serveur dev : accessible"

# --- Lancement des tests Playwright ---
echo "Lancement des tests E2E..."
export PLAYWRIGHT_BASE_URL
export SUPABASE_URL
export SUPABASE_ANON_KEY
export E2E_MANAGER_EMAIL
export E2E_MANAGER_PASSWORD

npx playwright test \
  tests/e2e/achats-staging-continuous.spec.ts \
  tests/e2e/achats-staging-tail.spec.ts \
  tests/e2e/achats-staging-full.spec.ts \
  --reporter=list \
  --timeout=300000

echo ""
echo "=== CAMPAGNE E2E TERMINÉE ==="
