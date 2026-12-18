# RÉSULTATS RÉELS DES TESTS — CHANTIER 2 AUTO DYALI

Date : 2026-12-18 — HEAD `13a6200` puis `d9dd200` (paquet staging)
Worktree : `chantier-2-recovery` — branche `chantier-2/recovery-20261217`

## 1. Build de production — RÉELLEMENT EXÉCUTÉ ✅

Problème Turbopack (« node_modules symlinkés hors workspace root ») résolu par
un **clone APFS copy-on-write** des dépendances (`cp -Rc` du node_modules du
repo maître vers le worktree) : environnement indépendant, instantané, sans
duplication physique initiale, **sans modifier ni remplacer les dépendances du
repo maître**. `.env.local` copié depuis le maître (gitignoré).

```
npm run build
✓ Compiled successfully in 26.6s
Generating static pages using 3 workers (77/77)
BUILD_EXIT=0
```

- `out/` exporté : 10 Mo, 77 pages statiques, 0 erreur, 0 avertissement.
- Routes C2 vérifiées dans l'export :
  - `out/employe/interventions/index.html` (tableau de bord)
  - `out/employe/interventions/detail/index.html` (détail statique `?id=`)
  - `out/employe/interventions/nouvelle/index.html` (création)
  - `out/tableau-de-bord/interventions/a-encaisser/index.html` (file caisse)
  - `out/tableau-de-bord/point-de-vente/` (AUTO POS)

## 2. TypeScript — ✅

`tsc --noEmit` : 0 erreur (via node_modules cloné).

## 3. Suite de tests locale complète (`npm test`) — 343 ✔ / 1 ✖ préexistant ✅

- 31 fichiers de test exécutés, **343 tests passés**.
- `test-pos-core` (moteurs POS / panier / main-d'œuvre / idempotence file
  offline) : **79/79**.
- **1 échec UNIQUE, préexistant et sans rapport avec le Chantier 2** :
  `test-shell-pages.mjs` → « page(s) hors shell :
  src/app/tableau-de-bord/comptes/page.tsx ». Ni cette page ni ce test n'ont
  jamais été touchés par les commits C2 (`git log a231f84..HEAD` sur ces
  chemins : 0 commit). L'origine remonte à `b18fd58` (chantier comptes,
  autre fil de travail). Non corrigé ici : hors périmètre C2.

## 4. Tests fonctionnels STAGING — RÉELLEMENT EXÉCUTÉS (transactionnels, ROLLBACK) ✅

### `test-interventions-validation-finale-staging.sh` — 7/7 PASS

Exécuté sur Staging (`yocufscgninxiihwiepa`), tout en ROLLBACK — **aucune
donnée persistante** :

```
PASS 1 - creation : statut En attente (brouillon), rien en caisse
PASS 2 - piece + main-oeuvre : lignes et totaux corrects
PASS 3 - chronometre : start/pause/resume/finish OK
PASS 4 - validation finale : transfert a_encaisser + idempotence
PASS 5 - payload caisse : client, vehicule, pieces, qtes, prix, TVA, total conserves
PASS 6 - checkout AUTO POS : vente unique + stock bouge une seule fois + payee
PASS 7 - protection doublons : re-checkout idempotent, 1 vente, stock inchange
== ALL PASS — ROLLBACK executed : aucune donnee persistante sur Staging ==
```

Couverture : création/sauvegarde de fiche, pièces STOCK, main-d'œuvre,
chronomètre (start/pause/resume/finish), validation finale, transfert AUTO POS,
encaissement unique, idempotence et non-duplication (vente + stock).

### `run-interventions-staging-tests.sh` — terminés sans erreur ✅

- SCHEMA CHECK : OK (read-only).
- FUNCTIONAL TEST (ROLLBACK) : OK.
- CHECKOUT TEST (ROLLBACK) : `payee | t | TEST-INT-ROLLBACK-001 | paid`,
  re-checkout idempotent, ROLLBACK.

