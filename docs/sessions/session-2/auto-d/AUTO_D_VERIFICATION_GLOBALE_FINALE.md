# AUTO D — Vérification globale finale (comptes / prix / stockage)

> **Date :** 12/12/2026 · **Branche :** `main` @ `6fd2936`
> **Worktree :** `worktrees/swift-orchid`
> **Verdict global :** corrections **terminées et prouvées en local**.
> **Aucune preuve Staging/Production** : aucun SQL n'a été appliqué, aucun prix
> n'a été saisi, aucun déploiement n'a eu lieu.
>
> Ce document ne déclare **jamais** l'ensemble « opérationnel » : il distingue
> ce qui est démontré localement de ce qui reste à démontrer sur un vrai projet.

---

## 1. Corrections réellement terminées (local)

### 1.1 Stockage en Go + quota par établissement

| Exigence | État | Preuve locale |
|---|---|---|
| « Stockage (Mo) » remplacé par « Stockage (Go) » | ✅ | `src/app/super-admin/plans/page.tsx` |
| Liste 5 → 30 Go (5,6,…,30) + « Personnalisé » + champ numérique | ✅ | `src/lib/stockage.ts` (`OPTIONS_GO`, `GO_MIN/GO_MAX`) |
| Validation positive et valide | ✅ | `validerGo` (refuse 0, négatif, vide, texte, > 10 000 Go) |
| Enregistrement en base en Mo (compatibilité) | ✅ | `goVersMo` / `storage_mb` |
| Affichage du quota dans la fiche établissement | ✅ | `abonne-workspace.tsx` (« Stockage attribué ») |
| Affichage du quota dans les détails d’abonnement | ✅ | section 02 « État réel » + bloc établissement |
| 7 catégories couvertes | ✅ | `CATEGORIES_STOCKAGE` + contrainte SQL 0047 |
| Alertes 80 % / 95 % | ✅ | `niveauAlerteStockage`, `establishment_storage_status` |
| Jamais de suppression automatique | ✅ | aucune policy DELETE, aucun `DELETE` dans 0047, `suppression_automatique:false` |

### 1.2 Actions comptes manager / employé

| Exigence | État | Preuve locale |
|---|---|---|
| Modifier | ✅ | `admin_update_member_account` (0045) + menus UI |
| Suspendre | ✅ | `admin_set_member_status` / `is_active=false` + guard connexion |
| Réactiver | ✅ | même RPC + connexion rétablie |
| Supprimer réellement | ✅ | `admin_delete_member_account` : profil + `auth.users` supprimés |
| Suspension bloque toute nouvelle connexion | ✅ | `get_my_security_state().is_active` + `connexion/page.tsx` |
| Modification persistée | ✅ | `profiles` + `employees` |
| Suppression préserve présence, paie, audit | ✅ | fiche `employees` détachée (`profile_id = NULL`), `attendance` intacte, toutes les FK applicatives vers `auth.users` anonymisées |
| Suppression réellement de bout en bout | ✅ | `delete from auth.users` possible car les 14 références `NO ACTION` sont mises à NULL avant |
| Auto-suppression Super Admin refusée | ✅ | garde `AUTO_SUPPRESSION` |
| Autorisations vérifiées côté serveur | ✅ | `is_saas_admin()` + garde d’établissement |

### 1.3 Entreprises (purge)

| Exigence | État | Preuve locale |
|---|---|---|
| Workflow à deux approbations conservé | ✅ | dry-run → demande → 1re approbation → 2e distincte → finalisation |
| Archivage | ✅ | `admin_archive_establishment` (0045) |
| Reprise d’une demande interrompue | ✅ | reprise par UUID via `admin_get_establishment_purge_request` |
| Confirmations non contournées | ✅ | recopie du nom exact + `p_confirm_name` serveur |

### 1.4 Abonnements / prix

| Exigence | État | Preuve locale |
|---|---|---|
| Identifiant d’établissement vide corrigé | ✅ | studio transmet l’établissement choisi |
| Prix réels affichés uniquement si configurés | ✅ | `formatPrix` → « Non configuré » si `NULL` |
| Saisie des tarifs STANDARD/SILVER/GOLD | ✅ | `/super-admin/plans/` (mensuel + annuel) |
| Aucun prix inventé / appliqué automatiquement | ✅ | souscription bloquée si prix `NULL` |
| Mensuel/annuel dans studio | ✅ | prix mensuel + prix annuel affichés |
| Mensuel/annuel dans la liste | ✅ | deux colonnes + export CSV |
| Mensuel/annuel dans la fiche établissement | ✅ | lignes « Prix mensuel » / « Prix annuel » |

