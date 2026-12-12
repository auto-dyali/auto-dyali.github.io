# AUTO DYALI — Chantier « comptes, actions et prix » — bilan local

**Date** : 12/12/2026  
**Worktree** : `/Users/hind/Documents/Default Project/auto-plus/worktrees/swift-orchid`  
**Branche** : `main` @ `6fd2936` (correctif double menu déjà déployé)  
**Portée** : espace Super Admin AUTO DYALI uniquement. Aucune écriture distante, aucun commit, push, merge ni déploiement.

---

## 1. État initial constaté

### 1.1 Actions réellement disponibles

| Écran | Actions visibles avant | Backend réel | Verdict |
|---|---|---|---|
| `/super-admin/entreprises` | Consulter, Modifier, Identifiants, Renouveler, Suspendre/Réactiver, Archiver/Restaurer, Supprimer (si archivé) | Mélange de RPC présentes et absentes en Production | Suppression cassée (mauvais contrat), archivage absent en prod |
| `/super-admin/managers` | Désactiver / Réactiver uniquement | `profiles.update` direct + `audit_log.insert` côté client | Pas de Modifier ni Supprimer, pas de garde serveur |
| `/super-admin/employes` | Modifier, Désactiver / Réactiver | `profiles.update` + `employees.insert` directs | Pas de Supprimer, création cassée |
| `/super-admin/souscription` | Studio de souscription | `admin_set_subscription` | Échec systématique (`p_establishment_id: ""`) |
| `/super-admin/abonnements` | Cycle de vie | RPC 0026 | Aucun prix affiché |

### 1.2 Preuves read-only (Production `nxmsqqoflskfajqrqddw`, Staging `yocufscgninxiihwiepa`)

- **RPC absentes en Production** : `admin_set_subscription`, `admin_set_permissions`, `admin_get_abonne_details`, `admin_update_establishment`, `admin_archive_establishment`.
- **RPC présentes en Staging** : les cinq ci-dessus existent.
- **Purge** : Production et Staging exposent uniquement
  `admin_purge_establishment(p_establishment_id, p_confirm_name, p_dry_run, p_tables_comptables)`.
  L’interface appelait `p_id` → fonction introuvable.
- **Prix** :
  - Production : `standard = 0.00`, `silver = NULL`, `gold = NULL`.
  - Staging : les trois forfaits sont `NULL`.
  - Aucun tarif commercial réel n’existe dans le dépôt, les rapports ou la base.
- **Policies `profiles`** : Production possède `UPDATE` mais **pas** `INSERT` (Staging l’a).
- **`employees`** : `establishment_id`, `full_name`, `code`, `job_title`, `weekly_hours`, `active_permanent` sont `NOT NULL`.
- **Connexion** : `get_my_security_state()` ne renvoyait ni `is_active` ni l’état de l’établissement.
- **RLS** : `current_establishment_id()` vérifie déjà `profiles.is_active`, `establishments.is_active` et `suspended_at` : les données sont bloquées, mais la connexion elle-même restait acceptée.
- **Écart de schéma Production/Staging** : `public.subscriptions` n’a **pas** `updated_at` en Production alors qu’il existe en Staging. La migration 0040 triait sur cette colonne : elle aurait échoué en Production.
- **Dépendances de suppression** : `employees.profile_id` est `ON DELETE SET NULL`, `attendance.employee_id` est `ON DELETE CASCADE`, et `subscriptions_audit.actor_id` référence `auth.users` **sans** `ON DELETE`. Supprimer la fiche employé effacerait l’historique de présence ; supprimer l’utilisateur Auth échouerait dès qu’une trace d’abonnement existe.

---

## 2. Causes exactes

