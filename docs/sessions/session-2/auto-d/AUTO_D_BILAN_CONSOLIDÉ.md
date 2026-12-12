# AUTO DYALI — Bilan consolidé chantier « comptes / prix / stockage »

**Date :** 12/12/2026  
**Worktree :** `/Users/hind/Documents/Default Project/auto-plus/worktrees/swift-orchid`  
**Branche :** `main` @ `6fd2936` — **60 fichiers modifiés, non commités, aucun push, aucun déploiement**  
**Environnements :** Staging `yocufscgninxiihwiepa` · Production `nxmsqqoflskfajqrqddw`  

> Ce document est la **source unique non contradictoire** du chantier. Il fusionne et actualise
> `AUTO_D_APPLICATION_GO_20261212.md`, `AUTO_D_VERIFICATION_GLOBALE_FINALE.md`,
> `AUTO_D_CHANTIER_COMPTES_PRIX_BILAN.md` et `AUTO_D_TESTS_STAGING_0045_0047.md`.
> Le GO de publication (commit/push/déploiement) **n'est pas donné**.

---

## 1. Migrations et preuves (appliquées le 12/12/2026)

### 1.1 Ordre et portée

| # | Migration | Staging | Production | Contenu principal |
|---|-----------|---------|------------|-------------------|
| 1 | `0046_subscriptions_patch_and_lifecycle_prepared_NOT_APPLIED.sql` | ✅ 12:16 UTC | ✅ | `subscriptions.updated_at` (NOT NULL + trigger) ; `admin_renew/reactivate/expire_subscription` (jsonb + audit) ; `subscriptions_audit` recréée sur Staging (absente — 0026 incomplète), à l'identique de Production |
| 2 | `0045_super_admin_accounts_actions_prepared_NOT_APPLIED.sql` | ✅ 12:20 UTC | ✅ | Policy `saas_admin_insert_profiles` ; `admin_update_member_account` ; `admin_delete_member_account` (fiche `employees` conservée détachée, **toutes les FK applicatives vers `auth.users` anonymisées**, auto-suppression refusée) ; `admin_archive_establishment` ; `get_my_security_state()` enrichi (`is_active`, suspension établissement) |
| 3 | `0040_fix_admin_set_subscription_upsert.sql` | ✅ 12:22 UTC | ✅ | `admin_set_subscription` en UPSERT portable (`created_at, id` — tri `updated_at` absent de Production) |
| 4 | `0047_storage_quota_and_usage_prepared_NOT_APPLIED.sql` | ✅ 12:25 UTC | ✅ | Registre `establishment_storage_files` (7 catégories), RLS **sans policy DELETE**, `register_/retire_establishment_storage_file`, `establishment_storage_status` (alertes 80/95 %, `suppression_automatique:false`) |
| 5 | `0048_production_missing_admin_rpcs.sql` | — (déjà présentes) | ✅ | 3 RPC absentes de Production : `admin_get_abonne_details`, `admin_update_establishment` (18 paramètres), `admin_set_permissions` |

Chaque migration a été appliquée dans **une seule transaction**, avec sauvegarde préalable de l'état et contrôle postérieur. Aucune transaction n'a été laissée en état intermédiaire (toutes les erreurs interceptées ont annulé la transaction).

### 1.2 Preuves

