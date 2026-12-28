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
- **Fraîcheur** : si la Production reçoit des écritures entre le point de
  restauration et l'exécution, **refaire une sauvegarde juste avant**
  (`scripts/achats-pro/backup-prod.sh`), revérifier SHA256 + `pg_restore --list`
  et rejouer le test isolé.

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

## 9. Activation fonctionnelle (distincte, soumise à décision ultérieure)

L'activation de `chatbot_enabled` / IA par établissement **ne fait pas partie
de cette phase**. Elle relève d'un GO séparé du propriétaire. Par défaut,
la migration ne crée **aucune configuration** : le chatbot reste désactivé tant
que le Super Admin n'enregistre rien. Aucun droit `ai` n'est ajouté
automatiquement.

## 10. Critères d'arrêt (immédiats)

- **Arrêt immédiat** si : SHA différent, précontrôle/gate anormal, écriture
  concurrente détectée, échec SQL, postcheck/tests sécurité/multi-tenant/RLS en
  échec, fonction non `ACTIVE` ou `verify_jwt` inattendu, secret affiché dans un
  log ou une réponse, fuite inter-tenant, ou toute tentative d'écriture Meta.
- Conserver tous les logs et empreintes ; ne jamais lancer de `DELETE`, `DROP`,
  `TRUNCATE` ou correction manuelle sans décision explicite du propriétaire.
- Rollback : **fonctionnel d'abord** (non destructif, `PLAN-ROLLBACK.md` §2) ;
  **structurel** uniquement sur autorisation séparée (`PLAN-ROLLBACK.md` §3).
