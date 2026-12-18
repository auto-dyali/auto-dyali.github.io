# PLAN DE DÉPLOIEMENT PRODUCTION — CHANTIER 2 AUTO DYALI

**État : PLAN PRÉPARÉ — NON EXÉCUTÉ.**
Ce document décrit la préparation du paquet Production ; il **ne constitue pas
un GO**. Aucune migration, aucun déploiement, aucun push n'est effectué sans
confirmation finale séparée et explicite du propriétaire, après vérification de
la sauvegarde/PITR et confirmation de la fenêtre de maintenance.

## 1. Périmètre et positionnement

- Cible : **PRODUCTION `nxmsqqoflskfajqrqddw`** uniquement.
- Objet : appliquer le paquet de **7** migrations C2 préparé dans
  `supabase/production/chantier-2/` dans l'ordre imposé :
  **`0070 → 0071 → 0066 → 0067 → 0068_fiche → 0068_data → 0069`**.
- Hors périmètre : `0065` (déjà présente en Production mais neutralisée
  fonctionnellement par `0071`, sans suppression), `0054` (ne jamais appliquer
  avec `0070`), ACHATS PRO (`0077`/`0079`/`0080`), permissions `caissier`
  (addendum séparé préparé/non appliqué), tout déploiement frontend/backend et
  tout `git push`.
- Effet réel attendu en Production : `0070` ajoute la valeur d'enum
  `caissier` ; `0071` rétablit le flux direct Employé → Caisse
  (`terminee → a_encaisser`, corps validé Staging) en remplaçant uniquement
  `intervention_submit_to_cashier` ; les cinq autres migrations sont déjà
  effectives et idempotentes (voir `AUDIT-PRODUCTION-LECTURE-SEULE.md`).

## 2. Décisions et prérequis avant le GO final

### 2.1 Flux direct Employé → Caisse (décision actée)

La Production contient déjà `0065` : `intervention_submit_to_cashier` envoie
vers `soumise_manager` et exige `intervention_manager_validate` avant
`a_encaisser`. Staging n'a pas `0065` et a validé le flux direct
`terminee → a_encaisser` (Playwright 10/10 + audit SQL + parcours caissier réel).

- **Décision métier actée** : conserver le **workflow direct Employé → Caisse** ;
  ne pas imposer `soumise_manager` (0065) en Production.
- `0071` remplace `intervention_submit_to_cashier` par la version validée
  Staging (md5 `c75bf921b26acae9d76b063f680b3ed8`). Elle refuse de s'appliquer
  si des fiches existent en statut `soumise_manager` ou `validee`
  (constaté : 0 fiche en Production le 2026-12-18).
