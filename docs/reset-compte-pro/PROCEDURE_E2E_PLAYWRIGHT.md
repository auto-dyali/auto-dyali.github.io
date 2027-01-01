# Procédure E2E navigateur — Réinitialiser le compte (Staging)

**Statut : BLOQUÉ tant que les accès ne sont pas fournis.** Ne pas contourner l’authentification. Ne créer aucun accès privilégié non autorisé.

## Prérequis (propriétaire)
1. Compte **Super Admin Staging** autorisé (identifiants UI fournis de façon sécurisée, hors chat/logs).
2. Deux établissements **jetables** dédiés sur staging (ex. `ZZ_RESET_E2E_A`, `ZZ_RESET_E2E_B`) avec données opérationnelles de test (ventes/paiements/stock/documents/chèques) et un voisin B intact.
3. Confirmation que ces établissements ne contiennent **aucune donnée client réelle**.
4. URL Staging autorisée (app pointant sur projet `yocufscgninxiihwiepa`).

## Environnement
- Playwright config présente : `playwright.config.ts` (baseURL par défaut `http://localhost:3000`).
- Pour Staging réel, exécuter contre l’URL Staging autorisée (variable d’env) **sans committer de secret**.

## Commande type (à adapter quand accès disponibles)
```bash
# Exemple (NE PAS mettre de secrets dans les fichiers committés)
RESET_E2E_BASE_URL="https://<staging-app-autorisée>" \
RESET_E2E_STORAGE_STATE="/chemin/autorisé/storageState.superadmin.staging.json" \
RESET_E2E_ESTABLISHMENT_A="ZZ_RESET_E2E_A" \
RESET_E2E_ESTABLISHMENT_B="ZZ_RESET_E2E_B" npx playwright test tests/e2e/reset-compte-pro.spec.ts --project=chromium

# Pour autoriser une exécution RÉELLE du reset (jetables confirmés uniquement) :
RESET_E2E_ALLOW_REAL_RESET=1 <mêmes variables> npx playwright test tests/e2e/reset-compte-pro.spec.ts --project=chromium
```
Spec canonique (source unique) : `tests/e2e/reset-compte-pro.spec.ts` (conforme à `playwright.config.ts` `testDir=./tests/e2e`). Auth par `storageState` uniquement. Aucune valeur sensible à logger/committer.

## Scénarios obligatoires
### S1 — Accès / UI
- Se connecter Super Admin.
- Aller `Super Admin › Entreprises`.
- Vérifier présence action **« Réinitialiser le compte »** dans Actions (à côté de Modifier/Supprimer).

### S2 — Aperçu + refus
- Ouvrir reset sur établissement A (jetable).
- Vérifier aperçu serveur : nom établissement, identifiant, compteurs/montants.
- Entrer nom incorrect => action bloquée/refus.
- Confirmation incomplète (case non cochée) => action bloquée/refus.

### S3 — Exécution 5 modes (sur A / scénarios contrôlés)
Pour chaque mode (`ventes`, `stocks`, `documents`, `chèques et historique`, `complet`) :
- Saisir nom exact + cocher confirmation.
- Exécuter.
- Vérifier rapport avant/après cohérent.
- Vérifier que B reste inchangé (ventes/stock/documents/chèques/comptes).

### S4 — Conservation / isolation voisin
- Vérifier A conserve (selon mode) : comptes/profils, rôles, permissions, abonnement, catalogue, clients, fournisseurs, paramètres, audit.
- Vérifier B intégralement inchangé (UI + compteurs).

### S5 — Responsive
- Captures à **390 px** (mobile), **768 px** (tablette), **>=1280 px** (desktop) : modal lisible, boutons accessibles, aucun overflow bloquant.

## Preuves à produire
- Captures horodatées (avant/après, refus nom, refus confirmation, rapport, voisin B).
- Journal Playwright/trace.
- Identifiants établissements de test utilisés (noms/IDs) — sans secrets.
- Résultat PASS/FAIL par scénario.

## Critère de validation
PASS uniquement si tous les scénarios S1-S5 passent sur Staging réel avec compte autorisé et établissements jetables confirmés.
---

## Mise à jour — harnais temporaire (obligatoire)

Le harnais ne doit **jamais** exister dans `src/app/` hors exécution locale.

Commande reproductible (recommandée):
```bash
node scripts/reset-compte-pro/run-local-e2e.mjs
```

Le script:
- refuse toute référence Production `nxmsqqoflskfajqrqddw`
- refuse une route préexistante `src/app/e2e-reset-local`
- prend un lock `.tmp-reset-e2e.lock` (anti-concurrence)
- copie `tests/fixtures/reset-compte-pro/e2e-reset-local-page.tsx` vers la route temporaire
- lance Playwright (config réelle, webServer Next.js)
- supprime uniquement la route temporaire créée par lui + lock + cache `.next/dev/types` stale
- retourne le code de sortie Playwright

Garde livraison (obligatoire avant build):
```bash
node scripts/reset-compte-pro/check-no-e2e-route.mjs
```
(`npm run build` exécute aussi `prebuild` = même garde).

Test automatisé de non-régression:
```bash
node --test scripts/test-reset-e2e-route-absence.mjs
```
