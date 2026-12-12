# AUTO D — Tests STAGING du chantier comptes / prix / stockage (préparés, NON exécutés)

> **Statut au 12/12/2026 :**
> - **Partie structurelle RÉALISÉE** : les migrations 0046, 0045, 0040 et 0047
>   sont appliquées sur **Staging ET Production** (GO propriétaire), avec
>   préchecks, sauvegardes, postchecks verts — preuves dans
>   `AUTO_D_APPLICATION_GO_20261212.md`. Les sections 3, 4 et 6 de ce document
>   (préchecks, application, postchecks) ont donc été exécutées telles quelles.
> - **Partie fonctionnelle NON exécutée** : les cas IT-C01 → IT-C34 exigent des
>   **comptes réels** et une session Super Admin dans l'UI. Aucun de ces cas
>   n'a été joué. Le verdict « Staging OK / KO » par cas reste à produire.
>
> Projet concerné : **Staging** `yocufscgninxiihwiepa` (structure appliquée) et
> **Production** `nxmsqqoflskfajqrqddw` (structure appliquée après Staging vert,
> conformément au GO « quand un test staging passe → production »).

---

## 1. Portée

| Migration | Objet | Précheck | Postcheck | Rollback |
|---|---|---|---|---|
| `0045_super_admin_accounts_actions_prepared_NOT_APPLIED.sql` | État de sécurité, policy INSERT profils, archivage, `admin_update_member_account`, `admin_delete_member_account`, retrait purge legacy | `supabase/verification/auto-d/precheck/0045_precheck.sql` | `supabase/verification/auto-d/postcheck/0045_postcheck.sql` | `supabase/rollbacks/auto-d/0045_accounts_actions_rollback.sql` |
| `0046_subscriptions_patch_and_lifecycle_prepared_NOT_APPLIED.sql` | `subscriptions.updated_at`, trigger, renew/reactivate/expire portables | `…/precheck/0046_precheck.sql` | `…/postcheck/0046_postcheck.sql` | `supabase/rollbacks/auto-d/0046_subscriptions_lifecycle_rollback.sql` |
| `0047_storage_quota_and_usage_prepared_NOT_APPLIED.sql` | Registre de fichiers, RLS, usage, alertes 80/95 % | `…/precheck/0047_precheck.sql` | `…/postcheck/0047_postcheck.sql` | `supabase/rollbacks/auto-d/0047_storage_quota_rollback.sql` |
| `0040_fix_admin_set_subscription_upsert.sql` | UPSERT portable (création + modification) | `…/precheck/0040_precheck.sql` | `…/postcheck/0040_postcheck.sql` | `supabase/rollbacks/auto-d/0040_admin_set_subscription_rollback.sql` |

Ordre d'application recommandé : **0046 → 0045 → 0040 → 0047**
(0047 est indépendant mais suppose `plans.storage_mb` renseigné).

---

## 2. Pré-requis d'exécution

1. GO d'écriture Staging explicite (levier propriétaire).
2. `0040`, `0045`, `0046`, `0047` ajoutées à la liste blanche
   `scripts/psql-write-staging.sh` (fait localement).
3. Comptes de test réels : variables `TEST_MANAGER_*` / `TEST_EMPLOYEE_*`
   (voir `AUTO_D_PROCEDURE_COMPTES_TEST_STAGING.md` §5.1) — **toujours manquantes**.
4. Un second compte Super Admin réel pour la double approbation de purge.
5. Un établissement **de test** avec au moins un véhicule, une facture et un PDF.

---

## 3. Contrôles préalables (lecture seule)

```bash
scripts/psql-readonly.sh --ref=yocufscgninxiihwiepa --file=supabase/verification/auto-d/precheck/0046_precheck.sql
scripts/psql-readonly.sh --ref=yocufscgninxiihwiepa --file=supabase/verification/auto-d/precheck/0045_precheck.sql
scripts/psql-readonly.sh --ref=yocufscgninxiihwiepa --file=supabase/verification/auto-d/precheck/0040_precheck.sql
scripts/psql-readonly.sh --ref=yocufscgninxiihwiepa --file=supabase/verification/auto-d/precheck/0047_precheck.sql
```