| # | Problème | Cause exacte |
|---|---|---|
| P1 | Supprimer un établissement échoue | Appel `admin_purge_establishment({ p_id })`, alors que la fonction déployée exige `p_establishment_id`, `p_confirm_name`, `p_dry_run` et un workflow à deux approbations. |
| P2 | Archiver / ouvrir une fiche / modifier un abonnement / enregistrer des permissions échoue en Production | Les RPC `admin_archive_establishment`, `admin_get_abonne_details`, `admin_set_subscription`, `admin_set_permissions`, `admin_update_establishment` n’ont jamais été appliquées en Production (elles existent en Staging). |
| P3 | Managers sans Modifier/Supprimer | L’écran ne proposait qu’une bascule `profiles.is_active` ; aucune RPC de suppression de compte n’existait. |
| P4 | Employés sans Supprimer, création impossible | Aucune RPC de suppression ; l’insert `employees` omettait les colonnes `NOT NULL` ; Production n’a pas de policy `INSERT` sur `profiles`. |
| P5 | Suspension non bloquante à la connexion | `get_my_security_state()` ne renvoyait pas `is_active` ; la page de connexion ne contrôlait donc que le mot de passe. |
| P6 | Souscription impossible | `subscription-studio.tsx` envoyait `p_establishment_id: ""`. |
| P7 | Prix non affichés / total faux | Le studio exigeait **les deux** prix (mensuel et annuel) et calculait le total uniquement sur l’annuel ; la liste des abonnements n’affichait aucun prix. |
| P8 | Migration 0043 dangereuse si appliquée | Elle crée `admin_purge_establishment(p_id)` en plus de la version contrôlée déjà déployée → surcharge non sécurisée. |
| P9 | 0040 aurait échoué en Production | `select … order by updated_at` sur `public.subscriptions`, colonne absente en Production. Remplacé par `created_at, id`. |
| P10 | Suppression destructive / bloquée | Supprimer la fiche `employees` cascade sur `attendance` (perte d’historique) ; supprimer `auth.users` échoue si `subscriptions_audit.actor_id` pointe dessus (FK sans `ON DELETE`). |

---

## 3. Fichiers corrigés (local, non commité)

| Fichier | Correction |
|---|---|
| `src/lib/comptes-actions.ts` | **Nouveau.** Actions par compte, confirmation du nom, traduction d’erreurs RPC, formatage des prix, calcul mensuel/annuel, blocage sans prix. |
| `src/app/super-admin/managers/page.tsx` | Menu Actions (Modifier / Suspendre / Réactiver / Supprimer), édition via `admin_update_manager`, suppression via `admin_delete_member_account`, modales de confirmation. Plus d’écriture directe dans `profiles`. |
| `src/app/super-admin/employes/page.tsx` | Même menu, suppression définitive, mise à jour via `admin_update_member_account` (repli local explicite tant que 0045 n’est pas appliquée), création réparée (colonnes `NOT NULL`), établissement obligatoire, limite « pas d’identifiants Auth » affichée. |
| `src/app/super-admin/entreprises/page.tsx` | Purge réelle : dry-run, inventaire, recopie du nom, demande + première approbation, panneau « seconde validation » + « finaliser », reprise d’une demande par UUID. Messages d’erreur traduits. |
| `src/components/subscription-studio.tsx` | Sélecteur d’établissement, envoi de `p_establishment_id` réel, calcul du total sur le prix mensuel effectif, blocage si prix `NULL`. |
| `src/app/super-admin/abonnements/page.tsx` | Colonne « Prix mensuel » alimentée par `plans`, export CSV avec prix. |
| `src/app/connexion/page.tsx` | Refus de connexion si `is_active = false` ou établissement suspendu. |
| `src/components/shell-app.tsx` | Déconnexion des sessions déjà ouvertes d’un compte suspendu. |
| `src/components/super-admin-guard.tsx` | Refus du shell Super Admin si le profil est inactif. |
| `src/components/abonne-workspace.tsx` | Erreurs RPC traduites ; prix réels et quota/usage stockage dans la fiche ; `rpcVoid` corrige la confusion `void ≠ échec`. |
| `src/lib/stockage.ts` | **Nouveau.** Liste 5→30 Go, conversion Go↔Mo, validation, formatage, seuils 80/95 %, catégories couvertes. Aucune suppression automatique. |
| `src/app/super-admin/plans/page.tsx` | « Stockage (Mo) » → « Stockage (Go) » : liste 5→30 Go + « Personnalisé », validation positive, enregistrement en Mo. |
| `src/app/offres/page.tsx` | Quota affiché en Go (`formaterQuotaMo`), plus de « Mo ». |
| `src/app/super-admin/parametres/page.tsx` | Colonne stockage en Go. |
| `src/app/super-admin/garages/page.tsx` | Stockage du forfait en Go. |
| `src/app/super-admin/sauvegarde/page.tsx` | Export CSV « Stockage (Go) ». |
| `src/components/subscription-studio.tsx` | Bloc « Stockage (Go) » dans le récapitulatif du forfait. |
| `src/app/super-admin/entreprises/page.tsx` | Reprise d’une demande de purge interrompue par UUID (`admin_get_establishment_purge_request`), statut et approbations réels affichés. |
| `scripts/psql-write-staging.sh` | Liste blanche étendue à 0040, 0045, 0046, 0047 (application toujours soumise à `--go`). |
| `package.json` | Ajout de `scripts/test-comptes-actions.mjs` et `scripts/test-stockage.mjs` à `npm test`. |
| `scripts/test-comptes-actions.mjs` | **Nouveau.** 25 tests unitaires + statiques. |
| `scripts/test-stockage.mjs` | **Nouveau.** 14 tests stockage (liste, conversion, validation, seuils, câblage, SQL). |
| `supabase/migrations/0045_super_admin_accounts_actions_prepared_NOT_APPLIED.sql` | **Nouveau.** SQL préparé (voir §4). |
| `supabase/migrations/0046_subscriptions_patch_and_lifecycle_prepared_NOT_APPLIED.sql` | **Nouveau.** `updated_at` + trigger + renew/reactivate/expire portables (voir §4bis). |
| `supabase/migrations/0047_storage_quota_and_usage_prepared_NOT_APPLIED.sql` | **Nouveau.** Registre de fichiers, RLS sans DELETE, usage, alertes 80/95 % (voir §4bis). |
| `supabase/verification/auto-d/{precheck,postcheck}/*.sql` | **Nouveau.** Préchecks/postchecks lecture seule pour 0040, 0045, 0046, 0047. |
| `supabase/rollbacks/auto-d/*.sql` | **Nouveau.** Rollbacks 0040, 0045, 0046, 0047 (écriture, GO séparé). |
| `supabase/migrations/0040_fix_admin_set_subscription_upsert.sql` | Tri final rendu portable (`created_at, id` au lieu de `updated_at`, absent de `subscriptions` en Production). |