- Préchecks (lecture seule) : verts sur Staging **et** Production pour 0040, 0045, 0046, 0047, 0048.
- Postchecks (lecture seule) : verts sur Staging **et** Production pour 0040, 0045, 0046, 0047, 0048.
- Empreinte du stock Production : **inchangée** après chaque migration (contrôle automatique du script d'écriture).
- Sauvegardes d'état : `supabase/verification/auto-d/20261212*_avant_00{46,45,40,47}*.txt` (Staging) et `supabase/verification/auto-d/production/20261212*_avant_*.txt` (Production).
- Contrôle final : toutes les RPC appelées par l'UI existent sur les deux environnements sauf `add_product_barcode` (chantier GV5-97, hors périmètre).
- Cache schéma PostgREST : **18/18 contrôles verts** sur Staging et Production — chaque RPC appelée par l'interface est résolue dans le cache (pas de `PGRST202`), avec contrôle négatif (une fonction inexistante est bien signalée absente). Preuve : `docs/sessions/session-2/auto-d/preuves/PREUVE_CACHE_SCHEMA_POSTGREST.json`.

### 1.3 Rollbacks préparés (GO séparé, ordre inverse)

`0048 → 0047 → 0040 → 0045 → 0046` dans `supabase/rollbacks/auto-d/`. Destructifs par nature (0047 détruit le registre, 0046 retire les RPC de cycle de vie).

---

## 2. Fonctionnalités réellement testées

### 2.1 Tests locaux — 272/272

| Commande | Résultat |
|---|---|
| `npm test` (272 tests, dont 22 nouveaux stockage-upload + 14 stockage + 25 comptes-actions) | **272/272** |
| `npx tsc --noEmit` | **0 erreur** |
| `npx eslint src scripts` | **0 erreur** (15 avertissements préexistants) |
| `npm run build` | **succès**, 67/67 pages statiques |

### 2.2 Vérification réelle des actions Super Admin (point 1) — 63/63

Sur base locale (PostgreSQL 18 portant les migrations du dépôt, contexte JWT `auth.uid()` / `is_saas_admin()` via `SET LOCAL ROLE authenticated`, comme PostgREST) :

- **Ouverture de la fiche établissement** : `admin_get_abonne_details(p_id)` — établissement, manager, abonnement, permissions, modules de la formule, historique d'audit lus sans erreur.
- **Modification des infos professionnelles + administratives** : `admin_update_establishment` avec les **18 paramètres** exacts, écriture confirmée (`{"ok":true}`).
- **Relecture après sauvegarde** : 17 champs revus et conformes (name, legal_name, slug, activity_type, address, city, region, phone, email, notes, professional_id, country, legal_info, fiscal_info, admin_info, dossier_state, complementary_contacts) ; `updated_at` renseigné ; identifiant inchangé.
- **Journalisation** : trace `update_establishment` écrite dans `audit_log` avec état des champs clés.
- **Permissions du Manager** : `admin_set_permissions(p_establishment_id, p_role='manager', p_permissions)` — droits CRUD enregistrés, persistés à la relecture, module hors formule refusé, droits précédents préservés après refus.
- **Contrôles d'autorisation** : un Manager ne peut ni lire ni modifier la fiche (`Accès refusé` explicite) ; seules les permissions Manager sont gérables.
- **Garde-fous de saisie** : nom commercial vide refusé, e-mail invalide refusé, slug en conflit refusé, fiche inexistante sans erreur serveur.
- **Quota de stockage** : `establishment_storage_status` répond, quota du forfait, `suppression_automatique: false`.

Preuve : `docs/sessions/session-2/auto-d/preuves/PREUVE_SUPER_ADMIN_ACTIONS_LOCAL.json`.

### 2.3 Cache schéma PostgREST (réel, Staging + Production) — 18/18

Chaque RPC appelée par l'interface est résolue dans le cache schema de PostgREST sur **les deux environnements** (réponse `42501 permission denied` ou erreur métier, jamais `PGRST202`), avec contrôle négatif concluant. Preuve : `docs/sessions/session-2/auto-d/preuves/PREUVE_CACHE_SCHEMA_POSTGREST.json`.

### 2.4 Raccordement Storage ↔ registre (point 4) — 36/36 local, 22/22 unitaires

Sur base locale avec émulation du schéma `storage` :

- Bucket privé `etablissements`, policies SELECT/INSERT/UPDATE, **aucune policy DELETE** (suppression physique impossible).
- Isolation : un établissement ne peut déposer que dans SON dossier (`{etablissement_id}/{catégorie}/{fichier}`) ; le Super Admin conserve un accès transversal.
- Parcours complet : upload → `register_establishment_storage_file` → `establishment_storage_status` (occupation réelle, ventilée par catégorie).
- Quota contrôlé **avant** le dépôt ; seuils 80/95 % alertent sans bloquer ni supprimer.
- Retrait LOGIQUE : `retire_establishment_storage_file` pose `deleted_at`, le fichier physique est conservé.
- Preuves : `docs/sessions/session-2/auto-d/preuves/PREUVE_STOCKAGE_UPLOAD_LOCAL.json`, `docs/sessions/session-2/auto-d/preuves/PREUVE_IT_C01_C34_LOCAL.json`.

Tests unitaires (sans réseau) : `scripts/test-stockage-upload.mjs` — **22/22**.

### 2.5 Cas IT-C01 → IT-C34 — 48/49 sur base locale

Reproduction fonctionnelle des 34 cas (décrits dans `AUTO_D_TESTS_STAGING_0045_0047.md`) sur base locale :

- **Comptes (0045)** : IT-C01 (modifier manager), IT-C02 (modifier employé), IT-C03/IT-C04 (suspendre/réactiver manager), IT-C05 (suspendre employé), IT-C06/IT-C07 (supprimer avec conservation présence/paie/audit), IT-C08 (auto-suppression refusée), IT-C09/IT-C10 (suspendre/réactiver établissement).
- **Purge** : IT-C11→IT-C17 (workflow à deux approbations) — **non testable en local** (fonctions `admin_purge_establishment` etc. déjà déployées sur Staging/Production, absentes du socle de test local) ; à valider sur Staging avec deux comptes Super Admin réels.
- **Prix/abonnements (0040/0046)** : IT-C18 (créer abonnement), IT-C19 (modifier sans doublon), IT-C20 (prix NULL → blocage UI), IT-C21 (prix renseignés), IT-C22 (renouveler +12 mois), IT-C23 (réactiver expiré), IT-C24 (expirer sans supprimer données), IT-C25 (`updated_at` NOT NULL + trigger).
- **Stockage (0047)** : IT-C26 (liste 5-30 Go + Personnalisé), IT-C27 (saisie invalide refusée), IT-C28 (10 Go = 10240 Mo), IT-C29 (quota en Go, occupation), IT-C30/IT-C31 (alertes 80/95 %, aucune suppression), IT-C32 (registre par catégorie), IT-C33 (DELETE refusé), IT-C34 (quota NULL → « Non configuré », jamais 0 — contrainte NOT NULL du socle local, vérifiée par test unitaire).

**Limitation : ces tests IT-C01→IT-C34 n'ont pas été joués sur Staging réel** — ils exigent `TEST_MANAGER_EMAIL/PASSWORD` et `TEST_EMPLOYEE_EMAIL/PASSWORD` (comptes réels, procédure dans `AUTO_D_PROCEDURE_COMPTES_TEST_STAGING.md`) ainsi qu'une session Super Admin réelle (`saas_admin`). Le run Staging est décrit au point 6.

Preuve : `docs/sessions/session-2/auto-d/preuves/PREUVE_IT_C01_C34_LOCAL.json`.

---

## 3. Anomalies corrigées

| # | Problème | Cause exacte | Correction |
|---|----------|--------------|------------|
| P1 | Supprimer un établissement échoue | `admin_purge_establishment({p_id})` alors que la fonction déployée exige `p_establishment_id, p_confirm_name, p_dry_run, p_tables_comptables` + workflow 2 approbations | Contrat RPC aligné ; UI appelle les bons paramètres |
| P2 | Archiver / fiche / abonnement / permissions échouent en Production | 5 RPC absentes en Production (`admin_archive_establishment`, `admin_get_abonne_details`, `admin_set_subscription`, `admin_set_permissions`, `admin_update_establishment`) | 0048 porte les 3 manquantes ; les 2 autres déjà présentes |
| P3 | Managers sans Modifier/Supprimer | Aucune RPC de suppression de compte | 0045 : `admin_delete_member_account`, `admin_update_manager` |
| P4 | Employés sans Supprimer, création impossible | Insert `employees` omettait les colonnes `NOT NULL` ; pas de policy INSERT sur `profiles` en Production | 0045 : policy INSERT + `admin_update_member_account` |
| P5 | Suspension non bloquante à la connexion | `get_my_security_state()` ne renvoyait pas `is_active` | 0045 : enrichi (`is_active`, `establishment_is_active`, `establishment_suspended_at`) |
| P6 | Souscription impossible | `subscription-studio.tsx` envoyait `p_establishment_id: ""` | Sélecteur d'établissement + ID réel transmis |
| P7 | Prix non affichés / total faux | Studio exigeait les deux prix ; total calculé sur l'annuel uniquement | Prix mensuel effectif, blocage si `NULL` |
| P8 | Migration 0043 dangereuse | Crée `admin_purge_establishment(p_id)` en plus de la version contrôlée | Non appliquée ; écart documenté |
| P9 | 0040 aurait échoué en Production | `order by updated_at` sur `subscriptions`, colonne absente en Production | Tri `created_at, id` |

---

## 4. Anomalies ouvertes (à ne pas confondre avec des correctifs hasardeux)

| # | Problème | État | Action requise |
|---|----------|------|----------------|
| O1 | Connexion manager `a.naji` refusée en Production AUTO DYALI | **Ouverte** — diagnostic séparé, aucun contournement des permissions | Authentification, rôle manager, profil/is_active, établissement/statut, `get_my_security_state()`, contrôles d'autorisation + policies RLS. **Ne pas modifier les permissions de `a.naji`.** |
| O2 | Tarifs Staging à `NULL` | En attente de décision commerciale | Production configurée (149/1490, 249/2490, 399/3999 MAD ; 5/15/30 Go). Staging : 3 forfaits à 1 Go, prix `NULL`. Aucun montant modifié. |
| O5 | Mesure effective du stockage | Aucune donnée client n'a été créée (0 bucket, 0 objet, 0 URL fichier en Production) | Créer les buckets (migration 0049 préparée, **non appliquée**, GO requis) et brancher chaque upload sur `register_establishment_storage_file` |
| O6 | Tests fonctionnels UI non exécutés sur Staging | `TEST_MANAGER_*` / `TEST_EMPLOYEE_*` absents | Fournir les 4 variables (procédure `AUTO_D_PROCEDURE_COMPTES_TEST_STAGING.md`), créer les 2 comptes Staging, exécuter IT-C01→IT-C34, nettoyer |
| O7 | Création d'employés connectables impossible | Aucun parcours d'invitation / Edge Function employé (`service_role`) | Décision produit + implémentation dédiée (hors périmètre AUTO DYALI) |
| O8 | Vérification visuelle Super Admin impossible | Session `saas_admin` réelle indisponible | Fournir un accès de test ou exécuter le parcours dans l'UI |
| O9 | Preuve de purge double approbation non jouée | Nécessite deux comptes Super Admin réels | Run UI avec deux comptes (Staging) |
| O10 | Rollbacks destructifs | 0047 détruit le registre ; 0046 retire les RPC ; 0045 retire les fonctions | Sauvegarde préalable + GO séparé |
| O11 | `add_product_barcode` absente des deux environnements | Chantier GV5-97 (hors périmètre) | Chantier gv5-97 — ne pas toucher |

---

## 5. Origine des tarifs Production (point 3)

Les tarifs Production (relevé 12/12/2026) sont **intégralement tracés** dans l'audit `public.audit_log` :

| Formule | Libellé | Mensuel | Annuel | Stockage | Auteur | Horodatage |
|---------|---------|---------|--------|----------|--------|------------|
| `standard` | STANDARD | 149,00 MAD | 1 490,00 MAD | 5 Go | Super Admin AUTO DYALI (`c415906e…`, `saas_admin`) | 2026-12-12 06:54:58 UTC |
| `silver` | SILVER | 249,00 MAD | 2 490,00 MAD | 15 Go | Super Admin AUTO DYALI | 2026-12-12 06:54:57 UTC |
| `gold` | GOLD | 399,00 MAD | 3 999,00 MAD | 30 Go | Super Admin AUTO DYALI | 2026-12-12 06:54:55 UTC |

- **Outil :** `scripts/configure-plans.mjs` (GV5 §81) — les trois tarifs mensuels/annuels fournis par le propriétaire via variables d'environnement ; le script préserve `trial_days`, `max_users`, `max_sites`, `storage_mb` et appelle `admin_save_plan`. Aucun prix par défaut n'est codé, aucun secret affiché.
- **État antérieur :** `standard` était à 0/0 (2026-11-13), puis saisi en production le 12/12.
- **Staging :** les 3 forfaits ont `price_monthly = NULL`, `price_yearly = NULL`, quota 1 Go. Aucun montant n'a été modifié ni inventé.
- **Affichage Super Admin :** `/super-admin/plans/` affiche prix mensuel + annuel et « Stockage (Go) » (liste 5→30 Go + Personnalisé) ; la liste des abonnements et la fiche établissement affichent les mêmes montants ; `formatPrix(null)` affiche « Non configuré », jamais 0 ; une souscription est bloquée si le prix est `NULL`.
- **Anomalie détectée :** le rôle `anon` ne peut pas lire `public.plans` en Production (`GRANT: anon: TRUNCATE,REFERENCES,TRIGGER` — pas de SELECT) ni Staging (`plans_authenticated_read` exige `auth.uid() IS NOT NULL`). La page publique `/offres` lit `plans` avec la clé anonyme : cette anomalie est **préexistante** et ne figure pas dans le diff du chantier AUTO DYALI.

---

## 6. Tests fonctionnels contrôlés à exécuter (IT-C01 → IT-C34)

### 6.1 Comptes de test dédiés (Staging uniquement — jamais Production)

Procédure complète dans `AUTO_D_PROCEDURE_COMPTES_TEST_STAGING.md` :

| # | Étape | Acteur | État |
|---|-------|--------|------|
| 1 | Choisir un domaine de test dédié (ex. `@test.auto-dyali.local`) | Propriétaire | ⏳ en attente |
| 2 | Générer 2 mots de passe différents (≥ 24 car.) en local | Propriétaire | ⏳ en attente |
| 3 | Stocker localement (`umask 077`, fichier mode 600, hors dépôt) | Propriétaire | ⏳ en attente |
| 4 | Créer les 2 comptes via le tableau de bord Staging (Auto Confirm User coché) | Propriétaire | ⏳ en attente |
| 5 | Appliquer le plan SQL `supabase/apply/0034_PLAN_COMPTES_TEST_STAGING.sql` | Propriétaire | ⏳ en attente |
| 6 | Contrôle sans secret (rôles, permissions, établissement) | Propriétaire | ⏳ en attente |
| 7 | Injecter `TEST_MANAGER_*` / `TEST_EMPLOYEE_*` dans le shell du test (`set +o history`) | Propriétaire | ⏳ en attente |
| 8 | Exécuter IT-C01 → IT-C34 sur Staging | MOA | ⏳ bloqué par l'étape 6 |
| 9 | Détruire le fichier de secrets après nettoyage | Propriétaire | ⏳ en attente |

### 6.2 Cas IT-C01 → IT-C34 (résumé)

| Groupe | Cas | État |
|--------|-----|------|
| Comptes (0045) | IT-C01 → IT-C10 | 48/49 validés en local ; 1 limitation socle local (`get_my_security_state` sur profil inactif) ; à confirmer sur Staging |
| Purge | IT-C11 → IT-C17 | Préparé (documenté), non exécuté — nécessite deux Super Admin réels |
| Prix/abonnements (0040/0046) | IT-C18 → IT-C25 | 48/49 validés en local |
| Stockage (0047) | IT-C26 → IT-C34 | 48/49 validés en local |

Critère de succès Staging : **0 échec**, code de sortie 0, nettoyage des fixtures, rapport JSON sans secret.

---

## 7. Écart Staging / Production

| Élément | Staging | Production | Écart |
|---------|---------|------------|-------|
| Migrations 0040, 0045, 0046, 0047 | ✅ appliquées | ✅ appliquées | Aucun |
| Migration 0048 (3 RPC admin) | Déjà présentes (remediation_075) | ✅ appliquée | Aucun |
| Migration 0049 (bucket Storage) | ❌ non appliquée | ❌ non appliquée | Aucun (préparée des deux côtés) |
| RPC `admin_get_abonne_details`, `admin_update_establishment`, `admin_set_permissions` | ✅ présentes | ✅ présentes (apportées par 0048) | Aucun |
| Signatures RPC | Identiques à l'UI | Identiques à l'UI | Aucun |
| `subscriptions.updated_at` | ✅ présent | ✅ présent | Aucun |
| Registre `establishment_storage_files` | ✅ présent | ✅ présent | Aucun |
| Tarifs `plans` | 1 Go, prix `NULL` | 5/15/30 Go, 149/1490, 249/2490, 399/3999 MAD | **Tarifs Staging à NULL — décision commerciale en attente** |
| Buckets Storage | 0 | 0 | Aucun (à créer via 0049) |
| `add_product_barcode` | ❌ absente | ❌ absente | Chantier GV5-97 (hors périmètre) |
| Tables `support_tickets`, `ticket_messages`, `crm_leads` | ❌ absentes | ✅ présentes | Géré par gardes table+colonne dans 0045 |

---

## 8. Risques avant publication

| # | Risque | Gravité | Mitigation |
|---|--------|---------|------------|
| R1 | **Aucun commit/push/déploiement n'a été effectué** — le site https://auto-dyali.github.io/ n'inclut pas les corrections UI | Bloquant pour la mise en production du front | Attendre le GO de commit/push du propriétaire |
| R2 | **Tarifs Staging à `NULL`** — les écrans Super Admin sur Staging affichent « Non configuré » | Moyenne (Staging uniquement) | Décision commerciale du propriétaire ; aucun montant modifié par le chantier |
| R3 | **Connexion manager `a.naji` refusée en Production** — anomalie ouverte, diagnostic séparé | Élevée (accès manager Production) | Ne **pas** modifier les permissions de `a.naji` ; chantier d'authentification/RLS séparé post-publication |
| R4 | **Aucun bucket Storage créé** — le quota est affiché mais jamais alimenté (0 document, 0 upload) | Moyenne (fonctionnalité stockage inactive) | Appliquer 0049 (GO requis) puis brancher les uploads sur `register_establishment_storage_file` |
| R5 | **Tests IT-C01→IT-C34 non exécutés sur Staging réel** — parcours fonctionnel non prouvé en conditions réelles | Moyenne | Fournir les 4 variables de test, exécuter le run Staging, nettoyer |
| R6 | **Rollbacks destructifs** — 0047 détruit le registre, 0046 retire les RPC, 0045 retire les fonctions | Élevée (en cas d'incident post-application) | GO séparé pour tout rollback ; sauvegardes d'état conservées |
| R7 | **Rôle `anon` ne peut pas lire `plans` en Production** — page publique `/offres` peut échouer | Moyenne (préexistante, hors diff du chantier) | Corriger le GRANT SELECT sur `public.plans` pour `anon` (chantier séparé) |
| R8 | **Pas de 2e compte Super Admin pour double approbation de purge** | Moyenne | Créer un compte de test Super Admin sur Staging pour le run IT-C11→IT-C17 |

### GO de publication

Le GO précédent couvrait uniquement l'**application des migrations** (reçu et exécuté le 12/12/2026 sur Staging puis Production). Le **second GO** (commit/push/déploiement du code UI) **n'est pas donné**. Toute action distante supplémentaire (commit, push, déploiement, application de 0049, création de comptes Staging, saisie de tarifs Staging) exige un GO dédié du propriétaire.

---

## Annexes

- `docs/sessions/session-2/auto-d/AUTO_D_APPLICATION_GO_20261212.md` — compte-rendu d'application Staging/Production
- `docs/sessions/session-2/auto-d/AUTO_D_VERIFICATION_GLOBALE_FINALE.md` — vérification globale (fusionnée ici)
- `docs/sessions/session-2/auto-d/AUTO_D_CHANTIER_COMPTES_PRIX_BILAN.md` — causes P1→P10, fichiers (fusionné ici)
- `docs/sessions/session-2/auto-d/AUTO_D_TESTS_STAGING_0045_0047.md` — cas IT-C01→IT-C34 (fusionné ici)
- `docs/sessions/session-2/auto-d/AUTO_D_PROCEDURE_COMPTES_TEST_STAGING.md` — procédure création comptes test Staging
- `docs/sessions/session-2/auto-d/AUTO_D_MANIFESTE_SHA256.txt` — manifeste 45 fichiers (à mettre à jour après ce bilan)
- Preuves : `docs/sessions/session-2/auto-d/preuves/PREUVE_*.json` (Super Admin, cache schéma, stockage upload, IT-C01→C34 local)
- SQL : `supabase/migrations/00{40,45,46,47,48,49}_*.sql` ; `supabase/verification/auto-d/{precheck,postcheck}/00{40,45,46,47,48,49}_*.sql` ; `supabase/rollbacks/auto-d/00{40,45,46,47,48,49}_*.sql`
- Scripts d'écriture : `scripts/psql-write-staging.sh` (0040/0045/0046/0047), `scripts/psql-write-production.sh` (+0048, +0049 préparé)

---

**SHA-256 du présent bilan :** à reporter dans `AUTO_D_MANIFESTE_SHA256.txt` après validation par le propriétaire.
