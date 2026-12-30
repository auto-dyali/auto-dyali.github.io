# Préparation du merge PR #33 (CHÈQUES MÉGA PRO) — 30/12/2026

⚠ **Ne pas fusionner sans GO explicite.** Ce document prépare l'opération.

## 1. État vérifié (API GitHub + git, 30/12/2026)

| Élément | Valeur vérifiée |
|---|---|
| PR | https://github.com/auto-dyali/auto-dyali.github.io/pull/33 — **open** |
| Branche | `fix/cheques-mega-pro-finalisation` |
| SHA final poussé | **voir `git rev-parse origin/fix/cheques-mega-pro-finalisation` au moment du GO** (le SHA de référence de cette phase est annoncé dans le corps de PR et le rapport final) |
| Base | `main` @ `20ff1f8` (PR #34 plans/permissions mergée entre-temps) |
| Synchronisation main | **`origin/main` est dans la branche** (merge `9831d92`, vérifié `git merge-base --is-ancestor origin/main HEAD` = vrai ; 0 commit main manquant, aucun rebase nécessaire) |
| Commits au-dessus de main | 10+ (dont merges `7ff4efe` et `9831d92`) |
| Conflits | **Aucun** (`mergeable: True` côté API au dernier relevé ; conflits historiques `package.json` résolus dans `7ff4efe`) |
| CI `lint-test-build` | verte sur `85d8ec1` (run 52763274865) et `295c240` (run 52775349752) — **vérifier le vert du SHA final avant merge** |
| Reviews/commentaires | aucun en attente (vérifié 30/12/2026) |
| Fichiers étrangers à la mission | **aucun** dans le diff (périmètre : chèques, POS, fournisseurs, docs/cheques, migrations 0052–0055, rollbacks, sauvegardes, scripts de test/vérification) — `tests/e2e/captures/connexion-fix/production/` reste untracked NON commité (préexistant, préservé) ; `scripts/plans/*` + migration `0111` viennent de `main` (PR #34, pas de la mission) |
| Secrets | **aucun** (aucun fichier .env versionné ; `.env.playwright.local` gitignore `.env.*` vérifié `git check-ignore` ; mots de passe E2E jamais affichés — scripts provisionnement/vérification assainis en sortie) |

## 2. Commits de la PR (historique préservé)

1. `11968a7` feat(cheques): finalisation méga pro (registre, POS, fournisseur, dates, banques)
2. `4b9ed67` feat(cheques): finalisation mega pro — photo privée, RPC fournisseur 0053, dates FR, banques, OCR étude et tests E2E
3. `7ff4efe` Merge origin/main (résolution conflit `package.json`)
4. `08194c6` feat(cheques): chemin POS atomique 0053 + unicité globale chèques émis 0054
5. `7e2786f` chore(cheques): whitelist STAGING 0052-0054 + sauvegardes vérifiées
6. `7dd338c` chore(cheques): rollbacks préparés 0052/0053/0054
7. `85d8ec1` feat(cheques): catalogue banques Maroc vérifié + durcissement ACL 0055 (préparé)
8. `e23e276` feat(cheques): finalisation §3-§6 — banques 0 non-vérifié, E2E réels préparés, dossier OCR, préparation 0055
9. `295c240` docs(cheques): préparation merge PR #33
10. `9831d92` Merge origin/main (PR #34 plans/permissions) — synchronisation sans conflit
11. *(à venir)* feat(cheques): réintégration banques « à vérifier » + provisioning E2E réel + vérifications réelles (concurrence/RLS/Storage) + 0055 whitelistée
12. *(à venir)* docs(cheques): mise à jour merge/production au SHA final

## 3. Vérifications dépendances avec `main`

- `origin/main` (`4819ad4`) est **ancêtre direct** de la branche → un merge
  fast-forward serait techniquement possible, mais un **merge commit `--no-ff`**
  est recommandé (convention du dépôt : « Merge pull request #25 … »).
- `package.json` : les deux suites de tests sont préservées
  (`test-chatbot-engine.mjs` + `test-cheques-mega-pro.mjs`) — conflit résolu
  dans `7ff4efe`, re-vérifié au SHA final.
- Aucune migration `main` postérieure à `4819ad4` en conflit avec 0052–0055.

## 4. Commande exacte prévue au GO (au choix de l'opérateur)

**Option A — GitHub (recommandée, convention du dépôt)** :
bouton « Merge pull request » → **Create a merge commit** (PAS squash :
préserve l'historique détaillé ci-dessus) → confirmer. La branche sera
supprimée manuellement APRÈS vérification du déploiement (ne pas auto-supprimer).

**Option B — git en ligne de commande (opérateur autorisé)** :

```bash
git fetch origin
git switch main
git pull --ff-only origin main
git merge --no-ff origin/fix/cheques-mega-pro-finalisation \
  -m "Merge pull request #33 from auto-dyali/fix/cheques-mega-pro-finalisation — CHÈQUES MÉGA PRO"
git push origin main
# Vérification post-merge :
git log --oneline -3
git status --short   # doit être propre
```

**Interdits dans les deux options** : `git reset --hard`, `git clean`,
force-push, suppression de branches avant vérification du déploiement.

## 5. Après merge (rappels — gates séparés)

1. CI verte sur `main` post-merge.
2. Migrations Production : **GO dédié** — plan
   `docs/cheques/plan-deploiement-production-2026-12-30.md`.
3. Déploiement applicatif : pipeline existant.
4. 0055 : GO dédié (STAGING d'abord, puis Production).
5. E2E STAGING réels : provisioning `docs/cheques/demande-provisionnement-e2e-staging-2026-12-30.md`.