---

## 4. SQL préparé — `0045_super_admin_accounts_actions_prepared_NOT_APPLIED.sql`

**Statut : NON APPLIQUÉ.** Contenu :

1. `get_my_security_state()` enrichi : `is_active`, `establishment_is_active`, `establishment_suspended_at`.
2. Policy `saas_admin_insert_profiles` (INSERT) — manquante en Production.
3. `admin_archive_establishment(p_id, p_archive)` — manquante en Production.
4. `admin_update_member_account(...)` — modification d’un profil employé + fiche `employees`, journalisée.
5. `admin_delete_member_account(p_profile_id)` — suppression définitive :
   - Super Admin authentifié uniquement ;
   - auto-suppression refusée ;
   - snapshot d’audit conservé ;
   - fiche `employees` **conservée** mais détachée (`profile_id = NULL`) : l’historique de présence/paie n’est pas détruit ;
   - `subscriptions_audit.actor_id` **et toutes les références applicatives à `auth.users`** (`audit_log`, `stock_movements`, `payments`, `cash_sessions`, `expenses`, `invitations`, `support_tickets`, `ticket_messages`, `crm_leads`, `inventory_counts`, `onboarding_requests`) anonymisées (lignes conservées, auteur mis à NULL) : sans cela, `delete from auth.users` échoue car toutes ces FK sont en `NO ACTION` ;
   - suppression du profil et de `auth.users` ;
   - retour JSON avec compteurs (`fiches_employees_conservees`, `traces_abonnement_anonymisees`).
6. Retrait conditionnel de la surcharge `admin_purge_establishment(uuid)` si le workflow contrôlé existe.
7. Bloc de vérification final.

### Ordre d’application proposé (à valider)

```text
1. supabase/migrations/0045_super_admin_accounts_actions_prepared_NOT_APPLIED.sql
2. supabase/migrations/0040_fix_admin_set_subscription_upsert.sql
3. supabase/security/remediation_075/001_workspace_rpcs.sql
4. supabase/security/remediation_075/002_admin_fields.sql
```

