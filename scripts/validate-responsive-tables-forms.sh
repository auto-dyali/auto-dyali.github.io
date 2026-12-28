#!/usr/bin/env bash
# Validation responsive reproductible — tableaux, formulaires et modales Session 3.
#
# - Construit l'export statique (`out/`) sauf si SKIP_BUILD=1.
# - Sert `out/` localement (aucun accès Supabase réel : requêtes interceptées).
# - Lance la spec Playwright `resp-portable` avec auth simulée et données fictives.
#
# Variables : PORT (défaut 3100), SKIP_BUILD (1 pour réutiliser out/),
#             GREP (filtre Playwright optionnel), WORKERS (défaut 2).
set -euo pipefail
cd "$(dirname "$0")/.."

PORT="${PORT:-3100}"
WORKERS="${WORKERS:-2}"
BASE_URL="http://127.0.0.1:${PORT}"
# Sortie isolée par run : évite qu'un autre run Playwright concurrent nettoie
# le dossier `test-results` partagé pendant l'exécution (ENOENT artefacts).
OUTPUT_DIR="${PLAYWRIGHT_OUTPUT_DIR:-test-results/run-$(date +%Y%m%d-%H%M%S)-$$}"
export PLAYWRIGHT_OUTPUT_DIR="${OUTPUT_DIR}"

if [[ "${SKIP_BUILD:-0}" != "1" ]]; then
  npm run build
fi

if [[ ! -f out/index.html ]]; then
  echo "ERREUR : out/index.html introuvable. Lancez npm run build." >&2
  exit 1
fi

python3 -m http.server "${PORT}" --bind 127.0.0.1 --directory out > "/tmp/auto-plus-responsive-${PORT}.log" 2>&1 &
SERVER_PID=$!
trap 'kill "${SERVER_PID}" 2>/dev/null || true' EXIT

for _ in $(seq 1 30); do
  if curl -fsS "${BASE_URL}/" >/dev/null 2>&1; then break; fi
  sleep 0.5
done

if ! curl -fsS "${BASE_URL}/" >/dev/null 2>&1; then
  echo "ERREUR : serveur statique non disponible sur ${BASE_URL}" >&2
  exit 1
fi

ARGS=(tests/e2e/responsive-tables-forms.spec.ts --workers="${WORKERS}" --reporter=line --output="${OUTPUT_DIR}")
if [[ -n "${GREP:-}" ]]; then
  ARGS+=(-g "${GREP}")
fi
if [[ "$#" -gt 0 ]]; then
  ARGS+=("$@")
fi

PLAYWRIGHT_BASE_URL="${BASE_URL}" npx playwright test "${ARGS[@]}"
