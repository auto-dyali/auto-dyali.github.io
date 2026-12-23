#!/usr/bin/env bash
set -Eeuo pipefail

# Racine du dépôt (fonctionne depuis n'importe quel worktree/clone)
cd "$(dirname "$0")/.."

echo "=== TYPESCRIPT ==="
npx tsc --noEmit

echo "=== LINT ==="
npm run lint

echo "=== TESTS UNITAIRES (VITEST : cascade STOCK + formulaire) ==="
npm run test:unit

echo "=== FIN DES TESTS ==="
