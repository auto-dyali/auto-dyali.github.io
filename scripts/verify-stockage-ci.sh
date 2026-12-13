#!/usr/bin/env bash
set -euo pipefail

FILE="src/app/tableau-de-bord/stockage/page.tsx"

echo "=== AUTO DYALI — Contrôle CI Stockage ==="

if grep -nE '\buseProfil\b' "$FILE"; then
  echo "ERREUR : référence useProfil encore présente."
  exit 1
fi

echo "OK : aucune référence useProfil."

echo "=== Installation propre ==="
npm ci

echo "=== TypeScript ==="
npx tsc --noEmit

echo "=== Tests unitaires ==="
npm test

echo "=== Lint ==="
npm run lint

echo "=== Build statique ==="
NEXT_PUBLIC_SITE_BASE_PATH="" \
  NEXT_PUBLIC_SUPABASE_URL="https://nxmsqqoflskfajqrqddw.supabase.co" \
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY="${NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:-}" \
  NEXT_PUBLIC_BUILD_SHA="$(git rev-parse HEAD)" \
  npm run build

echo "=== SUCCÈS : contrôles terminés ==="
