#!/usr/bin/env bash
# AUTO DYALI — 0044 — Validation locale complète (hors Production)
#
#   ops/validate-0044-local.sh
#
# Reproduit le schéma RÉEL de la production (PostgreSQL 17.11) dans un
# cluster PostgreSQL local éphémère, puis valide :
#   • l'application de la migration et son idempotence ;
#   • les postcontrôles de structure (ops/postcheck-0044.sql) ;
#   • les 12 tests de comportement (ops/postcheck-0044-behaviour.sql) ;
#   • le non-contournement du RLS par le trigger SECURITY DEFINER ;
#   • le rollback complet puis la ré-application de 0044.
#
# Le cluster est créé puis SUPPRIMÉ à la fin. Aucun accès réseau,
# aucune modification de la Production.
set -uo pipefail

BIN=/Library/PostgreSQL/18/bin
T=/private/var/folders/rc/5y3hwpmx3356vmp7kjm1nnb80000gn/T/opencode/pg44v3
PORT=55441
RACINE="/Users/hind/Documents/Default Project/auto-plus/worktrees/auto-dyali-phase2"
TMP="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

ECHECS=0
note() { printf '%s\n' "$*"; }
verdict() { # $1 = libellé, $2 = ok(0/1)
  if [ "$2" -eq 0 ]; then note "  [OK  ] $1"; else note "  [ECHEC] $1"; ECHECS=$((ECHECS+1)); fi
}

rm -rf "$T"; mkdir -p "$T"
"$BIN/initdb" -D "$T/data" -U postgres --auth=trust >/dev/null 2>&1
"$BIN/pg_ctl" -D "$T/data" -o "-p $PORT -k $T -c listen_addresses=" -l "$T/log" start >/dev/null 2>&1
sleep 1
"$BIN/createdb" -p "$PORT" -h "$T" -U postgres dyali44v3

PSQL=("$BIN/psql" -p "$PORT" -h "$T" -U postgres -d dyali44v3 -v ON_ERROR_STOP=1 -q -A -t)

note "════════ 1. STUB (schéma réel de Production) ════════"
"${PSQL[@]}" -f "$TMP/validate-0044-local-stub.sql" >/dev/null 2>&1
verdict "stub Prod chargé (products SANS updated_at)" $?

note ""
note "════════ 2. AVANT 0044 : la RPC 0012 en place est cassée ════════"
OUT=$("${PSQL[@]}" -c "select set_config('request.jwt.claim.sub','c415906e-0231-442b-a165-3dc3f389b52f',false); select public.decrement_product_stock((select id from public.products limit 1),1);" 2>&1)
echo "$OUT" | grep -qi "updated_at" && verdict "défaut 0012 reproduit : « column updated_at does not exist »" 0 || { verdict "défaut 0012 NON reproduit : $OUT" 1; }

note ""
note "════════ 3. APPLICATION de 0044 v3 ════════"
( cd "$RACINE" && "${PSQL[@]}" -f supabase/migrations/0044_contacts_et_stock_atomique.sql ) >"$T/apply1.log" 2>&1
verdict "0044 v3 appliquée sans erreur" $?
grep -iE "^(ERROR|FATAL)" "$T/apply1.log" | head -5

note ""
note "════════ 4. IDEMPOTENCE (2e application) ════════"
( cd "$RACINE" && "${PSQL[@]}" -f supabase/migrations/0044_contacts_et_stock_atomique.sql ) >"$T/apply2.log" 2>&1
verdict "2e application sans erreur (idempotence)" $?
grep -iE "^(ERROR|FATAL)" "$T/apply2.log" | head -5

note ""
note "════════ 5. POSTCONTRÔLES (ops/postcheck-0044.sql) ════════"
( cd "$RACINE" && "${PSQL[@]}" --field-separator='|' -f ops/postcheck-0044.sql ) > "$T/postcheck.raw" 2>&1
NBFAIL=$(awk -F'|' '$3=="FAIL"' "$T/postcheck.raw" | wc -l | tr -d ' ')
NBOK=$(awk -F'|' '$3=="PASS"' "$T/postcheck.raw" | wc -l | tr -d ' ')
NBINFO=$(awk -F'|' '$3=="INFO"' "$T/postcheck.raw" | wc -l | tr -d ' ')
note "  PASS=$NBOK INFO=$NBINFO FAIL=$NBFAIL"
awk -F'|' '$3=="FAIL"' "$T/postcheck.raw" | sed 's/^/  /' || true
grep -iE "^(ERROR|FATAL)" "$T/postcheck.raw" | sed 's/^/  /' | head -5 || true
[ "$NBFAIL" -eq 0 ] && [ "$NBOK" -gt 20 ]; verdict "postcontrôles de structure : $NBOK PASS, $NBFAIL FAIL" $?