> `0043_archive_purge_etablissements.sql` **ne doit pas être appliquée telle quelle** : sa section purge créerait une surcharge non sécurisée. La fonction d’archivage est reprise dans 0045.

> `0040` a été corrigé localement avant application : le tri final utilise `created_at, id` (portable Production/Staging) au lieu de `updated_at` (absent en Production).

---

## 4bis. SQL préparé — cycle de vie (0046) et stockage (0047)

**Statut : NON APPLIQUÉS.**

### `0046_subscriptions_patch_and_lifecycle_prepared_NOT_APPLIED.sql`

Constats read-only qui motivent la migration :

- Production : `public.subscriptions` n’a **pas** `updated_at`, alors que
  `admin_renew_subscription` / `admin_reactivate_subscription` /
  `admin_expire_subscription` l’écrivent → échec runtime
  (`column updated_at does not exist`).
- Staging : `admin_expire_subscription` et `admin_reactivate_subscription`
  sont **absentes** (migration 0026 incomplète).

Contenu :

1. `alter table … add column if not exists updated_at` + remplissage +
   `NOT NULL` + défaut `now()`.
2. Trigger `subscriptions_touch_updated_at`.
3. `admin_renew_subscription` (1→120 mois), `admin_reactivate_subscription`,
   `admin_expire_subscription` réécrites en `jsonb`, avec garde
   `is_saas_admin()`, `for update`, audit `subscriptions_audit` + `audit_log`.
4. **Aucune suppression de donnée métier** : expiration = statut + suspension,
   pas d’effacement.
5. Bloc de vérification final.

> Le retour passe de `void` à `jsonb` : `drop function` est nécessaire avant
> `create`. Le rollback 0046 retire les trois RPC (renouveler/réactiver/expirer
> ne fonctionnera plus) — à n’utiliser qu’après sauvegarde.

### `0047_storage_quota_and_usage_prepared_NOT_APPLIED.sql`

Contenu :

1. Table `public.establishment_storage_files` : `establishment_id`,
   `category` (7 catégories contraintes), `bucket_id`, `object_path`,
   `size_bytes`, `uploaded_by`, `created_at`, `deleted_at`
   (`unique (bucket_id, object_path)`).
2. RLS : policies SELECT / INSERT / UPDATE uniquement — **aucune policy
   DELETE**, privilège DELETE retiré à `authenticated`.
3. `register_establishment_storage_file(...)` : enregistre un fichier
   **réellement uploadé** (taille en octets), jamais deviné.
4. `retire_establishment_storage_file(...)` : retrait **logique** explicite
   (`deleted_at`), aucun effacement physique automatique.
5. `establishment_storage_used_bytes(...)` : somme réelle par établissement.
6. `establishment_storage_status(...)` : quota `plans.storage_mb`, occupation,
   pourcentage, alertes `alerte_80` / `alerte_95`, `suppression_automatique:false`.
7. Bloc de vérification : échoue si une policy DELETE apparaît.

Catégories couvertes : photos véhicules / avant-après, documents clients,
devis + PDF, factures + justificatifs, fournisseurs + bons de commande,
chèques reçus/remis + justificatifs, autres pièces jointes.

---

## 5. Tests et résultats (local)

| Commande | Résultat |
|---|---|
| `node --test scripts/test-comptes-actions.mjs` | **25/25** |
| `node --test scripts/test-stockage.mjs` | **14/14** |
| `npm test` | **272/272** |
| `npx tsc --noEmit` | **0 erreur** |
| `npx eslint src scripts` | **0 erreur**, 15 avertissements préexistants (variables/props inutilisées) |
| `npm run build` | **Compilation réussie**, 67/67 pages statiques |

Couverture des tests :

- visibilité des actions par état (actif / inactif) ;
- interdiction d’auto-suppression ;
- confirmation par nom exact (casse/espaces) ;
- traduction des refus (RPC absente, autorisation, conservation comptable, séparation des tâches) ;
- prix `NULL` → « Non configuré », jamais 0 ;
- prorata annuel → mensuel ;
- blocage de souscription sans prix / sans établissement / hors bornes ;
- câblage statique des écrans vers les bonnes RPC ;
- présence des fonctions et de la garde de purge dans la migration 0045 ;
- stockage : liste 5→30 Go, « Personnalisé », conversion Mo↔Go, validation ;
- seuils 80/95 %, aucune suppression automatique ;
- 7 catégories couvertes et SQL 0047 sans `DELETE` ;
- 0046 : `updated_at`, trigger, trois RPC `jsonb` ;
- reprise d’une purge interrompue depuis l’état serveur ;
- `rpcVoid` : un `void` n’est plus confondu avec un échec.