Attendu : chaque précheck se termine par `PRÉCHECK <n> OK.` et aucune écriture
n'est effectuée.

---

## 4. Application (GO requis)

```bash
# GO explicite obligatoire ; le script refuse la Production par construction.
scripts/psql-write-staging.sh --go --migration=0046_subscriptions_lifecycle
scripts/psql-write-staging.sh --go --migration=0045_super_admin_accounts_actions
scripts/psql-write-staging.sh --go --migration=0040_admin_set_subscription_upsert
scripts/psql-write-staging.sh --go --migration=0047_storage_quota_and_usage
```

Puis :

```bash
scripts/psql-readonly.sh --ref=yocufscgninxiihwiepa --file=supabase/verification/auto-d/postcheck/0046_postcheck.sql
scripts/psql-readonly.sh --ref=yocufscgninxiihwiepa --file=supabase/verification/auto-d/postcheck/0045_postcheck.sql
scripts/psql-readonly.sh --ref=yocufscgninxiihwiepa --file=supabase/verification/auto-d/postcheck/0040_postcheck.sql
scripts/psql-readonly.sh --ref=yocufscgninxiihwiepa --file=supabase/verification/auto-d/postcheck/0047_postcheck.sql
```

---

## 5. Cas de test fonctionnels

### 5.1 Comptes manager / employé (0045)

| ID | Scénario | Attendu | Mesure |
|---|---|---|---|
| IT-C01 | Modifier un manager (nom, téléphone, e-mail) | `profiles` et `employees` mis à jour, audit écrit, connexion inchangée | Lire les deux tables + `audit_log` |
| IT-C02 | Modifier un employé (poste, heures, nom) | `profiles` + `employees` persistés | Lire les deux tables |
| IT-C03 | Suspendre un manager | `profiles.is_active = false` ; connexion suivante **refusée** (`get_my_security_state().is_active = false`) | Tenter login avec le compte manager |
| IT-C04 | Réactiver ce manager | `is_active = true` ; connexion **rétablie** | Tenter login |
| IT-C05 | Suspendre un employé | connexion employé refusée | Tenter login |
| IT-C06 | Supprimer un manager de test | profil + `auth.users` absents ; fiche `employees` conservée avec `profile_id = NULL` ; `subscriptions_audit.actor_id` anonymisé ; `audit_log` conservé | Compteurs SQL avant/après |
| IT-C07 | Supprimer un employé de test | idem IT-C06 ; présence/paie **conservées** | Compter `attendance`/`employees` |
| IT-C08 | Auto-suppression par le Super Admin connecté | **refusée** (`AUTO_SUPPRESSION`) | Appel RPC avec son propre `profile_id` |
| IT-C09 | Suspension d'un établissement | toute connexion de ses comptes est refusée côté shell/guard | `get_my_security_state().establishment_is_active = false` |
| IT-C10 | Réactivation de l'établissement | connexion rétablie | Tenter login |

### 5.2 Purge d'établissement (workflow existant, non contourné)

| ID | Scénario | Attendu |
|---|---|---|
| IT-C11 | Dry-run avec nom exact | inventaire des dépendances, aucune suppression |
| IT-C12 | Nom inexact | refus, aucune demande créée |
| IT-C13 | Demande + 1re approbation | `request_id` retourné, statut « en attente de 2e approbation » |
| IT-C14 | 2e approbation par le **même** Super Admin | **refusée** (séparation des tâches) |
| IT-C15 | 2e approbation par un **autre** Super Admin | acceptée |
| IT-C16 | Reprise d'une demande interrompue par UUID | `admin_get_establishment_purge_request` renvoie statut + approbations réels |
| IT-C17 | Finalisation | suppression effective, `audit_log` conservé, aucun document comptable contourné |

### 5.3 Prix et abonnements (0040 / 0046)

