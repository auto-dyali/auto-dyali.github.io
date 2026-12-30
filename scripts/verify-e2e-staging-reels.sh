#!/usr/bin/env bash
# =============================================================================
# AUTO DYALI — Vérifications RÉELLES STAGING post-provisionnement E2E :
#   1. Concurrence STRICTEMENT parallèle des RPC (même numéro de chèque,
#      deux ventes simultanées) — attendu : 1 succès, 1 refus « existe déjà »,
#      AUCUN résidu de la transaction annulée (pas de vente partielle).
#   2. Idempotence par référence (succès puis rejeu même référence).
#   3. anon : RPC refusée (401/403).
#   4. RLS lecture : le manager A ne voit que son établissement ; le manager2
#      (établissement B — isolation) ne voit AUCUN chèque de A.
#   5. Storage privé : upload réel manager A → URL signée → lecture ;
#      manager2 (B) ne peut ni lire ni écrire dans le dossier de A.
#
# PRÉREQUIS : bash scripts/provision-e2e-staging.sh exécuté (comptes +
#   .env.playwright.local). SÉCURITÉ : tokens/mots de passe jamais affichés
#   (fichiers temporaires chmod 600/700, supprimés à la fin) ; seules les
#   sorties HTTP/SQL (codes et comptages) sont imprimées.
# Usage : bash scripts/verify-e2e-staging-reels.sh
# =============================================================================
set -euo pipefail

REF="yocufscgninxiihwiepa"
POOLER_HOST="aws-0-eu-west-1.pooler.supabase.com"
POOLER_PORT="5432"
[ -f .env.playwright.local ] || { echo "REFUS : .env.playwright.local absent (lancer provision-e2e-staging.sh)." >&2; exit 2; }
set -a; source .env.local; source .env.playwright.local; set +a
SUP="$NEXT_PUBLIC_SUPABASE_URL"
PKEY="$NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"

TMP="$(mktemp -d /private/var/folders/rc/5y3hwpmx3356vmp7kjm1nnb80000gn/T/opencode/e2e-verify.XXXXXX)"
trap 'rm -rf "$TMP"' EXIT
chmod 700 "$TMP"

pgpw() { PGPASSWORD="$(grep -E "postgres\.${REF}:" "$HOME/.pgpass" | head -1 | sed -E 's/^[^:]*:[^:]*:[^:]*:[^:]*://')" psql \
  --host="$POOLER_HOST" --port="$POOLER_PORT" --dbname=postgres \
  --username="postgres.${REF}" --no-password --tuples-only -A "$@"; }

login() { # $1=email var, $2=password var, $3=nom sortie → token dans $TMP/token_$3
  local ev="$1" pv="$2" out="$3" code
  code=$(curl -s -o "$TMP/body.json" -w '%{http_code}' -X POST "$SUP/auth/v1/token?grant_type=password" \
    -H "apikey: $PKEY" -H "Content-Type: application/json" \
    -d "{\"email\":\"${!ev}\",\"password\":\"${!pv}\"}")
  [ "$code" = "200" ] || { echo "REFUS : login $3 HTTP $code"; head -c 120 "$TMP/body.json"; echo; exit 1; }
  python3 -c "import json;print(json.load(open('$TMP/body.json'))['access_token'])" > "$TMP/token_$out"
  chmod 600 "$TMP/token_$out"
}
login E2E_MANAGER_EMAIL E2E_MANAGER_PASSWORD mgr
login E2E_CAISSIER_EMAIL E2E_CAISSIER_PASSWORD cai
login E2E_MANAGER2_EMAIL E2E_MANAGER2_PASSWORD mgr2
TOK_MGR="$(cat "$TMP/token_mgr")"; TOK_M2="$(cat "$TMP/token_mgr2")"
echo "▸ Logins réels OK (manager, caissier, manager2) — tokens en mémoire/fichiers 600 uniquement."

EST_A="$(pgpw -c "select id from public.establishments where name='E2E-TEST-AUTO-DYALI' limit 1")"
PROD1="$(pgpw -c "select id from public.products where sku like 'E2E-PROD-1-%' order by created_at desc limit 1")"
[ -n "$EST_A" ] && [ -n "$PROD1" ] || { echo "REFUS : données E2E introuvables (provisioning ?)." >&2; exit 2; }
echo "▸ établissement A=$EST_A produit=$PROD1"

TS="$(date -u +%Y%m%d%H%M%S)"
NUM_CONC="E2E-CONC-$TS"
REF1="E2E-CONC-R1-$TS"
REF2="E2E-CONC-R2-$TS"
REF3="E2E-IDEM-$TS"

payload_vente() { # $1=reference $2=numero cheque → stdout JSON
  cat <<JSON
{
  "p_reference": "$1",
  "p_client_id": null,
  "p_vehicle_id": null,
  "p_work_order_id": null,
  "p_items": [{"product_id": "$PROD1", "quantity": 1, "unit_price": 100, "tax_rate": 0, "discount": 0, "label": "Produit E2E Test 1"}],
  "p_payments": [{"method": "cheque", "amount": 100, "cheque": {"numero": "$2", "banque": "Attijariwafa Bank", "date": "2026-12-30", "echeance": "2027-01-30", "statut": "en_attente"}}]
}
JSON
}

