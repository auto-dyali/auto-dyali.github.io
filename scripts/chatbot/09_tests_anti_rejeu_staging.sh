#!/usr/bin/env bash
# AUTO DYALI — PR #25 — Tests fonctionnels + concurrence de la RPC anti-rejeu
# chatbot_inserer_message_entrant_idempotent sur STAGING uniquement.
#
# Cible unique et non modifiable : STAGING yocufscgninxiihwiepa.
# Production (nxmsqqoflskfajqrqddw) : REFUSÉE sans exception.
# Le mot de passe est lu dans ~/.pgpass, jamais affiché.
#
# Mission 4E — crée des données de test ISOLÉES (préfixe pr25-final-), teste :
#   1. première insertion            -> true
#   2. deuxième insertion même msg   -> false (doublon absorbé)
#   3. même identifiant dans deux établissements différents -> true chaque fois
#   4. identifiant nul               -> rejet (exception)
#   5. identifiant vide              -> rejet (exception)
#   6. établissement invalide        -> rejet (exception)
#   7. conversation/établissement null -> rejet (exception)
#   8. contenu vide                  -> rejet (exception)
#   9. accès refusé à anon           -> permission denied
#  10. accès refusé à authenticated  -> permission denied
#  11. accès autorisé à service_role -> true
#  12. CONCURRENCE : deux sessions psql distinctes, même provider_message_id,
#      tx1 insère puis garde sa transaction ouverte, tx2 bloque sur l'index
#      unique puis obtient false après COMMIT de tx1 ; 1 seule ligne.
#
# Nettoyage : la conversation de test (et ses messages par cascade) est supprimée
# à la fin. Aucune donnée réelle n'est modifiée.
#
# Usage : scripts/chatbot/09_tests_anti_rejeu_staging.sh [--go]
#   --go    exécute réellement les tests (écritures Staging isolées + nettoyage)
#   (sans) mode inspection : affiche le plan, n'écrit rien
set -euo pipefail

STAGING_REF="yocufscgninxiihwiepa"
PRODUCTION_REF="nxmsqqoflskfajqrqddw"
PG_BIN="/Library/PostgreSQL/18/bin"
PSQL="${PG_BIN}/psql"
HOST="aws-0-eu-west-1.pooler.supabase.com"
PORT="5432"
USER="postgres.${STAGING_REF}"

GO=0
for arg in "$@"; do
  case "$arg" in
    --go) GO=1 ;;
    *) echo "Argument inconnu : $arg" >&2; exit 64 ;;
  esac
done

if [ "${STAGING_REF}" = "${PRODUCTION_REF}" ]; then
  echo "REFUS : cible Production interdite." >&2; exit 2
fi
if [ "$GO" -ne 1 ]; then
  echo "Mode inspection : aucune écriture. Relancer avec --go pour exécuter." >&2
  exit 0
fi

[ -x "$PSQL" ] || { echo "psql introuvable : $PSQL" >&2; exit 2; }
PGPASSFILE="${PGPASSFILE:-$HOME/.pgpass}"
if ! grep -qE "^[^:]*:[^:]*:[^:]*:postgres\.${STAGING_REF}:" "$PGPASSFILE"; then
  echo "REFUS : aucune entrée ~/.pgpass pour postgres.${STAGING_REF}." >&2; exit 2
fi

# Exécute du SQL sur Staging, sortie brute (aucun secret dans les requêtes).
stg() {
  PGPASSFILE="$PGPASSFILE" "$PSQL" \
    --host="$HOST" --port="$PORT" --username="$USER" --dbname=postgres \
    --no-password -X -q -v ON_ERROR_STOP=1 -At -F '|' -c "$1"
}
stg_file() {
  PGPASSFILE="$PGPASSFILE" "$PSQL" \
    --host="$HOST" --port="$PORT" --username="$USER" --dbname=postgres \
    --no-password -X -q -v ON_ERROR_STOP=1 -At -F '|' -f "$1"
}

MARKER="pr25-final-$(date -u +%Y%m%dT%H%M%SZ)-$$"
ETAB_A=""
ETAB_B=""
CONV_A=""
CONV_B=""
PID_CONC=""

