# SAUVEGARDE / PITR / RESTAURATION — PRODUCTION `nxmsqqoflskfajqrqddw`

**État : CONSTAT EN LECTURE SEULE AU 2026-12-28. AUCUNE RESTAURATION EXÉCUTÉE. PRODUCTION NON MODIFIÉE.**

Ce document distingue explicitement :
1. sauvegarde disponible ;
2. PITR activé ou non ;
3. durée de rétention ;
4. point de restauration disponible ;
5. restauration effectivement testée.

## 1. Preuves accessibles (commandes en lecture seule)

### 1.1 Plateforme Supabase (CLI 3.3.0)

Commande exécutée (lecture seule) :

```bash
./node_modules/.bin/supabase backups list --remote=nxmsqqoflskfajqrqddw
```

Sortie réelle du 2026-12-28 :

```json
{"region":"eu-west-1","walg_enabled":true,"pitr_enabled":false,"backups":[],"physical_backup_data":{},"message":"","target":{"kind":"linked","project_ref":"nxmsqqoflskfajqrqddw","project_name":"auto-dyali.github.io","environment":"production"}}
```

Lecture :

| Élément | Constat |
|---|---|
| `pitr_enabled` | **`false`** — PITR **non activé** sur la Production |
| `walg_enabled` | `true` — mécanisme WAL-G activé côté plateforme, sans preuve de point restaurable exposé |
| `backups` | **`[]`** — aucun backup physique listé par l'API Management |
| `physical_backup_data` | `{}` — aucun point de sauvegarde physique exposé |
| `message` | vide (aucune erreur API) |

### 1.2 Dumps locaux existants (hors plateforme)

Chemins relatifs au dépôt principal `/Users/hind/Documents/Default Project/auto-plus/`
(hors worktree) :

| Fichier | Date | Taille | SHA256 | Lisible `pg_restore --list` | Limite |
|---|---|---|---|---|---|
| `.backups/chantier2-prod-full-20261219T121219Z.dump` | 2026-12-19 12:27 UTC | 1 090 184 octets | `6a80d3b77a5b4261339095285ccde947e8a78f6df59bc13cada7672745c0277a` | Oui (archive custom, 1578 entrées TOC) | Antérieur à la migration Production `0093` appliquée le 2026-12-24 (`docs/sessions/achats-pro-v2/CARTOGRAPHIE.md`) ; ne contient pas l'état actuel |
| `.backups/chantier2-prod-public-20261219T121219Z.dump` | 2026-12-19 12:27 UTC | 696 732 octets | `5d647fa35898276a26d50660d67a6b77aa41ee46f80bc6e7477eb637d3aff81b` | Oui (987 entrées TOC) | Même limite |
| `backups/2026-11-09/auto_dyali_avant_migration_0025.dump` | 2026-11-09 | 413 872 octets | `96cf1404f0067c790e3781adb16b6837093e950bfcbde4fcf9b15c838a4e72ad` | Oui (exit 0) | Très ancien, hors état courant |

Ces dumps sont des **sauvegardes logiques locales de code/base**, pas des
points PITR Supabase. Ils n'ont **jamais** fait l'objet d'un test de
restauration documenté.

### 1.3 Audits antérieurs

- `docs/audits/GV5_64_AUDIT_BACKUP.md` (2026-11-17) : PITR Supabase et
  sauvegardes automatiques **NON VÉRIFIABLES** à l'époque ; conclusion
  « BLOQUÉ — RESTAURATION NON VÉRIFIÉE » ; aucun test de restauration effectué.

## 2. Synthèse des 5 questions

| Question | Réponse constatée 2026-12-28 | Statut |
|---|---|---|
| Sauvegarde disponible | Dumps logiques locaux anciens (2026-12-19, 2026-11-09) lisibles mais antérieurs à l'état actuel ; aucun backup listé côté Supabase. Une sauvegarde logique fraîche **peut** être produite en lecture seule avant déploiement. | PARTIEL |
| PITR activé | **NON** (`pitr_enabled: false`) | **BLOCKED** |
| Durée de rétention | Non exposée par l'API avec PITR désactivé ; aucune preuve de rétention de backup physique (`backups: []`) | **BLOCKED** |
| Point de restauration disponible | **Aucun** point PITR ; aucun backup physique listé ; dumps locaux datés (2026-12-19 pré-0093) | **BLOCKED** |
| Restauration effectivement testée | **NON** — aucun test de restauration réel dans l'historique | **BLOCKED** |