---

## 6. Ce qui fonctionne réellement en local

- Les écrans compilent et passent les tests.
- Le studio de souscription ne peut plus envoyer un identifiant vide ; il transmet l’établissement choisi.
- Les prix sont lus dans `plans` et affichés honnêtement : « Non configuré » tant que le propriétaire n’a pas saisi de tarif.
- Les menus Managers/Employés exposent Modifier, Suspendre/Réactiver, Supprimer avec confirmation.
- La purge d’établissement utilise le contrat réellement déployé (dry-run + double validation + finalisation) et reprend une demande interrompue par UUID.
- La suppression d’un compte manager/employé retire l’accès (profil + Auth) sans détruire l’historique : la fiche `employees` est détachée et l’audit conservé.
- La connexion et le shell refusent un compte marqué inactif **après application de 0045**.
- Le stockage s’édite en **Go** (liste 5→30 + « Personnalisé »), est stocké en Mo, s’affiche en Go partout (forfaits, offres, paramètres, garages, studio, fiche).
- La fiche établissement affiche quota, occupation et alerte 80/95 % **si** la migration 0047 est appliquée ; sinon elle l’indique explicitement, sans inventer de chiffre.
- Aucun écran ne propose de suppression automatique liée au quota.

> Ce qui fonctionne **en local** ne vaut pas preuve Staging/Production : voir §7.

---

## 7. Reste à valider sur Staging (GO requis)

1. Appliquer sur Staging, dans l’ordre : **0046 → 0045 → 0040 → 0047**
   (détail et préchecks/postchecks : `AUTO_D_TESTS_STAGING_0045_0047.md`).
2. Vérifier :
   - suspension d’un manager → connexion refusée avec message clair ;
   - réactivation → connexion rétablie ;
   - modification d’un employé → `profiles` + `employees` persistés ;
   - suppression d’un manager/employé → connexion refusée, profil et `auth.users` absents, fiche `employees` conservée mais détachée, `audit_log` conservé ;
   - auto-suppression refusée ;
   - renouvellement / réactivation / expiration d’abonnement : effet réel + `updated_at` + audit ;
   - stockage : saisie Go, enregistrement Mo, occupation et alertes 80/95 %, aucune suppression.
3. Vérifier la purge sur un établissement **de test** :
   - dry-run sans dépendance comptable ;
   - demande + première approbation ;
   - seconde validation par un **autre** Super Admin ;
   - finalisation ;
   - audit conservé ;
   - reprise d’une demande interrompue par UUID.
4. Renseigner les prix réels via `/super-admin/plans/` (décision propriétaire), puis vérifier l’affichage studio + abonnements + fiche.
5. Variables de test toujours manquantes : `TEST_MANAGER_EMAIL/PASSWORD`, `TEST_EMPLOYEE_EMAIL/PASSWORD` pour IT-01→IT-11.

> Aucune de ces vérifications n’a été exécutée : Staging/Production restent **NON VALIDÉS**.

---

## 8. Autorisations — état au 12/12/2026 après GO

| Action | État |
|---|---|
| Appliquer 0046 sur **Staging** | ✅ **Exécuté** (GO du 12/12/2026), postcheck vert |
| Appliquer 0045 + 0040 + 0047 sur **Staging** | ✅ **Exécuté**, postchecks verts |
| Appliquer 0046 + 0045 + 0040 + 0047 + 0048 sur **Production** | ✅ **Exécuté** (condition « Staging passe » réunie), postchecks verts, empreinte stock inchangée |
| Saisir les tarifs sur Staging | ⏳ Production configurée (149/1490, 249/2490, 399/3999 MAD) ; Staging toujours `NULL` — décision propriétaire |
| Commit / push / merge | **Bloqué** — aucun GO |
| Déploiement GitHub Actions (site publié) | **Bloqué** — aucun GO : le front publié n’inclut pas ces corrections |
| Créer les buckets Storage + brancher les uploads | ⏳ Requis pour mesurer réellement le quota (O5) |

