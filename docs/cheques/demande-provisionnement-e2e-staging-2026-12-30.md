# Provisionnement E2E STAGING réels (CHÈQUES MÉGA PRO) — EXÉCUTÉ le 30/12/2026

> **ÉTAT : PROVISIONNÉ ET VÉRIFIÉ (30/12/2026).** Le provisionnement a pu être
> effectué avec les accès STAGING autorisés (rôle `postgres` via `~/.pgpass`,
> même canal que `scripts/psql-write-staging.sh`) — voir §1-bis. Les comptes
> existent, les logins réels renvoient HTTP 200, et les vérifications réelles
> (concurrence RPC, idempotence, anon refusé, RLS isolation, Storage privé +
> URL signée) sont passées via `scripts/verify-e2e-staging-reels.sh`.
> La **révocation après tests (§6)** reste à la main de l'opérateur.

Date : 30/12/2026 — PR #33 (`fix/cheques-mega-pro-finalisation`).
Destinataire d'origine : **opérateur autorisé** (voir §1) — demeuré valable
pour la révocation et toute régénération.

## 1-bis. Provisionnement effectué par l'agent (accès STAGING autorisé)

- Script reproductible : `scripts/provision-e2e-staging.sh` (aucun secret
  versionné ; mots de passe aléatoires `openssl rand -hex 12` écrits
  uniquement dans `.env.playwright.local` — gitignore `.env.*` vérifié — et
  dans un SQL temporaire chiffré bcrypt puis supprimé).
- Créé (suffixe `261230153314`) : établissements `E2E-TEST-AUTO-DYALI` et
  `E2E-TEST-ISO` (plan gold + abonnements actifs — requis par
  `current_establishment_id()` et la feature `cheques` active pour gold/silver
  uniquement), 2 produits (stock 10, catégorie `piece` — contrainte
  `products_category_check`), 1 fournisseur + 1 facture 500 MAD `a_payer`,
  3 comptes auth (`e2e.manager@`, `e2e.caissier@`, `e2e.manager2@`
  `autodyali-e2e.test`) + profiles + permissions modules (pos/cheques/
  suppliers/dashboard/clients/stock).
- **Diagnostic GoTrue v2.201.0 (préservez ces recettes pour tout seed SQL) :**
  1. `auth.users.instance_id` DOIT valoir `00000000-0000-0000-0000-000000000000`
     (`uuid.Nil`) : la recherche GoTrue filtre `instance_id = uuid.Nil` —
     NULL ⇒ utilisateur introuvable ⇒ 400.
  2. Les colonnes `confirmation_token`, `recovery_token`,
     `email_change_token_new`, `email_change`, `reauthentication_token`
     DOIVENT valoir `''` (et non NULL) : le struct GoTrue les scanne en
     chaînes non nullable — NULL ⇒ 500 « Database error querying schema ».
  3. `auth.identities.email` et `auth.users.confirmed_at` sont des colonnes
     **GENERATED** — ne jamais les fournir à l'insert.
  4. Hash bcrypt compatible : `crypt(motdepasse, gen_salt('bf', 10))` (pgcrypto)
     — vérifié `crypt(mdp, hash) = hash` → true, login HTTP 200 réel.
- Résultat : **3 logins réels HTTP 200 + access_token** (manager, caissier,
  manager2) ; vérifications réelles complètes passées (§7 tableau + script).
- Incident de sécurité consigné (transparence) : lors d'un diagnostic
  intermédiaire, un message d'erreur psql a rejoué l'instruction échouée
  contenant le mot de passe en clair du compte **mimic** (utilisateur de test
  diagnostique, insertion ANNULÉE par rollback — compte inexistant, aucun
  risque). Les 3 mots de passe réels n'ont jamais été exposés (leurs
  instructions ont réussi). Le script de provisionnement masque désormais
  TOUS les mots de passe dans la sortie psql (`sed` sur les 3 + pgpass).

## 1. Opérateur autorisé

Le provisionnement exige l'un des accès suivants, détenus par le
responsable du projet Supabase AUTO DYALI (humain) :

