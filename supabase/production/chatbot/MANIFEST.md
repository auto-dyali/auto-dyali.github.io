# PAQUET DÉPLOIEMENT PRODUCTION — CHATBOT IA AUTO DYALI (PR #25)

**État : PRÉPARÉ — AUCUNE COMMANDE PRODUCTION N'A ÉTÉ EXÉCUTÉE — NON APPLIQUÉ.**

Aucune migration, aucune fonction Edge, aucun secret et aucune configuration
n'ont été modifiés sur la Production. **AUCUN GO N'EST ACCORDÉ** : le créneau
de maintenance précédent (2026-12-28 09:25–10:25 UTC) est **expiré** et la
branche a changé depuis l'autorisation initiale. **Toute exécution Production
exige un NOUVEAU GO explicite du propriétaire** (voir `PLAN-DEPLOIEMENT.md` §1),
après validation complète du paquet. Périmètre : **PR #25 uniquement** (PR #22
et PR #26 exclues), **`chatbot-ai` uniquement**, **webhook WhatsApp exclu**.

- Cible unique : **PRODUCTION `nxmsqqoflskfajqrqddw`**
  (Supabase, hôte pooler `aws-0-eu-west-1.pooler.supabase.com:5432`,
  utilisateur `postgres.nxmsqqoflskfajqrqddw`, mot de passe uniquement via
  `~/.pgpass`).
- Base de référence validée en **STAGING `yocufscgninxiihwiepa`** : version
  initiale le 2026-12-23, puis migration amendée, puis **corrections SQL de
  cette phase** (RPC anti-rejeu stricte + helper `chatbot_ai_autorise` + RLS
  droit IA), SHA256 courant de la migration
  **`ef7ee79fddba9dc7388211b737e79d83ddc84440a5c02e6d0721ab5a075acfca`**,
  ré-appliquée et validée sur Staging le 2026-12-28 (voir
  `VERIFICATION-STAGING.md` §0 et `evidence/staging-final-*`).
- Worktree de référence : `worktrees/chantier-2-recovery`.
- **Aucune écriture Production n'a été effectuée pendant la préparation ni la
  sécurisation de ce paquet** (seules des lectures, la sauvegarde logique
  Production et des validations Staging ont eu lieu). Le dossier n'inclut
  volontairement aucun script exécutable Production automatique : les commandes
  sont dans `PLAN-DEPLOIEMENT.md` pour revue humaine.

### Réserves de sécurisation (numérotation unique)

| Réserve | Objet | État 2026-12-28 |
|---|---|---|
| **Réserve 1** | Anti-rejeu WhatsApp atomique (messages entrants) | **CORRIGÉE** — index unique partiel + RPC `chatbot_inserer_message_entrant_idempotent` stricte (validation paramètres, **rejet des identifiants fournisseur invalides**, insertion atomique `INSERT ... SELECT ... JOIN` + `ON CONFLICT`, sans « SELECT puis INSERT ») ; validée localement et sur Staging (8 tests fonctionnels + 2 transactions concurrentes réelles avec blocage observé) |
| **Réserve 2** | Absence de `supabase_migrations.schema_migrations` en Production | **CORRIGÉE** — aucune création ni insertion en Production ; application transactionnelle `psql` + suivi par catalogue et journal horodaté |
| **Réserve 3** | Sauvegarde / restauration Production | **LEVÉE** — sauvegarde logique fraîche `production.dump` (SHA256 `77670040…0316760` vérifié, `pg_restore --list` 1 862 entrées OK) + test de restauration isolé réussi (0 erreur, 113 tables / 637 lignes identiques) ; **PITR non activé** (plan free, add-on payant 7/14/28 j = décision propriétaire optionnelle) |
| **Réserve 4** | RLS : utilisateur sans droit IA | **CORRIGÉE** — helper `chatbot_ai_autorise()` (manager actif ∩ fonctionnalité `ai` via `has_feature`) exigé par les politiques des 5 tables du chatbot ; un manager sans droit IA, un employé et `anon` sont refusés ; validé sur Staging en contextes d'authentification réels |
| **Réserve 5** | Périmètre de déploiement | **CADRÉ** — `chatbot-ai` uniquement (`verify_jwt=true`) ; `chatbot-whatsapp-webhook` **non déployé** (code conservé, hors périmètre) ; aucun secret Meta modifié ; aucune activation WhatsApp |

## 1. Contenu du paquet

