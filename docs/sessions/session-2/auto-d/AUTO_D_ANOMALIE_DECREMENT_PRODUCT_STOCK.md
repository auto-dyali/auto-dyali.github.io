# AUTO D — FICHE D'ANOMALIE : `decrement_product_stock` (défaut préexistant)

> **Cette fiche est VOLONTAIREMENT SÉPARÉE du paquet B-02 / B-02bis / B-03.**
> Le défaut décrit ci-dessous **n'est pas corrigé** par l'intervention
> Production préparée : il est **antérieur** à AUTO_D, **sans rapport** avec
> le type de `products.stock`, et son traitement relève d'un chantier distinct.
>
> **Aucune modification n'a été apportée à la fonction, ni en local, ni à
> distance.** Cette fiche est un constat documenté + une recommandation.

| | |
|---|---|
| **Anomalie** | `public.decrement_product_stock()` échoue sur une colonne inexistante |
| **Cible** | Production `nxmsqqoflskfajqrqddw` (et la version du dépôt) |
| **Détectée le** | 11/12/2026, pendant la préparation de l'intervention Production (relevé **lecture seule**) |
| **Périmètre AUTO_D** | ⛔ **HORS PÉRIMÈTRE** — non traité, non corrigé, non inclus dans B-02 / B-02bis / B-03 |
| **Impact B-03** | ✅ **AUCUN** — voir §4 : le type de `stock` ne change pas l'existence de la colonne `updated_at` |
| **Impact B-02 / B-02bis** | ✅ **AUCUN** — la fonction n'est ni appelée ni modifiée par le paquet |
| **Statut** | 🔴 **OUVERT** — à traiter dans un chantier dédié |

---

## 1. DESCRIPTION

La fonction `public.decrement_product_stock(p_product_id uuid, p_quantity integer)`
exécute un `UPDATE` qui écrit **deux** colonnes :

```sql
update public.products
   set stock = greatest(coalesce(stock, 0) - p_quantity, 0),
       updated_at = now()          -- ← colonne ABSENTE de public.products
 where id = p_product_id
   and establishment_id = public.current_establishment_id()
returning stock into v_stock;
```

Or **`public.products` n'a pas de colonne `updated_at`** (relevé Production du
11/12/2026, `information_schema.columns` : 19 colonnes, aucune `updated_at`).
L'instruction échoue donc avec :

```
ERROR:  column "updated_at" of relation "products" does not exist
```

### 1.1 État du dossier

| Cible | Signature | `updated_at` sur `products` | État |
|---|---|---|---|
| **Production** | `decrement_product_stock(uuid, integer)` | ❌ absente | 🔴 **cassée** |
| **Dépôt (migration 0044)** | `decrement_product_stock(uuid, integer)` | ❌ absente (le dépôt ne crée pas la colonne) | 🔴 **cassée** |
| **Staging** | fonction **absente** (migration 0044 non appliquée) | — | ⚪ sans objet |

> Le défaut est donc **présent dans le dépôt lui-même** : la migration 0044
> `contacts_et_stock_atomique.sql` écrit une colonne que le schéma ne définit
> pas. C'est un **défaut préexistant**, antérieur à AUTO_D.

### 1.2 Qui est appelé

| Emplacement | Appel | Conséquence |
|---|---|---|
| `src/components/quotes-module.tsx` (ligne ~330) | `supabase.rpc("decrement_product_stock", …)` | 🔴 **échec à l'exécution** : la sortie de stock liée à un devis échoue |
| `scripts/check-db.mjs` (ligne ~65) | sonde de présence de la RPC | ⚪ la sonde passe (la fonction existe), elle ne teste pas son exécution |
| `supabase/security/remediation_061/002_execute_public_corrections.sql` | `revoke all … from public` | ⚪ durcissement d'ACL, sans rapport |
| `supabase/security/remediation_062/001_fix_is_manager.sql` | commentaire « garde interne » | ⚪ sans rapport |

### 1.3 Autres écarts constatés sur cette fonction (hors périmètre également)