rpc() { # $1=tokenfichier $2=payloadfichier $3=rpc $4=fichiersortiecode
  curl -s -o "$TMP/last_body" -w '%{http_code}' -X POST "$SUP/rest/v1/rpc/$3" \
    -H "apikey: $PKEY" -H "Authorization: Bearer $(cat "$1")" -H "Content-Type: application/json" \
    --data @"$2" > "$4"
}

echo; echo "== 1. CONCURRENCE STRICTEMENT PARALLÈLE — même numéro de chèque, deux ventes =="
# Réapprovisionnement du stock du produit E2E (donnée de test traçable) :
# le scénario exige stock >= 2 ; les exécutions antérieures le consomment.
pgpw -c "update public.products set stock = greatest(stock, 10) where id='$PROD1';" > /dev/null 2>&1 || true
STOCK_PRE="$(pgpw -c "select stock from public.products where id='$PROD1'")"
echo "▸ Stock produit avant scénario : $STOCK_PRE (réapprovisionnement E2E si < 10)"
payload_vente "$REF1" "$NUM_CONC" > "$TMP/p1.json"
payload_vente "$REF2" "$NUM_CONC" > "$TMP/p2.json"
rpc "$TMP/token_mgr" "$TMP/p1.json" create_pos_sale_v2_avec_cheques "$TMP/codeA" & PA=$!
rpc "$TMP/token_mgr" "$TMP/p2.json" create_pos_sale_v2_avec_cheques "$TMP/codeB" & PB=$!
wait $PA $PB
CODE_A="$(cat "$TMP/codeA")"; CODE_B="$(cat "$TMP/codeB")"
echo "▸ Vente A (réf $REF1) : HTTP $CODE_A"
echo "▸ Vente B (réf $REF2) : HTTP $CODE_B"
NB_SUCCES=0
[ "$CODE_A" = "200" ] && NB_SUCCES=$((NB_SUCCES+1))
[ "$CODE_B" = "200" ] && NB_SUCCES=$((NB_SUCCES+1))
echo "▸ Succès parallèles : $NB_SUCCES / 2 (attendu : exactement 1)"
[ "$NB_SUCCES" = "1" ] || { echo "ÉCHEC : la concurrence n'a pas produit exactement 1 succès." >&2; exit 1; }
CHEQ_NB="$(pgpw -c "select count(*) from public.cheques where number='$NUM_CONC'")"
echo "▸ Chèques centraux avec ce numéro : $CHEQ_NB (attendu : 1)"
[ "$CHEQ_NB" = "1" ] || { echo "ÉCHEC : doublon OU aucun chèque." >&2; exit 1; }
VENTES_B="$(pgpw -c "select count(*) from public.sales where reference='$REF2'")"
echo "▸ Ventes orphelines de la transaction annulée (réf B) : $VENTES_B (attendu : 0)"
[ "$VENTES_B" = "0" ] || { echo "ÉCHEC : résidu de la transaction annulée." >&2; exit 1; }
STOCK="$(pgpw -c "select stock from public.products where id='$PROD1'")"
echo "▸ Stock produit après tests : $STOCK (provisionné 10 — chaque vente réussie consomme 1)"
echo "▸ Détail du refus (dernier corps reçu) : $(head -c 160 "$TMP/last_body")"

echo; echo "== 2. IDEMPOTENCE PAR RÉFÉRENCE (succès puis rejeu) =="
payload_vente "$REF3" "E2E-IDEM2-$TS" > "$TMP/p3.json"
C1="$(rpc "$TMP/token_mgr" "$TMP/p3.json" create_pos_sale_v2_avec_cheques "$TMP/codeC1"; cat "$TMP/codeC1")"
C2="$(rpc "$TMP/token_mgr" "$TMP/p3.json" create_pos_sale_v2_avec_cheques "$TMP/codeC2"; cat "$TMP/codeC2")"
echo "▸ 1er appel (réf $REF3) : HTTP $C1 (attendu 200) — rejeu même référence : HTTP $C2 (attendu 400 duplicate)"
NBE2="$(pgpw -c "select count(*) from public.sales where reference='$REF3'")"
echo "▸ Ventes avec cette référence : $NBE2 (attendu : 1 — aucune double vente)"
[ "$C1" = "200" ] && [ "$NBE2" = "1" ] || { echo "ÉCHEC : idempotence non démontrée." >&2; exit 1; }

echo; echo "== 3. ANON — RPC refusée =="
CANON="$(curl -s -o /dev/null -w '%{http_code}' -X POST "$SUP/rest/v1/rpc/create_pos_sale_v2_avec_cheques" \
  -H "apikey: $PKEY" -H "Content-Type: application/json" --data @"$TMP/p1.json")"
echo "▸ RPC sans jeton (anon) : HTTP $CANON (attendu : 401 ou 403)"
case "$CANON" in 401|403) ;; *) echo "ÉCHEC : anon n'est pas refusé." >&2; exit 1;; esac

