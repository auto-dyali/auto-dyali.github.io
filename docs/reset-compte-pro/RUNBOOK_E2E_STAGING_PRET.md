# RUNBOOK E2E STAGING — RESET COMPTE PRO (PRÊT À EXÉCUTER)

## Périmètre / garde-fous
- Staging uniquement: `yocufscgninxiihwiepa`.
- Production INTERDITE: `nxmsqqoflskfajqrqddw`.
- Aucune donnée client réelle.
- Aucun contournement auth.
- Aucun push/merge/deploy.

## Pré-requis bloquants (autorisation humaine)
- Compte Super Admin Staging autorisé (login/MFA/OTP fourni hors chat).
- 2 établissements JETABLES confirmés: **A** (cible reset), **B** (témoin intact).
- Autorisation explicite d'exécuter les 5 modes sur A.
- Fenêtre de test confirmée.

## Préparation (lecture seule)
1. Vérifier ref staging:
   - `node scripts/reset-compte-pro/run-staging-sql.mjs --file scripts/reset-compte-pro/archive-integrity-check.sql --ref yocufscgninxiihwiepa --dry-run`
2. Exécuter contrôle intégrité archive (lecture seule, staging):
   - `node scripts/reset-compte-pro/run-staging-sql.mjs --file scripts/reset-compte-pro/archive-integrity-check.sql --ref yocufscgninxiihwiepa`
3. Identifier A/B (jetables) et capturer avant:
   - IDs, noms, slug, plan/abonnement, rôles/comptes, compteurs tables (`sales`, `sale_items`, `payments`, `products`, `clients`, `profiles`, `establishment_users`, `subscriptions` etc.) et storage manifeste.
   - Sauver export JSON/CSV horodaté dans `docs/reset-compte-pro/preuves/`.

## Exécution UI (Playwright réel Staging) — seulement après autorisation
Préparer `.env.e2e.local` (non commité) avec:
- `PLAYWRIGHT_BASE_URL=<url staging>`
- `E2E_SUPER_ADMIN_EMAIL=<fourni>`
- `E2E_SUPER_ADMIN_PASSWORD=<fourni>`
- `E2E_RESET_ESTABLISHMENT_A_ID/NAME` (jetable)
- `E2E_RESET_ESTABLISHMENT_B_ID/NAME` (jetable)

Commande:
```bash
RESET_E2E_ALLOW_REAL_RESET=1 npx playwright test tests/e2e/reset-compte-pro.spec.ts --reporter=line --workers=1
```

## Assertions obligatoires
- A reset fonctionne pour les 5 modes (selon autorisation): ventes, stocks, documents, chèques, complet.
- Avant/après capturés pour A (compteurs/tableaux ciblés).
- B strictement intact (diff avant/après = 0 sur compteurs, comptes, rôles, permissions, abonnement, catalogue, clients/fournisseurs, docs).
- Comptes/rôles/permissions/abonnement/catalogue de A conservés.
- Rapport UI + capture + trace Playwright.
- Aucune donnée client réelle touchée.

## Rollback / arrêt
- Stop immédiat si établissement non jetable, ref != staging, erreur auth, ou cible ambiguë.
- Ne pas relancer en boucle un reset partiel: capturer erreur + état DB + audit.
- Ne pas utiliser service role prod.

## Statut actuel
- Préparation technique: TERMINÉE.
- Exécution réelle staging authentifiée: **BLOQUÉE** (identifiants SA + A/B jetables non fournis dans cet environnement).
