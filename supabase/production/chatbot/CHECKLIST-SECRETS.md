# CHECKLIST SECRETS — EDGE FUNCTIONS CHATBOT / WHATSAPP

**État : PRÉPARÉ — AUCUN SECRET N'A ÉTÉ AJOUTÉ NI MODIFIÉ, EN STAGING COMME EN
PRODUCTION, DURANT CETTE PHASE.**

Rappel d'architecture :

- Tous les secrets sont **exclusivement** des variables d'environnement des
  Edge Functions Supabase (`Deno.env.get`), jamais dans les tables, le frontend,
  les migrations, les journaux ou Git.
- `chatbot-ai` renvoie uniquement des **booléens** de présence via l'action
  `status` réservée au Super Admin ; aucune valeur, clé ou URL secrète n'est
  renvoyée à l'application.
- Ne jamais coller de valeur de secret dans un fichier versionné, un message,
  un ticket ou une commande shell enregistrée dans l'historique. Préférer le
  Dashboard Supabase (Project Settings → Edge Functions → Secrets) ou
  `supabase secrets set --env-file <fichier local ignoré>` avec le flag
  `--remote=<ref>`.

## 1. Secrets utilisés par les Edge Functions

| Secret | Edge Function | Caractère | Effet s'il est absent |
|--------|---------------|-----------|-----------------------|
| `WHATSAPP_ACCESS_TOKEN` | `chatbot-whatsapp-webhook` (+ statut `chatbot-ai`) | Requis pour tout **envoi** Meta réel | Le webhook peut recevoir/vérifier mais n'envoie rien ; événement `non_configure` tracé, aucun faux envoi. `meta_configured=false`. |
| `WHATSAPP_PHONE_NUMBER_ID` | `chatbot-whatsapp-webhook` (+ statut `chatbot-ai`) | Requis pour l'envoi par défaut (un `phone_number_id` par établissement peut exister dans `establishment_whatsapp_config`, mais aucun secret n'y est stocké) | `meta_phone_number_configured=false` ; pas d'envoi par défaut. |
| `WHATSAPP_APP_SECRET` | `chatbot-whatsapp-webhook` (+ statut `chatbot-ai`) | Requis pour vérifier la signature `X-Hub-Signature-256` des POST Meta | Le webhook renvoie **503 `webhook_not_configured`** et refuse toute requête POST. `meta_webhook_configured=false`. |
| `WHATSAPP_WEBHOOK_VERIFY_TOKEN` | `chatbot-whatsapp-webhook` (+ statut `chatbot-ai`) | Requis pour le GET de vérification Meta (`hub.verify_token`) | Le webhook renvoie **503 `webhook_not_configured`** au GET. `meta_webhook_configured=false`. |
| `WHATSAPP_API_VERSION` | `chatbot-whatsapp-webhook` | Optionnel (défaut `21.0`) | Valeur par défaut `21.0`. |
| `OLLAMA_BASE_URL` | `chatbot-ai` (+ statut) | Requis si fournisseur `ollama` activé pour un établissement | `generate` renvoie `{ok:false, code:"ollama_not_configured", fallback:true}` ; l'UI bascule en repli local explicite ; événement `ai_unavailable`. `ollama_configured=false`. |
| `OLLAMA_MODEL` | `chatbot-ai` (+ statut) | Optionnel (défaut `qwen2.5:3b`) | Modèle par défaut `qwen2.5:3b`. |
| `MISTRAL_API_KEY` | `chatbot-ai` (+ statut) | Requis si fournisseur `mistral` activé pour un établissement | `generate` renvoie `{ok:false, code:"mistral_not_configured", fallback:true}` avec repli local explicite. `mistral_configured=false`. |
| `MISTRAL_MODEL` | `chatbot-ai` (+ statut) | Optionnel (défaut `mistral-small-latest`) | Modèle par défaut `mistral-small-latest`. |
| `MISTRAL_API_URL` | `chatbot-ai` | Optionnel (endpoint Mistral par défaut) | Endpoint standard utilisé. |

