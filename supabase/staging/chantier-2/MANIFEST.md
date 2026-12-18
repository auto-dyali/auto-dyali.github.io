# PAQUET MIGRATIONS — CHANTIER 2 AUTO DYALI (Staging)

**État : PRÉPARÉ — RIEN N'EST APPLIQUÉ.** Aucune application sans GO explicite
(`c2-apply.sh --go`) et sans précontrôle vert (`c2-precheck.sh`).

- Worktree : `worktrees/chantier-2-recovery`
- Branche : `chantier-2/recovery-20261217`
- HEAD de référence : `13a62009ee08727118f2629320df42e0ce5d5fde`
- Cible : **STAGING uniquement** (`yocufscgninxiihwiepa`). La Production
  (`nxmsqqoflskfajqrqddw`) est refusée par les scripts.

## 1. Ordre d'application EXACT

> ⚠️ **Ne jamais appliquer par glob alphabétique.** Les deux fichiers `0068`
> trient `0068_data_migrate…` AVANT `0068_intervention_fiche_structured…`,
> alors que la migration de données **dépend** des colonnes créées par la
> fiche structurée. L'ordre ci-dessous est imposé par `c2-apply.sh`.

| # | Fichier | SHA256 | Rôle | Dépend de |
|---|---------|--------|------|-----------|
| 1 | `0070_add_caissier_to_user_role.sql` | `62603a4ccdaff9fc382f78aa1c985ee4fa6e0a6ebaac84d10b700723344b317a` | Ajoute `caissier` à l'enum `user_role` (idempotent) | 0001 (enum) |
| 2 | `0066_intervention_stock_checks_PREPARED_NOT_APPLIED.sql` | `4a1ff2cc8c85b831fb66548a97bab0ae2445ed1ecf2de24bf0e2aea4b8cd7830` | Contrôles de stock serveur sur `intervention_add_item` / `_update_item` | 0061, 0064 |
| 3 | `0067_permissions_select_grant_fix_PREPARED_NOT_APPLIED.sql` | `42b13464ffda389693f46abb3bd3d0109c6790059ae25ded0bf0b59764de7168` | `GRANT SELECT` minimal sur `public.permissions` → `authenticated` | — |
| 4 | `0068_intervention_fiche_structured_PREPARED_NOT_APPLIED.sql` | `394b56610d5317a44c3a5a457f275795595607e0ee4c32279944ddfb5ab9b278` | Colonnes additives (clients/vehicles/interventions) + `intervention_create`/`_update` 17 paramètres (drop des anciennes signatures inclus) | 0061 |
| 5 | `0068_data_migrate_notes_to_columns_PREPARED_NOT_APPLIED.sql` | `a914b31698b1ac795aeaaafc9a7a86774dca6a98b3edbafa9969f5acb7a7eb6f` | Extraction `notes`/`description` → colonnes structurées (idempotente, zéro perte) | **#4 obligatoire** |
| 6 | `0069_intervention_multi_timer_PREPARED_NOT_APPLIED.sql` | `638ee5c1e1b5d7a6d42e334dabc501c94df77b99aa032eddc7f7636b38f693fd` | Chronomètres multiples par employé (un par ticket) | 0061 |

## 2. Vérifications de dépendances effectuées (le 2026-12-18)

- **0070 en premier** : `_intervention_actor_context` (0064, déjà en base)
  compare le rôle à `'caissier'` ; sans la valeur d'enum, toute comparaison
  lève `invalid input value for enum user_role`. 0070 est idempotent.
- **0068 fiche structurée avant data migrate** : le fichier data migrate
  documenté « Depends on: 0068 applied first » et n'écrit que des colonnes
  créées par #4 (vérifié colonne par colonne).
- **Pas de collision de fonctions** : 0066 remplace `add_item`/`update_item` ;
  0069 remplace `timer_start`/`timer_resume` ; 0068 remplace
  `create`/`update` en **supprimant au préalable** les anciennes signatures
  `intervention_create(uuid,uuid,text,text)` et
  `intervention_update(uuid,uuid,uuid,text,text)` (lignes 66 et 131) — aucun
  risque d'ambiguïté d'surcharge côté PostgREST.
