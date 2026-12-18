# PAQUET MIGRATIONS PRODUCTION — CHANTIER 2 AUTO DYALI

**État : PRÉPARÉ — AUCUNE MIGRATION N'EST APPLIQUÉE EN PRODUCTION.**
Aucune écriture Production n'a été effectuée pendant la préparation. Toute
application exige un **GO final distinct et explicite** après vérification
sauvegarde/PITR et décision sur la divergence `0065` documentée ci-dessous.

- Worktree : `worktrees/chantier-2-recovery`
- Branche : `chantier-2/recovery-20261217`
- Base validée en Staging : commit `4ffe608a488388622f696d41c4a998ec87851323`
  (étape 1 — Playwright 10/10 + audit SQL sans doublon ; aucun push)
- Cible unique : **PRODUCTION `nxmsqqoflskfajqrqddw`**
- Paquet Staging de référence : `supabase/staging/chantier-2/` (migrations
  identiques, validées en Staging ; Staging `yocufscgninxiihwiepa`)

## 1. Ordre d'application EXACT

> ⚠️ **Ne jamais appliquer par glob alphabétique.** Les deux fichiers `0068`
> trient `0068_data_migrate…` AVANT `0068_intervention_fiche_structured…`,
> alors que la migration de données **dépend** des colonnes créées par la fiche
> structurée. L'ordre ci-dessous est imposé par `c2-prod-apply.sh` et par le
> manifeste `SHA256SUMS.txt`.

| # | Fichier | SHA256 | État constaté en Production (2026-12-18) | Effet attendu du paquet |
|---|---------|--------|------------------------------------------|-------------------------|
| 1 | `0070_add_caissier_to_user_role.sql` | `62603a4ccdaff9fc382f78aa1c985ee4fa6e0a6ebaac84d10b700723344b317a` | Enum `user_role` = `saas_admin,manager,employee,client` — **`caissier` absent** | **Seule mutation fonctionnelle attendue** : ajout additif de la valeur d'enum `caissier` (idempotent). Aucune donnée touchée. |
| 2 | `0066_intervention_stock_checks_PREPARED_NOT_APPLIED.sql` | `4a1ff2cc8c85b831fb66548a97bab0ae2445ed1ecf2de24bf0e2aea4b8cd7830` | Déjà effectif (fonctions add/update item avec `insufficient_stock`, ACL conformes, md5 identique Staging post-C2) | Réapplication idempotente (`CREATE OR REPLACE` + ACL). Aucun changement sémantique attendu. |
| 3 | `0067_permissions_select_grant_fix_PREPARED_NOT_APPLIED.sql` | `42b13464ffda389693f46abb3bd3d0109c6790059ae25ded0bf0b59764de7168` | Déjà effectif (`GRANT SELECT` sur `public.permissions` → `authenticated` = OUI) | `GRANT` idempotent. Aucun changement attendu. |
| 4 | `0068_intervention_fiche_structured_PREPARED_NOT_APPLIED.sql` | `394b56610d5317a44c3a5a457f275795595607e0ee4c32279944ddfb5ab9b278` | Déjà effectif (24/24 colonnes, contraintes, 7 index, `_normalize_plate`, `intervention_create` 17 args / `intervention_update` 18 args, anciennes signatures absentes) | Réapplication idempotente (`IF NOT EXISTS`, `CREATE OR REPLACE`, `DROP FUNCTION IF EXISTS` des anciennes signatures déjà absentes). Aucune donnée supprimée. |
| 5 | `0068_data_migrate_notes_to_columns_PREPARED_NOT_APPLIED.sql` | `a914b31698b1ac795aeaaafc9a7a86774dca6a98b3edbafa9969f5acb7a7eb6f` | **Dépend de #4.** 0 ligne candidate sur tous les contrôles (`clients`/`interventions`/`vehicles` : 1 client déjà `particulier` sans `notes`, 0 intervention, 0 véhicule) | **0 ligne modifiée attendue.** La migration préserve `notes` et `description` (extraction additive sans perte). |
| 6 | `0069_intervention_multi_timer_PREPARED_NOT_APPLIED.sql` | `638ee5c1e1b5d7a6d42e334dabc501c94df77b99aa032eddc7f7636b38f693fd` | Déjà effectif (`multi_timer` présent dans `intervention_timer_start` et `intervention_timer_resume`, ACL conformes) | Réapplication idempotente (`CREATE OR REPLACE` + ACL). Aucun changement sémantique attendu. |

**Synthèse de l'effet réel attendu** : `0070` ajoute la valeur d'enum
`caissier` (nécessaire car `_intervention_actor_context` référence déjà
`'caissier'` ; sans elle, le cast échoue avec `invalid input value for enum
user_role: "caissier"`). Les cinq autres migrations sont idempotentes et déjà
satisfaites en Production : aucune vente, aucun paiement, aucun mouvement de
stock, aucune ligne métier ne doit être créé/modifié.

## 2. Exclusions et divergences assumées

- **`0065` exclue du paquet C2 — mais DÉJÀ PRÉSENTE en Production.**
  `intervention_submit_to_cashier` en Production pointe vers `soumise_manager`
  (md5 `bade2b6e119197a9f8b715e06eceb615`), `intervention_manager_validate`
  (md5 `4f036f922e475b0baf29ed4c89aa2588`) et
  `intervention_manager_refuse` (md5 `77b30618ba036ae2abd35c20c4e868c6`)
  existent. Aucun des 6 fichiers du paquet ne référence `0065` ni ces
  fonctions. Le postcheck Production vérifie que ce workflow reste inchangé.
  **Divergence majeure avec Staging** : Staging n'a pas `0065` et a validé le
  flux direct `terminee → a_encaisser`. Voir `AUDIT-PRODUCTION-LECTURE-SEULE.md`
  et `PLAN-DEPLOIEMENT.md` — décision explicite obligatoire au GO final.