| Fichier | Rôle |
|---------|------|
| `migration/20261223120000_chatbot_mega.sql` | Copie identique (SHA256 `ef7ee79fddba9dc7388211b737e79d83ddc84440a5c02e6d0721ab5a075acfca`) de `supabase/migrations/20261223120000_chatbot_mega.sql`. Migration additive, idempotente, autonome, non destructive, avec anti-rejeu SQL atomique stricte et RLS droit IA. |
| `01-audit-pre-migration.sql` | **Audit pré-migration lecture seule** (`BEGIN READ ONLY`/`ROLLBACK`) : tables/colonnes/fonctions/index/RLS/politiques chatbot existants. Exécuté sur Staging ; réutilisable en lecture seule sur Production avant GO. |
| `02-validation-post-migration.sql` | **Validation post-migration lecture seule** : présence des objets, index unique partiel (unique/valide/prêt + prédicat), RPC (`SECURITY DEFINER`, `search_path`, ACL anon/authenticated/service_role), **0 doublon entrant** — avec assertions. |
| `03-validation-rls.sql` | **Validation RLS / isolation multi-tenant** : contrôles catalogue + tests de comportement en contextes d'authentification réels Staging (anon refusé, manager avec droit IA autorisé et isolé, manager sans droit IA refusé, employé refusé, isolation inter-établissements, service_role complet). |
| `04-gate-production-readonly.sql` | **Gate Production lecture seule** (`BEGIN READ ONLY`/`ROLLBACK`) : tables `public`, absence d'objets chatbot, absence de DDL/écritures concurrentes, dépendances, volumétrie, doublons éventuels. À exiger avant toute application. |
| `verification/01_precheck.sql` | Pré-contrôle lecture seule : tables existantes, tables chatbot absentes, colonnes, RPC socle, RLS, volumétrie, absence de secrets stockés, absence de doublons entrants `(establishment_id, provider_message_id)` (section 9). |
| `verification/03_postcheck.sql` | Post-contrôle : 5 tables, RLS, politiques, colonnes, RPC (dont la RPC idempotente), index unique partiel anti-rejeu, privilèges (`anon`/`authenticated`/`service_role`) — lève une exception si écart ; liste les privilèges des fonctions. |
| `verification/04_security_tests.sql` | Tests de sécurité catalogue en transaction `ROLLBACK` : `anon` isolé, RLS, aucun accès direct Super Admin au contenu privé, aucun secret en base, RPC `SECURITY DEFINER` + `search_path` (inclut `chatbot_ai_autorise`). |
| `verification/05_multi_tenant_tests.sql` | Tests multi-tenant en transaction `ROLLBACK` : `establishment_id`, FK, politiques tenant, agrégats sans contenu privé. |
| `PLAN-DEPLOIEMENT.md` | Prérequis, **nouveau GO requis**, commandes exactes d'application (migration, contrôles, **`chatbot-ai` uniquement**), vérifications et critères d'arrêt. |
| `CHECKLIST-SECRETS.md` | Liste exhaustive des secrets Edge Functions (Meta, Ollama, Mistral), commandes de vérification **sans afficher les valeurs**, et rappel des blocages actuels. |
| `PLAN-ROLLBACK.md` | Retour arrière **fonctionnel non destructif** (recommandé) et option **structurelle destructrice soumise à autorisation séparée** (inclut `chatbot_ai_autorise`). |
| `BACKUP-RESTAURATION.md` | État vérifié des sauvegardes/PITR Production (27-28/12/2026) : PITR non activé/plan free, capacités add-on 7/14/28 j, sauvegarde logique fraîche vérifiée (SHA256/TOC), test de restauration isolé réussi, point de restauration retenu et procédure de restauration. |
| `VERIFICATION-STAGING.md` | Preuves réelles Staging : version initiale du 2026-12-23, migration amendée, et **validation finale de cette phase** (§0 : audit, post-migration, RLS, anti-rejeu stricte + concurrence, chatbot-ai). |
| `WHATSAPP-PREPARATION.md` | Préparation documentaire de la configuration Meta/WhatsApp (secrets requis, URL webhook, consentement STOP/OUI, procédure de test réel) — aucun secret, aucun envoi simulé. **Rappel : webhook non déployé dans cette phase.** |
| `IA-GRATUITE-ETUDE.md` | Étude des options d'IA open source sans abonnement (moteur local gratuit conservé comme repli, Ollama auto-hébergé sur serveur dédié, Mistral pay-per-use) — coûts et limites techniques, rien d'installé localement. |
| `evidence/*` | Sorties brutes sans aucun secret : preuves Staging du 2026-12-23 et du 2026-12-28 (application, concurrence, vérification) + **preuves de cette phase** (`staging-final-*`) + sauvegarde/restauration Production (`backup-restauration-prod-20261228.txt`). |
| `SHA256SUMS.txt` | Empreintes SHA256 des fichiers du paquet (hors lui-même). |

Scripts de test hors paquet (dépôt) : `scripts/chatbot/09_tests_anti_rejeu_staging.sh`
(tests fonctionnels + concurrence Staging, données isolées + nettoyage),
`scripts/test-chatbot-sql.mjs` et `scripts/test-chatbot-core.mjs` (tests
statiques et noyau partagé).

## 2. Ce que fait la migration (et ce qu'elle ne fait pas)