| # | Constat | Détail |
|---|---|---|
| E1 | **Colonne inexistante** | `updated_at` (cause racine du défaut) |
| E2 | **ACL trop large** | en Production : `proacl = {=X/postgres, postgres=X/postgres, authenticated=X/postgres}` — le symbole `=` signifie **PUBLIC a EXECUTE** : `anon` peut appeler la fonction (elle est refusée en interne par `is_manager()`, mais l'ACL est inutilement large) |
| E3 | **Arrondi du compteur** | `v_stock integer` + `returning stock into v_stock` : après B-03 (`numeric(12,2)`), la valeur affectée à `v_stock` serait **arrondie** (le contrôle de stock resterait sur une valeur entière alors que le compteur devient fractionnaire) |
| E4 | **Divergence local ↔ Production** | la version du dépôt (migration 0044) utilise `public.current_establishment_id()` et lève `42501` ; la version Production lève une exception **sans code SQL** (`raise exception 'Accès refusé : réservé aux managers.'`) — comportement différent selon la cible |
| E5 | **`greatest(..., 0)`** | écrase le stock à 0 au lieu de refuser la survente (la migration 0044 du dépôt a corrigé ce point, mais ce correctif n'est **pas** en Production) |

> E2, E3, E4 et E5 **ne sont pas corrigés** ici non plus : ils appartiennent au
> même chantier que E1.

---

## 2. PREUVE DU CONSTAT (lecture seule, 11/12/2026)

```sql
-- 1) La colonne n'existe pas
select column_name from information_schema.columns
 where table_schema = 'public' and table_name = 'products' and column_name = 'updated_at';
-- → 0 ligne

-- 2) La fonction écrit pourtant la colonne
select pg_get_functiondef(p.oid) from pg_proc p
 join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname = 'decrement_product_stock';
-- → « … set stock = greatest(...), updated_at = now() … »

-- 3) ACL : PUBLIC a EXECUTE
select p.proacl::text from pg_proc p
 join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname = 'decrement_product_stock';
-- → {=X/postgres,postgres=X/postgres,authenticated=X/postgres}
```

> Aucune de ces requêtes n'écrit. Le défaut est établi **sans exécution de la
> fonction** : celle-ci échouerait de toute façon, et l'exiger en Production
> modifierait des données de stock — interdit hors GO.

---

## 3. POURQUOI CE DÉFAUT EST HORS DU PAQUET AUTO_D

| Argument | Détail |
|---|---|
| **Antériorité** | la fonction et son code ont été introduits par les migrations `0012` puis `0044`, bien avant AUTO_D ; le schéma `products` n'a jamais eu `updated_at` |
| **Indépendance vis-à-vis de B-03** | B-03 ne fait qu'élargir le **type** de `stock` ; l'échec provient d'une **colonne absente**, pas du type — l'appel échouerait à l'identique avant et après B-03 |
| **Indépendance vis-à-vis de B-02 / B-02bis** | ces migrations ne créent, ne modifient et n'appellent pas `decrement_product_stock` |
| **Périmètre du paquet** | le paquet AUTO_D porte sur le **parcours de remboursement POS** (`sales`, `payments`, `stock_movements`, `audit_log`, `products.stock`) |
| **Séparation demandée** | la consigne impose que ce défaut reste dans une fiche distincte et **ne soit pas corrigé** dans ce paquet |

---

## 4. IMPACT SUR LE PAQUET B-02 / B-02bis / B-03

| Élément | Impact | Preuve |
|---|---|---|
| `ALTER TABLE products ALTER COLUMN stock TYPE numeric(12,2)` | ✅ **aucun** | la conversion ne touche que la colonne `stock` ; `updated_at` reste absente, la fonction reste cassée **à l'identique** |
| `auto_d_b03_stock_backup` | ✅ aucun | ne référence que `products.id` et `products.stock` |
| `refund_pos_sale` (B-02) | ✅ aucun | n'appelle pas `decrement_product_stock` ; utilise `update products set stock = stock + v_delta` |
| Policies restrictives B-02 / B-02bis | ✅ aucun | portent sur `payments`, `sales`, `stock_movements`, `audit_log` — pas sur `products` |
| Réversibilité | ✅ inchangée | le rollback B-03 ne touche pas `updated_at` |
| Comportement du module Devis | ⚠️ **inchangé** | l'appel échoue déjà aujourd'hui ; B-03 n'aggrave ni n'améliore ce point |

**Conclusion** : l'anomalie est **neutre** pour le paquet AUTO_D. Elle peut
être traitée **indépendamment**, avant ou après l'intervention Production.

---

## 5. RECOMMANDATION (chantier distinct — non exécuté)

Deux options, à arbitrer par le propriétaire. **Aucune n'est appliquée ici.**

### Option 1 — Aligner la fonction sur le schéma (recommandée)

Retirer `updated_at = now()` de l'`UPDATE` (la table ne suit pas cette
convention) **et** durcir l'ACL :

```sql
-- ⚠ FRAGMENT PROPOSÉ — NON APPLIQUÉ, NON VALIDÉ, hors paquet AUTO_D
revoke all on function public.decrement_product_stock(uuid, integer) from public;
revoke all on function public.decrement_product_stock(uuid, integer) from anon;
revoke all on function public.decrement_product_stock(uuid, integer) from service_role;
grant  execute on function public.decrement_product_stock(uuid, integer) to authenticated;
```

Avantages : correctif minimal, aligné sur le modèle de sécurité déjà retenu
par B-02 (mêmes ACL, même logique de rôle interne).

### Option 2 — Ajouter la colonne `updated_at`

`ALTER TABLE public.products ADD COLUMN updated_at timestamptz` puis backfill.
**Attention** : cela modifierait le schéma de `products` et **interagirait
avec B-03** (même table, même fenêtre de verrou) — il faudrait alors
ordonnancer les deux opérations. **Déconseillé dans le paquet AUTO_D.**

### Option 3 — Reprendre la version du dépôt (migration 0044)

La version du dépôt corrige au passage E3 (arrondi), E4 (code `42501`) et E5
(survente). Elle est plus large : elle touche `clients`, `suppliers`, des
triggers et `mouvement_stock`. **Hors périmètre AUTO_D** ; à traiter dans un
chantier de mise à niveau du schéma.

---

## 6. CRITÈRES DE CLÔTURE (à relever par le chantier dédié)

| # | Critère | Attendu |
|---|---|---|
| 1 | `updated_at` absent de `public.products` **ou** présent et alimenté | cohérence schéma/fonction |
| 2 | `decrement_product_stock` s'exécute sans erreur sur un produit de test | aucune erreur SQL |
| 3 | Le stock décrémenté est exact (pas d'arrondi) après B-03 | valeur fractionnaire conservée |
| 4 | `acl` de la fonction | `anon` et `service_role` révoqués |
| 5 | Un `employee` est refusé | `42501` explicite |
| 6 | Le module Devis n'échoue plus sur la décrémentation de stock | recette manuelle |

> Les critères 1 à 6 exigent une **écriture** (correction + test) :
> ils sont **hors de l'autorisation actuelle**. Ils seront à jouer dans le
> chantier dédié, après GO.

---

## 7. RÉFÉRENCES

- Paquet Production : `docs/sessions/session-2/auto-d/AUTO_D_PRODUCTION_B02_B03_DOSSIER_INTERVENTION.md` (§10.3)
- Dossier consolidé : `docs/sessions/session-2/auto-d/AUTO_D_TESTS_INTEGRATION_P05_P07.md` (§13.6)
- Migration d'origine : `supabase/migrations/0012_decrement_product_stock.sql`
- Version du dépôt : `supabase/migrations/0044_contacts_et_stock_atomique.sql`
- Appelant : `src/components/quotes-module.tsx`
- Security ACL : `supabase/security/remediation_061/002_execute_public_corrections.sql`