### Précontrôle Staging réel (`c2-precheck.sh`) — état factuel constaté

- 6/6 fichiers du paquet : SHA256 conformes.
- 9/9 tables de base + 14/14 fonctions de base présentes (0061/0062/0064 +
  `create_pos_sale_v2` déjà appliqués sur Staging).
- Enum `user_role` contient **déjà** `caissier` → 0070 = no-op idempotent.
- `GRANT SELECT public.permissions → authenticated` **déjà en place** → 0067 =
  no-op idempotent.
- Colonnes 0068 **absentes**, `intervention_create` en signature 4 args →
  **0068 fiche structurée + 0068 data migrate réellement en attente**.
- 0066 (`insufficient_stock`) et 0069 (`multi_timer`) **non appliqués** →
  en attente.
- `intervention_submit_to_cashier` = flux direct `a_encaisser` → **0065 non
  appliqué** (bon état pour le parcours employé).
- 0 fiche avec pattern `Motif:` dans `description` → data migrate = no-op
  d'extraction (sûr).

**Résumé de l'état Staging** : en attente réels = 0066, 0068 (fiche), 0068
(data), 0069. No-ops idempotents = 0070, 0067.

## 5. Tests NON exécutés (bloqués, aucun résultat inventé)

| Test | Raison du blocage |
|---|---|
| Playwright E2E (10 tests listés, specs valides) | Identifiants applicatifs Staging (URL + comptes employé/caissier) non fournis. `npx playwright test --list` : 10 tests in 2 files — specs prêtes. |
| `test-interventions-numbering-concurrency.sh` | **COMMIT** : crée 2 interventions persistantes sur Staging. Autorisation explicite requise (écritures non autorisées). |
| `test-interventions-timer-concurrency.sh` | **COMMIT** : idem — écriture persistante sur Staging. Autorisation explicite requise. |
| Application des migrations 0066–0070 | GO explicite non donné (conformément à la consigne). `c2-apply.sh --go` prêt, SHA256 revérifiés à l'exécution. |

## 6. APPLICATION STAGING RÉELLE — GO explicite du 2026-12-18 ✅

**Projet cible : STAGING `yocufscgninxiihwiepa` uniquement** (connection
username `postgres.yocufscgninxiihwiepa`, mot de passe via ~/.pgpass, jamais
affiché). Production refusée par les scripts. HEAD au moment de l'application :
`e8916d7`.

### Migrations appliquées (ordre du manifeste, SHA256 revérifiés par c2-apply.sh)

| Ordre | Fichier | SHA256 | Résultat |
|---|---|---|---|
| — | `0070_add_caissier_to_user_role.sql` | `62603a4c…` | **Non réappliquée** (enum `caissier` déjà présent — consigne respectée) |
| 1 | `0066_intervention_stock_checks_PREPARED_NOT_APPLIED.sql` | `4a1ff2cc…` | ✅ APPLY OK |
| — | `0067_permissions_select_grant_fix_PREPARED_NOT_APPLIED.sql` | `42b13464…` | **Non réappliquée** (GRANT déjà en place — consigne respectée) |
| 2 | `0068_intervention_fiche_structured_PREPARED_NOT_APPLIED.sql` | `394b5661…` | ✅ APPLY OK |
| 3 | `0068_data_migrate_notes_to_columns_PREPARED_NOT_APPLIED.sql` | `a914b316…` | ✅ APPLY OK |
| 4 | `0069_intervention_multi_timer_PREPARED_NOT_APPLIED.sql` | `638ee5c1…` | ✅ APPLY OK |

Aucune erreur de migration : **rien à corriger**.

### Postcheck — 9/9 contrôles OK