| ID | Scénario | Attendu |
|---|---|---|
| IT-C18 | Créer un abonnement pour un établissement **sans** abonnement | UPSERT crée la ligne (plus de « Abonnement introuvable ») |
| IT-C19 | Modifier un abonnement existant | mise à jour sans doublon |
| IT-C20 | Prix `NULL` sur un forfait | studio affiche « Non configuré », souscription **bloquée** |
| IT-C21 | Renseigner un prix mensuel/annuel via `/super-admin/plans/` | studio, liste abonnements et fiche établissement affichent le même montant |
| IT-C22 | Renouveler (+12 mois) | `current_period_end` avancé, `updated_at` renseigné, audit écrit |
| IT-C23 | Réactiver un abonnement expiré | statut `active`, établissement réactivé |
| IT-C24 | Expirer un abonnement | statut `expired`, établissement suspendu, **aucune donnée métier supprimée** |
| IT-C25 | Vérifier `subscriptions.updated_at` | colonne NOT NULL + trigger présent (0046) |

### 5.4 Stockage (0047)

| ID | Scénario | Attendu |
|---|---|---|
| IT-C26 | Forfait 5 Go / 10 Go / 30 Go | `/super-admin/plans/` propose la liste et « Personnalisé » |
| IT-C27 | Saisie personnalisée invalide (0, négatif, texte) | refusée avant enregistrement |
| IT-C28 | Enregistrer 10 Go | `plans.storage_mb = 10240` |
| IT-C29 | Fiche établissement | quota affiché en Go, occupation réelle, pourcentage |
| IT-C30 | Occupation ≥ 80 % | alerte 80 % affichée, **aucune suppression** |
| IT-C31 | Occupation ≥ 95 % | alerte 95 % affichée, **aucune suppression** |
| IT-C32 | Uploader une photo, un devis PDF, une facture, un document fournisseur, un justificatif de chèque | chaque fichier est enregistré dans `establishment_storage_files` avec la bonne catégorie |
| IT-C33 | Tenter un `DELETE` sur le registre | refusé (aucune policy DELETE, privilège absent) |
| IT-C34 | Quota absent (`storage_mb` NULL) | « Non configuré », jamais 0 Go |

---

## 6. Vérifications read-only après exécution

```sql
-- 0045
select proname, pg_get_function_identity_arguments(oid) from pg_proc
 where pronamespace='public'::regnamespace
   and proname in ('admin_update_member_account','admin_delete_member_account',
                   'admin_archive_establishment','get_my_security_state');

-- 0046
select proname, pg_get_function_result(oid) from pg_proc
 where pronamespace='public'::regnamespace
   and proname in ('admin_renew_subscription','admin_reactivate_subscription','admin_expire_subscription');

-- 0047
select establishment_id, category, count(*), sum(size_bytes)
  from public.establishment_storage_files
 where deleted_at is null
 group by 1,2 order by 1,2;
select public.establishment_storage_status('<etablissement_test>');
```

---

## 7. Rollback (GO séparé)

En cas d'incident avéré, dans l'ordre inverse :

```sql
-- 0047 → 0040 → 0045 → 0046
\i supabase/rollbacks/auto-d/0047_storage_quota_rollback.sql
\i supabase/rollbacks/auto-d/0040_admin_set_subscription_rollback.sql
\i supabase/rollbacks/auto-d/0045_accounts_actions_rollback.sql
\i supabase/rollbacks/auto-d/0046_subscriptions_lifecycle_rollback.sql
```

> Le rollback 0047 **détruit le registre d'occupation** (aucun fichier physique
> touché). Le rollback 0046 **retire les RPC de cycle de vie** : renouveler /
> réactiver / expirer ne fonctionnera plus. À n'utiliser qu'après sauvegarde.

---

## 8. Résultat attendu du run

Ce document ne vaut **pas** preuve : il ne devient probant qu'avec :

- la sortie horodatée des préchecks/postchecks ;
- les compteurs avant/après des suppressions ;
- la confirmation de connexion refusée/rétablie (captures sans secret) ;
- le verdict explicite **Staging OK / KO** par cas.

Tant que ce run n'a pas eu lieu : **NON VALIDÉ EN CONDITIONS RÉELLES**.
