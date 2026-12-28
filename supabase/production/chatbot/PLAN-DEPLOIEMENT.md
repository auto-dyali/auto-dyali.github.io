# PLAN DE DÉPLOIEMENT PRODUCTION — MÉGA CHATBOT IA + WHATSAPP

**État : PLAN PRÉPARÉ — NON EXÉCUTÉ. PRODUCTION NON MODIFIÉE.**

Ce document ne constitue **pas** un GO. Aucune commande ci-dessous n'a été
lancée contre la Production `nxmsqqoflskfajqrqddw` pendant la préparation.
La cible Production est écrite en dur pour éviter toute confusion avec Staging
`yocufscgninxiihwiepa` (qui a servi à toutes les validations réelles).

## 1. Prérequis et décisions avant GO

- [ ] GO final explicite du propriétaire mentionnant : cible Production
      `nxmsqqoflskfajqrqddw`, migration `20261223120000_chatbot_mega`,
      déploiement des 2 Edge Functions, créneau de maintenance.
- [ ] Commit de référence du worktree `chantier-2-recovery` figé et propre
      (noter le SHA court ; ne pas pousser sans demande).
- [ ] **Sauvegarde / PITR Supabase vérifiée** : dernier backup/PITR, fenêtre de
      rétention, procédure de restauration et seuil de décision consignés.
      **État constaté le 2026-12-28 (lecture seule)** :
      `supabase backups list --remote=nxmsqqoflskfajqrqddw` renvoie
      `pitr_enabled: false`, `backups: []`, `physical_backup_data: {}`
      (`walg_enabled: true`). Les dumps locaux existants datent du 2026-12-19
      (antérieur à la migration 0093 du 2026-12-24) et du 2026-11-09 : ce ne
      sont pas des points de restauration courants. Aucune restauration n'a
      été testée. Voir `BACKUP-RESTAURATION.md` ; **BLOCKED** tant que le
      propriétaire n'a pas fourni la preuve backup/PITR ou validé une
      sauvegarde logique fraîche + test de restauration.
- [ ] Fenêtre de maintenance dédiée (30–60 min) sans écriture concurrente.
- [ ] Entrée `~/.pgpass` disponible pour `postgres.nxmsqqoflskfajqrqddw`
      (jamais affichée ni copiée dans un document/journal).
- [ ] Accès CLI Supabase autorisé au projet Production (ordre de grandeur :
      CLI locale `./node_modules/.bin/supabase` v3.3.0, utiliser
      `--remote=<ref>`).
- [ ] Décider quels établissements activeront `chatbot_enabled` / IA. Par
      défaut, la migration ne crée **aucune configuration** : le chatbot reste
      désactivé tant que le Super Admin n'a pas enregistré de configuration.
- [ ] Vérifier les droits `ai` des managers : `my_features()` intersecte le
      forfait et `public.permissions(role='manager', module='ai', can_view)` ;
      sans ligne `ai` pour un manager, le chatbot flottant reste masqué pour
      lui (comportement voulu, constaté et validé en Staging).
- [ ] L'interface Super Admin (`/super-admin/whatsapp` et `/super-admin/chatbot`,
      section « Droits IA des responsables ») permet d'accorder ou de révoquer
      explicitement `permissions(ai, can_view=true)` par établissement (uniquement
      pour le forfait gold). Aucun droit n'est ajouté automatiquement ; les rôles
      caissier / employé ne sont jamais concernés ; l'isolation multi-tenant est
      appliquée par la RLS de la table `permissions`.
- [ ] Confirmer que `quotes` existe en Production ou accepter que l'intention
      « devis » réponde honnêtement sans données tant que la table est absente
      (constat Staging : table `quotes` absente ; non revérifié Production dans
      cette phase).
- [ ] Meta/WhatsApp : décider si les secrets sont fournis dans ce GO ou dans un
      **GO séparé** (voir `CHECKLIST-SECRETS.md`). Sans secrets, ne rien
      simuler : le webhook renvoie `503 webhook_not_configured` et l'IA
      renvoie un repli local explicite.

