# PLAN DE RETOUR ARRIÈRE PRODUCTION — CHANTIER 2 AUTO DYALI

**État : PLAN PRÉPARÉ — AUCUN ROLLBACK PRÉPARÉ NI EXÉCUTÉ.**
Aucune écriture Production n'a été faite. Ce plan décrit les options en cas
d'échec **après** un GO final distinct et une application réelle du paquet
`supabase/production/chantier-2/` (`0070 → 0071 → 0066 → 0067 → 0068_fiche →
0068_data → 0069`).

## 1. Principes

1. **Préserver les données et les sauvegardes** : aucun `DROP TABLE`, aucune
   suppression de colonne/index, aucun `DELETE` massif, aucun `git reset --hard`,
   aucun `git clean`.
2. **Ne pas utiliser** `supabase/scripts/interventions/rollback-interventions.sql` :
   ce script est un démontage complet du module interventions (fonctions,
   tables, données) sans rapport avec un retour arrière du paquet C2 — il
   détruirait des données/structures préexistantes.
3. **Ne pas appliquer `0054`** en croyant annuler `0070` : `0054` est un
   doublon obsolète, jamais à combiner avec `0070`.
4. **Ne pas supprimer les RPC manager de `0065`** dans un rollback C2 : elles
   préexistent en Production. Le retour arrière de `0071` (si décidé
   explicitement) consiste uniquement à réappliquer le corps `0065` de
   `intervention_submit_to_cashier` (md5 `bade2b6e…`), jamais à supprimer
   statuts/fonctions.
5. Toute décision de rollback est humaine, consignée (heure UTC, motif,
   migration, logs, baseline) et exige le GO du propriétaire. Les scripts C2 ne
   contiennent aucun rollback automatique.

## 2. Analyse par migration

| Migration | État avant paquet | Effet du paquet | Retour arrière |
|---|---|---|---|
| **0070** `caissier` | `user_role` = `saas_admin,manager,employee,client` | Ajout additif de la valeur d'enum `caissier` | **PostgreSQL ne supporte pas `ALTER TYPE … DROP VALUE`.** Revenir à un enum sans `caissier` exige une reconstruction risquée du type et de tous ses dépendants (colonnes/fonctions) : **non fournie, non recommandée**. Option recommandée : **conserver la valeur additive** (sans effet de bord : aucun compte/permission n'est créé). Option d'urgence extrême : restauration PITR de la base à un point antérieur (§4), avec perte des écritures postérieures au point choisi. |
| **0071** flux direct submit | `intervention_submit_to_cashier` = `soumise_manager` (corps `0065`, md5 `bade2b6e…`) ; 0 fiche en `soumise_manager`/`validee` | `CREATE OR REPLACE` de `intervention_submit_to_cashier` avec le corps direct validé Staging (`terminee → a_encaisser`, md5 `c75bf921…`) + ACL ; statuts et RPC manager conservés | **Aucun rollback automatique.** En cas de décision explicite du propriétaire de revenir au workflow `0065`, réappliquer manuellement le corps `0065` de `intervention_submit_to_cashier` (md5 cible `bade2b6e119197a9f8b715e06eceb615`) après avoir vérifié qu'aucune fiche n'est en `a_encaisser` issue du flux direct et consigné la décision. Ne jamais supprimer les statuts `soumise_manager`/`validee` ni les RPC manager. |
| **0066** contrôles stock | Déjà effectif, définitions identiques | `CREATE OR REPLACE` idempotent + ACL | Aucun rollback nécessaire : la production possédait déjà ces fonctions. Revenir en arrière reviendrait à dégrader des définitions préexistantes et risquerait de casser les RPC. **Ne pas supprimer les fonctions.** |
| **0067** `GRANT SELECT permissions` | Déjà accordé | `GRANT SELECT` idempotent | Aucun rollback : révoquer `SELECT` annulerait un correctif préexistant nécessaire aux flux interventions (RLS policies). **Ne pas exécuter de `REVOKE`.** |
| **0068_fiche** | 24/24 colonnes, contraintes, 7 index, `_normalize_plate`, `intervention_create` 17 args / `intervention_update` 18 args déjà présents | Réapplication additive idempotente | Aucun rollback : les colonnes/index/fonctions étaient déjà en Production avant le paquet. Supprimer colonnes/fonctions casserait l'application et ferait perdre des données. **Aucun `DROP`.** |
| **0068_data** | 0 ligne candidate (`clients` : 1 `particulier` sans `notes`, 0 intervention, 0 véhicule) | **0 ligne modifiée attendue** ; `notes` et `description` sont préservés | Aucun rollback attendu (aucun changement). Si une anomalie était constatée après application : geler les écritures, comparer les lignes avec la baseline/backup, puis correction ciblée relue (les sources `notes`/`description` n'ont pas été supprimées). Pas de `UPDATE`/`DELETE` massif à l'aveugle ; restauration PITR seulement si décision propriétaire. |
| **0069** multi-timers | Déjà effectif (`multi_timer` dans start/resume), ACL conformes | `CREATE OR REPLACE` idempotent + ACL | Aucun rollback : la production possédait déjà ces fonctions. Restaurer l'ancien comportement « un seul timer par employé » nécessiterait les définitions antérieures (non fournies ici) et casserait le multi-ticket attendu. **Ne pas supprimer les fonctions.** |

## 3. Scénarios d'échec pendant l'application

| Scénario | État de la base | Action |
|---|---|---|
| Refus avant écriture (SHA, pré-contrôle, arguments, backup non vérifiée, fiches `soumise_manager`/`validee` présentes) | Inchangée | Corriger la cause, refaire le pré-contrôle ; aucun rollback. |
| Échec de `0070` dans sa transaction | Inchangée (rollback transactionnel) | Lire l'erreur, ne pas corriger à l'aveugle ; re-précontrôle après décision. |
| Échec de `0071` dans sa transaction (garde ou erreur SQL) | `caissier` ajouté (si `0070` réussi) ; flux submit inchangé (`0065`) ; aucune fiche modifiée | Lire l'erreur (ex. `direct_submit_restore_blocked_pending_manager_rows`), ne pas forcer ; traiter les fiches concernées selon décision propriétaire, re-précontrôler puis redécider. |
| Échec d'une migration après `0071` réussi (`0066`–`0069`) | `caissier` ajouté ; flux direct rétabli ; migration en échec annulée ; les précédentes sont validées (idempotentes ou déjà effectives) | Ne pas tenter de retirer l'enum ni de revenir à `0065` pour un échec transitoire. Consigner la sortie et la baseline ; corriger la cause (verrou, permission, connexion), relancer le pré-contrôle, puis décider avec le propriétaire d'un nouvel essai ou d'un abandon. Un nouvel essai est idempotent pour les migrations réussies. |
| Application terminée mais post-contrôle en échec ou écart de baseline | Dépend du contrôle en échec | **Ne pas déployer/annoncer.** Geler les écritures, conserver logs + baseline, exécuter le diagnostic lecture seule, décider correction ciblée ou PITR (§4) avec le propriétaire. |
| Échec de connexion / timeout pendant la fenêtre | À vérifier en lecture seule avant toute décision | Vérifier l'état réel via `c2-prod-precheck.sh` et `c2-prod-postcheck.sh` (lecture seule) ; ne pas relancer à l'aveugle. |

Rappel : dans l'état Production constaté le 2026-12-18, **0066, 0067, 0068 et
0069 sont déjà satisfaites** ; un échec après `0070`/`0071` laisse donc en
pratique un changement limité à l'enum `caissier` et/ou au corps de
`intervention_submit_to_cashier` (aucune donnée métier modifiée attendue).
C'est pourquoi le rollback recommandé est de **conserver ces changements** et
de corriger/décider sans destruction.

## 4. Procédure d'urgence PITR / restauration (dernier recours)

Utiliser uniquement si le propriétaire décide qu'un retour à l'état antérieur
au paquet est indispensable (incident grave ou exigence métier explicite) :

1. **Geler toutes les écritures** applicatives et SQL ; noter l'heure UTC.
2. **Choisir le point de restauration** antérieur à l'application (backup/PITR
   vérifié au GO ; ne pas confondre avec la sauvegarde locale de worktree).