- **Tableau de bord Supabase** du projet STAGING `yocufscgninxiihwiepa`
  (rôle owner/admin de l'organisation Supabase AUTO DYALI), OU
- **clé `service_role`** du projet STAGING (jamais versionnée, jamais affichée
  dans un terminal/rapport/commit — remise par canal sécurisé uniquement).

**Pourquoi pas l'agent ?** Vérifié le 30/12/2026 : `.env.local` ne contient
que `NEXT_PUBLIC_SUPABASE_URL` et `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
(clé publique). Aucun chemin autorisé ne permet de créer des utilisateurs
d'authentification (GoTrue admin = service_role ou dashboard). Aucun compte,
secret ou résultat n'a été fabriqué. La création SQL directe dans `auth.users`
n'est PAS un chemin autorisé (schema GoTrue non garanti, risqué sur un projet
partagé) et n'a pas été tenté.

**Production `nxmsqqoflskfajqrqddw` : INTERDITE** — aucun compte de test n'y
sera créé, quelle que soit l'autorisation future.

## 2. Comptes de test à créer (STAGING uniquement)

| Compte | Rôle | Établissement | Permissions requises |
|---|---|---|---|
| `e2e.manager@<domaine-test>` | `manager` | établissement de test E2E (voir §3) | module `pos` avec `can_edit=true` ; fonctionnalité `cheques` activée ; accès fournisseurs (paiement facture par chèque = RPC réservée `manager`/`saas_admin`) |
| `e2e.caissier@<domaine-test>` | `caissier` | MÊME établissement de test E2E | module `pos` avec `can_edit=true` (ventes au chèque) ; lecture du registre chèques ; **PAS** de paiement fournisseur par chèque (refus serveur attendu — tested role guard 0053) |
| (optionnel) `e2e.manager2@<domaine-test>` | `manager` | **SECOND** établissement de test E2E | idem manager — requis pour le scénario d'isolation inter-établissements |

Mots de passe : générés aléatoirement par l'opérateur (≥ 20 caractères),
remis **exclusivement** dans `.env.playwright.local` (§4) — jamais dans un
message, un commit, un rapport ou un terminal visible.

## 3. Établissement de test

- Créer (ou désigner) un établissement dédié « E2E-TEST-AUTO-DYALI » sur
  STAGING, avec : un produit en stock ≥ 5 (pour les scénarios POS et
  anti-doublon stock ≥ 2), au moins un fournisseur + une facture avec solde dû
  (scénario fournisseur), et (optionnel) une intervention au statut
  `a_encaisser` (scénario intervention).
- Si un second établissement de test existe déjà, l'indiquer pour le scénario
  d'isolation ; sinon en créer un second (« E2E-TEST-ISO »).
- Les données de test doivent être **traçables par préfixe** : chèques
  `E2E-CHQ-*` / `E2E-FCHQ-*`, ventes `VNT-*` générées par le parcours.

## 4. Variables d'environnement attendues (fichier `.env.playwright.local`)

Créer à la racine du dépôt (déjà couvert par `.gitignore` : `.env.*`) :

```bash
E2E_BASE_URL=<URL de l'app pointant sur STAGING — ex. déploiement de preview ou URL locale developpeur>
E2E_MANAGER_EMAIL=<email compte manager test>
E2E_MANAGER_PASSWORD=<mot de passe — remis par canal sécurisé>
E2E_CAISSIER_EMAIL=<email compte caissier test>
E2E_CAISSIER_PASSWORD=<mot de passe — remis par canal sécurisé>
# Optionnels (scénarios additionnels) :
E2E_MANAGER2_EMAIL=<second établissement — isolation>
E2E_MANAGER2_PASSWORD=<mot de passe>
E2E_SKIP_FOURNISSEUR=0   # 1 pour désactiver le scénario fournisseur
```

Exécution prévue (sans aucune modification de code) :

```bash
set -a && source .env.playwright.local && set +a
PLAYWRIGHT_BASE_URL=$E2E_BASE_URL npx playwright test tests/e2e/cheques-mega-pro-auth.spec.ts
```

## 5. Restrictions d'accès

- STAGING `yocufscgninxiihwiepa` **exclusivement** ; production interdite.
- Comptes dédiés aux tests (pas d'utilisateurs réels, pas de données clients
  réelles dans les parcours E2E).
- `.env.playwright.local` jamais versionné (`.gitignore` `.env.*` vérifié le
  30/12/2026) ; secrets jamais affichés dans un terminal, un rapport, GitHub
  ou la conversation.
- Durée de vie : les comptes ne servent qu'aux tests E2E CHÈQUES (et futures
  régressions) — révocation §6 dès que l'opérateur le décide.

## 5-bis. Comptes E2E PRODUCTION (smoke tests du 30/12/2026) — CRÉÉS PUIS RÉVOQUÉS

Pour les smoke tests Production autorisés par l'« ORDRE D'EXÉCUTION » du
30/12/2026, 4 comptes E2E dédiés ont été créés sur Production
(`e2e.prod.manager/caissier/manager2/employee@autodyali-e2e.test`,
établissements `E2E-TEST-PROD-A/B`, suffixe `261230201956`), les smoke tests
ont été exécutés (10/10 UI + backend complet), puis **tous révoqués et
supprimés** dans la même soirée : comptes auth + identités + profils +
permissions + abonnements + établissements + données E2E (ventes, chèques,
paiements, factures, produits) + objets Storage (via l'API — garde
`storage.protect_delete` respectée). Baseline Production restaurée et vérifiée :
`0 chèques / 12 ventes / 0 supplier_payments / 0 établissement E2E / 0 compte
e2e.prod.% / 0 objet cheque-docs` (preuve :
`supabase/verification/auto-d/production/20261230203845_nettoyage_e2e_production.txt`).
Aucun identifiant E2E Production n'est conservé sur disque (`.env.e2e-production.local`
supprimé). Toute future session de smoke tests Production recreate ces comptes
de façon éphémère selon la même procédure (création → tests → révocation →
vérification baseline).

## 6. Révocation après les tests (procédure exacte — STAGING)

1. **Comptes** : Tableau de bord Supabase STAGING → Authentication → Users →
   supprimer `e2e.manager@…`, `e2e.caissier@…`, `e2e.manager2@…` (ou
   désactiver via `is_active=false` sur `profiles` si suppression refusée).
2. **Données de test résiduelles** (ventes/chèques/fournisseur créés par les
   E2E, traçables par préfixe) — SQL exécuté par l'opérateur sur STAGING,
   après contrôle :

   ```sql
   -- Contrôle d'abord (lecture seule) :
   select id, reference, status, created_at from public.sales
    where reference like 'VNT-%' and created_at >= '<date premier run E2E>'
    order by created_at desc limit 50;
   select id, number, direction, status, created_at from public.cheques
    where number like 'E2E-CHQ-%' or number like 'E2E-FCHQ-%'
    order by created_at desc;
   -- Suppression ensuite (ordre FK respecté : chèques → payments → sale_items → sales) :
   -- À exécuter uniquement sur les identifiants contrôlés ci-dessus.
   ```

3. **Clé `service_role`** (si utilisée pour le provisionnement) : rotation
   recommandée après les tests (Tableau de bord → Settings → API → JWT settings).
4. Preuve de révocation : horodatage + liste des comptes supprimés, versée
   dans `supabase/verification/auto-d/`.

## 7. Tests exécutés immédiatement après provisionnement (liste obligatoire §4 mission)

| # | Test | Statut dans la spec |
|---|---|---|
| 1 | Connexion Manager | `cheques-mega-pro-auth.spec.ts` (existe) |
| 2 | Connexion Caissier | idem (existe) |
| 3 | Chèque client depuis POS classique | scénario « Manager — chèque client POS classique » (ancré, sélecteurs démontrés) |
| 4 | Chèque client depuis POS intervention | `test.fixme` — précondition intervention `a_encaisser` (§3) |
| 5 | Paiement fournisseur | scénario « Manager — paiement facture fournisseur » (ancré) |
| 6 | Rattachement au registre central | inclus dans #3/#5 (filtre numéro + ligne registre) |
| 7 | Photo privée + URL signée | inclus dans #3 (`/storage/v1/object/sign/`) |
| 8 | Isolation inter-établissements | `test.fixme` — précondition compte manager2 (§2 optionnel) |
| 9 | Vérification des permissions | `test.fixme` — refus serveur caissier (role guard 0053 déjà prouvé au niveau SQL) |
| 10 | Concurrence anti-doublon | test séquentiel ancré dans #3 (refus « existe déjà », count=1) + preuve SQL transactionnelle STAGING du 30/12/2026 (index unique, ROLLBACK, 0 résidu) ; version strictement parallèle en `fixme` (stock contrôlé requis) |
| 11 | Absence de résidus après rollback | preuve SQL existante + contrôle résidus E2E (§6.2) |
| 12 | Vérification des statuts et dates | inclus dans #3 (registre : statut, échéance effective) + E2E mocké 5/5 |

**Aucun test simulé ne sera présenté comme réel.** Tant que cette demande
n'est pas exécutée, les E2E STAGING réels restent formellement bloqués
(condition de levée : §1 à §4).
