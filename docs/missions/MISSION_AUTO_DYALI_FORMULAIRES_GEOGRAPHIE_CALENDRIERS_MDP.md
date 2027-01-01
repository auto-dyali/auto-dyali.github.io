# RAPPORT FINAL — MISSION AUTO DYALI — Formulaires, géographie, calendriers et mots de passe

**Mission** : « correction globale des formulaires, géographie, calendriers et mots de passe » — finalisation du déploiement `secure-update-password`
**Date** : 1er janvier 2027
**Branche** : `fix/formulaires-geographie-calendriers-mdp` (worktree `session-3-menus-mega-pro`)
**Base** : `1c2ee8b` (= `origin/main` après fusion PR #35 menus)
**Commits de la mission** : `99c3146`, `37aeac0`, `90314bc`, `2764f0f`, `0dee344`, `929172a`, `e673bb7`, `1e0cde9`
**Projets Supabase** : Staging `yocufscgninxiihwiepa` · Production `nxmsqqoflskfajqrqddw` (jamais confondus)

---

## 1. PROBLÈME

- Géographie fragmentée, bug de fuseau UTC, règles de mot de passe divergentes entre parcours (Super Admin / Auto Dyali Pro / activation / récupération), et contournement possible de la règle serveur via `auth.updateUser({ password })` (GoTrue n'impose qu'un minimum de 6 caractères sans complexité).
- L'Edge Function `secure-update-password` (revalidation serveur de la règle : 8 caractères minimum + majuscule + minuscule + chiffre + caractère spécial, identité = JWT de l'appelant, corps strict `{ password }`) était préparée mais non déployée ; les pages `/changer-mot-de-passe/` et `/mot-de-passe-traite/` n'invoquaient pas encore la fonction.

---

## 2. ANALYSE

- **Accès Supabase** : la CLI Supabase 3.8.0 a été installée dans le répertoire temporaire hors projet ; la session macOS Keychain existante (`supabase whoami` → compte `auto-dyali`) a permis d'accéder aux deux projets (Staging `yocufscgninxiihwiepa` et Production `nxmsqqoflskfajqrqddw`, tous deux `ACTIVE_HEALTHY`).
- **Edge Function `secure-update-password`** (`supabase/functions/secure-update-password/index.ts`) :
  - JWT obligatoire : `verify_jwt = true` par défaut (aucune surcharge dans `supabase/config.toml`) + vérification `auth.getUser()` dans la fonction ; aucune désactivation.
  - Identité cible = compte de l'appelant (`updateUserById(userData.user.id, …)`) ; aucun paramètre de cible accepté ; champs inconnus refusés (`400 payload`).
  - Règle revalidée côté serveur après authentification ; corps JSON strict `{ password: string }` ; mot de passe jamais renvoyé ni journalisé ; erreurs structurées 401/400/405/500.
- **Frontend** : `src/app/changer-mot-de-passe/page.tsx` et `src/app/mot-de-passe-traite/page.tsx` invoquent `supabase.functions.invoke("secure-update-password", { body: { password } })` ; plus aucun appel `auth.updateUser({ password })` dans `src` (uniquement des commentaires) ; `admin_complete_password_change` conservé ; règles cohérentes (`src/lib/mot-de-passe.ts`, `src/lib/activation.ts`, `ChampMotDePasse`).
- **Diagnostic SQL** : jointure erronée `n.oid = p.oid` détectée dans les deux fichiers de diagnostic ; corrigée en `n.oid = p.pronamespace` et validée en lecture seule sur Staging.

---

## 3. CORRECTIONS

Aucune correction de code applicatif supplémentaire n'a été nécessaire lors de cette finalisation (les 5 premiers commits couvrent les corrections de la mission).

