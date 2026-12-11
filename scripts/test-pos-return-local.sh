#!/usr/bin/env bash
# AUTO_D — Pilote des tests d'intégration du retour POS (base PostgreSQL locale).
#
# Rejoue la suite IT-01→IT-11 dans les 4 états possibles de la base cible :
#
#   A. « RPC + integer »   : B-02 appliquée, B-03 non appliquée
#                            → l'état RECOMMANDÉ pour Staging aujourd'hui
#                              (sécurité corrigée, dérive B-03 mesurée).
#   B. « REPLI + integer » : B-02 retirée (rollback)
#                            → l'état ACTUEL de Staging : IT-11 y démontre
#                              que l'employé peut écrire directement dans les
#                              tables (faille B-02 reproduite).
#   C. « RPC + numeric »   : B-02 ET B-03 appliquées
#                            → l'état CIBLE : plus aucune dérive de stock.
#
# Aucun contact réseau distant : la base vit dans le répertoire temporaire
# local (`scripts/pos-local-pg.sh`).
#
# Usage : bash scripts/test-pos-return-local.sh [dossier-de-sortie]
set -uo pipefail

RACINE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$RACINE"

SORTIE="${1:-${TMPDIR:-/tmp}/opencode/auto_d_preuves}"
mkdir -p "$SORTIE"

MIG_B02="supabase/migrations/20261211090000_refund_pos_sale_role_guard.sql"
RBK_B02="supabase/rollbacks/auto-d/20261211090000_refund_pos_sale_role_guard.sql"
PLAN_B03="supabase/apply/0033_PLAN_B03_PRODUCTS_STOCK_NUMERIC.sql"
RBK_B03="supabase/rollbacks/auto-d/20261211091500_products_stock_numeric.sql"

appliquer() { bash scripts/pos-local-pg.sh psql -q -v ON_ERROR_STOP=1 -f "$1" 2>&1 | grep -v '^NOTICE:' | grep -v '^psql:' | sed 's/^/  /'; }
etat_stock() {
  bash scripts/pos-local-pg.sh psql -q -t -A -c \
    "select format_type(a.atttypid,a.atttypmod) from pg_attribute a
      where a.attrelid='public.products'::regclass and a.attname='stock' and not a.attisdropped;" \
    2>/dev/null | head -1
}

echo "▸ Instance PostgreSQL locale :"
bash scripts/pos-local-pg.sh status | sed 's/^/  /'

# ═══ A. RPC + integer ═══════════════════════════════════════════════════════
echo
echo "═══ A — RPC + products.stock integer (B-02 appliquée, B-03 en attente) ═══"
appliquer "$RBK_B03"
appliquer "$MIG_B02"
echo "  type products.stock : $(etat_stock)"
node --import ./scripts/register-alias.mjs scripts/test-pos-return-local.mjs \
  --out="$SORTIE/preuve-A-rpc-integer.json" 2>&1 | tee "$SORTIE/log-A-rpc-integer.txt" | tail -3
CODE_A=${PIPESTATUS[0]}

# ═══ B. REPLI + integer (état actuel de Staging) ════════════════════════════
echo
echo "═══ B — REPLI + products.stock integer (état ACTUEL de Staging) ═══"
appliquer "$RBK_B02"
echo "  type products.stock : $(etat_stock)"
node --import ./scripts/register-alias.mjs scripts/test-pos-return-local.mjs \
  --out="$SORTIE/preuve-B-repli-integer.json" 2>&1 | tee "$SORTIE/log-B-repli-integer.txt" | tail -8
CODE_B=${PIPESTATUS[0]}

# ═══ C. RPC + numeric (état cible) ═══════════════════════════════════════════
echo
echo "═══ C — RPC + products.stock numeric (B-02 + B-03 appliquées) ═══"
appliquer "$MIG_B02"
appliquer "$PLAN_B03"
echo "  type products.stock : $(etat_stock)"
node --import ./scripts/register-alias.mjs scripts/test-pos-return-local.mjs \
  --out="$SORTIE/preuve-C-rpc-numeric.json" 2>&1 | tee "$SORTIE/log-C-rpc-numeric.txt" | tail -3
CODE_C=${PIPESTATUS[0]}

echo
echo "════════════════════════════════════════════════════════════════════"
echo " état                                code  résultat"
echo "════════════════════════════════════════════════════════════════════"
for l in "A:RPC+integer:$CODE_A" "B:REPLI+integer:$CODE_B" "C:RPC+numeric:$CODE_C"; do
  IFS=: read -r n c code <<< "$l"
  if [ "$code" -eq 0 ]; then
    echo " $n  $c  SUCCÈS"
  else
    echo " $n  $c  ÉCHEC"
  fi
done
echo "════════════════════════════════════════════════════════════════════"
echo " Instance laissée : B-02 + B-03 appliqués (état cible local)."
echo " Preuves : $SORTIE"

# A est l'état de référence attendu pour Staging après application de B-02.
exit "$CODE_A"