cleanup() {
  echo "--- Nettoyage des données de test (préfixe ${MARKER}) ---"
  if [ -n "$CONV_A" ]; then stg "delete from public.chatbot_conversations where id = '${CONV_A}';" >/dev/null 2>&1 || true; fi
  if [ -n "$CONV_B" ]; then stg "delete from public.chatbot_conversations where id = '${CONV_B}';" >/dev/null 2>&1 || true; fi
  # Vérifie l'absence de résidu
  local residu
  residu="$(stg "select count(*) from public.chatbot_messages where meta->>'provider_message_id' like '${MARKER}%';" || echo '?')"
  echo "résidus messages test : ${residu} (attendu 0)"
  residu="$(stg "select count(*) from public.chatbot_conversations where contact_phone like '${MARKER}%';" || echo '?')"
  echo "résidus conversations test : ${residu} (attendu 0)"
}
trap cleanup EXIT

echo "=== 0. Sélection d'établissements de test réels (lecture) ==="
# Deux établissements réels distincts (aucune création d'établissement).
ETAB_A="$(stg "select id from public.establishments order by id limit 1 offset 1;")"
ETAB_B="$(stg "select id from public.establishments order by id limit 1;")"
if [ -z "$ETAB_A" ] || [ -z "$ETAB_B" ] || [ "$ETAB_A" = "$ETAB_B" ]; then
  echo "REFUS : impossible de sélectionner deux établissements distincts." >&2; exit 3
fi
echo "établissement A = ${ETAB_A}"
echo "établissement B = ${ETAB_B}"

echo "=== 1. Création des conversations de test (isolées, committées) ==="
CONV_A="$(stg "insert into public.chatbot_conversations (establishment_id, channel, contact_phone, status, langue) values ('${ETAB_A}', 'whatsapp', '${MARKER}-A', 'active', 'auto') returning id;")"
CONV_B="$(stg "insert into public.chatbot_conversations (establishment_id, channel, contact_phone, status, langue) values ('${ETAB_B}', 'whatsapp', '${MARKER}-B', 'active', 'auto') returning id;")"
echo "conversation A = ${CONV_A}"
echo "conversation B = ${CONV_B}"

echo "=== 2. Tests fonctionnels séquentiels (transaction annulée) ==="
stg_file /dev/stdin <<SQL
BEGIN;
DO \$\$
declare
  v_etab_a uuid := '${ETAB_A}';
  v_etab_b uuid := '${ETAB_B}';
  v_conv_a uuid := '${CONV_A}';
  v_conv_b uuid := '${CONV_B}';
  v_pid text := '${MARKER}-seq';
  v_r boolean;
