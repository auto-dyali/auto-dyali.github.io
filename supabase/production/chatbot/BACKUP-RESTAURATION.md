# SAUVEGARDE / PITR / RESTAURATION — PRODUCTION `nxmsqqoflskfajqrqddw`

**État au 2026-12-28 (UTC) : sauvegarde logique fraîche vérifiée et test de restauration isolé réalisé — AUCUNE restauration exécutée, PRODUCTION NON MODIFIÉE.**

Réserve 3 : **LEVÉE** par une sauvegarde logique complète récente, dont l'intégrité SHA256 et la
lisibilité `pg_restore` ont été contrôlées, et dont la restauration a été testée avec succès sur un
PostgreSQL local isolé (sans toucher à la Production). **PITR Supabase : NON activé** (plan
`free`, add-on payant nécessitant l'autorisation du propriétaire) — limitation documentée au §3.

Preuves brutes : `evidence/backup-restauration-prod-20261228.txt`.

## 0. Résumé décisionnel

| Élément | Constat vérifié 2026-12-28 | Statut |
|---|---|---|
| PITR activé | **NON** (`pitr_enabled: false`) — plan organisation `free`, entitlements `pitr.available_variants`/`backup.retention_days` sans accès | Non activé (add-on payant, propriétaire) |
| Rétention PITR | 0 jour actuellement ; si activation par le propriétaire : variantes **7 j (100 $/mois)**, **14 j (200 $/mois)**, **28 j (400 $/mois)** | Documenté, non souscrit |
| Backups physiques Supabase | `backups: []`, `physical_backup_data: {}` (aucun point exposé) | Aucun |
| Sauvegarde logique fraîche | `production.dump` 1 323 047 octets, SHA256 `77670040…0316760`, 1 862 entrées TOC, `SHA256SUMS` vérifié | **OUI — vérifiée** |
| Test de restauration isolé | PostgreSQL 18.6 local jetable (socket Unix), 11:23:40→11:23:49 UTC : `pg_restore` exit 0, 0 erreur, 113/113 tables et 637/637 lignes identiques | **OUI — réussi** |
| Point de restauration retenu | Dump logique **2026-12-28T11:16:35Z** (fin 11:17:09Z), état **pré-migration chatbot** | Retenu |
| Restauration Production | **NON exécutée** (interdite dans cette mission) | Non exécutée |
| Réserve 3 | Sauvegarde logique vérifiée + restauration isolée testée disponibles ; PITR non activé = option payante propriétaire | **LEVÉE** (voir §5) |

## 1. Preuves accessibles (commandes en lecture seule)

### 1.1 Plateforme Supabase (CLI 3.3.0 + Management API en lecture seule)

Commande CLI exécutée :

```bash
./node_modules/.bin/supabase backups list --remote=nxmsqqoflskfajqrqddw
```

Sortie réelle du 2026-12-28 :

```json
{"region":"eu-west-1","walg_enabled":true,"pitr_enabled":false,"backups":[],"physical_backup_data":{},"message":"","target":{"kind":"linked","project_ref":"nxmsqqoflskfajqrqddw","project_name":"auto-dyali.github.io","environment":"production"}}
```

Vérifications Management API complémentaires (GET uniquement, aucun PATCH/POST) :

| Endpoint / source | Résultat constaté |
|---|---|
| `GET /v1/projects/nxmsqqoflskfajqrqddw/database/backups` | HTTP 200 : `pitr_enabled: false`, `walg_enabled: true`, `backups: []`, `physical_backup_data: {}` |
| `GET /v1/organizations/drwvnjbgdnjriirjyiei` | `plan: "free"` |
| `GET /v1/organizations/drwvnjbgdnjriirjyiei/entitlements` | `pitr.available_variants`: `hasAccess: false` ; `backup.retention_days`: `hasAccess: false` (valeur 0) ; `backup.restore_to_new_project`: `false` ; `backup.schedule`: `false` |
| `GET /v1/projects/nxmsqqoflskfajqrqddw/database/backups/schedule` | HTTP 402 : *« This feature requires the Enterprise organization plan. »* |
| `GET /v1/projects/nxmsqqoflskfajqrqddw/billing/addons` | `selected_addons: []` ; add-on `pitr` disponible au catalogue : `pitr_7` 7 j / 100 $/mois, `pitr_14` 14 j / 200 $/mois, `pitr_28` 28 j / 400 $/mois |

Lecture :

| Élément | Constat |
|---|---|
| `pitr_enabled` | **`false`** — PITR **non activé** en Production |
| `walg_enabled` | `true` — mécanisme WAL-G côté plateforme, sans point restaurable exposé par l'API |
| `backups` | **`[]`** — aucun backup physique listé |
| `physical_backup_data` | `{}` — aucun point physique exposé |
| Rétention actuelle | aucune (0 jour) ; PITR non souscrit |
| Rétention PITR possible | 7 / 14 / 28 jours selon add-on payant, sous réserve d'activation par le propriétaire |

### 1.2 Sauvegarde logique fraîche vérifiée (point de restauration retenu)

Produite le **2026-12-28** via `scripts/achats-pro/backup-prod.sh` (connexion lecture
`pg_dump`/`pg_dumpall`, mot de passe lu depuis `~/.pgpass`, jamais affiché). Début
`2026-12-28T11:15:56Z`, archive figée `2026-12-28T11:16:35Z`, contrôles finis
`2026-12-28T11:17:09Z` (UTC).

Répertoire local sécurisé hors worktree (git ignoré, permissions `0700`, fichiers `0600`) :

```text
/Users/hind/Documents/Default Project/auto-plus/.backups/pr25-avant-chatbot-20261228T111556Z
```

| Fichier | Taille | Mtime UTC | SHA256 |
|---|---:|---|---|
| `production.dump` | 1 323 047 octets | 2026-12-28T11:16:35Z | `77670040b8c6d9a8fc26b73ebd29d42ecf53345274e274f70b2193fda0316760` |
| `schema.sql` | 888 589 octets | 2026-12-28T11:17:05Z | `71c141ac6e16ed7845cbd11b6cd9a256117535fd71fc3e481b0229312506200d` |
| `restore-list.txt` | 153 658 octets | 2026-12-28T11:17:09Z | `9d3cbcd1837e6f3c0a7d56211f8210ebe953281a26768590aa6efe4afdee5dbd` |
| `roles.sql` | 8 132 octets | 2026-12-28T11:17:09Z | `864f562b8a85a02af0de8d851f1da8bd8d095aa76c551ec5777723d9606137d1` |
| `SHA256SUMS` | 318 octets | 2026-12-28T11:17:09Z | `4eaf1a41badc380fc508b65eff78d05b8d582070fd8e12cceb02a538e2c3ed02` |

- `shasum -a 256 -c SHA256SUMS` : **4/4 OK** (`production.dump`, `schema.sql`,
  `restore-list.txt`, `roles.sql`).
- `pg_restore --list production.dump` : **exit 0, 1 862 entrées TOC** (226 TABLE,
  96 ROW/DATA, 209 INDEX, 199 FUNCTION, 161 CONSTRAINT, 139 POLICY, 33 TRIGGER,
  4 EXTENSION, 8 SCHEMA, 6 EVENT, 1 PUBLICATION, etc.).
- État Production vérifié en lecture seule avant sauvegarde : 114 tables
  (`auth:27, public:73, realtime:3, storage:10, vault:1`), 370 index, 191 fonctions,
  139 politiques, 33 triggers, 2 séquences, 5 établissements, 7 profils, 8 utilisateurs
  `auth.users`, `vault.secrets` = 0 ligne, **0 table `chatbot_*`**, pas de
  `supabase_migrations.schema_migrations` (constat B-05).
- `roles.sql` contient des définitions de rôles (dont vérificateurs de mots de passe) :
  il reste **uniquement** dans le répertoire local `0700`/`0600`, jamais versionné ni
  copié en clair. Aucun secret n'est inclus dans les autres fichiers d'évidence.

### 1.3 Test de restauration isolé (sans toucher Production)

Exécuté le **2026-12-28 de 11:23:40Z à 11:23:49Z** sur une instance **PostgreSQL 18.6
locale jetable** (`initdb`, socket Unix uniquement, port 55453, aucune écoute réseau,
instance arrêtée et supprimée à la fin). Les rôles ont été recréés par nom uniquement,
**sans** réutiliser les mots de passe Production.

- Archive restaurée : `production.dump` (SHA256 `77670040…0316760`).
- Limite locale assumée : l'extension propriétaire Supabase `supabase_vault` et le
  schéma `vault` ne sont pas disponibles dans PostgreSQL local ; 10 entrées TOC liées à
  `vault` (dont `vault.secrets`, **0 ligne** en Production) ont été exclues du test
  local uniquement. L'archive complète n'est pas modifiée.
- Résultat : `pg_restore` **exit 0**, **0 erreur**, **0 avertissement**.
- Objets restaurés identiques à la Production (hors `vault.secrets`, 0 ligne) :
  - **113/113 tables** (auth 27, public 73, realtime 3, storage 10) — liste identique ;
  - **637/637 lignes** — comptages identiques table par table (`row_counts_match=OK`) ;
  - **370 index**, **191 fonctions**, **139 politiques**, **33 triggers**, **2 séquences**,
    **563 contraintes** (hors contraintes NOT NULL, comptées différemment entre PG 17
    Production et PG 18 local) ;
  - comptages clés : `establishments=5`, `profiles=7`, `auth.users=8` ;
  - tables `chatbot_*` absentes du dump (état pré-migration conforme).
- Procédure rejouable : extraire les rôles par nom de `roles.sql` (sans mots de passe),
  filtrer les entrées TOC `vault`/`supabase_vault` pour un PostgreSQL local sans
  l'extension, puis `pg_restore -L <toc-filtrée> production.dump` et comparer comptages.

### 1.4 Anciens dumps locaux (contexte historique)

| Fichier | Date | Taille | SHA256 | Limite |
|---|---|---|---|---|
| `.backups/chantier2-prod-full-20261219T121219Z.dump` | 2026-12-19 | 1 090 184 o | `6a80d3b77a5b4261339095285ccde947e8a78f6df59bc13cada7672745c0277a` | Antérieur migration 0093 ; remplacé par le dump du 2026-12-28 |
| `.backups/chantier2-prod-public-20261219T121219Z.dump` | 2026-12-19 | 696 732 o | `5d647fa35898276a26d50660d67a6b77aa41ee46f80bc6e7477eb637d3aff81b` | Idem |
| `backups/2026-11-09/auto_dyali_avant_migration_0025.dump` | 2026-11-09 | 413 872 o | `96cf1404f0067c790e3781adb16b6837093e950bfcbde4fcf9b15c838a4e72ad` | Très ancien |

Audit antérieur : `docs/audits/GV5_64_AUDIT_BACKUP.md` (2026-11-17) concluait
« BLOQUÉ — RESTAURATION NON VÉRIFIÉE ». Ce constat est dépassé par les preuves du
2026-12-28 ci-dessus.

## 2. Synthèse des 5 questions

| Question | Réponse vérifiée 2026-12-28 | Statut |
|---|---|---|
| Sauvegarde disponible | Dump logique frais complet `production.dump` (SHA256 vérifié, TOC lisible) + schéma + rôles + `SHA256SUMS` | **OUI** |
| PITR activé | **NON** (`pitr_enabled: false`) ; plan `free`, add-on payant non souscrit | Non (option propriétaire) |
| Durée de rétention | PITR : 0 jour (non activé) ; rétention logique locale : ce dump (point 2026-12-28T11:16:35Z) tant qu'il est conservé | Dump local retenu |
| Point de restauration disponible | Dump logique pré-migration **2026-12-28T11:16:35Z UTC** | **OUI** |
| Restauration effectivement testée | **OUI** sur PostgreSQL 18.6 isolé le 2026-12-28 (0 erreur, 113 tables / 637 lignes identiques) ; **jamais** sur Production | **OUI (isolé)** |

## 3. Actions du propriétaire (non bloquantes / optionnelles)

La sauvegarde logique vérifiée ci-dessus constitue la protection retenue pour la
migration PR #25. Restent à la décision du propriétaire :

1. **PITR (option payante)** — Pour activer une restauration continue, le propriétaire
   doit, avec ses droits de facturation, souscrire l'add-on dans **Dashboard Supabase →
   Organisation `auto-plus` (`drwvnjbgdnjriirjyiei`) → Billing/Add-ons → Point-in-Time
   Recovery** (ou projet `nxmsqqoflskfajqrqddw` → Database → Backups), pour 7 jours
   (100 $/mois), 14 jours (200 $/mois) ou 28 jours (400 $/mois). Équivalent Management
   API : `PATCH /v1/projects/nxmsqqoflskfajqrqddw/billing/addons` avec
   `{"addon_type":"pitr","addon_variant":"pitr_7|pitr_14|pitr_28"}`. **Aucune activation
   n'a été tentée** (écriture facturation / hors autorisation).
2. **Copie hors site chiffrée** — copier le répertoire
   `.backups/pr25-avant-chatbot-20261228T111556Z` vers un stockage chiffré hors site
   (le dump contient les données Production ; ne jamais le versionner en clair).
3. **Fraîcheur si déploiement différé** — le point retenu est `2026-12-28T11:16:35Z` ;
   si la Production reçoit des écritures avant l'application effective, refaire une
   sauvegarde juste avant l'application (`scripts/achats-pro/backup-prod.sh`), vérifier
   `SHA256SUMS` + `pg_restore --list` et répéter le test isolé (format identique).
4. **Seuil de décision** : en cas d'échec SQL, la transaction unique annule tout ; en cas
   d'anomalie post-déploiement, rollback fonctionnel (`PLAN-ROLLBACK.md` §2) puis, en
   dernier recours seulement, restauration au point antérieur sur **GO explicite du
   propriétaire**. Jamais de restauration directement en Production dans cette mission.

## 4. Procédure de restauration adaptée à cette migration (non exécutée en Production)

La migration `20261223120000_chatbot_mega.sql` est **strictement additive** et s'exécute
dans une transaction unique `begin; ... commit;`.

### Cas A — Erreur pendant l'application SQL (recommandé : aucun restore)

Avec `ON_ERROR_STOP=1`, l'erreur annule la transaction entière : aucune table, colonne,
fonction ou index partiel n'est créé. Consigner le log, corriger, re-vérifier
`01_precheck.sql`, puis relancer uniquement après GO. **Aucune restauration nécessaire.**

### Cas B — Anomalie fonctionnelle après succès SQL

1. Appliquer le rollback fonctionnel immédiat (`PLAN-ROLLBACK.md` §2 : désactivation
   globale `chatbot_enabled`/`ai_config.enabled`, retrait des secrets si nécessaire,
   retour au frontend précédent coordonné).
2. Conserver les données chatbot (aucune suppression automatique).
3. Ne restaurer qu'en dernier recours, avec décision explicite du propriétaire.

### Cas C — Restauration logique depuis le dump vérifié (PITR non activé)

Prérequis : `production.dump` SHA256 `77670040b8c6d9a8fc26b73ebd29d42ecf53345274e274f70b2193fda0316760`,
point de restauration `2026-12-28T11:16:35Z UTC`, test isolé du 2026-12-28 validé.

1. **Ne jamais restaurer directement sur la Production sans GO explicite.**
2. Créer une base cible isolée (PostgreSQL local ou projet dédié) et y restaurer le dump
   avec `pg_restore` (filtre `vault` uniquement si PostgreSQL local sans extension) ;
   vérifier : absence des 5 tables `chatbot_*` et des colonnes `chatbot_*`, intégrité des
   tables métier (comptages clés, contraintes), absence de secrets stockés.
3. Si et seulement si le propriétaire décide la restauration Production : geler les
   écritures, noter l'heure UTC, restaurer vers l'état du dump, chiffrer la perte de
   données postérieure au 2026-12-28T11:16:35Z, puis vérifier par `01_precheck.sql` et
   les contrôles d'intégrité avant toute nouvelle tentative de migration.

### Cas D — Restauration PITR (uniquement si PITR est activé par le propriétaire)

1. Capturer `APPLY_START_EPOCH=$(date -u +%s)` juste avant l'application SQL.
2. Si une restauration est décidée, cibler un timestamp UTC antérieur au début
   d'application (dans la fenêtre de rétention confirmée). La CLI supporte :
   `supabase backups restore --remote=nxmsqqoflskfajqrqddw --timestamp <epoch>`
   (commande documentée, **non exécutée** ; nécessite un GO explicite).
3. Après restauration, vérifier en lecture seule : absence des tables/index/fonctions
   chatbot si point antérieur, objets préexistants intacts, aucun secret, puis
   re-exécuter `01_precheck.sql` avant toute nouvelle tentative.

## 5. Numérotation des réserves (paquet PR #25)

| Réserve | Objet | État 2026-12-28 | Référence |
|---|---|---|---|
| **Réserve 1** | Anti-rejeu WhatsApp atomique | **CORRIGÉE** — index unique partiel + RPC `chatbot_inserer_message_entrant_idempotent` **stricte** (validation paramètres, rejet des identifiants fournisseur invalides, insertion atomique `INSERT ... SELECT ... JOIN` + `ON CONFLICT`, sans « SELECT puis INSERT ») ; validée localement et sur Staging (8 tests fonctionnels + concurrence réelle à 2 sessions avec blocage observé) | `MANIFEST.md` §Réserves, `VERIFICATION-STAGING.md` §0 |
| **Réserve 2** | Migrations Production sans `schema_migrations` | **CORRIGÉE** — aucune création/insertion en Production ; procédure transactionnelle `psql` + suivi catalogue/journal ; documentation alignée | `PLAN-DEPLOIEMENT.md` §5-§6 |
| **Réserve 3** | Sauvegarde / restauration Production | **LEVÉE** — dump logique frais vérifié (SHA256 `77670040…0316760`, TOC) + restauration isolée testée ; **PITR non activé** (option payante propriétaire, non bloquante) ; **migration autorisée uniquement après nouveau GO** | ce document + `evidence/backup-restauration-prod-20261228.txt` |
| **Réserve 4** | RLS : utilisateur sans droit IA | **CORRIGÉE** — helper `chatbot_ai_autorise()` (manager actif ∩ `has_feature('ai')`) exigé par les politiques des 5 tables ; manager sans droit IA / employé / anon refusés ; validé en contextes d'authentification réels Staging | `03-validation-rls.sql`, `VERIFICATION-STAGING.md` §0 |
| **Réserve 5** | Périmètre de déploiement | **CADRÉ** — `chatbot-ai` uniquement (`verify_jwt=true`) ; `chatbot-whatsapp-webhook` non déployé ; aucun secret Meta modifié ; aucune activation WhatsApp ; nouveau GO requis (créneau 09:25–10:25 UTC expiré) | `PLAN-DEPLOIEMENT.md` §0-§1 |
