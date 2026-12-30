# PRÉPARATION WHATSAPP / META — MÉGA CHATBOT AUTO DYALI

**État : PRÉPARATION DOCUMENTAIRE UNIQUEMENT. AUCUN SECRET AJOUTÉ, AUCUN WEBHOOK DÉCLARÉ, AUCUN MESSAGE ENVOYÉ, AUCUN ACHAT ni changement de forfait.**

Cette fiche prépare la configuration Meta (WhatsApp Business Platform / Cloud API) pour un GO ultérieur et séparé. Tout ce qui est décrit ici est déjà implémenté dans le code ; il reste à fournir les secrets côté serveur et à déclarer l'URL de webhook dans Meta.

## 1. État actuel (constaté en Staging le 2026-12-23)

- Aucun secret `WHATSAPP_*` présent sur Staging `yocufscgninxiihwiepa`.
- `chatbot-ai` `status` Super Admin réel : `meta_configured:false`, `meta_phone_number_configured:false`, `meta_webhook_configured:false`.
- Webhook GET et POST réel : **503 `webhook_not_configured`** (secrets `WHATSAPP_WEBHOOK_VERIFY_TOKEN` / `WHATSAPP_APP_SECRET` absents).
- Aucun envoi ni réception WhatsApp réel n'a été testé ; aucun message n'a été simulé.

## 2. Secrets requis (Edge Functions, jamais en base, jamais affichés)

Voir `CHECKLIST-SECRETS.md` pour la liste exhaustive et la procédure de pose (`supabase secrets set --remote=... --env-file ...`).

| Secret | Rôle | Obligatoire pour |
|--------|------|------------------|
| `WHATSAPP_ACCESS_TOKEN` | Jeton d'accès système Meta Cloud API | Envoi de réponses sortantes |
| `WHATSAPP_PHONE_NUMBER_ID` | Identifiant du numéro de téléphone configuré dans Meta | Routage par défaut des envois |
| `WHATSAPP_APP_SECRET` | Clé d'application Meta | Vérification HMAC `X-Hub-Signature-256` des webhooks POST |
| `WHATSAPP_WEBHOOK_VERIFY_TOKEN` | Jeton de souscription webhook | GET de vérification Meta (challenge) |
| `WHATSAPP_API_VERSION` | Version API Meta | Défaut `21.0` si absent |

Règle : sans `WHATSAPP_APP_SECRET` + `WHATSAPP_WEBHOOK_VERIFY_TOKEN`, le webhook refuse toute requête (503/403). Sans `WHATSAPP_ACCESS_TOKEN` + `PHONE_NUMBER_ID`, les réponses sont enregistrées mais **jamais envoyées** (événement `send_failed` / `non_configure`, aucune invention).

## 3. Webhook (déjà implémenté)

- URL à déclarer dans Meta (Facebook Developers > WhatsApp > Configuration du webhook) :
  `https://<REF_PROJET>.supabase.co/functions/v1/chatbot-whatsapp-webhook`
  Exemple Staging : `https://yocufscgninxiihwiepa.supabase.co/functions/v1/chatbot-whatsapp-webhook`.
- `WHATSAPP_WEBHOOK_VERIFY_TOKEN` : identique côté Meta et côté secrets Supabase.
- POST : signature `X-Hub-Signature-256` vérifiée par comparaison à temps constant contre `WHATSAPP_APP_SECRET` ; signature absente/invalide → **401 `signature_invalide`**.
- Idempotence : les `provider_message_id` Meta sont vérifiés avant insertion (pas de double traitement en cas de réémission webhook).
- Aucun secret journalisé ni renvoyé.

## 4. Mécanisme de consentement (déjà implémenté, aucun code à ajouter)

Dans `_shared/chatbot-core.ts` (`traiterMessageWhatsApp`) :

- Mots STOP (`stop`, `arret`, `arreter`, `desabonner`, `الغاء`, `إلغاء`, `توقف`, …) → `actionConsentement: "opt_out"`.
- Réponse `OUI` → `actionConsentement: "opt_in"`.
- Si une fiche client existe (`clients` par téléphone) : `clients.consents.service` mis à jour (`oui` / `non`) ; événement `consent` tracé dans `chatbot_events`.
- Si `consentement === false` (opt-out) : aucun message sortant n'est généré pour ce contact.
- Un client ne consentant pas ne reçoit aucun message automatique ; le webhook n'envoie rien sans `WHATSAPP_ACCESS_TOKEN` de toute façon.

