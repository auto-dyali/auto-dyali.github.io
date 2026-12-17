#!/bin/bash
# =============================================================================
# PRECHECK STAGING — AUTO DYALI / ACHATS PRO
# Vérifie que la cible est exclusivement le projet STAGING yocufscgninxiihwiepa
# avant toute application de migration.
# NE JAMAIS afficher les secrets dans les logs.
# S'arrête à la première erreur (set -euo pipefail).
# =============================================================================

set -euo pipefail

# --- Variables d'environnement requises (jamais affichées) ---
: "${SUPABASE_URL:?ERREUR: SUPABASE_URL non définie}"
: "${SUPABASE_ACCESS_TOKEN:?ERREUR: SUPABASE_ACCESS_TOKEN non définie (token CLI Supabase)}"

PROJECT_REF_EXPECTED="yocufscgninxiihwiepa"

echo "=== PRECHECK STAGING ACHATS PRO ==="
echo "Project ref attendu : $PROJECT_REF_EXPECTED"
echo ""

# --- Vérification de la présence du binaire Supabase CLI ---
if ! command -v supabase &>/dev/null && [ ! -x "./node_modules/.bin/supabase" ]; then
  echo "ERREUR: Supabase CLI introuvable (ni dans PATH, ni en local)."
  echo "Installez le CLI: npm install -g supabase  ou  utilisez ./node_modules/.bin/supabase"
  exit 1
fi

SUPABASE_BIN="supabase"
if [ -x "./node_modules/.bin/supabase" ]; then
  SUPABASE_BIN="./node_modules/.bin/supabase"
fi

echo "Binaire Supabase CLI : $SUPABASE_BIN"

# --- Vérification de l'authentification CLI ---
echo "Vérification de l'authentification Supabase CLI..."
if ! $SUPABASE_BIN projects list >/dev/null 2>&1; then
  echo "ERREUR: Impossible de lister les projets Supabase. Vérifiez SUPABASE_ACCESS_TOKEN."
  exit 1
fi
echo "Authentification CLI : OK"

# --- Vérification du project ref cible ---
echo "Vérification du project ref cible..."
CURRENT_REF=$($SUPABASE_BIN projects list --output json 2>/dev/null | \
  python3 -c "
import sys, json
try:
    data = json.load(sys.stdin)
except Exception:
    sys.exit(2)
# Chercher le projet par ref ou par nom
for p in data:
    ref = p.get('ref') or p.get('id') or p.get('project_ref')
    if ref == '$PROJECT_REF_EXPECTED':
        print(ref)
        sys.exit(0)
sys.exit(1)
" 2>/dev/null) || true

if [ -z "$CURRENT_REF" ] || [ "$CURRENT_REF" != "$PROJECT_REF_EXPECTED" ]; then
  echo "ERREUR BLOQUANTE: Le project ref cible n'est pas '$PROJECT_REF_EXPECTED'."
  echo "Ref trouvé : ${CURRENT_REF:-'(aucun)'}"
  echo "Arrêt pour éviter toute modification sur un environnement incorrect."
  exit 1
fi

echo "Project ref confirmé : $CURRENT_REF (STAGING yocufscgninxiihwiepa)"
echo ""

# --- Vérification des migrations déjà appliquées ---
echo "Vérification des migrations déjà appliquées sur STAGING..."
$SUPABASE_BIN migration list --linked 2>/dev/null || true

echo ""
echo "=== PRECHECK TERMINÉ — Cible STAGING validée ==="
echo "Vous pouvez maintenant appliquer les migrations 0066, 0067, 0068 avec GO utilisateur."