## 3. Éléments à obtenir (propriétaire / Dashboard Supabase)

Aucune valeur secrète n'est demandée ; il faut fournir une capture ou un
export lisible de :

1. **Dashboard Supabase → Organization Settings → Database → Backups** (projet
   `nxmsqqoflskfajqrqddw`, Production) montrant :
   - PITR activé ou non et, s'il est activé, la date/heure de début ;
   - la fenêtre de rétention (nombre de jours) ;
   - le dernier point de restauration disponible (timestamp UTC) ;
   - la liste des backups physiques/logiques et leur statut.
2. **Ou** l'activation effective du PITR (offre/add-on) pour le projet avec
   confirmation de la fenêtre de rétention.
3. **Ou** la validation d'une sauvegarde logique fraîche avant migration :
   exécution de `scripts/achats-pro/backup-prod.sh` (lecture seule base,
   écriture locale `0600`), vérification SHA256 + `pg_restore --list`, copie
   hors site, **et test de restauration réel sur un environnement isolé**
   (Staging ou PostgreSQL local) avec résultat consigné.
4. La confirmation du **seuil de décision** : en cas d'échec SQL la transaction
   unique annule tout ; en cas d'anomalie post-déploiement, rollback
   fonctionnel (`PLAN-ROLLBACK.md` §2) ou restauration au point antérieur
   uniquement sur GO explicite du propriétaire.

Tant que ces preuves ne sont pas fournies, **Réserve 3 = BLOCKED**.

## 4. Procédure de restauration adaptée à cette migration (non exécutée)

La migration `20261223120000_chatbot_mega.sql` est **strictement additive**
et s'exécute dans une transaction unique `begin; ... commit;`.

### Cas A — Erreur pendant l'application SQL (recommandé : aucun restore)

Avec `ON_ERROR_STOP=1`, l'erreur annule la transaction entière : aucune table,
colonne, fonction ou index partiel n'est créé. Consigner le log, corriger,
re-vérifier `01_precheck.sql`, puis relancer uniquement après GO. **Aucune
restauration nécessaire.**

### Cas B — Anomalie fonctionnelle après succès SQL

1. Appliquer le rollback fonctionnel immédiat (`PLAN-ROLLBACK.md` §2 :
   désactivation globale `chatbot_enabled`/`ai_config.enabled`, retrait des
   secrets si nécessaire, retour au frontend précédent coordonné).
2. Conserver les données chatbot (aucune suppression automatique).
3. Ne restaurer qu'en dernier recours, avec décision explicite du propriétaire.

### Cas C — Restauration logique depuis un dump (si PITR reste désactivé)

Prérequis : dump frais pris **avant** la migration, SHA256 vérifié, copie hors
site, et `APPLY_START_EPOCH` noté avant application.

1. **Ne jamais restaurer directement sur la Production sans GO explicite.**
2. Créer une base cible isolée (PostgreSQL local ou projet Staging dédié) et y
   restaurer le dump avec `pg_restore` ; vérifier :
   - absence des 5 tables `chatbot_*` et des colonnes `chatbot_*` ;
   - intégrité des tables métier existantes (comptages clés, contraintes) ;
   - absence de secrets stockés.
3. Si et seulement si le propriétaire décide la restauration Production :
   geler les écritures, noter l'heure UTC, restaurer vers l'état du dump,
   chiffrer la perte de données postérieure au dump, puis vérifier par
   `01_precheck.sql` et les contrôles d'intégrité avant toute nouvelle
   tentative de migration.

### Cas D — Restauration PITR (uniquement si PITR est activé et un point vérifié)

1. Capturer `APPLY_START_EPOCH=$(date -u +%s)` juste avant l'application SQL.
2. Si une restauration est décidée, cibler un timestamp UTC antérieur au début
   d'application (dans la fenêtre de rétention confirmée). La CLI supporte :
   `supabase backups restore --remote=nxmsqqoflskfajqrqddw --timestamp <epoch>`
   (commande documentée ici, **non exécutée** ; nécessite un GO explicite et
   l'autorisation `backups_write`).
3. Après restauration, vérifier en lecture seule : absence des tables/index/
   fonctions chatbot si point antérieur, objets préexistants intacts, aucun
   secret, puis re-exécuter `01_precheck.sql` avant toute nouvelle tentative.
