# AUTO DYALI — Exécution contrôlée de la migration 0044

> **Statut : EN ATTENTE DE GO EXPLICITE pour la PRODUCTION.**
> Aucun DDL, DML, GRANT ou REVOKE n'a été exécuté sur la base de production.
> Seuls des contrôles **en lecture seule** (transaction `READ ONLY`) ont été faits.

---

## 1. Fichiers concernés

| Rôle | Chemin |
|---|---|
| Migration (à exécuter) | `supabase/migrations/0044_contacts_et_stock_atomique.sql` |
| Précontrôles SQL (lecture seule) | `ops/precheck-0044.sql` |
| Précontrôles Terminal | `ops/precheck-0044.sh` |
| Postcontrôles SQL (lecture seule) | `ops/postcheck-0044.sql` |
| Postcontrôles Terminal | `ops/postcheck-0044.sh` |
| Test de comportement (transaction annulée) | `ops/postcheck-0044-behaviour.sql` |
| Rollback (modification — GO distinct) | `ops/rollback-0044.sql` |
| Validation locale reproductible | `ops/validate-0044-local.sh` + `ops/validate-0044-local-stub.sql` |
| Preuve horodatée des précontrôles | `supabase/verification/auto-d/20261212153459_precheck_0044_PROD_nxmsqqoflskfajqrqddw.txt` |

**SHA-256 de la migration à exécuter (v3) :**

```
db0b70fc751372a52606db4af76752cd2287708f5f411e929382ec040a85e6f9
```

> L'empreinte `5746a544554cc64e2bfde374ca422a494a0dd34be3536c12f32961e1cc0ceb73`
> (v2) est **périmée** : elle correspond à une version abandonnée lors de
> l'audit pré-exécution. **Ne jamais utiliser l'ancien SHA.**

## 2. Environnements

| | |
|---|---|
| Production | `nxmsqqoflskfajqrqddw` — pooler `aws-0-eu-west-1.pooler.supabase.com:6543` — PostgreSQL 17.11 |
| Staging | `yocufscgninxiihwiepa` — pooler port 5432 |

La référence du projet est portée par le rôle de connexion (`postgres.<ref>`),
elle n'est jamais devinée.

## 3. Pourquoi la version v3 remplace la v2

Trois défauts ont été mis en évidence par les précontrôles réels sur la base
de production (et reproduits sur un PostgreSQL local) :

| # | Constat | Correction v3 |
|---|---|---|
| 1 | `public.ad_sync_contact_meta()` (non SECURITY DEFINER) appelle `public.ad_notes_meta()`, dont l'`EXECUTE` est retiré à `PUBLIC` et `anon` : toute écriture par un rôle sans droit sur le décodeur échouerait avec `permission denied for function ad_notes_meta`. | Trigger passé en `SECURITY DEFINER` (testé : le contrôle RLS reste appliqué au rôle appelant, aucune fuga). |
| 2 | À l'`INSERT`, une valeur saisie directement dans une colonne dédiée était écrasée par `NULL` si les métadonnées étaient absentes. | À l'`INSERT`, la saisie directe est conservée quand la métadonnée est absente ; en `UPDATE`, la suppression d'une clé reste répercutée (colonne à `NULL`). |
| 3 | **`products.updated_at` N'EXISTE PAS** en production (la table ne porte que `created_at`). La RPC 0012 en place écrit pourtant `updated_at = now()` : elle est **déjà cassée** (`column updated_at does not exist`) et la migration l'aurait reproduit. | Les deux RPC n'écrivent plus que `stock`. L'application n'utilise jamais `products.updated_at`. |

## 4. Précontrôles — déjà exécutés sur la PRODUCTION (lecture seule)

```bash
cd "/Users/hind/Documents/Default Project/auto-plus/worktrees/auto-dyali-phase2"
ops/precheck-0044.sh --env=prod --allow-production
```

Résultat réel du 2026-12-12T15:35:00Z : **PASS=48 · INFO=23 · FAIL=0** (code de sortie 0).

Points saillants constatés :

