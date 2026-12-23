#!/usr/bin/env bash
set -Eeuo pipefail

cd '/Users/hind/Documents/Default Project/auto-plus/worktrees/achats-pro-prod'

echo "=== TYPESCRIPT ==="
npx tsc --noEmit

echo "=== LINT ==="
npm run lint

echo "=== TESTS DISPONIBLES ==="
npm test -- --runInBand

echo "=== FIN DES TESTS ==="
