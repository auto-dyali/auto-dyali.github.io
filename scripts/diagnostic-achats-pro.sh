#!/usr/bin/env bash
set -euo pipefail

# Racine du dépôt (fonctionne depuis n'importe quel worktree/clone)
cd "$(dirname "$0")/.."

echo "=== REPERTOIRE ==="
pwd

echo "=== BRANCHE ==="
git branch --show-current

echo "=== COMMIT ACTUEL ==="
git rev-parse HEAD

echo "=== DERNIER COMMIT ==="
git log -1 --format='%H %s'

echo "=== ETAT DU WORKTREE ==="
git status --short

echo "=== DIFF DES FICHIERS SUIVIS ==="
git diff --stat HEAD

echo "=== FICHIERS NON SUIVIS ==="
git ls-files --others --exclude-standard

echo "=== FICHIERS CONCERNES ==="
ls -la src/components/demande-achat-formulaire.tsx
ls -la src/components/demande-achat-module.tsx
ls -la src/app/tableau-de-bord/demandes-achat/page.tsx
ls -la src/components/shell-app.tsx

echo "=== OCCURRENCES CATEGORIES_BDD ==="
grep -c 'CATEGORIES_BDD' src/components/demande-achat-formulaire.tsx src/components/suppliers-module.tsx src/components/stock-module.tsx 2>/dev/null || true

echo "=== FIN DU DIAGNOSTIC ==="
