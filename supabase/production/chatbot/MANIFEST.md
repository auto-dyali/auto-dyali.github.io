# PAQUET DÉPLOIEMENT PRODUCTION — MÉGA CHATBOT IA + WHATSAPP AUTO DYALI

**État : PRÉPARÉ — AUCUNE COMMANDE PRODUCTION N'A ÉTÉ EXÉCUTÉE — NON APPLIQUÉ.**

Aucune migration, aucune fonction Edge, aucun secret et aucune configuration
n'ont été modifiés sur la Production. Le **GO Production PR #25** est déjà
accordé par le propriétaire (périmètre **PR #25 uniquement, PR #22 exclue**) :
il ne doit pas être redemandé. Ce dossier décrit l'exécution à venir ; aucune
commande Production n'a été exécutée dans cette mission de sécurisation.

- Cible unique : **PRODUCTION `nxmsqqoflskfajqrqddw`**
  (Supabase, hôte pooler `aws-0-eu-west-1.pooler.supabase.com:5432`,
  utilisateur `postgres.nxmsqqoflskfajqrqddw`, mot de passe uniquement via
  `~/.pgpass`).
- Base de référence validée en **STAGING `yocufscgninxiihwiepa`** :
  version initiale le 2026-12-23 (commit fonctionnel `e88818a` + correctif
  actions sensibles plurielles) puis **migration amendée** (SHA256
  `cc2c2870080fd1b7fcfe65e9b2dd831226c456f7626c6bdd30caeedd5d6969c7`)
  **ré-appliquée et validée le 2026-12-28** (voir `VERIFICATION-STAGING.md`
  §0 et `evidence/staging-amende-*`). SHA final dans le rapport de livraison.
- Worktree de référence : `worktrees/chantier-2-recovery`.
- **Aucune écriture Production n'a été effectuée pendant la préparation ni la
  sécurisation de ce paquet** (seules des lectures et la sauvegarde logique
  Production ont eu lieu). Le dossier n'inclut volontairement aucun script
  exécutable Production : les commandes sont dans `PLAN-DEPLOIEMENT.md` pour
  revue humaine.

### Réserves de sécurisation (numérotation unique)

| Réserve | Objet | État 2026-12-28 |
|---|---|---|
| **Réserve 1** | Anti-rejeu WhatsApp atomique (messages entrants) | **CORRIGÉE** — index unique partiel + RPC `chatbot_inserer_message_entrant_idempotent` + Edge/core + tests ; validée localement et sur Staging (2 transactions concurrentes réelles) |
| **Réserve 2** | Absence de `supabase_migrations.schema_migrations` en Production | **CORRIGÉE** — aucune création ni insertion en Production ; application transactionnelle `psql` + suivi par catalogue et journal horodaté |
| **Réserve 3** | Sauvegarde / restauration Production | **LEVÉE** — sauvegarde logique fraîche `production.dump` (SHA256 vérifié, `pg_restore --list` OK) + test de restauration isolé réussi (0 erreur, 113 tables / 637 lignes identiques) ; PITR non activé (plan free, add-on payant 7/14/28 j = décision propriétaire optionnelle) |

## 1. Contenu du paquet

| Fichier | Rôle |
|---------|------|
| `migration/20261223120000_chatbot_mega.sql` | Copie identique (SHA256 `cc2c2870080fd1b7fcfe65e9b2dd831226c456f7626c6bdd30caeedd5d6969c7`) de `supabase/migrations/20261223120000_chatbot_mega.sql`. Migration additive, idempotente, autonome, non destructive, avec anti-rejeu SQL atomique (index unique partiel + RPC `ON CONFLICT`). |
| `verification/01_precheck.sql` | Pré-contrôle lecture seule : tables existantes, tables chatbot absentes, colonnes, RPC socle, RLS, volumétrie, absence de secrets stockés, absence de doublons entrants `(establishment_id, provider_message_id)` (section 9). |
| `verification/03_postcheck.sql` | Post-contrôle : 5 tables, RLS, politiques, colonnes, RPC (dont la RPC idempotente), index unique partiel anti-rejeu, privilèges (`anon`/`authenticated`/`service_role`) — lève une exception si écart ; liste les privilèges des fonctions. |
| `verification/04_security_tests.sql` | Tests de sécurité catalogue en transaction `ROLLBACK` : `anon` isolé, RLS, aucun accès direct Super Admin au contenu privé, aucun secret en base, RPC `SECURITY DEFINER` + `search_path`. |
| `verification/05_multi_tenant_tests.sql` | Tests multi-tenant en transaction `ROLLBACK` : `establishment_id`, FK, politiques tenant, agrégats sans contenu privé. |
| `PLAN-DEPLOIEMENT.md` | Prérequis, commandes exactes d'application (migration, contrôles post-application, 2 Edge Functions), vérifications et critères de poursuite/arrêt. |
| `CHECKLIST-SECRETS.md` | Liste exhaustive des secrets Edge Functions (Meta, Ollama, Mistral), commandes de vérification **sans afficher les valeurs**, et rappel des blocages actuels. |
| `PLAN-ROLLBACK.md` | Retour arrière fonctionnel immédiat (recommandé) et option destructrice documentée non exécutée. |
| `BACKUP-RESTAURATION.md` | État vérifié des sauvegardes/PITR Production (27-28/12/2026) : PITR non activé/plan free, capacités add-on 7/14/28 j, sauvegarde logique fraîche vérifiée (SHA256/TOC), test de restauration isolé réussi, point de restauration retenu et procédure de restauration. |
| `VERIFICATION-STAGING.md` | Preuves réelles Staging : version initiale du 2026-12-23 (SQL, HTTP, UI, RLS) et **validation de la migration amendée du 2026-12-28** (§0 : application, ré-application idempotente, concurrence anti-rejeu, messages sans identifiant, ACL RPC, nettoyage). |
| `WHATSAPP-PREPARATION.md` | Préparation documentaire de la configuration Meta/WhatsApp (secrets requis, URL webhook, consentement STOP/OUI, procédure de test réel) — aucun secret, aucun envoi simulé. |
| `IA-GRATUITE-ETUDE.md` | Étude des options d'IA open source sans abonnement (moteur local gratuit conservé comme repli, Ollama auto-hébergé sur serveur dédié, Mistral pay-per-use) — coûts et limites techniques, rien d'installé localement. |
| `evidence/*` | Sorties brutes sans aucun secret : preuves Staging du 2026-12-23 (postcheck, sécurité, multi-tenant, UI live) et du 2026-12-28 (application amendée, concurrence anti-rejeu, vérification complète) + sauvegarde/restauration Production (`backup-restauration-prod-20261228.txt`). |
| `SHA256SUMS.txt` | Empreintes SHA256 des fichiers du paquet (hors lui-même). |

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
  (`SECURITY DEFINER`, `ON CONFLICT ... DO NOTHING`, retour booléen, exécutable
  uniquement par `service_role`) ;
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

## 3. Ordre imposé

1. Lire et valider ce dossier + `PLAN-DEPLOIEMENT.md` + `CHECKLIST-SECRETS.md`.
2. Vérifier la sauvegarde Production disponible (point retenu
   `2026-12-28T11:16:35Z`, SHA256 `77670040…0316760`, restauration isolée
   testée ; voir `BACKUP-RESTAURATION.md`) et la fenêtre de maintenance ; si le
   déploiement est différé et que la Production a reçu des écritures, refaire
   une sauvegarde juste avant l'application et re-vérifier SHA256/TOC.
3. Vérifier l'intégrité du paquet (`SHA256SUMS.txt`).
4. Appliquer `migration/20261223120000_chatbot_mega.sql` en transaction unique
   via `psql` (`ON_ERROR_STOP=1`, connexion port 5432, mot de passe lu depuis
   `~/.pgpass` sans affichage ; commande exacte dans `PLAN-DEPLOIEMENT.md` §4).
   La Production n'a pas de table `supabase_migrations.schema_migrations`
   (constat B-05) : ne rien créer ni insérer. Le suivi se fait par catalogue
   (precheck/postcheck/tests) et par journal d'application horodaté (voir
   `PLAN-DEPLOIEMENT.md` §4-§5).
5. Exécuter postcheck + tests sécurité + tests multi-tenant (lecture seule).
6. Déployer `chatbot-ai` (`verify_jwt=true`) et `chatbot-whatsapp-webhook`
   (`verify_jwt=false`) sur la Production.
7. Vérifier HTTP (401 sans JWT, `status` Super Admin, `403` manager sur
   `status`, `503 webhook_not_configured` tant que les secrets Meta sont
   absents).
8. Configurer les secrets dans un GO séparé et activer les établissements au
   coup par coup via la console Super Admin ; ne jamais simuler un envoi Meta.