Aucun secret `service_role` n'est nécessaire dans le code applicatif : les
Edge Functions utilisent la clé `service_role` fournie automatiquement par le
runtime Supabase pour leurs lectures ciblées côté serveur ; ne jamais exposer
cette clé au navigateur.

## 2. État constaté le 2026-12-23 (Staging `yocufscgninxiihwiepa`)

- `status` Super Admin réel : `meta_configured=false`,
  `meta_phone_number_configured=false`, `meta_webhook_configured=false`,
  `ollama_configured=false`, `mistral_configured=false`,
  `ollama_model="qwen2.5:3b"`, `mistral_model="mistral-small-latest"`.
- Webhook GET/POST réel : **503 `webhook_not_configured`**.
- `generate` manager avec config IA absente : `ai_not_configured` ;
  avec config `ollama` temporairement posée mais sans `OLLAMA_BASE_URL` :
  repli local explicite + événement `ai_unavailable`.
- **Conséquence honnête** : la réception/envoi WhatsApp réel et l'IA distante
  réelle ne sont **pas vérifiables** tant que les secrets correspondants ne
  sont pas fournis. Aucun envoi n'a été simulé.

## 3. Procédure de configuration (GO séparé, jamais pendant la préparation)

1. Créer les secrets dans le Dashboard Supabase du projet cible, ou via un
   fichier local non versionné (`.env.secrets.local`, permissions `600`,
   ignoré par Git) :

   ```bash
   # Ne jamais exécuter sans GO explicite ; ne pas afficher le contenu.
   ./node_modules/.bin/supabase secrets set \
     --remote=<REF_CIBLE> \
     --env-file=/chemin/absolu/.env.secrets.local
   ```

   Le fichier doit contenir uniquement les lignes `NOM=valeur` nécessaires
   (voir tableau §1), sans commentaire ni secret partagé dans Git.

2. Vérifier la présence **sans afficher les valeurs** :
   - `./node_modules/.bin/supabase secrets list --remote=<REF_CIBLE>`
     (affiche les noms et éventuellement des empreintes, pas les valeurs) ;
   - appeler `chatbot-ai` `{action:"status"}` avec un JWT `saas_admin` réel et
     vérifier que les booléens passent à `true` uniquement pour les secrets
     réellement posés ;
   - ne jamais journaliser la sortie d'un fichier de secrets.

3. Si Meta est configuré (GO séparé) :
   - déclarer l'URL du webhook dans Meta :
     `https://<REF_CIBLE>.supabase.co/functions/v1/chatbot-whatsapp-webhook` ;
   - renseigner le même `WHATSAPP_WEBHOOK_VERIFY_TOKEN` dans Meta et dans les
     secrets Supabase ;
   - vérifier le GET challenge réel, puis un POST signé réel avec un numéro de
     test consentant ; vérifier `chatbot_events` et l'absence de tout envoi
     fictif ;
   - ne jamais désactiver `chatbot-ai` (`verify_jwt` reste `true`) ni exposer
     `service_role`.

4. Si Ollama est retenu (GO séparé) :
   - `OLLAMA_BASE_URL` doit être une URL **HTTPS publiquement joignable depuis
     le runtime Supabase** (pas `http://localhost:11434`, inaccessible depuis
     les Edge Functions cloud) ;
   - protéger l'endpoint (authentification réseau/reverse proxy, pas d'accès
     anonyme) et ne jamais stocker d'identifiants dans les tables chatbot ;
   - sans endpoint joignable, conserver le fournisseur `local` ou Mistral ;
     le repli local restera explicite et sans invention.

## 4. Contrôles avant clôture

- [ ] Aucun secret dans `git status`, les migrations, les logs ou les réponses
      API (`grep` sur les logs d'application).
- [ ] `chatbot-ai` `status` ne renvoie que des booléens et noms de modèles.
- [ ] `chatbot-whatsapp-webhook` renvoie 503 tant que les secrets Meta sont
      absents (comportement sûr).
- [ ] Les secrets peuvent être retirés sans impact sur les données (aucun
      secret en base).