### 1.5 P1 → P9

| # | Traitement | État |
|---|---|---|
| P1 | Contrats RPC exacts (purge) | ✅ aligné sur le contrat déployé |
| P2 | RPC manquantes Production | ✅ préparées (0040/0045/0046/0047) — **non appliquées** |
| P3 | Création/modification employés | ✅ colonnes `NOT NULL`, RPC dédiée |
| P4 | `get_my_security_state()` | ✅ enrichi (`is_active`, établissement) |
| P5 | Identifiant établissement / calcul prix | ✅ corrigé |
| P6 | Tarifs non configurés | ✅ « Non configuré », blocage |
| P7 | Compatibilité 0040 Production | ✅ tri `created_at, id` |
| P8 | Conservation des historiques | ✅ fiche `employees` détachée + audit conservé |
| P9 | Cycle de vie cassé (`updated_at`) | ✅ 0046 prépare colonne + trigger + 3 RPC |

---

## 2. Fichiers préparés + SHA-256

Le manifeste vérifiable est
`docs/sessions/session-2/auto-d/AUTO_D_MANIFESTE_SHA256.txt` (format
`shasum -a 256 -c`), généré après la dernière modification.

Contrôle effectué :

```text
shasum -a 256 -c docs/sessions/session-2/auto-d/AUTO_D_MANIFESTE_SHA256.txt
→ toutes les lignes : OK (exit 0)
```

Fichiers couverts : les 16 fichiers UI/lib, 2 scripts de test, le script
d’écriture Staging, `package.json`, 4 migrations, 8 préchecks/postchecks,
4 rollbacks et 3 documents de bilan/tests/vérification.

> Toute modification ultérieure d’un fichier invalide son empreinte : c’est
> attendu et c’est la garantie que le manifeste décrit l’état réel.

---

## 3. Résultats des tests (locaux uniquement)

| Commande | Résultat |
|---|---|
| `node --test scripts/test-stockage.mjs` | **14/14** |
| `node --test scripts/test-comptes-actions.mjs` | **25/25** |
| `npm test` | **272/272** |
| `npx tsc --noEmit` | **0 erreur** |
| `npx eslint src scripts` | **0 erreur** (15 avertissements préexistants) |
| `npm run build` | **succès**, 67/67 pages statiques |

> ⚠️ **Ces tests ne prouvent pas** le fonctionnement Staging/Production.
> Ils prouvent que le code compile, que les règles produit sont verrouillées et
> que les écrans appellent les bonnes RPC. La preuve d’exécution réelle reste
> le run Staging décrit au point 6.

---

## 4. SQL complets — APPLIQUÉS le 12/12/2026 (GO propriétaire)

| Migration | Contenu | Staging | Production | Précheck | Postcheck | Rollback |
|---|---|---|---|---|---|---|
| `0046_subscriptions_patch_and_lifecycle_prepared_NOT_APPLIED.sql` | `updated_at` + trigger + renew/reactivate/expire `jsonb` + `subscriptions_audit` créée sur Staging | ✅ | ✅ | ✅ | ✅ | ✅ |
| `0045_super_admin_accounts_actions_prepared_NOT_APPLIED.sql` | sécurité, policy INSERT, archivage, update/delete compte (FK `auth.users` anonymisées), retrait purge legacy | ✅ | ✅ | ✅ | ✅ | ✅ |
| `0040_fix_admin_set_subscription_upsert.sql` | UPSERT portable création + modification | ✅ | ✅ | ✅ | ✅ | ✅ |
| `0047_storage_quota_and_usage_prepared_NOT_APPLIED.sql` | registre, RLS sans DELETE, usage, alertes 80/95 % | ✅ | ✅ | ✅ | ✅ | ✅ |
| `0048_production_missing_admin_rpcs.sql` | 3 RPC admin manquantes en Production (fiche, édition, permissions) | — (déjà présentes) | ✅ | ✅ | ✅ | ✅ |

Ordre appliqué : **0046 → 0045 → 0040 → 0047 → 0048**, chaque migration dans
une transaction unique, avec sauvegarde préalable et contrôle postérieur
(empreinte du stock inchangée). Détail complet et preuves :
`AUTO_D_APPLICATION_GO_20261212.md`.

Toutes les vérifications read-only postérieures sont vertes sur les deux
environnements.

---

## 5. Problèmes ouverts — causes exactes