- `products.stock` = `integer NOT NULL` (compatible avec la règle « quantité entière ») ;
- `stock_movements.actor_id` nullable, `quantity` numeric, `direction` = enum `stock_move_dir` ;
- 0 client et 0 fournisseur en base → **le backfill n'a rien à traiter** ;
- 15 produits, aucun stock négatif ou fractionnaire ;
- `decrement_product_stock` est aujourd'hui exécutable par **PUBLIC et anon**
  (c'est précisément ce que 0044 corrige) ;
- RLS actif sur `clients` et `suppliers` (`password_rotation_required` est
  `RESTRICTIVE`) : 0044 ne modifie aucune policy.

## 5. Application — procédure exacte

### 5.1 Par le SQL Editor Supabase (méthode de référence)

1. Ouvrir le projet **`nxmsqqoflskfajqrqddw`** (PRODUCTION) → **SQL Editor** → **New query**.
2. Vérifier l'empreinte du fichier à coller (optionnel, côté Terminal) :
   ```bash
   shasum -a 256 supabase/migrations/0044_contacts_et_stock_atomique.sql
   # doit renvoyer : db0b70fc751372a52606db4af76752cd2287708f5f411e929382ec040a85e6f9
   ```
3. Coller **le contenu intégral** de `supabase/migrations/0044_contacts_et_stock_atomique.sql` (381 lignes).
4. **Run**. Résultat attendu : `Success. No rows returned` (le script porte son propre `begin … commit`).
5. En cas d'erreur : ne rien relancer à l'aveugle, transmettre le message exact — la transaction est annulée en bloc (tout ou rien).

### 5.2 Par le Terminal (équivalent, après GO)

```bash
cd "/Users/hind/Documents/Default Project/auto-plus/worktrees/auto-dyali-phase2"
{
  echo "BEGIN;"
  cat supabase/migrations/0044_contacts_et_stock_atomique.sql
  echo "COMMIT;"
} | PGOPTIONS="-c statement_timeout=180000" \
  /Library/PostgreSQL/18/bin/psql \
    --host=aws-0-eu-west-1.pooler.supabase.com --port=6543 --dbname=postgres \
    --username=postgres.nxmsqqoflskfajqrqddw --no-password \
    --set=ON_ERROR_STOP=1 --file=-
```

> Le mot de passe est lu par `psql` dans `~/.pgpass` (variable `PGPASSFILE`) :
> il n'est jamais écrit dans une commande, un historique ou une preuve.

## 6. Postcontrôles — après application

### 6.1 Structure et privilèges (lecture seule)

```bash
ops/postcheck-0044.sh --env=prod --allow-production
```

Attendu : `RÉSULTAT GLOBAL : PASS` (49 contrôles PASS, 0 FAIL).

### 6.2 Comportement + idempotence (transaction annulée, aucun effet persistant)

```bash
ops/postcheck-0044.sh --env=prod --allow-production --behaviour
```

Cette commande :
1. rejoue le fichier de migration **dans une transaction annulée** → preuve
   d'idempotence sans rien laisser ;
2. exécute 12 tests de comportement (refus d'autorisation, direction `NULL`,
   quantité fractionnaire, survente, cohérence stock/journal, synchronisation
   des métadonnées, suppression répercutée, saisie directe préservée).

### 6.3 Contrôle manuel équivalent dans le SQL Editor

```sql
-- vérifie l'existence et les droits, sans rien écrire
select p.proname,
       pg_get_function_identity_arguments(p.oid) as args,
       has_function_privilege('anon', p.oid, 'EXECUTE')         as anon,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated,
       has_function_privilege('service_role', p.oid, 'EXECUTE')  as service_role
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname in ('ad_notes_meta','ad_sync_contact_meta','mouvement_stock','decrement_product_stock')
 order by 1;

select tablename, column_name, data_type
  from information_schema.columns
 where table_schema = 'public'
   and ((tablename = 'clients' and column_name in ('client_type','ice','rc'))
     or (tablename = 'suppliers' and column_name in
         ('category','ice','rc','address','city','payment_terms','delivery_delay')))
 order by tablename, column_name;

select tgrelid::regclass::text as table_name, tgname, tgenabled
  from pg_trigger
 where tgname in ('trg_clients_ad_meta','trg_suppliers_ad_meta') and not tgisinternal;
```

## 7. Rollback — GO DISTINCT REQUIS

```bash
# Fichier : ops/rollback-0044.sql (à coller tel quel dans le SQL Editor)
```

Effets : suppression des 10 colonnes ajoutées, de la contrainte, des 2 triggers
et des 3 fonctions créées par 0044 ; **restauration** de
`decrement_product_stock` (jamais de `DROP` — le module Devis l'appelle) dans
sa version 0012.

Point d'attention assumé : la version 0012 restaurée est identique à l'originale
**sauf** la ligne `updated_at = now()`, qui est retirée parce que la colonne
n'existe pas en production (la conserver réinstallerait une RPC inutilisable).
Les `notes` ne sont jamais touchées : relancer 0044 reconstruit les colonnes.

## 8. Risques

| Risque | Impact | Maîtrise |
|---|---|---|
| `decrement_product_stock` passe de « troncature à 0 » à « refus de survente » | Un devis converti en vente sans stock suffisant échoue (la vente est annulée par le code applicatif) | Comportement conforme au contrat déjà documenté dans `src/components/quotes-module.tsx` ; le POS n'utilise pas cette RPC (`create_pos_sale_v2`) |
| Retrait de l'`EXECUTE` à `PUBLIC`/`anon` | Un appel anon direct de `decrement_product_stock` échoue | Le corps de la fonction refusait déjà les non-managers ; aucune régression applicative |
| `SECURITY DEFINER` sur le trigger de synchronisation | Élargissement de privilège théorique | Testé : l'isolation RLS par établissement reste appliquée au rôle appelant |
| Ajout de colonnes sur `clients`/`suppliers` | Aucun impact (0 ligne aujourd'hui) | Opérations additives, idempotentes |
| Colonne `client_type` contraignante (`NOT VALID`) | Une écriture avec un type non prévu est refusée | Liste explicite + `NULL` autorisé ; aucun type hors liste en base |

## 9. Historique des empreintes

| Version | SHA-256 | État |
|---|---|---|
| v2 | `5746a544554cc64e2bfde374ca422a494a0dd34be3536c12f32961e1cc0ceb73` | **Périmée** — abandonnée après les précontrôles Production |
| **v3** | `db0b70fc751372a52606db4af76752cd2287708f5f411e929382ec040a85e6f9` | **Valide** — à exécuter après GO explicite |

Le fichier v3 n'a plus été modifié après le calcul de cette empreinte.