Détail d’exécution et preuves : `AUTO_D_APPLICATION_GO_20261212.md`.

---

## Annexes — constats read-only utiles

```text
Production : admin_set_subscription        absent
Production : admin_set_permissions         absent
Production : admin_get_abonne_details      absent
Production : admin_update_establishment    absent
Production : admin_archive_establishment   absent
Production : admin_purge_establishment     (p_establishment_id, p_confirm_name, p_dry_run, p_tables_comptables)
Production : admin_renew_subscription      présent mais cassé (écrit subscriptions.updated_at absent)
Production : admin_reactivate_subscription présent mais cassé (idem)
Production : admin_expire_subscription     présent mais cassé (idem)
Production : admin_set_establishment_status présent (void)
Staging    : admin_expire_subscription      absente
Staging    : admin_reactivate_subscription  absente
Staging    : les 5 RPC absentes en Production sont présentes

Storage (Production) : 0 bucket, 0 objet, aucune métadonnée de taille
Storage (Staging)    : idem — aucune mesure d’occupation possible aujourd’hui

plans (Production, relevé 12/12/2026) : standard 5 Go — 149,00 / 1 490,00 MAD ;
                                    silver 15 Go — 249,00 / 2 490,00 MAD ;
                                    gold 30 Go — 399,00 / 3 999,00 MAD
plans (Staging, relevé 12/12/2026)    : les 3 forfaits à 1 Go, prix mensuel/annuel NULL

profiles (Production) : policies SELECT, UPDATE, service_role — pas d'INSERT
employees : establishment_id, full_name, code, job_title, weekly_hours, active_permanent NOT NULL
subscriptions (Production) : 9 colonnes, SANS updated_at
subscriptions (Staging)    : 10 colonnes, AVEC updated_at
employees_profile_id_fkey  : ON DELETE SET NULL
attendance_employee_id_fkey: ON DELETE CASCADE
subscriptions_audit_actor_id_fkey : REFERENCES auth.users(id) sans ON DELETE
```

---

## 9. Point de reprise (prochaine session)

**Fait le 12/12/2026 (GO propriétaire)** : 0046 → 0045 → 0040 → 0047 appliquées
sur **Staging puis Production** (postchecks verts, empreinte stock inchangée) ;
**0048** (3 RPC admin manquantes de Production) appliquée sur Production.
Détail : `AUTO_D_APPLICATION_GO_20261212.md`.

Reste à faire, par ordre de priorité :

1. **Validation fonctionnelle dans l’UI** (comptes réels requis) :
   - suspension/réactivation manager → connexion réellement refusée/rétablie ;
   - modification employé → `profiles` + `employees` persistés ;
   - suppression → profil et `auth.users` absents, fiche `employees` conservée détachée, audit conservé ;
   - auto-suppression refusée ;
   - purge d’un établissement de test (double approbation) + reprise par UUID ;
   - création d’abonnement via le studio ; renouvellement/réactivation/expiration.
2. **Tarifs Staging** : recopier/valider les montants Production (Staging `NULL`).
3. **Stockage réel** : créer les buckets, brancher chaque parcours d’upload sur
   `register_establishment_storage_file` (aucun bucket n’existe ; sans cela,
   les alertes 80/95 % n’ont aucune donnée à mesurer).
4. `TEST_MANAGER_EMAIL/PASSWORD` et `TEST_EMPLOYEE_EMAIL/PASSWORD` pour IT-01→IT-11.
5. **GO commit / push / déploiement** pour publier le front (le site publié
   n’a pas encore ces corrections).
6. Hors périmètre : `add_product_barcode` (chantier gv5-97).

Questions ouvertes à trancher par le propriétaire :

- Parcours d’invitation employé (Edge Function `service_role`) : inexistant, donc un employé créé n’a pas encore d’identifiants de connexion.
- Politique de conservation de la fiche `employees` après suppression (choix retenu : conservation détachée, historique de présence/paie préservé).
- Recopie des tarifs Production sur Staging : oui/non.