## 2. Vérification d'intégrité du paquet (locale, sans réseau)

Depuis la racine du dépôt :

```bash
cd worktrees/chantier-2-recovery
shasum -a 256 -c supabase/production/chatbot/SHA256SUMS.txt
shasum -a 256 supabase/migrations/20261223120000_chatbot_mega.sql \
  supabase/production/chatbot/migration/20261223120000_chatbot_mega.sql
```

Attendu : toutes les lignes `OK` et le même SHA256
`cc2c2870080fd1b7fcfe65e9b2dd831226c456f7626c6bdd30caeedd5d6969c7` pour la
migration canonique et sa copie. **Arrêt** si un SHA diffère.

## 3. Pré-contrôle Production (lecture seule)

> À exécuter uniquement après GO et vérification backup/PITR. Ne pas utiliser
> cette commande sur un autre projet : `USER_STAGING`/`REF` sont codés en dur.

```bash
PSQL=/Library/PostgreSQL/18/bin/psql
PROD_REF=nxmsqqoflskfajqrqddw
PGPASSFILE="$HOME/.pgpass" "$PSQL" \
  --host=aws-0-eu-west-1.pooler.supabase.com --port=5432 \
  --username="postgres.${PROD_REF}" --dbname=postgres --no-password \
  --set=ON_ERROR_STOP=1 \
  --file=supabase/production/chatbot/verification/01_precheck.sql \
  | tee evidence/prod-precheck-$(date -u +%Y%m%dT%H%M%SZ).log
```

Vérifier dans la sortie :

- l'état des tables existantes réutilisées (`establishments`, `profiles`,
  `clients`, `vehicles`, `appointments`, `work_orders`, `invoices`, `sales`,
  `products`, `suppliers`, `purchase_orders`, `supplier_purchase_requests`,
  `cheques`, `establishment_whatsapp_config`, `cheque_messages`,
  `cheque_notifications`, `plan_features`, `permissions`, `subscriptions`,
  `audit_log`) ;
- que les 5 tables `chatbot_*` sont **absentes** (`existe_deja = f`) et que les
  colonnes `chatbot_*` de `establishment_whatsapp_config` sont absentes ;
- que les fonctions socle (`current_establishment_id`, `is_saas_admin`,
  `has_feature`, `get_my_profile`, `my_features`, `my_permissions`) sont
  présentes ;
- que la recherche de secrets stockés dans les tables chatbot est vide ;
- que la table `supabase_migrations.schema_migrations` est absente (attendu en
  Production, constat B-05) : le precheck le signale et vérifie par catalogue ;
- qu'aucun doublon entrant `(establishment_id, provider_message_id)` n'existe
  (section 9 du precheck).

**Arrêt** si une table `chatbot_*` existe déjà de façon inattendue ou si des
doublons entrants existent : relire l'état réel avant toute écriture ; aucun
message n'est supprimé automatiquement.

## 4. Application de la migration (GO explicite requis)

La migration est idempotente et se termine par `commit;`. Elle est appliquée
via un seul appel `psql` (`ON_ERROR_STOP=1`), la transaction interne couvrant
l'intégralité du fichier.

**Historique des migrations en Production — pas de `schema_migrations` :** la
Production `nxmsqqoflskfajqrqddw` ne possède pas la table
`supabase_migrations.schema_migrations` (constat B-05, confirmé par
`supabase/verification/auto-d/20261212153710_precheck_0044_PROD_nxmsqqoflskfajqrqddw.txt`).
La procédure d'écriture Production du projet
(`scripts/psql-write-production.sh`, §2b) ne crée pas cette table et
n'inscrit une ligne que si elle existe déjà (cas de Staging) ; en Production
elle émet un avis et demande de consigner la migration dans le registre du
projet. **Ne PAS créer cette table et ne PAS insérer de ligne.** Le suivi
retenu est un suivi par catalogue + journal d'application versionné dans
`supabase/production/chatbot/evidence/` (voir §5).