## 5. Test réel préparé (à exécuter uniquement après GO séparé pour les secrets Meta)

1. Configurer les 4 secrets Meta requis dans le Dashboard Supabase du projet cible (GO séparé, valeurs jamais affichées).
2. Vérifier sans afficher : `supabase secrets list --remote=<REF>` + `chatbot-ai` `status` (booléens passent à `true`).
3. Déclarer l'URL de webhook dans Meta avec le même `WHATSAPP_WEBHOOK_VERIFY_TOKEN`.
4. Effectuer le GET de vérification Meta : challenge retourné en clair (200).
5. Envoyer un message texte depuis un **numéro de test autorisé/consentant** vers le numéro WhatsApp Business : le message entrant est enregistré (`chatbot_messages`, direction `in`, `sent=false` tant qu'aucun envoi n'est possible), une réponse locale est générée mais **non envoyée** tant que `WHATSAPP_ACCESS_TOKEN` n'est pas présent.
6. Vérifier `chatbot_events` (`whatsapp_in`, `send_failed`/`non_configure`) et l'absence de tout envoi fictif.
7. Tester STOP puis OUI avec le numéro de test : mise à jour `clients.consents.service` et événements `consent`.

**Ne jamais** envoyer de message à un numéro non autorisé ; ne jamais simuler un envoi Meta accepté ; ne jamais acheter de numéro, de forfait ou de service Meta dans cette mission.

## 6. Ce qui n'est pas fait (réservé au GO séparé)

- Pose des secrets `WHATSAPP_*` côté serveur.
- Déclaration de l'URL webhook dans Meta.
- Envoi de message sortant réel.

## 7. INSTRUCTIONS EXACTES D'OBTENTION DES ÉLÉMENTS META (externes)

Chaque étape ci-dessous est une action **à faire par le propriétaire** dans son
compte Meta Business (jamais automatisable par cette mission, jamais simulée) :

1. **App WhatsApp configurée** : <https://developers.facebook.com> → My Apps →
   Create App → type **Business** → ajouter le produit **WhatsApp** (Cloud API).
   Conserver l'App ID affiché.
2. **`WHATSAPP_APP_SECRET`** : même App → App Settings → Basic → **App secret**
   → Show (saisir le mot de passe du compte) → copier la valeur → la poser
   comme secret Supabase (étape 5). Ne jamais la commiter.
3. **Numéro Business approuvé** : WhatsApp → API Setup → suivre l'ajout d'un
   numéro (nécessite une WABA — WhatsApp Business Account — et une vérification
   du numéro par SMS/appel). Le numéro de test fourni par Meta est utilisable
   pour le **test bout-en-bout** (5 messages destinataires max).
4. **`WHATSAPP_PHONE_NUMBER_ID`** : WhatsApp → API Setup → **Phone number ID**
   (pas le numéro lui-même) → copier la valeur.
5. **`WHATSAPP_ACCESS_TOKEN`** : Business Settings (<https://business.facebook.com/settings>)
   → Users → System users → Add (rôle **Admin**) → Generate token → sélectionner
   la WABA avec les permissions `whatsapp_business_messaging` +
   `whatsapp_business_management` → copier le token (permanent, ne jamais
   l'afficher dans un ticket/chat).
6. **`WHATSAPP_WEBHOOK_VERIFY_TOKEN`** : choisir une chaîne aléatoire
   (ex. `openssl rand -hex 32`) — c'est VOTRE valeur, à poser côté Supabase puis
   à reporter dans Meta (Webhooks → Edit → Verify token).
7. **Pose des secrets (moyens autorisés, jamais en Git)** :
   `supabase secrets set --remote=<REF> --env-file=<fichier local 0600 hors Git>`
   contenant les 4 clés (voir `CHECKLIST-SECRETS.md`), puis vérification sans
   affichage : `supabase secrets list --remote=<REF>`.
8. **Déclaration du webhook** : Meta App → WhatsApp → Configuration → Callback
   URL `https://<REF>.supabase.co/functions/v1/chatbot-whatsapp-webhook` +
   Verify token (étape 6) → Verify and Save (Meta envoie le GET challenge).
9. **Souscription** au champ `messages` sur la WABA.
10. **Test bout-en-bout** : suivre le §5 de cette fiche (numéro de test
    autorisé, messages réels, STOP/OUI, vérification en base, aucun envoi
    fictif).
- Tout achat ou changement d'abonnement Meta/WhatsApp.