3. **Chiffrer la perte** : le restore ramène la base à ce point et perd toute
   écriture survenue entre-temps. Faire valider par le propriétaire.
4. **Consigner** les logs d'application, le log d'apply, la baseline avant
   écriture et l'état courant (autant que possible en lecture seule sans
   aggraver l'incident).
5. **Restaurer via la procédure Supabase du projet `nxmsqqoflskfajqrqddw`**
   (Dashboard/Backups/PITR ou support Supabase), avec un opérateur habilité.
   Ne jamais lancer de script destructif maison à la place.
6. **Vérifier après restauration** en lecture seule :
   - `user_role` ne contient plus `caissier` (si le point est antérieur à
     `0070`), et `intervention_submit_to_cashier` correspond au flux `0065`
     (si le point est antérieur à `0071`) ; les autres migrations C2
     préexistantes (`0066`/`0067`/`0068`/`0069`) restent dans leur état
     antérieur constaté (elles étaient déjà effectives) ;
   - les compteurs et l'empreinte stock correspondent à la baseline/backup du
     point restauré ;
   - `0065` (RPC manager) et les fonctions hors paquet sont intactes.
7. **Réconcilier** les écritures perdues avec les équipes métier, documenter
   l'incident et ne pas relancer le paquet sans nouveau pré-contrôle et
   nouveau GO.

## 5. Après rollback ou abandon

- Conserver tous les fichiers du paquet, les logs et la baseline (aucune
  suppression de preuve).
- Mettre à jour le compte rendu de fenêtre et le suivi des risques
  (notamment neutralisation de `0065` par `0071` et permissions `caissier`).
- Ne pas toucher aux worktrees `swift-orchid`/`achats-pro-recovery`, à ACHATS
  PRO, ni aux sauvegardes locales existantes.
- Si le rollback choisi est de **conserver l'enum `caissier`** (recommandé),
  consigner formellement cette acceptation et vérifier qu'aucune permission ni
  compte `caissier` n'a été ajouté implicitement par ailleurs.