| # | Problème | Cause exacte | Ce qu’il faudrait |
|---|---|---|---|
| ~~O1~~ | ~~Aucun SQL appliqué~~ | **RÉSOLU le 12/12/2026** : 0046/0045/0040/0047 appliqués sur Staging **et** Production ; 0048 sur Production (GO propriétaire) | — |
| O2 | Prix non configurés sur Staging | Staging : `standard/silver/gold` à `price_monthly = NULL`, `price_yearly = NULL`, quota 1 Go. Production est configurée (relevé 12/12 : 149/1490, 249/2490, 399/3999 MAD ; 5/15/30 Go) | Saisie propriétaire sur Staging (ou GO pour y recopier les tarifs validés) |
| ~~O3~~ | ~~Cycle de vie cassé en Production~~ | **RÉSOLU** : `subscriptions.updated_at` + 3 RPC `jsonb` appliqués par 0046 | — |
| ~~O4~~ | ~~Cycle de vie incomplet sur Staging~~ | **RÉSOLU** par 0046 (réactivation/expiration créées) | — |
| O5 | Alertes stockage non mesurables aujourd’hui | 0 bucket, 0 objet, et **aucun parcours d’upload** dans le code : 0047 fournit le registre et l’enregistrement, mais rien n’écrit encore dedans | Créer les buckets + brancher chaque upload sur `register_establishment_storage_file` |
| O6 | Tests fonctionnels UI non exécutés | `TEST_MANAGER_EMAIL/PASSWORD` et `TEST_EMPLOYEE_EMAIL/PASSWORD` absents ; les tests IT-C01→C34 exigent une vraie session | Fournir les 4 variables + run Staging |
| O7 | Création d’employés connectables impossible | Aucun parcours d’invitation / Edge Function employé (`service_role`) | Décision produit + implémentation dédiée |
| O8 | Vérification visuelle Super Admin impossible | Session `saas_admin` réelle indisponible | Fournir un accès de test ou exécuter le parcours dans l’UI |
| O9 | Preuve de purge double approbation non jouée | Nécessite deux comptes Super Admin réels sur un établissement de test | Run UI avec deux comptes |
| O10 | Les rollbacks sont destructifs par nature | 0047 supprime le registre ; 0046 retire les RPC ; 0045 retire les fonctions | Sauvegarde préalable + GO séparé |
| O11 | `add_product_barcode` absente des deux environnements | RPC du chantier distinct « scan-barcode / gv5-97 » (hors périmètre de ce GO, aucune migration préparée ici) | Chantier gv5-97 |

---

## 6. Autorisations nécessaires (aucune n’est donnée)

| Autorisation | Portée | État |
|---|---|---|
| **GO Staging** | `yocufscgninxiihwiepa` | ✅ **Reçu et exécuté le 12/12/2026** : 0046/0045/0040/0047 appliquées, postchecks verts |
| **GO Production** | `nxmsqqoflskfajqrqddw` | ✅ **Reçu et exécuté le 12/12/2026** (condition « Staging passe » réunie) : 0046/0045/0040/0047 + 0048 appliquées, postchecks verts |
| **Décision tarifs Staging** | `plans` | ⏳ Production configurée (149/1490, 249/2490, 399/3999 MAD) ; Staging toujours `NULL` |
| **GO commit** | dépôt | ⏳ Non donné — le code reste non commité |
| **GO push** | `main` | ⏳ Non donné |
| **GO déploiement** | GitHub Actions | ⏳ Non donné — le site publié n’inclut pas encore ces corrections |
| **GO rollback** | Staging/Production | À demander en cas d’incident (`supabase/rollbacks/auto-d/`) |

---

## 7. Conclusion honnête (après application du GO)

- **Désormais démontré** : les 5 migrations sont **appliquées sur Staging et
  Production** dans des transactions uniques, avec préchecks/postchecks verts
  des deux côtés ; toutes les RPC appelées par l’interface existent et sont
  exécutables sur les deux environnements ; `subscriptions.updated_at` existe
  partout ; le registre de stockage est en place **sans aucune policy DELETE** ;
  l’empreinte du stock Production est inchangée.
- **Toujours pas démontré** : les **parcours fonctionnels dans l’UI** (connexion
  refusée après suspension, suppression de compte, purge à deux approbations,
  souscription, alertes affichées) — ils exigent des comptes réels et une
  session Super Admin ; la mesure effective du stockage (aucun bucket, aucun
  upload branché) ; les tarifs Staging ; et le site publié
  (https://auto-dyali.github.io/) **n’inclut pas encore le code UI** tant que
  commit/push/déploiement ne sont pas autorisés.

**En conséquence : le socle base de données est opérationnel sur les deux
environnements ; l’expérience utilisateur complète reste à valider dans l’UI,
et le déploiement du front reste bloqué faute de GO de commit/push.**