- **`0054`** : doublon obsolète de `0070`, absent de ce worktree. **Ne jamais
  appliquer `0054` avec `0070`** (`0070` est la migration canonique).
- **ACHATS PRO** (`0077`/`0079`/`0080`) : hors périmètre, aucune dépendance
  des 6 fichiers du paquet.
- **Permissions du rôle `caissier`** : l'ajout de l'enum ne crée aucune ligne
  dans `public.permissions`. La Production ne contient que 21 lignes
  `manager` (aucune ligne `employee`/`caissier`) ; `pos/can_edit` n'existe que
  pour `manager` (2 lignes). Ce paramétrage est un addendum applicatif hors
  migrations C2, à décider séparément.
- **Écarts Production/Staging hors paquet** (constatés en lecture seule, non
  modifiés par C2) : `products.stock` est `integer` en Production (`numeric`
  en Staging) ; colonne `clients.rc` supplémentaire en Production ; définitions
  de `create_pos_sale_v2` et `intervention_timer_finish` différentes de Staging
  (md5 Production figés et contrôlés inchangés par le postcheck) ; politiques
  RLS/grants préexistants non uniformes. Le postcheck C2 vérifie l'activation
  RLS des tables C2 et les ACL C2, pas une homogénéité globale hors périmètre.

## 3. Fichiers du paquet Production

| Fichier | Rôle |
|---------|------|
| `SHA256SUMS.txt` | Manifeste des 6 migrations, ordre imposé, SHA256 de chaque fichier. SHA256 du manifeste : `46eb129e3807aaee4c02fe1111eac8f3e184bccbc76a56759d160544b360f8d1` (figé dans precheck/apply). |
| `c2-prod-precheck.sh` | Pré-contrôle **lecture seule stricte** (`BEGIN READ ONLY` via `scripts/psql-readonly.sh --allow-production`) : intégrité paquet, dépendances, état réel Production, impact `0068_data`, RLS/ACL, divergence `0065`. |
| `c2-prod-apply.sh` | Application Production **verrouillée** : cible codée en dur, `--go` **et** `--confirm-project=nxmsqqoflskfajqrqddw`, pré-contrôle obligatoire, SHA256 revérifié fichier par fichier, ordre explicite, capture d'empreinte avant écriture, post-contrôle automatique. **NON EXÉCUTÉ.** |
| `c2-prod-postcheck.sh` | Post-contrôle **lecture seule** : 33 contrôles structurels/ACL/données + ligne d'information `0065` + ligne `GLOBAL` + comparaison optionnelle d'empreinte avant/après (`--baseline=...`). |
| `MANIFEST.md` | Le présent manifeste. |
| `PLAN-DEPLOIEMENT.md` | Prérequis, fenêtre, déroulé, arrêts, vérifications et risques. |
| `PLAN-ROLLBACK.md` | Analyse de retour arrière par migration et procédure d'urgence. |
| `AUDIT-PRODUCTION-LECTURE-SEULE.md` | Preuve des constats Production en lecture seule. |
| `evidence/c2-prod-precheck-20261218.log` | Sortie réelle du pré-contrôle du 2026-12-18T09:06:17Z (lecture seule). |
| `evidence/c2-prod-postcheck-avant-application-20261218.log` | Sortie réelle du post-contrôle **avant application** : `0070_enum_caissier = ECHEC`, tous les autres contrôles `OK`, `GLOBAL = ECHEC` (sortie 1 attendue — prouve que le contrôle détecte bien l'absence de `caissier`). |

## 4. Vérification d'intégrité

Depuis la racine du dépôt :

```bash
grep -vE '^#|^$' supabase/production/chantier-2/SHA256SUMS.txt \
  | shasum -a 256 -c -
shasum -a 256 supabase/production/chantier-2/SHA256SUMS.txt
```

Attendu : les 6 migrations `OK` et le manifeste =
`46eb129e3807aaee4c02fe1111eac8f3e184bccbc76a56759d160544b360f8d1`.
Toute modification d'un fichier ou du manifeste après le GO final est refusée
par les scripts ; ne jamais éditer `SHA256SUMS.txt` sans re-préparer et
re-valider le paquet.

## 5. Utilisation des scripts (après GO final uniquement)

```bash
# 1) Pré-contrôle lecture seule — sans GO, sans écriture
supabase/production/chantier-2/c2-prod-precheck.sh

# 2) Application — UNIQUEMENT après GO final explicite + backup/PITR vérifiée
supabase/production/chantier-2/c2-prod-apply.sh --go \
  --confirm-project=nxmsqqoflskfajqrqddw \
  --baseline-out=/chemin/absolu/baseline-production-$(date -u +%Y%m%dT%H%M%SZ).txt

# 3) Post-contrôle lecture seule (déjà appelé par apply ; ré-exécutable)
supabase/production/chantier-2/c2-prod-postcheck.sh \
  --baseline=/chemin/absolu/baseline-production-....txt
```

Résultat attendu après application : toutes les lignes du post-contrôle `OK`
(sauf la ligne d'information `0065_workflow_preexistant =
INFO_SOUMISE_MANAGER_0065`), `GLOBAL = OK`, empreinte avant/après identique.
La divergence `0065` reste un point de décision humaine : voir
`PLAN-DEPLOIEMENT.md` §2.