Correctifs de cette finalisation (commit `e673bb7`) :
- `scripts/deploy-secure-update-password.sh` : cible exclusivement Staging (`yocufscgninxiihwiepa`) ; refuse toute `SUPABASE_PROJECT_REF` différente ; vérifie CLI + `supabase whoami` + présence du projet + présence de la fonction après déploiement ; CLI v3 (`--remote`, `--yes`).
- `scripts/deploy-secure-update-password-production.sh` : cible exclusivement Production (`nxmsqqoflskfajqrqddw`) ; exige le drapeau explicite `--go` (GO utilisateur) ; refuse toute autre ref ; vérifie CLI + `whoami` + présence de la fonction.
- `scripts/test-secure-update-password-staging.mjs` : 21 scénarios HTTP réels sur Staging (voir §5) avec création puis suppression de 2 comptes de test dédiés.
- `supabase/verification/diagnostic-edge-secure-update-password.sql` et `scripts/verify-secure-update-password-production.sql` : jointure `pg_namespace` corrigée.

### SQL DE CORRECTION COMPLET
Aucune correction SQL nécessaire (le mécanisme Supabase Auth `auth.admin.updateUserById` côté Edge Function existe déjà ; aucune modification d'`auth.users`, aucune politique RLS modifiée).
Diagnostics en lecture seule exécutés sur Staging :
- `pg_tables` (rowsecurity), `pg_policies` (profiles/establishments : 13 politiques), `pg_proc` (`admin_complete_password_change`, `must_change_password` — `security_definer = true`).
- Exécution validée (`SELECT` uniquement, transaction `READ ONLY`, `exit=0`).

---

## 4. DÉPLOIEMENT STAGING — **DÉPLOYÉ / VALIDÉ**

- **Projet ciblé** : Staging `yocufscgninxiihwiepa` (`auto-dyali-staging`).
- **Commande** : `scripts/deploy-secure-update-password.sh` (après durcissement).
- **Résultat** : `Deployed Functions` — `secure-update-password`.
- **Vérification réelle** (`supabase functions list --remote=yocufscgninxiihwiepa`) :
  - id : `7b02cf7c-5863-437b-bd50-479b3da9faa1`
  - statut : `ACTIVE`, version `1`
  - `verify_jwt: true`
  - `ezbr_sha256: 1bb8ac2e03daeb53f85d87413f8cc133d60927767e5b11a72f8d2a89021d5fe1`
- **Avant déploiement** : fonction absente de Staging.

---

## 5. VALIDATION STAGING — **TESTÉ / VALIDÉ**

Tests fonctionnels réels exécutés sur `https://yocufscgninxiihwiepa.supabase.co/functions/v1/secure-update-password` via `scripts/test-secure-update-password-staging.mjs`, avec 2 comptes de test dédiés (`mission.mdp.a.*@autodyali-e2e.test`, `mission.mdp.b.*@autodyali-e2e.test`) créés puis supprimés.

**21 entrées enregistrées — TOUS PASSÉS** :

| Cas testé | Résultat réel |
|---|---|
| Non authentifié (sans JWT) | `401` `UNAUTHORIZED_NO_AUTH_HEADER` |
| JWT invalide | `401` `UNAUTHORIZED_INVALID_JWT_FORMAT` |
| Méthode GET authentifiée | `405` `{ ok:false, code:"method" }` |
| Préflight OPTIONS | `200` `"ok"` |
| JSON invalide | `400` `code:"payload"` |
| Corps sans `password` / `password` non-chaîne | `400` `code:"payload"` |
| Mot de passe < 8 caractères | `400` `code:"weak_password"` (« au moins 8 caractères ») |
| Sans majuscule | `400` `code:"weak_password"` (« une majuscule ») |
| Sans minuscule | `400` `code:"weak_password"` (« une minuscule ») |
| Sans chiffre | `400` `code:"weak_password"` (« un chiffre ») |
| Sans caractère spécial | `400` `code:"weak_password"` (« un caractère spécial ») |
| Champs inconnus `user_id` / `id` / `email` / `target_user_id` | `400` `code:"payload"` — refusés |
| Mot de passe conforme sur le compte A | `200` `{ ok:true }` — mot de passe absent de la réponse |
| Ancien mot de passe de A après changement | refusé (`400 invalid_credentials`) |
| Nouveau mot de passe de A à la connexion | accepté (`200`) |
| Compte B après changement de A | inchangé (connexion OK avec son mot de passe initial) |
| Mot de passe de A utilisé sur le compte B | refusé |
| Compte B change son propre mot de passe avec son JWT | `200 { ok:true }` puis connexion OK |
| Fuite de mot de passe dans les réponses | aucune |

- **Nettoyage** : suppression des 2 comptes via Admin API (`HTTP 200` chacun) ; vérification SQL lecture seule : `0` utilisateur résiduel, `0` identité résiduelle.
- **Logs** : aucun secret ni mot de passe exposé.

---

## 6. DÉPLOIEMENT PRODUCTION — **DÉPLOYÉ / VALIDÉ (GO EXPLICITE REÇU)**

- **GO explicite** : donné par l'utilisateur (déploiement + validation via comptes de test temporaires créés puis supprimés).
- **Projet ciblé** : Production `nxmsqqoflskfajqrqddw` (`auto-dyali.github.io`).
- **Diagnostic SQL Production préalable** (lecture seule, `scripts/verify-secure-update-password-production.sql`) : `exit=0` — 107 tables inventoriées (`pg_tables`), 13 politiques RLS (`profiles`/`establishments`), 2 fonctions password (`admin_complete_password_change`, `must_change_password`, `security_definer=true`). Aucune modification.
- **Commande** : `scripts/deploy-secure-update-password-production.sh --go` (ref Production verrouillée, `--go` obligatoire, `--yes` CLI).
- **Résultat** : `Deployed Functions` — `secure-update-password` sur `nxmsqqoflskfajqrqddw`.
- **Vérification réelle** (`supabase functions list --remote=nxmsqqoflskfajqrqddw`) :
  - id : `0d22ffa6-6788-4730-8719-1556be2cbe17`
  - statut : `ACTIVE`, version `1`
  - `verify_jwt: true` (aucune désactivation)
  - `ezbr_sha256: 1bb8ac2e03daeb53f85d87413f8cc133d60927767e5b11a72f8d2a89021d5fe1` (identique au Staging validé)
  - total fonctions Production : 9 (8 existantes + `secure-update-password`)

---

## 7. VALIDATION PRODUCTION — **TESTÉ / VALIDÉ**

Tests fonctionnels réels exécutés sur `https://nxmsqqoflskfajqrqddw.supabase.co/functions/v1/secure-update-password` (avec les mêmes 21 scénarios que Staging), sur 2 comptes de test temporaires dédiés (`mission.mdp.prod.a.*@autodyali-e2e.test`, `mission.mdp.prod.b.*@autodyali-e2e.test`) :

**21 entrées enregistrées — TOUS PASSÉS** :
- refus non authentifié `401 UNAUTHORIZED_NO_AUTH_HEADER`, JWT invalide `401 UNAUTHORIZED_INVALID_JWT_FORMAT` ;
- `GET` → `405 method`, `OPTIONS` → `200` ;
- JSON invalide / `password` absent ou non-chaîne → `400 payload` ;
- 5 cas de règle refused → `400 weak_password` (min 8, majuscule, minuscule, chiffre, caractère spécial) avec messages exacts ;
- champs inconnus (`user_id`, `id`, `email`, `target_user_id`) → `400 payload` ;
- mot de passe conforme → `200 { ok:true }` sans aucune fuite du mot de passe ;
- ancien mot de passe refusé (`400 invalid_credentials`), nouveau mot de passe accepté à la connexion ;
- compte B inchangé par le changement de A ; mot de passe de A refusé pour B ;
- compte B change son propre mot de passe → `200 { ok:true }` puis connexion OK ;
- aucune fuite de mot de passe dans les réponses.

**Nettoyage et absence de résidu (vérifié en SQL lecture seule Production)** :
- suppression des 2 comptes via Admin API : `HTTP 200` chacun ;
- `auth.users` : `0` ; `auth.identities` : `0` ; `public.profiles` : `0` (comptes `mission.mdp.prod.%`) ;
- aucun compte client existant modifié ; seuls les comptes de test temporaires autorisés ont été créés/supprimés.

---

## 8. TESTS

| Test | Résultat exact |
|---|---|
| `npm test` | **398/398** passés, 0 échec |
| `npm run test:unit` (relancé seul) | **162/162** passés, 17 fichiers ; un lancement en parallèle avec les autres suites avait produit 5 timeouts (contention CPU), disparus à la relance isolée |
| `npx tsc --noEmit` | exit `0` |
| `npm run lint` | **0 erreur**, 53 avertissements (préexistants) |
| `npm run build` (Turbopack par défaut) | **ÉCHEC environnemental** : `node_modules` est un symlink vers un autre worktree hors racine, refusé par Turbopack (« Could not find the Next.js package ») |
| `npx next build --webpack` | **exit 0**, export statique complet généré |
| `deno check supabase/functions/secure-update-password/index.ts` | exit `0` |
| Tests structurels EF (`scripts/test-secure-update-password.mjs`) | **10/10** |
| E2E `tests/e2e/formulaires-mega-pro.spec.ts` (mocks, build statique servi localement) | **4/4** passés |
| E2E `tests/e2e/gv586-formulaires.spec.ts -g "mot-de-passe-traite"` | **1/1** passé |
| Tests fonctionnels réels Staging | **21/21** scénarios passés (§5) |
| Tests fonctionnels réels Production | **21/21** scénarios passés (§7), comptes temporaires supprimés, 0 résidu |
| `bash -n` scripts Staging/Production | OK ; garde-fous de refus vérifiés |

---

## 9. PREUVES

- **Commits locaux** : `99c3146`, `37aeac0`, `90314bc`, `2764f0f`, `0dee344`, `929172a`, `e673bb7`.
- **Déploiement Staging** : fonction ACTIVE version 1, `verify_jwt: true`, id `7b02cf7c-5863-437b-bd50-479b3da9faa1`, hash `1bb8ac2e…`.
- **Tests réels Staging** : 21 résultats consignés (statuts HTTP et codes d'erreur exacts) ; comptes de test supprimés ; 0 résidu vérifié en SQL lecture seule.
- **Diagnostics SQL** : exécutés en lecture seule sur Staging, 13 politiques RLS et 2 fonctions password (`security_definer = true`).
- **Production** : déployée uniquement après GO explicite ; fonction `secure-update-password` ACTIVE v1, `verify_jwt: true`, hash `1bb8ac2e…` ; diagnostic SQL lecture seule `exit=0` ; tests réels 21/21 ; comptes de test temporaires supprimés (0 résidu users/identités/profils).
- **Frontend** : aucune occurrence d'appel `auth.updateUser` pour le mot de passe dans `src` ; les deux pages invoquent l'Edge Function avec `{ password }`.
- **Worktree** : propre.

---

## 10. DÉCISION GO / NO-GO

| Élément | Statut |
|---|---|
| Code Edge Function `secure-update-password` | **TERMINÉ / TESTÉ / VALIDÉ** (structurel 10/10, `deno check` OK, audit sécurité conforme, 21/21 tests réels Staging + 21/21 Production) |
| Frontend (`/changer-mot-de-passe/`, `/mot-de-passe-traite/`) | **TERMINÉ / TESTÉ** (structurel + E2E mockés 4/4 + rendu `/mot-de-passe-traite` 1/1 ; aucun `auth.updateUser` résiduel) |
| Diagnostic SQL | **TERMINÉ / TESTÉ** (lecture seule ; exécuté sur Staging et Production ; jointure corrigée) |
| Déploiement Staging (`yocufscgninxiihwiepa`) | **DÉPLOYÉ / VALIDÉ** (fonction ACTIVE v1, `verify_jwt: true`, hash `1bb8ac2e…`) |
| Validation fonctionnelle Staging | **VALIDÉE** (21/21 scénarios réels, comptes supprimés, 0 résidu) |
| Déploiement Production (`nxmsqqoflskfajqrqddw`) | **DÉPLOYÉ / VALIDÉ** (GO explicite reçu ; fonction ACTIVE v1, `verify_jwt: true`, hash identique) |
| Validation fonctionnelle Production | **VALIDÉE** (21/21 scénarios réels, comptes temporaires supprimés, 0 résidu) |
| Tests finaux | **VALIDÉS** (398/398, 162/162, tsc OK, lint 0 erreur, build webpack OK, E2E 4/4 + 1/1, deno OK) |
| Données clients / autres missions | **NON TOUCHÉES** |
| Worktree | **PROPRE** |

**GO FINAL : MISSION TERMINÉE — déployée et validée sur Staging et Production.** Les 8 commits de la mission restent locaux sur la branche `fix/formulaires-geographie-calendriers-mdp` (aucun push/PR sans autorisation explicite).