**Ajouts uniquement** (aucun `DROP TABLE`, `DELETE`, `TRUNCATE`, `DROP COLUMN`) :

- étend `public.establishment_whatsapp_config` (créée si absente) avec
  `chatbot_enabled`, `chatbot_language`, `chatbot_handoff_enabled`,
  `chatbot_greeting_fr`, `chatbot_greeting_ar` + contrainte de langue ;
- crée `public.chatbot_ai_config`, `public.chatbot_conversations`,
  `public.chatbot_messages`, `public.chatbot_events`,
  `public.chatbot_transfers` (aucune colonne secrète) ;
- ajoute l'anti-rejeu SQL atomique sur `public.chatbot_messages` : contrôle
  préalable des doublons entrants sans aucune suppression, index unique
  partiel `chatbot_messages_provider_message_id_uidx` sur
  `(establishment_id, (meta->>'provider_message_id'))` limité à
  `direction = 'in'` avec identifiant non vide, et RPC
  `public.chatbot_inserer_message_entrant_idempotent(uuid, uuid, text, jsonb)`
  **stricte** : validation des paramètres, **rejet de tout identifiant
  fournisseur absent/invalide**, insertion **atomique** par
  `INSERT ... SELECT ... JOIN` (conversation + établissement) +
  `ON CONFLICT ... DO NOTHING`, retour `true` (inséré) / `false` (doublon),
  `SECURITY DEFINER`, `search_path = pg_catalog, public`, exécutable uniquement
  par `service_role` ;
- crée le helper `public.chatbot_ai_autorise()` (manager actif ∩ fonctionnalité
  `ai` via `has_feature('ai')`, `SECURITY DEFINER`, `search_path` fixé) et
  exige ce droit dans les politiques des 5 tables du chatbot (un manager sans
  droit IA, un employé et `anon` sont refusés) ;
- active RLS et politiques par `current_establishment_id()` sur ces tables ;
  aucune politique ne donne au Super Admin l'accès direct aux conversations ou
  messages privés ;
- crée les RPC `chatbot_est_manager_courant()`, `admin_chatbot_stats()`,
  `admin_list_chatbot_establishments()`, `admin_list_chatbot_events()`,
  `admin_list_chatbot_transfers()`, `admin_update_chatbot_config()`,
  `admin_update_chatbot_transfer()` (toutes contrôlées par `is_saas_admin()`
  ou rôle manager, `SECURITY DEFINER`, `search_path` fixé, `anon` révoqué) ;
- conserve `cheque_messages`, `cheque_notifications` et les fonctions de
  rappels de chèques existantes.

**N'altère aucun abonnement, plan, permission, utilisateur ou donnée métier
existante.** Les Jetons Meta, clés API et URL Ollama restent exclusivement dans
les secrets des Edge Functions, jamais en base.

## 3. Ordre imposé (après NOUVEAU GO du propriétaire)

1. Lire et valider ce dossier + `PLAN-DEPLOIEMENT.md` + `CHECKLIST-SECRETS.md`.
2. Obtenir le **nouveau GO explicite** (cible, SHA migration `ef7ee79f…`,
   `chatbot-ai` seul, créneau UTC) — le créneau précédent est expiré.
3. Vérifier la sauvegarde Production disponible (point retenu
   `2026-12-28T11:16:35Z`, SHA256 `77670040…0316760`, restauration isolée
   testée ; voir `BACKUP-RESTAURATION.md`) ; si la Production a reçu des
   écritures entre-temps, refaire une sauvegarde juste avant et re-vérifier
   SHA256/TOC.
4. Vérifier l'intégrité du paquet (`SHA256SUMS.txt`).
5. Exécuter `01-audit-pre-migration.sql` puis `04-gate-production-readonly.sql`
   (lecture seule) ; **arrêt immédiat** si écriture concurrente ou écart.
6. Appliquer `migration/20261223120000_chatbot_mega.sql` en transaction unique
   via `psql` (`ON_ERROR_STOP=1`, port 5432, mot de passe via `~/.pgpass` sans
   affichage ; commande exacte dans `PLAN-DEPLOIEMENT.md` §5). La Production
   n'a pas de `supabase_migrations.schema_migrations` (constat B-05) : ne rien
   créer ni insérer.
7. Exécuter `02-validation-post-migration.sql`, `03-validation-rls.sql`, puis
   postcheck + tests sécurité + tests multi-tenant (lecture seule).
8. Déployer **`chatbot-ai` uniquement** (`verify_jwt=true`). **Ne pas déployer
   `chatbot-whatsapp-webhook`.** Aucun secret Meta modifié. Aucune activation
   WhatsApp.
9. Vérifier HTTP (`chatbot-ai` : 401 sans JWT, `status` Super Admin, `403`
   manager sur `status`). Ne pas tester le webhook (non déployé).
10. L'activation des établissements et les secrets Meta relèvent d'un **GO
    séparé** ; ne jamais simuler un envoi Meta.