begin
  -- 1. première insertion -> true
  v_r := public.chatbot_inserer_message_entrant_idempotent(v_conv_a, v_etab_a, 'msg test 1', jsonb_build_object('provider_message_id', v_pid));
  if v_r is distinct from true then raise exception 'TEST1 ÉCHEC : première insertion attendu true, obtenu %', v_r; end if;
  raise notice 'TEST1 OK : première insertion = true';

  -- 2. deuxième insertion même message -> false
  v_r := public.chatbot_inserer_message_entrant_idempotent(v_conv_a, v_etab_a, 'msg test 1', jsonb_build_object('provider_message_id', v_pid));
  if v_r is distinct from false then raise exception 'TEST2 ÉCHEC : doublon attendu false, obtenu %', v_r; end if;
  raise notice 'TEST2 OK : doublon = false';

  -- 3. même identifiant dans deux établissements différents -> true chaque fois
  v_r := public.chatbot_inserer_message_entrant_idempotent(v_conv_b, v_etab_b, 'msg cross', jsonb_build_object('provider_message_id', v_pid));
  if v_r is distinct from true then raise exception 'TEST3 ÉCHEC : cross-établissement B attendu true, obtenu %', v_r; end if;
  raise notice 'TEST3 OK : même id dans deux établissements = true';

  -- 4. identifiant nul -> rejet
  begin
    v_r := public.chatbot_inserer_message_entrant_idempotent(v_conv_a, v_etab_a, 'msg nul', jsonb_build_object('provider_message_id', null));
    raise exception 'TEST4 ÉCHEC : identifiant nul aurait dû être rejeté (retour %)', v_r;
  exception when others then
    if sqlerrm like '%Identifiant fournisseur%' then raise notice 'TEST4 OK : identifiant nul rejeté'; else raise; end if;
  end;

  -- 5. identifiant vide -> rejet
  begin
    v_r := public.chatbot_inserer_message_entrant_idempotent(v_conv_a, v_etab_a, 'msg vide', jsonb_build_object('provider_message_id', ''));
    raise exception 'TEST5 ÉCHEC : identifiant vide aurait dû être rejeté';
  exception when others then
    if sqlerrm like '%Identifiant fournisseur%' then raise notice 'TEST5 OK : identifiant vide rejeté'; else raise; end if;
  end;

  -- 5b. identifiant espaces -> rejet
  begin
    v_r := public.chatbot_inserer_message_entrant_idempotent(v_conv_a, v_etab_a, 'msg espaces', jsonb_build_object('provider_message_id', '   '));
    raise exception 'TEST5B ÉCHEC : identifiant espaces aurait dû être rejeté';
  exception when others then
    if sqlerrm like '%Identifiant fournisseur%' then raise notice 'TEST5B OK : identifiant espaces rejeté'; else raise; end if;
  end;

  -- 6. établissement invalide (conversation de A présentée avec établissement B) -> rejet
  begin
    v_r := public.chatbot_inserer_message_entrant_idempotent(v_conv_a, v_etab_b, 'msg etab invalide', jsonb_build_object('provider_message_id', '${MARKER}-x'));
    raise exception 'TEST6 ÉCHEC : établissement invalide aurait dû être rejeté';
  exception when others then
    if sqlerrm like '%Conversation introuvable%' then raise notice 'TEST6 OK : établissement invalide rejeté'; else raise; end if;
  end;

  -- 7. conversation null -> rejet
  begin
    v_r := public.chatbot_inserer_message_entrant_idempotent(null, v_etab_a, 'msg conv null', jsonb_build_object('provider_message_id', '${MARKER}-n'));
    raise exception 'TEST7 ÉCHEC : conversation null aurait dû être rejetée';
  exception when others then
    if sqlerrm like '%Paramètres invalides%' then raise notice 'TEST7 OK : conversation null rejetée'; else raise; end if;
  end;

  -- 8. contenu vide -> rejet
  begin
    v_r := public.chatbot_inserer_message_entrant_idempotent(v_conv_a, v_etab_a, '   ', jsonb_build_object('provider_message_id', '${MARKER}-c'));
    raise exception 'TEST8 ÉCHEC : contenu vide aurait dû être rejeté';
  exception when others then
    if sqlerrm like '%Contenu du message invalide%' then raise notice 'TEST8 OK : contenu vide rejeté'; else raise; end if;
  end;

  raise notice 'TESTS FONCTIONNELS SÉQUENTIELS OK';
end \$\$;
ROLLBACK;
SQL

echo "=== 3. Tests ACL réels (anon / authenticated / service_role) ==="
# anon : permission denied attendu
ANON_OUT="$(PGPASSFILE="$PGPASSFILE" "$PSQL" --host="$HOST" --port="$PORT" --username="$USER" --dbname=postgres --no-password -X -At -c "
  begin; set local role anon;
  select public.chatbot_inserer_message_entrant_idempotent('${CONV_A}', '${ETAB_A}', 'x', '{\"provider_message_id\":\"${MARKER}-anon\"}');
  rollback;" 2>&1 || true)"
echo "anon  -> ${ANON_OUT}"
# authenticated : permission denied attendu
AUTH_OUT="$(PGPASSFILE="$PGPASSFILE" "$PSQL" --host="$HOST" --port="$PORT" --username="$USER" --dbname=postgres --no-password -X -At -c "
  begin; set local role authenticated; set local request.jwt.claims = '{\"sub\":\"00000000-0000-0000-0000-000000000000\",\"role\":\"authenticated\"}';
  select public.chatbot_inserer_message_entrant_idempotent('${CONV_A}', '${ETAB_A}', 'x', '{\"provider_message_id\":\"${MARKER}-auth\"}');
  rollback;" 2>&1 || true)"
