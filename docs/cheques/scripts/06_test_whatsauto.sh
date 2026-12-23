#!/usr/bin/env bash
# =============================================================================
# AUTO DYALI — Test de l'Edge Function `cheque-whatsapp-reminders` (WhatsAuto).
#
# PRÉREQUIS OBLIGATOIRES (sans eux, le test ne peut PAS conclure à un envoi réel) :
#   1. Un ENVIRONNEMENT DE TEST (staging) — JAMAIS la Production réelle.
#   2. L'Edge Function `cheque-whatsapp-reminders` DÉPLOYÉE sur cet environnement
#        npx supabase functions deploy cheque-whatsapp-reminders --project-ref <REF> --no-verify-jwt
#   3. La migration 20261222130000 (table establishment_whatsapp_config) appliquée,
#      et une ligne de config active pour l'établissement de test (enabled=true).
#   4. Identifiants Meta WhatsApp Business configurés en SECRETS Supabase :
#        WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID (+ template approuvé fr/ar).
#   5. Un MODÈLE de message approuvé par Meta (fr + ar) pour les rappels de dépôt.
#   6. UN DESTINATAIRE AUTORISÉ (numéro de test du manager / d'un client consenting),
#      renseigné dans establishment_whatsapp_config / clients.phone, et CONSENTEMENT
#      « service » du client = « oui ».
#
# SÉCURITÉ : le secret scheduler est lu dans la variable d'environnement
#   CHEQUE_REMINDERS_SECRET (jamais en dur, jamais affiché par ce script).
#
# USAGE :
#   export CHEQUE_REMINDERS_SECRET='<secret du test>'
#   export FUNCTION_URL='https://<REF>.supabase.co/functions/v1/cheque-whatsapp-reminders'
#   export ESTABLISHMENT_ID='<uuid étab. de test>'   # optionnel
#   bash 06_test_whatsauto.sh
#
# INTERPRÉTATION HONNÊTE DES RÉSULTATS (ne pas confondre les états) :
#   - 503 secret_not_configured  → secret serveur absent (non testable).
#   - 401 unauthorized           → secret fourni incorrect.
#   - 200 + meta_configure:false → identifiants Meta absents : RIEN n'est envoyé,
#                                   statut journalisé `non_configure` (attendu sans creds).
#   - 200 + meta_configure:true + envoyes>0  → envoi réel accepté par Meta (preuve
#                                   d'ENVOI ; la délivrance reste côté Meta/destinataire).
#   - 200 + echecs>0             → erreur Meta tracée (message dans cheque_messages).
# =============================================================================
set -euo pipefail

: "${FUNCTION_URL:?Définir FUNCTION_URL (URL de l'Edge Function déployée sur l'environnement de TEST)}"
: "${CHEQUE_REMINDERS_SECRET:?Définir CHEQUE_REMINDERS_SECRET (secret du test, jamais affiché)}"

BODY='{}'
if [ -n "${ESTABLISHMENT_ID:-}" ]; then
  BODY="{\"establishment_id\":\"${ESTABLISHMENT_ID}\"}"
fi

echo "== Appel de l'Edge Function cheque-whatsapp-reminders (environnement de TEST) =="
HTTP_CODE="$(curl --silent --show-error --output /tmp/whatsauto-response.json --write-out '%{http_code}' \
  --request POST \
  --header "x-scheduler-secret: ${CHEQUE_REMINDERS_SECRET}" \
  --header "Content-Type: application/json" \
  --data "${BODY}" \
  "${FUNCTION_URL}")"

echo "HTTP ${HTTP_CODE}"
echo "— Réponse (corps de la fonction) —"
cat /tmp/whatsauto-response.json 2>/dev/null || true
echo ""

# Lecture des compteurs SANS jamais afficher le secret.
if command -v python3 >/dev/null 2>&1; then
  python3 - <<'PY'
import json
try:
    d = json.load(open("/tmp/whatsauto-response.json"))
except Exception as e:
    print("Réponse illisible:", e); raise SystemExit(0)
print("— Interprétation honnête —")
print("  ok              :", d.get("ok"))
print("  meta_configure  :", d.get("meta_configure"), "(false => aucun envoi réel possible)")
print("  etablissements  :", d.get("etablissements_traites"))
print("  prepares (file) :", d.get("prepares"))
print("  envoyes (Meta)  :", d.get("envoyes"), "(>0 uniquement si identifiants Meta + modèle approuvé)")
print("  echecs          :", d.get("echecs"))
print("  non_configure   :", d.get("non_configure"))
if d.get("meta_configure") is False:
    print("  => WhatsApp Business NON configuré : les messages sont PRÉPARÉS/EN FILE mais NON ENVOYÉS.")
elif (d.get("envoyes") or 0) > 0:
    print("  => Envoi réel ACCEPTÉ par Meta (preuve d'envoi ; délivrance à confirmer côté destinataire).")
else:
    print("  => Vérifier config/destinataires/consentements dans cheque_messages.")
PY
fi
rm -f /tmp/whatsauto-response.json

echo ""
echo "== Vérification en base (environnement de TEST) des traces cheque_messages =="
echo "  select status, count(*) from cheque_messages where channel='whatsapp' group by status;"
echo "  (a_envoyer=préparé/en file ; envoye=accepté Meta ; echec=échec/non_configure — JAMAIS melanger)"