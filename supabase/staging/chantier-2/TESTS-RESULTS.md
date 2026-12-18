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

## 6. Preuves d'intégrité (protections respectées)

- Worktree original `swift-orchid` : intact (HEAD `a231f84`, stash `2dabd4b`
  préservé, statut inchangé).
- Worktree `achats-pro-recovery` : intact (HEAD `287a694`, 0 modification).
- Repo maître : dépendances non modifiées (clone APFS en lecture logique ;
  seul `.env.local` a été COPIÉ depuis le maître, jamais modifié).
- Aucun push, aucun déploiement, aucune migration appliquée.