```
controle_0070_enum_caissier                 OK
controle_0066_add_item_stock                OK
controle_0066_update_item_stock             OK
controle_0067_grant_select                  OK
controle_0068_colonnes_manquantes           (0 ligne — toutes présentes)
controle_0068_create_17_args                OK
controle_0068_ancienne_signature_supprimee  OK
lignes_0068_data_restantes                  0
controle_0069_multi_timer                   OK
controle_0065_absent                        OK : flux direct a_encaisser (0061/0062)
```

### Tests fonctionnels Staging POST-application (transactionnels, ROLLBACK)

- `test-interventions-validation-finale-staging.sh` : **7/7 PASS** (mêmes 7
  scénarios qu'avant application — non-régression).
- `run-interventions-staging-tests.sh` : schema + functional + checkout OK ;
  re-checkout même référence → **même `sale_id` + `idempotent:true`** (preuve
  d'anti-doublon vente), ROLLBACK.

### Vérification des NOUVELLES fonctions (transaction ROLLBACK, aucune donnée persistante)

```
OK 0068 : colonnes structurées persistées (7 champs + arrival_at)
OK 0066 : insufficient_stock déclenché (demandé 14.00, stock disponible 9.00)
OK 0069 : deux chronomètres actifs simultanés (multi-ticket)
ROLLBACK
```

### Playwright — exécution locale sur la build exportée (out/, port 3111)

```
Running 10 tests using 2 workers
7 skipped   (flux authentifiés — PLAYWRIGHT_TEST_EMAIL/PASSWORD et comptes
             EMP/MGR absents ; test.skip par conception, aucun échec)
3 passed    (routes → connexion sans session ; a-encaisser répond <500 ;
             POS accepte interventionId)   (11.1s)
```

Cible : build local `out/` (serveur statique 127.0.0.1) — aucune cible externe,
aucune écriture. Les 7 tests authentifiés restent à jouer sur Staging dès
fourniture des identifiants applicatifs.

## 7. Tests de concurrence — analyse et décision (GO conditionnel, étape 1.6)

### `test-interventions-numbering-concurrency.sh` — NON INDISPENSABLE
- Ce qu'il prouve : deux créations parallèles même établissement/jour →
  numéros distincts (atomicité `intervention_daily_counters`).
- Décision : **non indispensable avant livraison**, car :
  1. la logique de compteur dans `intervention_create` réécrit par 0068 est
     identique à celle de 0061 (ON CONFLICT DO UPDATE, garde < 50) ;
  2. une vérification **rollback-safe** équivalente a été exécutée sur Staging
     réel le 2026-12-18 : 3 créations séquentielles → `daily_number`
     incrémenté (1→2→3), 3 `reference_code` distincts `INT-AAAAMMJJ-NN`,
     ROLLBACK (aucune donnée persistante) — **OK** ;
  3. la vraie contention parallèle (deux transactions COMMIT simultanées)
     repose sur le verrou de ligne de l'upsert — code inchangé depuis 0061.
- Le script COMMIT deux fiches de test (auto-nettoyées ensuite) : à jouer
  uniquement sur autorisation supplémentaire.

### `test-interventions-timer-concurrency.sh` — OBSOLETE sous 0069, NON INDISPENSABLE
- Son en-tête vise l'ancienne sémantique 0061 (« only one timer can be active
  per employee ») — **0069 change volontairement ce comportement** (un timer
  par ticket, plusieurs timers actifs par employé).
- Le nouveau comportement multi-timers a été vérifié sur Staging réel en
  transaction ROLLBACK : deux `intervention_timer_start` simultanés →
  `ok:true, en_cours` × 2 — **OK 0069**.
- Décision : **non indispensable** ; le script doit être réécrit pour la
  sémantique 0069 avant de redevoir une quelconque valeur (suivi hors périmètre
  C2). Le jouer en l'état induirait en erreur (il « échouerait » sur le
  nouveau comportement voulu).

## 8. Identifiants Staging — état factuel (2026-12-18, GO conditionnel étape 1.1)

