# PAQUET DÉPLOIEMENT PRODUCTION — MÉGA CHATBOT IA + WHATSAPP AUTO DYALI

**État : PRÉPARÉ — AUCUNE COMMANDE PRODUCTION N'A ÉTÉ EXÉCUTÉE — NON APPLIQUÉ.**

Aucune migration, aucune fonction Edge, aucun secret et aucune configuration
n'ont été modifiés sur la Production. Ce dossier est un plan autonome à
appliquer **uniquement après un GO final explicite et distinct** du
propriétaire, avec sauvegarde/PITR vérifiée et fenêtre de maintenance confirmée.

- Cible unique : **PRODUCTION `nxmsqqoflskfajqrqddw`**
  (Supabase, hôte pooler `aws-0-eu-west-1.pooler.supabase.com:5432`,
  utilisateur `postgres.nxmsqqoflskfajqrqddw`, mot de passe uniquement via
  `~/.pgpass`).
- Base de référence validée en **STAGING `yocufscgninxiihwiepa`** le
  2026-12-23 : commit fonctionnel `e88818a` + correctif de détection des
  actions sensibles plurielles (`supprime tous les clients`, etc.) inclus dans
  le commit de finalisation (SHA exact dans le rapport de livraison).
- Worktree de référence : `worktrees/chantier-2-recovery`.
- **Aucun accès ni commande Production n'a été effectué pendant la préparation
  de ce paquet.** Le dossier n'inclut volontairement aucun script exécutable
  Production : les commandes sont dans `PLAN-DEPLOIEMENT.md` pour revue humaine.

## 1. Contenu du paquet

| Fichier | Rôle |
|---------|------|
| `migration/20261223120000_chatbot_mega.sql` | Copie identique (SHA256 `cc2c2870080fd1b7fcfe65e9b2dd831226c456f7626c6bdd30caeedd5d6969c7`) de `supabase/migrations/20261223120000_chatbot_mega.sql`. Migration additive, idempotente, autonome, non destructive, avec anti-rejeu SQL atomique (index unique partiel + RPC `ON CONFLICT`). |
| `verification/01_precheck.sql` | Pré-contrôle lecture seule : tables existantes, tables chatbot absentes, colonnes, RPC socle, RLS, volumétrie, absence de secrets stockés. |
| `verification/03_postcheck.sql` | Post-contrôle : 5 tables, RLS, politiques, colonnes, RPC, privilèges (lève une exception si écart). |
| `verification/04_security_tests.sql` | Tests de sécurité catalogue en transaction `ROLLBACK` : `anon` isolé, RLS, aucun accès direct Super Admin au contenu privé, aucun secret en base, RPC `SECURITY DEFINER` + `search_path`. |
| `verification/05_multi_tenant_tests.sql` | Tests multi-tenant en transaction `ROLLBACK` : `establishment_id`, FK, politiques tenant, agrégats sans contenu privé. |
| `PLAN-DEPLOIEMENT.md` | Prérequis, commandes exactes d'application (migration, contrôles post-application, 2 Edge Functions), vérifications et critères de poursuite/arrêt. |
| `CHECKLIST-SECRETS.md` | Liste exhaustive des secrets Edge Functions (Meta, Ollama, Mistral), commandes de vérification **sans afficher les valeurs**, et rappel des blocages actuels. |
| `PLAN-ROLLBACK.md` | Retour arrière fonctionnel immédiat (recommandé) et option destructrice documentée non exécutée. |
| `BACKUP-RESTAURATION.md` | État vérifié des sauvegardes/PITR Production (lecture seule), éléments manquants à obtenir, procédure de restauration adaptée sans restauration réelle exécutée. |
| `VERIFICATION-STAGING.md` | Preuves réelles Staging du 2026-12-23 : migration, SQL, HTTP, UI Super Admin et PRO, RLS, bug corrigé, limites. |
| `WHATSAPP-PREPARATION.md` | Préparation documentaire de la configuration Meta/WhatsApp (secrets requis, URL webhook, consentement STOP/OUI, procédure de test réel) — aucun secret, aucun envoi simulé. |
| `IA-GRATUITE-ETUDE.md` | Étude des options d'IA open source sans abonnement (moteur local gratuit conservé comme repli, Ollama auto-hébergé sur serveur dédié, Mistral pay-per-use) — coûts et limites techniques, rien d'installé localement. |
| `evidence/*` | Sorties brutes Staging (postcheck, sécurité, multi-tenant, résultats UI live) sans aucun secret. |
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
2. Vérifier sauvegarde/PITR Production et fenêtre de maintenance.
3. Vérifier l'intégrité du paquet (`SHA256SUMS.txt`).
4. Appliquer `migration/20261223120000_chatbot_mega.sql` en transaction unique
   via `psql` (`ON_ERROR_STOP=1`). La Production n'a pas de table
   `supabase_migrations.schema_migrations` (constat B-05) : ne rien créer ni
   insérer. Le suivi se fait par catalogue (precheck/postcheck/tests) et par
   journal d'application horodaté (voir `PLAN-DEPLOIEMENT.md` §4-§5).
5. Exécuter postcheck + tests sécurité + tests multi-tenant (lecture seule).
6. Déployer `chatbot-ai` (`verify_jwt=true`) et `chatbot-whatsapp-webhook`
   (`verify_jwt=false`) sur la Production.
7. Vérifier HTTP (401 sans JWT, `status` Super Admin, `403` manager sur
   `status`, `503 webhook_not_configured` tant que les secrets Meta sont
   absents).
8. Configurer les secrets dans un GO séparé et activer les établissements au
   coup par coup via la console Super Admin ; ne jamais simuler un envoi Meta.