```bash
PSQL=/Library/PostgreSQL/18/bin/psql
PROD_REF=nxmsqqoflskfajqrqddw
export PGPASSFILE="$HOME/.pgpass"
APPLY_START_EPOCH=$(date -u +%s)   # à consigner (seuil de restauration éventuel)

"$PSQL" --host=aws-0-eu-west-1.pooler.supabase.com --port=5432 \
  --username="postgres.${PROD_REF}" --dbname=postgres --no-password \
  --set=ON_ERROR_STOP=1 \
  --file=supabase/production/chatbot/migration/20261223120000_chatbot_mega.sql \
  2>&1 | tee evidence/prod-apply-migration-$(date -u +%Y%m%dT%H%M%SZ).log
```

En cas d'erreur SQL, la transaction unique est annulée intégralement : lire
l'erreur, ne pas corriger à l'aveugle, ne pas enchaîner le déploiement des
fonctions.

## 5. Post-contrôle et tests SQL (lecture seule / rollback)

```bash
PSQL=/Library/PostgreSQL/18/bin/psql
PROD_REF=nxmsqqoflskfajqrqddw
for f in 03_postcheck.sql 04_security_tests.sql 05_multi_tenant_tests.sql; do
  echo "=== $f ==="
  PGPASSFILE="$HOME/.pgpass" "$PSQL" \
    --host=aws-0-eu-west-1.pooler.supabase.com --port=5432 \
    --username="postgres.${PROD_REF}" --dbname=postgres --no-password \
    --set=ON_ERROR_STOP=1 \
    --file="supabase/production/chatbot/verification/${f}"
done
```

Attendu :

- `POSTCHECK OK : tables, RLS, politiques, colonnes, RPC et privilèges conformes.`
- `TESTS DE SÉCURITÉ OK : anon isolé, RLS active, aucun accès Super Admin au contenu privé, aucun secret en base, RPC protégées.`
- `TESTS MULTI-TENANT OK : establishment_id partout, FK vers establishments, politiques tenant, agrégats sans contenu privé.`

**Suivi propre au projet (sans écriture SQL supplémentaire) :** consigner dans
un journal d'application horodaté (fichier d'évidence versionné, par exemple
`supabase/production/chatbot/evidence/prod-application-<UTC>.md`) :

- heure UTC de début/fin (`APPLY_START_EPOCH` inclus) et opérateur ;
- SHA256 du fichier de migration réellement appliqué ;
- hash du log `prod-precheck` et du log `prod-apply-migration` ;
- résultats des 3 contrôles post-application (OK/échec) ;
- mention explicite « aucune ligne `schema_migrations` en Production (table absente, constat B-05) » ;
- toute anomalie et décision associée.

Le suivi de référence reste l'état du catalogue PostgreSQL vérifié par
`03_postcheck.sql` (tables, index unique partiel `chatbot_messages_provider_message_id_uidx`,
RPC `chatbot_inserer_message_entrant_idempotent`, privilèges, RLS).

## 6. Déploiement des 2 Edge Functions (après postcheck OK)

```bash
./node_modules/.bin/supabase functions deploy chatbot-ai \
  --remote=nxmsqqoflskfajqrqddw --use-api --yes
./node_modules/.bin/supabase functions deploy chatbot-whatsapp-webhook \
  --remote=nxmsqqoflskfajqrqddw --use-api --yes
./node_modules/.bin/supabase functions list --remote=nxmsqqoflskfajqrqddw
```

Contrôles attendus :

- `chatbot-ai` : `ACTIVE`, `verify_jwt: true` (valeur par défaut, ne pas la
  désactiver) ; secrets lus via `Deno.env` uniquement ; aucun secret dans le
  code.
- `chatbot-whatsapp-webhook` : `ACTIVE`, `verify_jwt: false` (callback public
  Meta, signature vérifiée par `WHATSAPP_APP_SECRET` quand le secret existe).