note ""
note "════════ 6. TEST DE COMPORTEMENT (transaction annulée) ════════"
( cd "$RACINE" && { echo "BEGIN;"; cat ops/postcheck-0044-behaviour.sql; echo "ROLLBACK;"; } | "${PSQL[@]}" ) >"$T/behaviour.raw" 2>&1
grep -E '\[(PASS|FAIL)\]|BILAN' "$T/behaviour.raw" | sed -e 's/^NOTICE:  //' -e 's/^/  /'
if grep -q '\[FAIL\]' "$T/behaviour.raw"; then verdict "tous les tests de comportement passent" 1; else verdict "tous les tests de comportement passent ($(grep -c '\[PASS\]' "$T/behaviour.raw") tests)" 0; fi

note ""
note "════════ 7. RLS : le trigger SECURITY DEFINER ne contourne pas l'isolement ════════"
note "  (contexte 'manager' — établissement courant 40ea985e-...)"
OUT=$("${PSQL[@]}" -c "set role authenticated; select set_config('request.jwt.claim.sub','a7185d53-4906-4eb5-95a8-b0b457216346',false); insert into public.clients (establishment_id, code, full_name, notes) values ('00000000-0000-0000-0000-000000000001','RLS-TEST','RLS test','[[AD]]{\"type\":\"entreprise\"}[[/AD]]');" 2>&1)
if echo "$OUT" | grep -qi "row-level security"; then verdict "insertion dans un autre établissement refusée par RLS" 0; else verdict "RLS NON appliqué : $OUT" 1; fi

OUT=$("${PSQL[@]}" -c "set role authenticated; select set_config('request.jwt.claim.sub','a7185d53-4906-4eb5-95a8-b0b457216346',false); insert into public.clients (establishment_id, code, full_name, notes) values ('40ea985e-e2b1-402e-a6b3-64cb3b11c624','RLS-OK','RLS ok','[[AD]]{\"type\":\"entreprise\",\"ice\":\"X1\"}[[/AD]]');" 2>&1)
OUT2=$("${PSQL[@]}" -c "select client_type||'/'||coalesce(ice,'-') from public.clients where code='RLS-OK';" 2>&1)
if echo "$OUT2" | grep -q "entreprise/X1"; then verdict "insertion autorisée (role manager) : métadonnées synchronisées par le trigger" 0; else verdict "sync trigger KO : $OUT | $OUT2" 1; fi
"${PSQL[@]}" -c "delete from public.clients where code like 'RLS-%';" >/dev/null 2>&1

note ""
note "════════ 8. ROLLBACK (ops/rollback-0044.sql) ════════"
( cd "$RACINE" && "${PSQL[@]}" -f ops/rollback-0044.sql ) >"$T/rollback.log" 2>&1
verdict "rollback exécuté sans erreur" $?
grep -iE "^(ERROR|FATAL)" "$T/rollback.log" | head -5

R=$("${PSQL[@]}" -c "select count(*) from information_schema.columns where table_schema='public' and table_name='clients' and column_name in ('client_type','ice','rc');")
[ "$R" = "0" ]; verdict "colonnes clients supprimées (count=$R)" $?
R=$("${PSQL[@]}" -c "select count(*) from information_schema.columns where table_schema='public' and table_name='suppliers' and column_name in ('category','ice','rc','address','city','payment_terms','delivery_delay');")
[ "$R" = "0" ]; verdict "colonnes suppliers supprimées (count=$R)" $?
R=$("${PSQL[@]}" -c "select count(*) from pg_trigger where tgname in ('trg_clients_ad_meta','trg_suppliers_ad_meta') and not tgisinternal;")
[ "$R" = "0" ]; verdict "triggers supprimés (count=$R)" $?
R=$("${PSQL[@]}" -c "select count(*) from pg_proc where proname in ('mouvement_stock','ad_notes_meta','ad_sync_contact_meta');")
[ "$R" = "0" ]; verdict "fonctions 0044 supprimées (count=$R)" $?
R=$("${PSQL[@]}" -c "select count(*) from pg_proc where proname='decrement_product_stock';")
[ "$R" = "1" ]; verdict "decrement_product_stock présente (jamais drop)" $?
OUT=$("${PSQL[@]}" -c "select set_config('request.jwt.claim.sub','c415906e-0231-442b-a165-3dc3f389b52f',false); select public.decrement_product_stock((select id from public.products limit 1),1);" 2>&1)
if echo "$OUT" | grep -qi "updated_at"; then verdict "RPC restaurée encore cassée (updated_at)" 1; else verdict "RPC restaurée fonctionnelle (plus d'erreur updated_at)" 0; fi

note ""
note "════════ 9. RÉ-APPLICATION après rollback (reconstruction des colonnes) ════════"
( cd "$RACINE" && "${PSQL[@]}" -f supabase/migrations/0044_contacts_et_stock_atomique.sql ) >"$T/apply3.log" 2>&1
verdict "0044 ré-appliquée après rollback (données re-dérivables)" $?

note ""
"$BIN/pg_ctl" -D "$T/data" stop -m fast >/dev/null 2>&1
rm -rf "$T"
note "════════ Cluster local arrêté et supprimé ════════"
note ""
if [ "$ECHECS" -eq 0 ]; then note "RÉSULTAT LOCAL GLOBAL : PASS (0 échec)"; else note "RÉSULTAT LOCAL GLOBAL : FAIL ($ECHECS échec(s))"; fi
exit "$ECHECS"