echo; echo "== 4. RLS LECTURE — isolation inter-établissements =="
VOIT_A="$(curl -sG "$SUP/rest/v1/cheques" --data-urlencode "select=number" --data-urlencode "number=like.E2E-CONC-%" \
  -H "apikey: $PKEY" -H "Authorization: Bearer $TOK_MGR" | python3 -c "import json,sys;print(len(json.load(sys.stdin)))")"
VOIT_B="$(curl -sG "$SUP/rest/v1/cheques" --data-urlencode "select=number" --data-urlencode "number=like.E2E-CONC-%" \
  -H "apikey: $PKEY" -H "Authorization: Bearer $TOK_M2" | python3 -c "import json,sys;print(len(json.load(sys.stdin)))")"
echo "▸ Manager A voit $VOIT_A chèque(s) E2E-CONC (attendu : >= 1 — cumul des exécutions) — Manager2 (B) voit $VOIT_B (attendu : 0 strict)"
# Isolation : A voit SES chèques (>= 1, cumul multi-exécutions) ; B (autre
# établissement) ne voit AUCUN chèque E2E-CONC de A (0 strict).
[ "$VOIT_A" -ge 1 ] && [ "$VOIT_B" = "0" ] || { echo "ÉCHEC : isolation RLS non démontrée." >&2; exit 1; }

echo; echo "== 5. STORAGE PRIVÉ cheque-docs — upload réel + URL signée + isolation =="
printf 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1sAAAAASUVORK5CYII=' | base64 -d > "$TMP/test.png"
CHEMIN="cheque-docs/$EST_A/cheques/e2e-test-$TS.png"
UP="$(curl -s -o "$TMP/up.json" -w '%{http_code}' -X POST "$SUP/storage/v1/object/$CHEMIN" \
  -H "apikey: $PKEY" -H "Authorization: Bearer $TOK_MGR" -H "Content-Type: image/png" \
  --data-binary @"$TMP/test.png")"
echo "▸ Upload manager A → $CHEMIN : HTTP $UP (attendu : 200)"
[ "$UP" = "200" ] || { echo "ÉCHEC : upload refusé ($UP) — $(head -c 150 "$TMP/up.json")" >&2; exit 1; }
SIGN="$(curl -s -X POST "$SUP/storage/v1/object/sign/cheque-docs/$EST_A/cheques/e2e-test-$TS.png" \
  -H "apikey: $PKEY" -H "Authorization: Bearer $TOK_MGR" -H "Content-Type: application/json" \
  -d '{"expiresIn":30}' | python3 -c "import json,sys;print(json.load(sys.stdin).get('signedURL',''))")"
if [ -n "$SIGN" ]; then
  LECT="$(curl -s -o /dev/null -w '%{http_code}' "$SUP/storage/v1/$SIGN")"
  echo "▸ URL signée (30 s) → lecture : HTTP $LECT (attendu : 200)"
  [ "$LECT" = "200" ] || { echo "ÉCHEC : URL signée invalide." >&2; exit 1; }
else
  echo "ÉCHEC : pas de signedURL reçue." >&2; exit 1
fi
L2="$(curl -s -o /dev/null -w '%{http_code}' "$SUP/storage/v1/object/$CHEMIN" -H "apikey: $PKEY" -H "Authorization: Bearer $TOK_M2")"
echo "▸ Lecture directe par manager2 (B) : HTTP $L2 (attendu : jamais 200)"
case "$L2" in 200) echo "ÉCHEC : fuite inter-établissements Storage." >&2; exit 1;; esac
E2="$(curl -s -o /dev/null -w '%{http_code}' -X POST "$SUP/storage/v1/object/$CHEMIN" \
  -H "apikey: $PKEY" -H "Authorization: Bearer $TOK_M2" -H "Content-Type: image/png" --data-raw "x")"
echo "▸ Écriture par manager2 dans le dossier de A : HTTP $E2 (attendu : jamais 200)"
case "$E2" in 200) echo "ÉCHEC : écriture inter-établissements autorisée." >&2; exit 1;; esac
DEL="$(curl -s -o /dev/null -w '%{http_code}' -X DELETE "$SUP/storage/v1/object/cheque-docs/$EST_A/cheques/e2e-test-$TS.png" \
  -H "apikey: $PKEY" -H "Authorization: Bearer $TOK_MGR")"
echo "▸ Nettoyage objet de test (manager A) : HTTP $DEL (attendu : 200)"

echo; echo "== RÉSUMÉ =="
echo "▸ Concurrence parallèle : 1 succès / 1 refus, 0 résidu — OK"
echo "▸ Idempotence référence : aucune double vente — OK"
echo "▸ anon refusé (401/403) — OK"
echo "▸ RLS lecture isolée (A≠B) — OK"
echo "▸ Storage privé : upload réel + URL signée + isolation lecture/écriture — OK"
echo "▸ Résidus E2E traçables (préfixes E2E-*) conservés pour audit — nettoyage : docs §6.2."
