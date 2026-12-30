# PLAN DE DÉPLOIEMENT PRODUCTION — CHATBOT IA (PR #25)

**État : PLAN PRÉPARÉ — NON EXÉCUTÉ. PRODUCTION NON MODIFIÉE.**

> **AUCUN GO N'EST ACCORDÉ.** Le créneau de maintenance précédent
> (2026-12-28 09:25–10:25 UTC) est **expiré et ne doit surtout pas être réutilisé**.
> La branche a changé depuis l'autorisation initiale (head `7658feb` → `1c261f3` →
> `8ceebf2`, puis corrections SQL de cette phase). **Toute exécution Production
> exige un NOUVEAU GO explicite du propriétaire**, ci-dessous (§1), après
> validation complète du paquet.

Ce document décrit l'exécution à réaliser **lorsqu'un nouveau GO sera accordé**.
Aucune commande d'écriture n'a été lancée contre la Production
`nxmsqqoflskfajqrqddw`. La cible Production est écrite en dur pour éviter toute
confusion avec Staging `yocufscgninxiihwiepa` (qui a servi à toutes les
validations réelles de cette phase).

## 0. Périmètre STRICTement autorisé (rappel des décisions du propriétaire)

| Décision | Valeur |
|---|---|
| Base unique cible | **PRODUCTION `nxmsqqoflskfajqrqddw`** |
| Migration SQL | **`20261223120000_chatbot_mega.sql` uniquement** (SHA256 `ef7ee79fddba9dc7388211b737e79d83ddc84440a5c02e6d0721ab5a075acfca`) — aucune autre migration |
| Edge Function déployée | **`chatbot-ai` uniquement**, avec **`verify_jwt = true`** |
| Edge Function EXCLUE | **`chatbot-whatsapp-webhook` — NE PAS DÉPLOYER** (code conservé dans le dépôt, hors périmètre d'exécution) |
| Secrets Meta / WhatsApp | **AUCUN secret Meta modifié, ajouté ou retiré** dans cette phase |
| Activation WhatsApp | **AUCUNE activation WhatsApp** (pas de `chatbot_enabled`, pas de secrets, aucun envoi) |
| PR #22 / PR #26 | **Hors périmètre** — aucune action |
| Rollback structurel destructif | **Soumis à une autorisation séparée** (voir `PLAN-ROLLBACK.md` §3) |

## 1. NOUVEAU GO requis avant toute exécution

Le propriétaire doit fournir un GO **explicite et daté (UTC)** mentionnant :

1. la cible **Production `nxmsqqoflskfajqrqddw`** ;
2. la migration **`20261223120000_chatbot_mega.sql`** avec son **SHA256
   `ef7ee79fddba9dc7388211b737e79d83ddc84440a5c02e6d0721ab5a075acfca`** ;
3. le déploiement **exclusif de `chatbot-ai`** (`verify_jwt = true`), **sans**
   `chatbot-whatsapp-webhook` ;
4. le **créneau de maintenance** (heure UTC début/fin) — le créneau précédent
   étant expiré, un nouveau créneau doit être fourni ;
5. la confirmation que la **sauvegarde logique** décrite en §2 reste valable
   (ou l'ordre de refaire une sauvegarde fraîche si la Production a écrit entre-temps).

**Tant que ce GO n'est pas reçu : AUCUNE écriture Production, AUCUN déploiement
Edge, AUCUNE migration, AUCUNE modification de secret.**

## 2. Sauvegarde / PITR / restauration (voir `BACKUP-RESTAURATION.md`)

- **Sauvegarde logique Production vérifiée** : `production.dump`
  (1 323 047 octets, SHA256
  `77670040b8c6d9a8fc26b73ebd29d42ecf53345274e274f70b2193fda0316760`), point de
  restauration **2026-12-28T11:16:35Z UTC** (état pré-migration chatbot),
  `SHA256SUMS` 4/4 OK, `pg_restore --list` 1 862 entrées TOC.
- **Test de restauration isolé réussi** : PostgreSQL 18.6 local jetable,
  `pg_restore` exit 0, 0 erreur, 113/113 tables et 637/637 lignes identiques.
- **PITR natif Supabase : NON activé** (organisation `free`, `pitr_enabled:
  false`, `backups: []`). Add-on payant (7/14/28 j) nécessitant une décision
  distincte du propriétaire — non bloquant, la sauvegarde logique vérifiée couvre
  l'exécution.
- **Fraîcheur — RÈGLE OBLIGATOIRE (mission finalisation)** : la sauvegarde du
  2026-12-28T11:16:35Z **ne couvre PAS** les modifications ultérieures de la
  Production (dont les changements `plan_features` d'une autre session). Un
  **backup FRAIS est EXIGÉ immédiatement avant la migration** (étape 02 du
  runbook `scripts/chatbot/production/02_backup_production.sh`), avec :
  1. SHA256 du dump fraîchement calculé et consigné ;
  2. test de restauration isolé REJOUÉ sur ce dump frais
     (`02_backup_production.sh` intègre `--test-restore` : `pg_restore` exit 0,
     0 erreur, 113 tables, 637 lignes — à retrouver à l'identique sur le frais) ;
  3. vérification d'absence d'écriture/DDL concurrente entre le backup et la
     migration (gate lecture seule du §4.2 REJOUÉE juste avant le GO).
  Aucun ancien backup ne peut être présenté comme couvrant des modifications
  postérieures à son point de restauration.

## 3. Prérequis d'intégrité du paquet (local, sans réseau)

```bash
cd worktrees/chantier-2-recovery
shasum -a 256 -c supabase/production/chatbot/SHA256SUMS.txt
shasum -a 256 supabase/migrations/20261223120000_chatbot_mega.sql \
  supabase/production/chatbot/migration/20261223120000_chatbot_mega.sql
```

Attendu : toutes les lignes `OK` et le **même** SHA256
`ef7ee79fddba9dc7388211b737e79d83ddc84440a5c02e6d0721ab5a075acfca` pour la
migration canonique et sa copie paquet. **Arrêt immédiat** si un SHA diffère.

## 4. Précontrôles Production (LECTURE SEULE uniquement)

### 4.1 Audit pré-migration

```bash
PSQL=/Library/PostgreSQL/18/bin/psql
PROD_REF=nxmsqqoflskfajqrqddw
# Mot de passe lu dans ~/.pgpass par utilisateur, JAMAIS affiché.
PGPASSFILE="$HOME/.pgpass" "$PSQL" \
  --host=aws-0-eu-west-1.pooler.supabase.com --port=5432 \
  --username="postgres.${PROD_REF}" --dbname=postgres --no-password \
  -X -v ON_ERROR_STOP=1 \
  --file=supabase/production/chatbot/01-audit-pre-migration.sql \
  | tee "supabase/production/chatbot/evidence/prod-audit-$(date -u +%Y%m%dT%H%M%SZ).log"
```

Attendu (état pré-migration) : 5 tables `chatbot_*` **absentes**,
`establishment_whatsapp_config` absente ou sans colonnes `chatbot_*`, RPC
`chatbot_inserer_message_entrant_idempotent` et `chatbot_ai_autorise` absentes.

### 4.2 Gate Production (lecture seule, `BEGIN READ ONLY` / `ROLLBACK`)

```bash
PGPASSFILE="$HOME/.pgpass" "$PSQL" \
  --host=aws-0-eu-west-1.pooler.supabase.com --port=5432 \
  --username="postgres.${PROD_REF}" --dbname=postgres --no-password \
  -X -v ON_ERROR_STOP=1 \
  --file=supabase/production/chatbot/04-gate-production-readonly.sql \
  | tee "supabase/production/chatbot/evidence/prod-gate-$(date -u +%Y%m%dT%H%M%SZ).log"
```

Le gate vérifie : nombre de tables `public`, absence d'objets chatbot déjà
présents, **absence de DDL actif**, **absence d'écritures concurrentes**
(sessions/verrous), état des dépendances (`establishments`, `profiles`,
`permissions`, `plan_features`, `subscriptions`), volumétrie des données
principales, et absence de doublons entrants éventuels. **Arrêt immédiat** si
une écriture concurrente est détectée ou si l'état diffère de l'attendu.

## 5. Application de la migration (NOUVEAU GO requis)

La migration est idempotente, additive, non destructive et s'exécute dans une
transaction unique `begin; ... commit;`. Elle est appliquée via un seul appel
`psql` (`ON_ERROR_STOP=1`).

**Historique des migrations — pas de `schema_migrations` en Production** (constat
B-05) : la Production `nxmsqqoflskfajqrqddw` ne possède **pas** la table
`supabase_migrations.schema_migrations`. **Ne PAS créer cette table et ne PAS
inscrire de ligne.** Le suivi se fait par catalogue (precheck/postcheck) +
journal d'application horodaté versionné dans `evidence/`.

```bash
# Réutiliser la connexion du §4 (mot de passe via ~/.pgpass, jamais affiché).
APPLY_START_EPOCH=$(date -u +%s)   # à consigner (seuil de restauration éventuel)

PGPASSFILE="$HOME/.pgpass" "$PSQL" \
  --host=aws-0-eu-west-1.pooler.supabase.com --port=5432 \
  --username="postgres.${PROD_REF}" --dbname=postgres --no-password \
  -X -v ON_ERROR_STOP=1 \
  --file=supabase/production/chatbot/migration/20261223120000_chatbot_mega.sql \
  2>&1 | tee "supabase/production/chatbot/evidence/prod-apply-$(date -u +%Y%m%dT%H%M%SZ).log"
```

En cas d'erreur SQL, la transaction unique est **entièrement annulée** : lire
l'erreur, ne pas corriger à l'aveugle, ne pas enchaîner le déploiement Edge.
**Arrêt immédiat en cas d'écart.**

## 6. Post-contrôles et tests SQL (lecture seule / rollback)

```bash
# Réutiliser la connexion du §4.
for f in 02-validation-post-migration.sql 03-validation-rls.sql; do
  echo "=== $f ==="
  PGPASSFILE="$HOME/.pgpass" "$PSQL" \
    --host=aws-0-eu-west-1.pooler.supabase.com --port=5432 \
    --username="postgres.${PROD_REF}" --dbname=postgres --no-password \
    -X -v ON_ERROR_STOP=1 \
    --file="supabase/production/chatbot/${f}"
done
# Contrôles catalogue existants (postcheck / sécurité / multi-tenant) :
for f in 03_postcheck 04_security_tests 05_multi_tenant_tests; do
  PGPASSFILE="$HOME/.pgpass" "$PSQL" \
    --host=aws-0-eu-west-1.pooler.supabase.com --port=5432 \
    --username="postgres.${PROD_REF}" --dbname=postgres --no-password \
    -X -v ON_ERROR_STOP=1 \
    --file="supabase/production/chatbot/verification/${f}.sql"
done
```

Attendu : `02-validation-post-migration` (index unique partiel unique/valide,
RPC `SECURITY DEFINER` + `search_path`, anon/authenticated refusés,
service_role autorisé, **0 doublon**) ; `03-validation-rls` (RLS active,
politiques, anon sans privilège, isolation, droit IA requis) ;
`POSTCHECK OK` / `TESTS DE SÉCURITÉ OK` / `TESTS MULTI-TENANT OK`.

Diagnostic visibilité IA (lecture seule, post-migration) — état des causes
par établissement (règles réelles, aucun verdict inventé) :

```bash
PGPASSFILE="$HOME/.pgpass" "$PSQL" \
  --host=aws-0-eu-west-1.pooler.supabase.com --port=5432 \
  --username="postgres.${PROD_REF}" --dbname=postgres --no-password \
  -X -At -F '|' \
  --file="scripts/chatbot/production/07_diagnostic_visibilite.sql"
```

Attendu : exit 0, un verdict par établissement actif. Post-migration fraîche
Production : `ACCÈS AUTORISÉ` pour les établissements gold abonnés disposant
d'un manager actif (dès qu'une permission IA est accordée via §9) ; les autres
verdicts expliquent chaque non-accès. Validé en Staging : 1 ACCÈS AUTORISÉ /
4 FORFAIT INCOMPATIBLE / 9 PERMISSION MANAGER ABSENTE / 56 ABONNEMENT ACTIF
MANQUANT (2026-12-29, lecture seule).

**Consigner** dans un journal d'application horodaté
(`evidence/prod-application-<UTC>.md`) : heures UTC début/fin, opérateur,
SHA256 de la migration réellement appliquée, hash des logs precheck/apply,
résultats des contrôles, mention « aucune ligne `schema_migrations` (table
absente, constat B-05) », toute anomalie et décision associée.

## 7. Déploiement de `chatbot-ai` UNIQUEMENT (après postchecks OK)

```bash
./node_modules/.bin/supabase functions deploy chatbot-ai \
  --remote=nxmsqqoflskfajqrqddw --use-api --yes
./node_modules/.bin/supabase functions list --remote=nxmsqqoflskfajqrqddw
```

Contrôles attendus :

- `chatbot-ai` : `ACTIVE`, **`verify_jwt: true`** (valeur par défaut — ne pas la
  désactiver) ; secrets lus via `Deno.env` uniquement ; aucun secret dans le code.
- **`chatbot-whatsapp-webhook` : NE PAS DÉPLOYER.** S'il était déjà présent sur
  la Production (il n'y est pas — constat : 7 Edge Functions, aucune chatbot),
  ne pas l'activer, ne pas modifier ses secrets.
- **Aucun secret Meta** (`WHATSAPP_*`) ajouté, modifié ou retiré.
- **Aucune activation WhatsApp** : ne pas modifier `establishment_whatsapp_config`
  (`chatbot_enabled` reste `false`), ne créer aucune configuration WhatsApp.

## 8. Vérifications HTTP post-déploiement (sans secrets)

`$PROD_URL` = `https://nxmsqqoflskfajqrqddw.supabase.co`, `$PUBLISHABLE_KEY` =
clé publishable publique (jamais une clé `service_role` dans un log).

1. `chatbot-ai` sans en-tête `Authorization` → **401** `unauthorized`.
2. `chatbot-ai` `{action:"status"}` avec JWT réel `saas_admin` → **200** avec
   uniquement des booléens (`meta_configured`, `meta_phone_number_configured`,
   `meta_webhook_configured`, `ollama_configured`, `mistral_configured`). Aucun
   secret retourné.
3. `chatbot-ai` `status` avec JWT manager → **403** `forbidden`.
4. `chatbot-ai` `generate` avec JWT `saas_admin` → **403**
   `saas_admin_local_only`.
5. `generate` avec un manager autorisé d'un établissement sans config IA →
   **200** `{ok:false, code:"ai_not_configured", fallback:true}` (repli local
   explicite, aucune donnée inventée).
6. **Webhook** : ne pas tester `chatbot-whatsapp-webhook` (non déployé). Aucun
   envoi Meta, aucune simulation.

## 9. Durcissement des permissions (faille PR #19 — REQUIS AVANT activation)

La faille documentée dans le body de la PR #19 (policies `public.permissions`
permettant à tout manager d'écrire les permissions de son établissement, dont
`module='ai'` et `role='saas_admin'`) est corrigée par la migration
**`20261229120000_permissions_ai_hardening.sql`** (SHA256
`1bebe0d384cda255b5e2c31099e2e1a287623bba7b4a362d3ed066f985804082`) :

- `permissions_tenant_write` durcie : le manager conserve l'édition de son équipe
  (modules métier, produit §16) MAIS ne peut ni écrire `module='ai'` ni
  `role='saas_admin'` ; inter-établissements impossible ; employé/caissier/client
  jamais (is_manager requis) ;
- **audit serveur obligatoire** : trigger sur toute écriture de
  `public.permissions` → `audit_log` (actor `auth.uid()`, avant/après) ;
- Edge `chatbot-ai` renforcée : contrôle forfait serveur indépendant
  (`has_feature('ai')` via RPC, code 403 `ai_feature_off`) ;
- contrat d'administration inchangé : `admin_set_permissions` (saas_admin,
  contrôle forfait, audit) reste la seule voie d'attribution/révocation IA.

Validation : **Staging appliqué + testé** (faille confirmée 3/0 AVANT ; 14/0
APRÈS ; rollback exact testé puis re-appliqué ; VERIFY V1-V6 PASSED, zéro
résidu). Application Production par `09_apply_permissions_hardening.sh`
(confirmations obligatoires, sauvegarde d'état exact hors Git), orchestré par
`00_run_production.sh` (Phase 5). Rollback exact :
`hardening/ROLLBACK_permissions_hardening.sql` (testé sur Staging).

## 9bis. Activation fonctionnelle (distincte, soumise à décision ultérieure)

L'activation de `chatbot_enabled` / IA par établissement **ne fait pas partie
de cette phase**. Elle relève d'un GO séparé du propriétaire. Par défaut,
la migration ne crée **aucune configuration** : le chatbot reste désactivé tant
que le Super Admin n'enregistre rien. Aucun droit `ai` n'est ajouté
automatiquement.

Quand un GO d'activation sera accordé, utiliser les scripts **07/08** du runbook
(validés sur base isolée PostgreSQL 18 — 25/25 et 18/18 tests) :

```bash
# 1) DIAGNOSTIC (lecture seule) — distingue pour CHAQUE établissement la cause
#    exacte : ABONNEMENT ACTIF MANQUANT / FORFAIT INCOMPATIBLE /
#    FONCTIONNALITÉ IA NON INCLUSE / PERMISSION MANAGER ABSENTE /
#    PERMISSION IA ABSENTE / CHATBOT NON CONFIGURÉ / CHATBOT DÉSACTIVÉ /
#    ACCÈS AUTORISÉ. Règles réelles : plan_effectif (abonnement actif/trial,
#    fallback standard) → plan_features.ai (seul 'gold') →
#    chatbot_ai_autorise() = manager actif ∧ has_feature('ai').
PGPASSFILE="$HOME/.pgpass" "$PSQL" --host=aws-0-eu-west-1.pooler.supabase.com \
  --port=5432 --username="postgres.${PROD_REF}" --dbname=postgres --no-password \
  -X -At -F '|' --file="scripts/chatbot/production/07_diagnostic_visibilite.sql"

# 2) ACTIVATION CONTRÔLÉE (écriture, --go requis, UN établissement explicite) :
#    accorde permissions(role='manager', module='ai', can_view=true) et
#    SAUVEGARDE l'état initial dans un fichier d'état HORS Git (0600).
bash scripts/chatbot/production/08_activate_ai_permissions.sh \
  --go --confirm-project=nxmsqqoflskfajqrqddw --etab-id=<uuid-établissement>

# 3) ROLLBACK EXACT des permissions (restaure l'état initial précis) :
#    ligne CRÉÉE par l'opération → DELETE de cette ligne (id vérifié) ;
#    ligne EXISTANTE avant l'opération → UPDATE vers les valeurs initiales
#    exactes (can_view/can_create/can_edit/can_delete) ;
#    REFUS si modification concurrente détectée (valeurs ≠ état post-activation).
bash scripts/chatbot/production/08_activate_ai_permissions.sh \
  --go --confirm-project=nxmsqqoflskfajqrqddw --etab-id=<uuid-établissement> --revert
```

**Rappels d'activation** : si le plan de l'établissement n'inclut pas `ai`
(`plan_effectif` ≠ gold ou `plan_features.ai` absent), le droit peut être accordé
mais le chatbot RESTERA MASQUÉ — le script 08 l'avertit. Ne jamais activer un
établissement sans décision explicite du propriétaire.

## 10. Critères d'arrêt (immédiats)

- **Arrêt immédiat** si : SHA différent, précontrôle/gate anormal, écriture
  concurrente détectée, échec SQL, postcheck/tests sécurité/multi-tenant/RLS en
  échec, fonction non `ACTIVE` ou `verify_jwt` inattendu, secret affiché dans un
  log ou une réponse, fuite inter-tenant, ou toute tentative d'écriture Meta.
- Conserver tous les logs et empreintes ; ne jamais lancer de `DELETE`, `DROP`,
  `TRUNCATE` ou correction manuelle sans décision explicite du propriétaire.
- Rollbacks DISTINCTS (ne jamais combiner sans décision) :
  - **Permissions IA** : `08_activate_ai_permissions.sh --revert` (rollback
    exact : DELETE si ligne créée par l'opération, UPDATE vers les valeurs
    initiales si ligne existante, refus si modification concurrente) ;
  - **SQL structurel** : `PLAN-ROLLBACK.md` §3 (soumis à autorisation séparée) ;
  - **Edge `chatbot-ai`** : redeploy de la version précédente (ou `functions
    delete`) — rollback fonctionnel `PLAN-ROLLBACK.md` §2 ;
  - **Frontend (Pages)** : redeploy de la version précédente du site (le
    chatbot masqué côté UI ne dépend que du frontend) ;
  - **Données** : restauration du dump FRAIS (§2) — uniquement sur décision
    explicite du propriétaire.