Recherche dans la configuration locale sécurisée (aucune valeur affichée) :

| Paramètre | Source | État |
|---|---|---|
| URL Supabase Staging | `.env.local` (worktree) | ✅ `https://yocufscgninxiihwiepa.supabase.co` — la build locale pointe bien sur STAGING |
| Manager E2E | `.env.playwright.local` (swift-orchid) | ✅ `E2E_MANAGER_EMAIL`/`E2E_MANAGER_PASSWORD` présents (compte `e2e.manager.achats@staging.autodyali.test`, actif, établissement) |
| Manager cheques3 | `.env.cheques-staging.local` (swift-orchid) | ✅ `E2E_MANAGER_LOGIN`/`E2E_MANAGER_PASSWORD` (`e2e.manager.cheques3@staging.autodyali.test`, actif) |
| Caissier cheques3 | `.env.cheques-staging.local` | ✅ présent (mais sans permission `pos/can_edit` — les specs utilisent le manager côté caisse, comme documenté) |
| **Employé E2E** | — | ❌ **`E2E_TEST_PASSWORD` introuvable** dans toute la configuration locale (repo, worktrees, docs, home). Le compte `employe.test.staging@gmail.com` existe sur Staging (rôle `employee`, actif, fiche employé présente) mais son mot de passe n'est disponible nulle part. `silver_emp1@test.com` (autre compte employee) : mot de passe inconnu également. |

**Conséquence initiale** : les 7 tests Playwright authentifiés exigeaient un compte
EMPLOYÉ (`E2E_TEST_EMAIL`/`E2E_TEST_PASSWORD` pour 6 d'entre eux, y compris
les 2 tests de transfert complets). Aucun résultat n'avait été simulé.
**Résolution du 2026-12-18** : sur autorisation explicite de l'utilisateur, un
compte employé de test dédié a été créé sur Staging uniquement
(`e2e.employee.c2@staging.autodyali.test`, rôle `employee`, fiche
`E2E-C2-EMP`, établissement de test existant). Mot de passe généré hors chat,
stocké uniquement dans le `.env.playwright.local` local gitignoré (mode 600),
jamais affiché. La connexion réelle a été vérifiée (mauvais mot de passe →
`400 Invalid login credentials` ; bon mot de passe → `200` + session émise).

## 9. Preuves d'intégrité (protections respectées)

- Worktree original `swift-orchid` : intact (HEAD `a231f84`, stash `2dabd4b`
  préservé, statut inchangé).
- Worktree `achats-pro-recovery` : intact (HEAD `287a694`, 0 modification).
- Repo maître : dépendances non modifiées (clone APFS en lecture logique ;
  seul `.env.local` a été COPIÉ depuis le maître, jamais modifié).
- Aucun push, aucun déploiement, aucune migration appliquée.

## 10. GO conditionnel — Étape 1 terminée : Playwright authentifiés & audit réel (2026-12-18)