- **Schéma actuel compatible** : `products.sale_price`/`tax_rate`/`is_active`
  (0001), `products.stock` (0008), colonnes `intervention_items` dont
  `updated_at` (0061), `_intervention_recalc` (0061), `create_pos_sale_v2`
  (0025, aligné 0063) — tous présents dans le jeu de base du worktree.
- **0077 / 0079 / 0080 (ACHATS PRO) : AUCUNE dépendance du Chantier 2.**
  Vérifié par recherche : aucun des 6 fichiers ne référence ces migrations,
  ni `supplier`, `purchase` ou `fournisseur`. Le paquet C2 est indépendant
  d'ACHATS PRO. (Ces trois fichiers restent absents du disque — blocage ACHATS
  PRO uniquement, pas C2.)
- **0054 vs 0070** : `0054` n'existe PAS dans ce worktree (elle ne vit que
  dans le worktree original `swift-orchid`, préservé). `0070` est la
  migration canonique `caissier`. **0054 et 0070 ne doivent jamais être
  appliquées ensemble** (double `ADD VALUE` sur le même enum — la seconde
  échouerait ou dupliquerait la définition selon la version).

## 3. Exclusions volontaires

- **0065 (manager workflow) — NE PAS APPLIQUER avec le paquet C2.**
  0065 remplace `intervention_submit_to_cashier` par un flux
  `terminee → soumise_manager` (validation manager obligatoire), alors que le
  parcours employé du Chantier 2 attend la sémantique 0061/0062
  `terminee → a_encaisser` (transfert direct à la caisse). Les deux
  sémantiques sont incompatibles : appliquer 0065 casserait « Valider et
  terminer » et la file « À encaisser ». Le postcheck (`controle_0065_absent`)
  vérifie que 0065 n'a pas été appliqué.
- **0054** : doublon obsolète de 0070, à dédupliquer dans le worktree
  original avant toute décision d'application (hors périmètre C2).

## 4. Résultats attendus après application (postcheck)

| Contrôle | Attendu |
|---|---|
| `controle_0070_enum_caissier` | `OK` (enum contient `caissier`) |
| `controle_0066_add_item_stock` / `…update_item_stock` | `OK` (`insufficient_stock` présent) |
| `controle_0067_grant_select` | `OK` (SELECT sur permissions → authenticated) |
| `controle_0068_colonnes_manquantes` | aucune ligne |
| `controle_0068_create_17_args` | `OK` |
| `controle_0068_ancienne_signature_supprimee` | `OK` |
| `lignes_0068_data_restantes` | `0` |
| `controle_0069_multi_timer` | `OK` (`multi_timer` présent) |
| `controle_0065_absent` | `OK : submit_to_cashier = flux direct a_encaisser` |

## 5. Effets de bord assumés

- Aucune vente, aucun débit de stock, aucun paiement n'est créé par ces
  migrations (uniquement schéma + fonctions).
- 0066 **bloque** l'ajout/modification de pièce au-delà du stock disponible
  (contrôle serveur) ; il ne réserve pas le stock (le débit reste unique, à
  l'encaissement via `create_pos_sale_v2`).
- 0068 remplace `intervention_create` : l'appelant (service TypeScript) envoie
  déjà les 17 paramètres — compatible.
- 0069 autorise plusieurs chronomètres actifs par employé (un par ticket) ;
  les verrous de statut par fiche et les événements d'audit sont conservés.

## 6. Routage des scripts

```bash
# 1) Précontrôle (lecture seule, sans GO)
supabase/staging/chantier-2/c2-precheck.sh

# 2) Application (ÉCRITURE — exige --go ; SHA256 revérifié fichier par fichier)
supabase/staging/chantier-2/c2-apply.sh --go
#    ou une seule migration : --go --only=0070_add_caissier_to_user_role.sql

# 3) Postcontrôle (lecture seule)
supabase/staging/chantier-2/c2-postcheck.sh
```

Aucun de ces scripts ne pousse, ne déploie et ne touche à la Production.
