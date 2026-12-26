# GUIDE D'APPLICATION — STOCKAGE FICHIERS SUR STAGING

> BRANCHE : `session-3-premium-global` — SHA : `386caf0`
> **Projet Staging : `yocufscgninxiihwiepa`**

---

## PRÉREQUIS VÉRIFIÉS

✅ Migration 0047 (dépendance de 0049) : **APPLIQUÉE** le 12/12/2026 sur Staging et Production  
✅ Migration 0049 : **PRÉPARÉE** (fichier : `supabase/migrations/0049_storage_bucket_etablissements.sql`)  
✅ Edge Functions créées : `upload-storage` et `delete-storage`  
✅ Frontend corrigé : `src/app/tableau-de-bord/stockage/page.tsx`  
✅ Aucun conflit avec les autres sessions (hunks distincts confirmés)

---

## ÉTAPE 1 — APPLICATION MIGRATION 0049 (STAGING)

### Option A : Via Supabase CLI (recommandé)

```bash
# Se connecter au projet Staging
supabase link --project-ref yocufscgninxiihwiepa

# Appliquer UNIQUEMENT la migration 0049 (ciblée)
supabase db push --include-migration 0049_storage_bucket_etablissements.sql
```

**⚠️ IMPORTANT** : Ne PAS utiliser `supabase db push` global (appliquerait les 40+ migrations "NOT_APPLIED").

### Option B : Via dashboard Supabase

1. Aller sur https://supabase.com/dashboard/project/yocufscgninxiihwiepa/sql
2. Copier-coller le contenu de `supabase/migrations/0049_storage_bucket_etablissements.sql`
3. Exécuter le SQL

### Option C : Via psql

```bash
psql "postgresql://postgres:yocufscgninxiihwiepa@aws-0-eu-west-1.pooler.supabase.com:5432/postgres" \
  -f supabase/migrations/0049_storage_bucket_etablissements.sql
```

---

## ÉTAPE 2 — VÉRIFICATION MIGRATION 0049

```sql
-- Vérifier que le bucket existe
SELECT id, name, public FROM storage.buckets WHERE id = 'etablissements';

-- Résultat attendu : 1 ligne, public = false

-- Vérifier les policies
SELECT policyname, cmd FROM pg_policies 
WHERE schemaname = 'storage' AND tablename = 'objects' 
AND policyname LIKE 'etablissements_%';

-- Résultat attendu : 3 policies (SELECT, INSERT, UPDATE)
```

---

## ÉTAPE 3 — DÉPLOIEMENT EDGE FUNCTIONS (STAGING)

```bash
# Se connecter au projet Staging
supabase link --project-ref yocufscgninxiihwiepa

# Déployer upload-storage
supabase functions deploy upload-storage --project-ref yocufscgninxiihwiepa

# Déployer delete-storage
supabase functions deploy delete-storage --project-ref yocufscgninxiihwiepa
```