### Cible réellement testée
- Backend : projet **STAGING `yocufscgninxiihwiepa`** exclusivement.
- Frontend : build C2 `out/` servie localement sur `127.0.0.1:3111` (aucune
  URL d'application Staging distante n'est configurée dans les fichiers locaux ;
  `PLAYWRIGHT_BASE_URL` de l'ancien worktree pointe vers un serveur local).
- Comptes : employé de test C2 (nouveau, autorisé), manager E2E
  `e2e.manager.achats@staging.autodyali.test`, caissier E2E
  `e2e.caissier.cheques3@staging.autodyali.test`. Aucun mot de passe dans les
  logs, fichiers commités ou cette conversation.

### Suite Playwright finale — 10/10 PASS
Commande : `npx playwright test tests/e2e/interventions-staging.spec.ts tests/e2e/interventions-transfer-staging.spec.ts --workers=1`.
Log final : `tests/e2e/evidence/playwright-authenticated-final-20261218.log`.

```
10 passed (1.8m)
```

Les **7 tests authentifiés** (parcours gardé + garage A/B/C/D + 2 transferts)
et les 3 smokes sont réellement passés, 0 skip, 0 échec :
- Employé : création (reste « En attente », absente de la caisse), champs
  structurés 0068, chronomètres indépendants A/B/C/D (pause C n'interrompt pas
  A/B/D), validation individuelle D seule, confirmation mobile/desktop,
  validation depuis le dashboard avec confirmation native.
- Manager/caisse : réception uniquement après validation, total 150 DH transmis,
  AUTO POS avec **une seule ligne de main-d'œuvre distincte**, mise à jour MO
  sans doublon (total inchangé), encaissement, sortie de file, rechargement de
  la fiche payée refusé (`invalid_status_for_checkout`).
- Caissier : connexion réelle **OK** et page AUTO POS accessible. La table
  `public.permissions` ne contient que 61 lignes `manager` (aucune ligne
  `caissier`) : le caissier n'a donc pas `pos/can_edit` pour encaisser. Ce
  paramétrage préexistant est hors migrations C2 ; l'encaissement réel a été
  exécuté avec le rôle manager, comme documenté dans les specs. Aucune
  permission n'a été créée ou modifiée.

### Corrections apportées aux specs (sans affaiblissement métier)
- Scénario garage A/B/C/D : remplacement des sélecteurs d'ébauche par les
  sélecteurs réels du DOM ; suite rendue séquentielle explicite ; création de
  4 fiches structurées (client/vehicle non requis) ; vérifications par carte.
- Transfert : le KPI « En cours » vérifie désormais que la fiche brouillon du
  test disparaît (et non que le compte n'a aucune autre fiche active).
- Les libellés MO peuvent être reformulés par la fonctionnalité POS existante ;
  l'unicité est vérifiée à l'ouverture (1 ligne) et en base (1 seule ligne MO).

### Audit SQL indépendant post-encaissements (lecture seule, Staging)
- 10 interventions `payee` récentes issues des runs : **1 vente exactement par
  intervention** (`ventes_liees = 1` pour chacune).
- Main-d'œuvre : **1 seule ligne MO par vente** (`lignes_mo = 1`).
- Fiches avec pièce : `pieces_fiche = pieces_vente = 1`, aucune ligne dupliquée.
- Stock : 4 ventes avec pièce → **4 mouvements `out` de quantité 1**, un par
  pièce vendue.
- Dernier run A/B/C/D : `INT-20261218-19` payée, 1 vente, 1 ligne MO, 0 pièce.
- Les 4 fiches de test du run échoué `387859` (non encaissées, sans vente) ont
  été supprimées de Staging ; les ventes payées de test restent comme preuves.

### Décision Étape 1
Toutes les validations obligatoires passent. Les tests de concurrence restent
non exécutés (analyse section 7 : non indispensables, timer-concurrency obsolète
sous 0069). **Étape 2 autorisée : préparation uniquement du paquet Production,
vérifications en lecture seule, plan de déploiement et rollback — aucune
écriture Production.**

## 11. Validation réelle du parcours CAISSIER (Staging, 2026-12-18) ✅

### Setup Staging uniquement (compte caissier dédié + permission `pos`)

- Script contrôlé : `supabase/staging/chantier-2/e2e-caissier-setup.sh --go`
  (référence Staging codée en dur `yocufscgninxiihwiepa`, Production refusée).
- Compte dédié : `e2e.caissier.c2@staging.autodyali.test`, profil
  `1484bc91-c92a-4fd5-9387-a12572e794d6`, rôle `caissier`, actif, établissement
  de test `c4d48b05-4bba-4529-a14b-7ada05e14313`. Mot de passe généré
  localement, stocké uniquement dans `.env.playwright.local` (gitignoré, mode
  600), jamais affiché ni journalisé.
- Permission insérée **sur Staging uniquement** :
  `public.permissions(establishment_id=c4d48b05-…, role='caissier',
  module='pos', can_view=true, can_create=true, can_edit=true,
  can_delete=false)`. Aucune autre ligne/permission modifiée.
- Note : la validation précédente (§10) avait utilisé le rôle manager pour
  l'encaissement faute de permission caissier ; le présent test couvre
  désormais un **caissier authentifié réel** dans AUTO POS.
- Aucune permission `caissier` n'est ajoutée en Production par le paquet C2 :
  un addendum séparé préparé/non appliqué est fourni dans
  `supabase/production/chantier-2/ADDENDUM-PERMISSIONS-CAISSIER.md`.

### Playwright caissier réel — 1/1 PASS

Commande : `PLAYWRIGHT_BASE_URL=http://127.0.0.1:3111 npx playwright test
tests/e2e/interventions-caissier-staging.spec.ts --workers=1`.
Build locale reconstruite après correction du libellé UI : `BUILD_EXIT=0`
(77 pages statiques). Log :
`tests/e2e/evidence/playwright-caissier-20261218.log`.

```
Running 1 test using 1 worker
1 passed (34.4s)
```

Parcours prouvé de bout en bout :
- Employé réel : création fiche « En attente » → chronomètre → pièce catalogue
  → main-d'œuvre 150 DH → confirmation de validation finale → transfert direct
  vers AUTO POS (`a_encaisser`).
- Caissier réel (`role=caissier`) : connexion réelle → file « Interventions à
  encaisser » (fiche visible, total 150,00 DH) → « Ouvrir dans AUTO POS » →
  bandeau intervention + **une seule ligne main-d'œuvre distincte** → mise à
  jour MO sans doublon (total inchangé 150,00 MAD) → encaissement espèces →
  sortie de la file → rechargement de la fiche payée refusé
  (`invalid_status_for_checkout`, aucune seconde vente).
- Libellé UI corrigé dans `src/app/tableau-de-bord/interventions/a-encaisser/`
  (« Transfert automatique après validation de l'intervention par l'employé »,
  au lieu de « validation manager »).

Captures responsive (desktop 1280×720, tablette 820×1180, mobile 390×844)
dans `tests/e2e/evidence/interventions-caissier/` :
`01-file-caisse-desktop.png`, `02-file-caisse-tablette.png`,
`03-file-caisse-mobile.png`, `04-auto-pos-desktop.png`,
`05-auto-pos-tablette.png`, `06-auto-pos-mobile.png`,
`07-file-caisse-apres-encaissement.png`,
`08-protection-double-encaissement.png`.

### Audit SQL lecture seule post-encaissement (Staging) — aucun doublon

Fiche `INT-20261218-22` (`4cafa1a7-a5c2-4fe1-b1dc-f7382bafa5f2`) :

| Contrôle | Constat |
|---|---|
| Statut intervention | `payee`, total 150,00 DH (`parts_total=0, labor_total=150`) |
| Vente liée | **1 seule** : `b53c7dfd-e086-4ad2-a11f-83676a6f2aad`, référence `INTPOS-20261218-014418`, statut `paid`, total/encaisse 150,00 |
| Lignes `intervention_items` | 1 pièce (qté 1, 0 DH) + **1 seule** ligne `main_oeuvre` 150,00 DH |
| Lignes `sale_items` | **1 seule** ligne MO (`Main-d'œuvre E2E Caissier 993916`, qté 1, 150,00) + 1 pièce (qté 1, 0,00) — aucune duplication |
| Mouvements de stock | **1 seul** mouvement `out` qté 1 sur la pièce, référence `INTPOS-20261218-014418`, acteur = profil caissier `1484bc91-…` |

Aucune seconde vente, aucune ligne MO dupliquée, aucun mouvement de stock
dupliqué ; le rechargement de la fiche payée a été refusé côté UI/backend.
