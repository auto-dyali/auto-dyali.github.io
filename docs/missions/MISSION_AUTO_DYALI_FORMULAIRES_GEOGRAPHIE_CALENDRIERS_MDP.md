# RAPPORT FINAL — MISSION AUTO DYALI — Correction globale des formulaires, géographie, calendriers et mots de passe

**Mission** : « correction globale des formulaires, géographie, calendriers et mots de passe » (Phases 0 à 9)
**Date** : 1er janvier 2027 (mis à jour après audit d'accès et préparation du déploiement)
**Branche** : `fix/formulaires-geographie-calendriers-mdp` (worktree `session-3-menus-mega-pro`)
**Base** : `1c2ee8b` (= `origin/main` après fusion PR #35 menus)
**Commits** : `99c3146`, `37aeac0`, `90314bc`, `2764f0f` (voir §8)
**Statut global** : **Partiellement conforme** — Phases 0 à 7 conformes ; déploiement Staging bloqué (pas d'accès Supabase authentifié).

---

## 1. PROBLÈME

(Voir §1 du rapport précédent, inchangé : géographie fragmentée, bug UTC, règles MDP divergentes, contournement possible via `auth.updateUser`.)

### D. (Finalisation) Parcours « changer mot de passe » / « mot de passe traite »
4. `auth.updateUser({ password })` ne garantit que GoTrue (min 6) : les règles Phase 4 n'étaient pas revalées serveur.
5. L'Edge Function `secure-update-password` était préparée mais pas déployée, et les pages n'invoquaient pas la fonction.

## 2. ANALYSE

(Voir rapport précédent. Ajouts de cette étape : audit des accès et du code EF.)

- CLI Supabase : absente de PATH ; le seul binaire présent (`node_modules/supabase/bin/supabase`) n'existe pas (package client JS, pas le CLI).
- Auth CLI Supabase : `~/.supabase/auth.json` absent ; aucune variable `SUPABASE_ACCESS_TOKEN`/`SUPABASE_PROJECT_REF` dans l'environnement.
- MCP Supabase configuré dans `~/.config/opencode/opencode.json` (remote, project_ref nxmsqqoflskfajqrqddw = Production) ; l'endpoint `https://mcp.supabase.com/mcp` répond 401 sans authentification ; aucun outil MCP Supabase n'est exposé dans ce runtime.
- `psql` présent mais `DATABASE_URL` absent : diagnostics SQL non exécutables.
- `supabase/config.toml` : `secure-update-password` n'a pas de surcharge `verify_jwt`, donc `verify_jwt = true` par défaut (JWT exigé par la gateway) ; la fonction vérifie en plus le JWT via `auth.getUser()`. Aucune désactivation.
- Code EF audité : identité = JWT de l'appelant (`auth.getUser`), cible du `updateUserById` = compte de l'appelant (aucun paramètre cible n'est accepté), règle revalidée après authentification, corps strict `{ password }` uniquement, pas de mot de passe journalisé ni renvoyé, erreurs structurées (401/400/405/500).

## 3. SQL DE CORRECTION COMPLET

Aucune correction SQL nécessaire **ni exécutée** :
- Le mécanisme sécurisé Supabase Auth existe déjà (`auth.admin.updateUserById` via la service_role dans l'Edge Function) ; aucune fonction SQL de changement de mot de passe à créer, aucune modification d'`auth.users`, aucune politique RLS modifiée.

Diagnostic en lecture seule préparé (non exécutable : pas d'accès DB) :
`supabase/verification/diagnostic-edge-secure-update-password.sql` — inventaire `pg_tables` (rowsecurity), politiques RLS sur `profiles`/`establishments`, fonctions auth/password.

## 4. SCRIPTS ET COMMANDES DE DÉPLOIEMENT

- `scripts/deploy-secure-update-password.sh` (nouveau, executable) : 
  ```bash
  supabase functions deploy secure-update-password --project-ref yocufscgninxiihwiepa
  supabase functions list --project-ref yocufscgninxiihwiepa
  ```
  Aucun secret requis (SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY sont injectés automatiquement dans l'Edge Runtime).
- **Production** : `scripts/deploy-secure-update-password-production.sh` (nouveau) — refuse toute exécution si le project-ref n'est pas exactement `nxmsqqoflskfajqrqddw` (Production), vérifie l'authentification (`supabase whoami`), affiche la cible puis déploie et vérifie la présence de la fonction.
- Diagnostic SQL Staging : `supabase/verification/diagnostic-edge-secure-update-password.sql`.
- **Production** : `scripts/verify-secure-update-password-production.sql` (mêmes diagnostics, avec les colonnes `schemaname, tablename, policyname, roles, cmd` et filtre `p.proname ILIKE '%password%'`).

## 5. TESTS

(Conserver les tableaux des rapports précédents, mis à jour :) `npm test` 398/398 ; `npm run test:unit` 162/162 ; `tsc --noEmit` OK ; lint 0 erreur ; `deno check` OK.
Nouveaux pour cette étape : `scripts/test-secure-update-password.mjs` (10 structurels : règle EF = règle de référence, corps strict `{ password }`, cible = compte de l'appelant, pas de mot de passe journalisé, erreurs HTTP, ordre auth avant règle, pages sans `auth.updateUser` mais invoquant l'EF, `admin_complete_password_change` conservé) et `src/lib/fonctions-edge.test.ts` (4 tests `readFunctionError`).

## 6. PREUVES

- Commits : `99c3146`, `37aeac0`, `90314bc`, `2764f0f`.
- `deno check supabase/functions/secure-update-password/index.ts` : OK.
- Captures mission (4, gitignored) et sorties E2E nettoyées.
- Le diagnostic SQL et le déploiement n'ont pas pu être exécutés (absence d'accès).

## 7. PROBLÈME SUIVANT

**Déploiement Staging impossible** : aucun accès Supabase authentifié (CLI absente/non connectée, aucune variable `SUPABASE_ACCESS_TOKEN`, endpoint MCP 401, aucun outil MCP Supabase exposé dans ce runtime). Action humaine indispensable : s'authentifier (`supabase login` ou via le MCP Supabase configuré dans `~/.config/opencode/opencode.json`) puis exécuter `scripts/deploy-secure-update-password.sh` (project-ref `yocufscgninxiihwiepa`).

**Production** : le script `scripts/deploy-secure-update-password-production.sh` est prêt (project-ref attendu : `nxmsqqoflskfajqrqddw`) ; il n'a pas été exécuté (aucune authentification Production). Le diagnostic SQL Production est prêt : `scripts/verify-secure-update-password-production.sql`. Aucun secret n'a été lu, stocké ou affiché.

## 8. DÉCISION GO / NO-GO

- **Code Edge Function** : TERMINÉ / TESTÉ (structurel : 10 tests, `deno check` OK).
- **Déploiement Staging** : **BLOQUÉ** (dépend de l'authentification Supabase manquante) ; script de déploiement prêt (`scripts/deploy-secure-update-password.sh`).
- **Déploiement Production** : **BLOQUÉ** (aucune authentification) ; script préparé (`scripts/deploy-secure-update-password-production.sh`, project-ref `nxmsqqoflskfajqrqddw`) et diagnostic SQL Production prêts.
- **Parcours changement de mot de passe** : **BLOQUÉ** côté runtime (les pages invoquent désormais l'EF ; sans déploiement l'appel échoue proprement avec le message d'erreur).
- **Déploiement Production** : NON AUTORISÉ (GO explicite requis ; project_ref Production `nxmsqqoflskfajqrqddw` n'a jamais été utilisée).
- **Production** : NON TOUCHÉE.
- **Commits** : 4 (99c3146, 37aeac0, 90314bc, 2764f0f + les nouveaux fichiers de support à committer).
- **Worktree** : propre (à vérifier après commit des nouveaux fichiers).

---

## 8. STATUT FINAL (chiffres consolidés)

| Vérification | Résultat |
|---|---|
| Phase 0 (isolation, conventions git) | Conforme |
| Phase 2 (géographie) | Conforme |
| Phase 3 (calendriers) | Conforme |
| Phase 4 (mots de passe client + serveur) | Conforme côté code |
| Bascage serveur (`secure-update-password`) | BLOQUÉ (déploiement) |
| Pages `/changer-mot-de-passe/` et `/mot-de-passe-traite/` | TERMINÉES / TESTÉES (structurel), BLOQUÉES côté runtime sans déploiement |
| Tests | npm test 398/398, unit 162/162, structurels EF 10/10, vitest readFunctionError 4/4 |
| Commits | 4 + support (`scripts/deploy-secure-update-password.sh`, `supabase/verification/diagnostic-edge-secure-update-password.sql`) |
| Production | NON TOUCHÉE |