echo "authenticated -> ${AUTH_OUT}"
# service_role : true attendu (transaction annulée)
SERV_OUT="$(stg "
  begin;
  select 'SERV=' || public.chatbot_inserer_message_entrant_idempotent('${CONV_A}', '${ETAB_A}', 'msg serv', '{\"provider_message_id\":\"${MARKER}-serv\"}');
  rollback;")"
echo "service_role -> ${SERV_OUT}"

echo "=== 4. Test de CONCURRENCE (deux sessions psql distinctes) ==="
PID_CONC="${MARKER}-conc"
CONC_A_OUT="/tmp/${MARKER}-concA.txt"
CONC_B_OUT="/tmp/${MARKER}-concB.txt"
BLOCK_OUT="/tmp/${MARKER}-block.txt"

# Session A : insère puis garde la transaction ouverte 8 s.
(
  PGPASSFILE="$PGPASSFILE" "$PSQL" --host="$HOST" --port="$PORT" --username="$USER" --dbname=postgres --no-password -X -At -c "
    begin;
    select 'A_RESULT=' || public.chatbot_inserer_message_entrant_idempotent('${CONV_A}', '${ETAB_A}', 'msg concurrent', '{\"provider_message_id\":\"${PID_CONC}\"}');
    select pg_sleep(8);
    commit;" > "$CONC_A_OUT" 2>&1
) &
PID_A=$!

sleep 2

# Session B : même identifiant, bloque sur l'index unique jusqu'au COMMIT de A.
(
  PGPASSFILE="$PGPASSFILE" "$PSQL" --host="$HOST" --port="$PORT" --username="$USER" --dbname=postgres --no-password -X -At -c "
    begin;
    select 'B_RESULT=' || public.chatbot_inserer_message_entrant_idempotent('${CONV_A}', '${ETAB_A}', 'msg concurrent', '{\"provider_message_id\":\"${PID_CONC}\"}');
    commit;" > "$CONC_B_OUT" 2>&1
) &
PID_B=$!

sleep 1

# Observation du blocage réel (troisième connexion, lecture seule).
stg "select 'wait_event_type=' || coalesce(wait_event_type,'-') || ' wait_event=' || coalesce(wait_event,'-') || ' bloque_par=' || coalesce(array_to_string(pg_blocking_pids(pid),','),'-')
       from pg_stat_activity
      where datname='postgres' and pid <> pg_backend_pid()
        and wait_event_type = 'Lock'
        and wait_event = 'transactionid';" > "$BLOCK_OUT" 2>&1 || true
echo "observation blocage : $(cat "$BLOCK_OUT")"

wait $PID_A $PID_B
echo "session A : $(cat "$CONC_A_OUT")"
echo "session B : $(cat "$CONC_B_OUT")"

NB_LIGNES="$(stg "select count(*) from public.chatbot_messages where meta->>'provider_message_id' = '${PID_CONC}';")"
echo "lignes insérées pour ${PID_CONC} : ${NB_LIGNES} (attendu 1)"

echo "=== 5. Verdict ==="
A_RES="$(grep -o 'A_RESULT=[a-z]*' "$CONC_A_OUT" | head -1 || echo 'A_RESULT=?')"
B_RES="$(grep -o 'B_RESULT=[a-z]*' "$CONC_B_OUT" | head -1 || echo 'B_RESULT=?')"
echo "concurrence : ${A_RES} / ${B_RES} / lignes=${NB_LIGNES}"
if [ "$A_RES" = "A_RESULT=true" ] && [ "$B_RES" = "B_RESULT=false" ] && [ "$NB_LIGNES" = "1" ]; then
  echo "CONCURRENCE OK : tx1=true, tx2=false (bloquée puis doublon absorbé), 1 seule ligne."
else
  echo "CONCURRENCE À VÉRIFIER : résultat inattendu." >&2
  exit 4
fi

rm -f "$CONC_A_OUT" "$CONC_B_OUT" "$BLOCK_OUT"
echo "=== TESTS ANTI-REJEU TERMINÉS ==="