**⚠️ VÉRIFIER** : Les secrets `SUPABASE_URL` et `SUPABASE_SERVICE_ROLE_KEY` sont déjà configurés (utilisés par d'autres Edge Functions).

---

## ÉTAPE 4 — TESTS FONCTIONNELS (10 TESTS)

### Test 1 : Upload d'un fichier

1. Se connecter en tant que Manager sur Staging
2. Aller dans **Stockage fichiers**
3. Sélectionner une catégorie (ex : "Photos des véhicules")
4. Uploader un fichier (ex : photo.jpg)
5. ✅ Vérifier que le fichier apparaît dans la liste

### Test 2 : Liste des fichiers

1. Vérifier que seuls les fichiers de son établissement sont visibles
2. ✅ Vérifier que les colonnes affichent : Fichier, Catégorie, Taille, Uploadé le, Actions

### Test 3 : Téléchargement

1. Cliquer sur "Télécharger"
2. ✅ Vérifier que le fichier se télécharge

### Test 4 : Suppression

1. Cliquer sur "Supprimer"
2. Confirmer la suppression
3. ✅ Vérifier que le fichier disparaît de la liste

### Test 5 : Quota atteint

1. Uploader des fichiers jusqu'à dépasser le quota (selon le forfait)
2. ✅ Vérifier que l'upload est refusé avec un message d'erreur

### Test 6 : Fichier trop volumineux

1. Tenter d'uploader un fichier très volumineux (> 100 Mo)
2. ✅ Vérifier la gestion d'erreur

### Test 7 : Type de fichier non autorisé

1. Tenter d'uploader un type de fichier non autorisé (ex : .exe)
2. ✅ Vérifier la validation (le accept attribut du input file)

### Test 8 : Utilisateur non authentifié

1. Se déconnecter
2. Tenter d'accéder à `/tableau-de-bord/stockage`
3. ✅ Vérifier la redirection vers la connexion

### Test 9 : Employé sans permission

1. Se connecter en tant qu'Employé
2. Aller dans **Stockage fichiers**
3. ✅ Vérifier les permissions selon le rôle (lecture seule ou accès complet)

### Test 10 : Tentative d'accès au fichier d'un autre établissement

1. Se connecter avec un compte de test (Établissement A)
2. Noter l'ID d'un fichier
3. Se connecter avec un autre compte (Établissement B)
4. Tenter d'accéder au fichier de l'Établissement A en modifiant l'URL
5. ✅ Vérifier que l'accès est refusé (RLS)

---

## ÉTAPE 5 — TESTS DE SÉCURITÉ

### Test sécurité 1 : Isolation stricte entre les comptes

```sql
-- Se connecter en tant qu'utilisateur de l'Établissement A
-- Vérifier qu'on ne voit que les fichiers de l'Établissement A
SELECT * FROM establishment_storage_files;

-- Se connecter en tant qu'utilisateur de l'Établissement B
-- Vérifier qu'on ne voit que les fichiers de l'Établissement B
SELECT * FROM establishment_storage_files;

-- ✅ Résultat : chaque utilisateur ne voit que ses propres fichiers
```

### Test sécurité 2 : Impossibilité d'accéder/supprimer un fichier d'un autre compte

```sql
-- Tenter de sélectionner un fichier d'un autre établissement
SELECT * FROM establishment_storage_files 
WHERE id = '<ID_FICHIER_AUTRE_ETABLISSEMENT>';

-- ✅ Résultat : 0 ligne (RLS bloque)

-- Tenter de supprimer un fichier d'un autre établissement
-- (via l'API ou le frontend)
-- ✅ Résultat : erreur "ACCES_REFUSE"
```

### Test sécurité 3 : Cohérence Storage et base de données

```sql
-- Vérifier que chaque fichier en base existe dans Storage
SELECT object_path FROM establishment_storage_files WHERE deleted_at IS NULL;

-- Vérifier dans le dashboard Supabase > Storage > etablissements
-- ✅ Résultat : tous les fichiers en base existent dans Storage
```

### Test sécurité 4 : Absence de fichiers orphelins après suppression

```sql
-- Supprimer un fichier via le frontend (soft delete)
-- Vérifier que le fichier a deleted_at != null
SELECT * FROM establishment_storage_files WHERE id = '<ID_FICHIER_SUPPRIME>';

-- ✅ Résultat : deleted_at est renseigné

-- Vérifier que le fichier n'est plus visible dans la liste
-- ✅ Résultat : le fichier a disparu de la liste
```

---

## ÉTAPE 6 — VALIDATION RESPONSIVE

### Mobile 390×844

1. Ouvrir la page Stockage fichiers sur mobile
2. ✅ Vérifier que le tableau s'affiche correctement (ou cartes sur mobile)
3. ✅ Vérifier que les boutons sont accessibles (≥ 44px)

### Desktop 1440×900

1. Ouvrir la page Stockage fichiers sur desktop
2. ✅ Vérifier que le tableau s'affiche correctement
3. ✅ Vérifier que les colonnes sont bien alignées

---

## ÉTAPE 7 — NON-RÉGRESSION

```bash
# TypeScript
npx tsc --noEmit

# Tests automatisés
npm test

# Lint
npm run lint

# Build
npm run build
```

**✅ Résultat attendu** : 0 erreur TypeScript, 336/336 tests, 0 erreur lint, build OK.

---

## ÉTAPE 8 — RAPPORT FINAL

Fournir :

- ✅ Branche et SHA final
- ✅ Liste exacte des fichiers modifiés
- ✅ Preuve de l'application de la migration sur Staging (capture dashboard ou résultat SQL)
- ✅ Preuve du déploiement des deux Edge Functions (capture dashboard ou logs)
- ✅ Résultat individuel des 10 tests
- ✅ Résultats des tests de sécurité
- ✅ Captures fonctionnelles
- ✅ Résultats TypeScript, tests, lint et build
- ✅ Liste des anomalies ou blocages restants
- ✅ Confirmation explicite que Production n'a pas été touchée

---

## VERDICT

**GO ou NO-GO pour la validation Production**, sans déployer celle-ci.

---

## COMMANDES RAPIDES (COPIER-COLLER)

```bash
# 1. Lien vers Staging
supabase link --project-ref yocufscgninxiihwiepa

# 2. Application migration 0049 (ciblée)
supabase db push --include-migration 0049_storage_bucket_etablissements.sql

# 3. Déploiement Edge Functions
supabase functions deploy upload-storage --project-ref yocufscgninxiihwiepa
supabase functions deploy delete-storage --project-ref yocufscgninxiihwiepa

# 4. Vérification
psql "postgresql://postgres:yocufscgninxiihwiepa@aws-0-eu-west-1.pooler.supabase.com:5432/postgres" \
  -c "SELECT id, name, public FROM storage.buckets WHERE id = 'etablissements';"

# 5. Tests
npx tsc --noEmit && npm test && npm run lint && npm run build
```

---

**⚠️ RAPPEL** : Aucun déploiement Production à cette étape. Attendre validation finale.