- Le déploiement embarque `supabase/functions/_shared/chatbot-core.ts`
  (correctif action sensible plurielle inclus).

## 7. Vérifications HTTP post-déploiement (sans secrets)

Remplacer `$PROD_URL` par `https://nxmsqqoflskfajqrqddw.supabase.co` et
`$PUBLISHABLE_KEY` par la clé publishable publique du projet (jamais une clé
`service_role` dans le navigateur ou un log).

1. `chatbot-ai` sans en-tête `Authorization` → **401** `unauthorized`.
2. `chatbot-ai` `{action:"status"}` avec JWT réel `saas_admin` → **200** avec
   uniquement des booléens (`meta_configured`, `meta_phone_number_configured`,
   `meta_webhook_configured`, `ollama_configured`, `mistral_configured`) et les
   modèles par défaut. Aucun secret retourné.
3. `chatbot-ai` `status` avec JWT manager → **403** `forbidden`.
4. `chatbot-ai` `generate` avec JWT `saas_admin` → **403**
   `saas_admin_local_only`.
5. `generate` avec un manager autorisé d'un établissement dont la config IA est
   absente → **200** `{ok:false, code:"ai_not_configured", fallback:true}` ;
   avec un fournisseur `ollama`/`mistral` configuré mais sans secret serveur →
   `ollama_not_configured` / `mistral_not_configured` + repli local explicite
   dans l'UI, événement `ai_unavailable` tracé.
6. `chatbot-whatsapp-webhook` GET sans paramètres / POST `{entry:[]}` sans
   secrets → **503** `webhook_not_configured` (aucun faux envoi).
7. Une fois les secrets Meta configurés (GO séparé) : GET avec
   `hub.mode=subscribe`, `hub.verify_token` correct et `hub.challenge` →
   renvoie le challenge ; POST avec signature `X-Hub-Signature-256` valide →
   traite réellement ; signature absente/invalide → refus. **Ne pas simuler
   d'envoi Meta** ; utiliser un numéro de test consentant.

## 8. Activation fonctionnelle Progressive

1. Se connecter en Super Admin Production, ouvrir `/super-admin/whatsapp/` :
   vérifier 71→N établissements réellement affichés, état Meta « jetons
   absents » si secrets non configurés, Ollama/Mistral « non configurés »,
   aucune erreur console.
2. Pour un établissement pilote disposant du forfait `gold` et de la permission
   manager `ai` (`can_view=true`) : activer chatbot/IA, choisir fournisseur
   (`local` par défaut ; `ollama`/`mistral` seulement si secrets serveur
   présents), langue (`auto`/`fr`/`ar`/`darija`), quota quotidien, enregistrer
   (journalisé dans `chatbot_events`).
3. Vérifier côté manager pilote : bouton flottant IA visible, réponse locale
   sur données réelles sous RLS, aucune action sensible exécutée, repli local
   explicite si IA indisponible, transfert humain créé dans
   `chatbot_transfers`, suivi/prise en charge/résolution par le Super Admin
   via RPC, aucun contenu privé visible par le Super Admin (RLS).
4. Vérifier un établissement sans droit `ai` (silver ou permission absente) :
   aucun bouton flottant, aucune donnée chatbot lisible via API.

## 9. Critères d'arrêt et conduite en cas d'échec

- **Arrêt immédiat** si : SHA différent, pré-contrôle anormal, échec SQL,
  postcheck/tests sécurité/multi-tenant en échec, fonction non `ACTIVE` ou
  `verify_jwt` inattendu, secret affiché dans un log ou une réponse, ou toute
  fuite inter-tenant.
- Conserver tous les logs et empreintes ; ne jamais lancer de `DELETE`,
  `DROP`, `TRUNCATE` ou correction manuelle sans décision explicite.
- Voir `PLAN-ROLLBACK.md` : le retour arrière recommandé est fonctionnel
  (laisser les tables additives en place, désactiver la configuration, ne pas
  exposer le webhook, retirer les secrets si besoin), sans destruction.