- Non destructif : aucun statut, aucune RPC manager ni aucune contrainte n'est
  supprimé ; les RPC manager restent présentes mais ne sont plus déclenchées
  par le parcours normal (vérifié par le postcheck, contrôle #34).
- Le pré-contrôle doit confirmer `0071|fiches_statut_0065_a_migrer = 0` et
  `0071|submit_flux_actuel = soumise_manager (0065 préexistant — 0071 à
  appliquer)` avant application.

### 2.2 Permissions `caissier` (hors migrations C2 — addendum séparé)

`0070` ajoute seulement la valeur d'enum `caissier`. Production ne contient
actuellement que 21 lignes `public.permissions` pour `manager` ; aucune ligne
`employee`/`caissier`, et `pos/can_edit` n'existe que pour `manager`.
Après `0070` + `0071`, le rôle `caissier` existera et le flux direct sera
rétabli, mais un caissier **n'aura pas** pour autant la permission AUTO POS
(`pos_checkout_intervention` exige une ligne `permissions(role='caissier',
module='pos', can_edit=true)` par établissement). Aucun profil caissier
n'existe en Production à ce jour.

- **Ne pas modifier `public.permissions` dans la fenêtre C2.**
- Un addendum séparé est préparé et **non appliqué** :
  `ADDENDUM-PERMISSIONS-CAISSIER.md` +
  `ADDENDUM-PERMISSIONS-CAISSIER-PREPARED_NOT_APPLIED.sql` (paramétré par
  établissement, idempotent, absent du manifeste, jamais appelé par
  `c2-prod-apply.sh`).
- La création séparée des comptes caissier Production et l'activation des
  permissions par établissement feront l'objet d'un GO distinct.

### 2.3 Sauvegarde / PITR (obligatoire, non vérifiée à ce stade)

Avant le GO, vérifier dans le Dashboard Supabase du projet
`nxmsqqoflskfajqrqddw` :

- [ ] Backups/PITR actif et fenêtre de rétention notée ;
- [ ] horodatage UTC du dernier backup / point de restauration vérifié ;
- [ ] possibilité de restauration PITR confirmée (procédure et accès) ;
- [ ] identité du déclencheur de restauration et seuil de décision notés.

La sauvegarde locale préservée
`/Users/hind/Documents/Default Project/auto-plus/.backups/swift-orchid-20261217-212126/`
n'est **pas** un backup de base Production Supabase : la préserver sans la
considérer comme le filet de sécurité Production.

### 2.4 Fenêtre et autorisations

- Fenêtre de maintenance dédiée, sans écriture applicative concurrente
  (création/validation/encaissement interventions et ventes) pendant le
  pré-contrôle, l'application et le post-contrôle.
- Durée cible de la fenêtre : **30 à 60 minutes** (l'application elle-même est
  courte sur une base de cette taille ; prévoir la marge de vérification et de
  décision). Aucun autre lot (ACHATS PRO, `0054`, `0065` ou autre migration)
  n'est exécuté en parallèle.
- Opérateur habilité disposant de l'entrée `postgres.nxmsqqoflskfajqrqddw`
  dans `~/.pgpass` ; aucun secret affiché, copié dans un document ou journalisé
  (les scripts ne l'affichent pas).
- Commit du worktree `chantier-2/recovery-20261217` figé et propre avant le GO
  (noter le hash du commit qui contient ce paquet, sans push).
- Le GO final mentionne explicitement : cible Production, paquet C2 7 fichiers
  + ordre, créneau de maintenance, backup/PITR horodaté vérifié. (La décision
  de flux direct Employé → Caisse est actée ; les permissions `caissier`
  restent hors paquet et feront l'objet d'un GO distinct.)

## 3. Pré-contrôle lecture seule (avant toute écriture)

```bash
cd worktrees/chantier-2-recovery
grep -vE '^#|^$' supabase/production/chantier-2/SHA256SUMS.txt \
  | shasum -a 256 -c -
shasum -a 256 supabase/production/chantier-2/SHA256SUMS.txt

supabase/production/chantier-2/c2-prod-precheck.sh \
  | tee "/chemin/evidence/prod-precheck-$(date -u +%Y%m%dT%H%M%SZ).log"
```

Critères de poursuite :

- 7 migrations `OK` + manifeste =
  `a0f9849fa4337091fd0bd9aa16bde2357703d0e22ff40d9abc9b8ef622e9c3bf` ;
- code de sortie `0` et ligne **`PRECHECK_GLOBAL | OK`** ;
- `tables_manquantes` et `fonctions_manquantes` vides ;
- `clients_type_invalides = 0`, `vehicle_type_invalides = 0`,
  `plaque_doublons_normalises = 0` ;
- `0070_caissier_present = NON` (état attendu avant application) et
  `actor_context_reference_caissier = OUI` ;
- `0071|submit_flux_actuel = soumise_manager (0065 préexistant — 0071 à
  appliquer)`, `0071|submit_prosrc_md5 = bade2b6e119197a9f8b715e06eceb615` et
  `0071|fiches_statut_0065_a_migrer = 0` ;
- `0065|manager_rpcs_presents = 2` (RPC manager conservées) ;
- noter les compteurs `DATA|*`, `stock_fingerprint` et les compteurs
  `0068_data_*_a_migrer` du jour : ils feront foi (l'empreinte de référence du
  2026-12-18 est ponctuelle).

**Arrêt** si un contrôle échoue, si le SHA diffère, ou si `0068_data` détecte
des lignes candidates non examinées : dans ce dernier cas, faire relire au
propriétaire l'impact exact avant de continuer (la migration est conçue
zéro-perte, mais elle remplirait des colonnes structurées).

## 4. Application (uniquement après GO final)

```bash
cd worktrees/chantier-2-recovery
supabase/production/chantier-2/c2-prod-apply.sh --go \
  --confirm-project=nxmsqqoflskfajqrqddw \
  --baseline-out="/chemin/evidence/prod-baseline-$(date -u +%Y%m%dT%H%M%SZ).txt" \
  2>&1 | tee "/chemin/evidence/prod-apply-$(date -u +%Y%m%dT%H%M%SZ).log"
```

Le script :

1. refuse sans `--go` et `--confirm-project=nxmsqqoflskfajqrqddw` ;
2. vérifie le SHA256 du manifeste et des 7 fichiers, dans l'ordre imposé ;
3. ré-exécute le pré-contrôle lecture seule et refuse s'il n'est pas OK ;
4. capture l'empreinte métier avant écriture dans le fichier baseline
   (permissions `600`, uniquement comptages et empreinte stock) ;
5. applique chaque migration dans sa propre transaction (`BEGIN`/`COMMIT`
   présents dans les fichiers, `ON_ERROR_STOP=1`), en revérifiant le SHA juste
   avant chaque fichier ;
6. s'arrête au premier échec sans appliquer les fichiers suivants ;
7. exécute automatiquement le post-contrôle lecture seule avec comparaison à la
   baseline.

Déroulé attendu :

| Étape | Sortie attendue |
|---|---|
| `0070` | `OK` — ajout `caissier` à l'enum. |
| `0071` | `OK` — remplacement de `intervention_submit_to_cashier` par le flux direct Staging ; garde 0 fiche `soumise_manager`/`validee` ; ACL conservées. |
| `0066` | `OK` — réapplication idempotente, aucun changement attendu. |
| `0067` | `OK` — `GRANT` déjà satisfait. |
| `0068_fiche` | `OK` — schéma/fonctions déjà satisfaits. |
| `0068_data` | `OK` — **0 ligne attendue** (préservation `notes`/`description`). |
| `0069` | `OK` — réapplication idempotente. |
| Post-contrôle | `GLOBAL = OK`, 35 contrôles `OK` (aucun `ECHEC`, aucune ligne d'information), baseline avant/après identique. |

Ne jamais lancer les migrations par glob, ne jamais ajouter `0054`, ne jamais
exécuter `c2-prod-apply.sh` sans avoir lu ce plan et vérifié la sauvegarde.

## 5. Post-contrôle et critères d'acceptation

Le post-contrôle peut être rejoué seul en lecture seule :

```bash
supabase/production/chantier-2/c2-prod-postcheck.sh \
  --baseline="/chemin/evidence/prod-baseline-....txt" \
  | tee "/chemin/evidence/prod-postcheck-$(date -u +%Y%m%dT%H%M%SZ).log"
```

Critères d'acceptation :

- [ ] code de sortie `0` ; ligne `GLOBAL | OK` ;
- [ ] aucune ligne `ECHEC` ;
- [ ] `0070_enum_caissier = OK` et cast `'caissier'::public.user_role`
      fonctionnel en lecture seule ;
- [ ] `0071_submit_direct_restaure = OK`,
      `0071_acl_submit_direct = OK`,
      `0065_rpcs_manager_conservees = OK` ;
- [ ] `0066`, `0067`, `0068_*`, `0069_*` : tous `OK` ;
- [ ] `INVARIANT_fonctions_hors_paquet_inchangees = OK` ;
- [ ] compteurs et `stock_fingerprint` identiques à la baseline avant écriture ;
- [ ] aucun utilisateur `profiles.role`/`auth` affecté à `caissier` par effet
      de bord (l'enum seul ne crée aucun compte) ;
- [ ] `public.permissions` inchangé (21 lignes `manager` attendues à ce stade) ;
- [ ] journaux d'application/PostgREST sans nouvelle erreur liée aux
      interventions/permissions après les vérifications ;
- [ ] sauvegarde de la baseline, des logs et du compte rendu de fenêtre
      archivée dans `evidence/` (sans secret).

## 6. Vérifications fonctionnelles après application (périmètre à confirmer)

Le paquet ne crée aucune donnée ; les tests de fumée fonctionnels doivent
respecter la politique de données Production. Recommandation minimale :

1. **Workflow direct Employé → Caisse (Production)** : avec un compte employé
   autorisé, créer une fiche structurée, ajouter pièce + main-d'œuvre,
   chronométrer si nécessaire, valider côté employé et vérifier que le statut
   passe **directement** à `a_encaisser` (aucun passage par
   `soumise_manager`, aucune validation manager requise).
2. **Caissier / AUTO POS** : un caissier ne pourra encaisser que si
   l'addendum séparé §2.2 a été appliqué sur l'établissement et si un compte
   caissier Production a été créé séparément. Sans cet addendum, vérifier
   seulement que le rôle `caissier` ne provoque plus d'erreur de schéma
   `user_role` et que l'accès à l'encaissement reste refusé faute de
   permission `pos/can_edit`.
3. **Encaissement unique** (si test autorisé après addendum) : vérifier dans
   AUTO POS une seule ligne pièce, une seule ligne main-d'œuvre distincte, une
   seule vente, un seul mouvement de stock ; rechargement de la fiche payée
   refusé (`invalid_status_for_checkout`).
4. **`0066`** : contrôle de rejet `insufficient_stock` sur une tentative
   d'ajout/modification de pièce au-delà du stock (sans vente réelle).
5. **`0068`/`0069`** : affichage des champs structurés, absence d'erreur
   `permission denied for table permissions`, deux chronomètres actifs sur
   deux fiches du même employé (si testé sur des fiches autorisées).

La validation Staging couvre le flux direct, les chronomètres A/B/C/D,
l'encaissement unique et l'absence de doublon, y compris avec un **caissier
réel** disposant de la permission `pos/can_edit` sur l'établissement de test
(Playwright caissier PASS + audit SQL). Les permissions caissier n'étant pas
dans le paquet Production, cette preuve sert de référence fonctionnelle après
application éventuelle de l'addendum séparé.

## 7. Arrêts, incidents et retour arrière

- **Avant écriture** (SHA non conforme, pré-contrôle non OK, backup non
  vérifiée, fiches en `soumise_manager`/`validee` détectées) : arrêt immédiat,
  aucune écriture.
- **Pendant l'application (code 4)** : la migration en échec est annulée par sa
  transaction ; les migrations précédentes peuvent être validées. Le script
  s'arrête sans poursuivre. Consigner la sortie, la baseline et le nom de la
  migration en échec ; ne pas relancer aveuglément. Les migrations sont
  idempotentes/gardées et 0066–0069 sont déjà satisfaites ; un nouvel essai
  après correction de la cause est possible **après** nouveau pré-contrôle et
  accord du propriétaire ; sinon appliquer `PLAN-ROLLBACK.md`.
- **Post-contrôle en échec (code 5)** ou **écart de baseline** : ne pas
  déployer/annoncer ; conserver les logs, analyser l'écart, décider avec le
  propriétaire (correction ciblée ou restauration PITR) selon
  `PLAN-ROLLBACK.md`. Ne jamais supprimer de table/colonne/fonction ni
  exécuter `supabase/scripts/interventions/rollback-interventions.sql`.
- **Incident pendant la fenêtre** : geler les écritures, consigner l'heure UTC,
  la migration en cours et la sortie exacte ; escalader au propriétaire.

## 8. Ce qui n'est PAS fait par ce plan

- Aucun `git push`, aucun déploiement frontend/backend.
- Aucune réapplication de `0065`, aucun `0054`, aucun ACHATS PRO, aucun
  addendum/permissions `caissier`, aucun compte caissier.
- Aucune suppression de statut, de contrainte, de RPC ou de donnée ; `0071`
  remplace uniquement le corps de `intervention_submit_to_cashier`.
- Aucune suppression de données ni rollback automatique.
- Aucune application tant que le GO final distinct n'a pas été donné.
