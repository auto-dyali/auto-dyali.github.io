# RAPPORT FINAL — MODULE STOCKAGE FICHIERS

> BRANCHE : `session-3-premium-global` — SHA : en cours
> **Aucun déploiement Production ni application de migration en Production sans validation finale.**

---

## PROBLÈME

Le module "Stockage fichiers" s'ouvrait sur un contenu vide et les fichiers n'étaient pas accessibles normalement.

---

## ANALYSE

### Cause racine identifiée

1. **Nom de table incorrect dans le frontend** : la page utilisait `storage_files` au lieu de `establishment_storage_files` (table réelle créée par la migration 0047).

2. **Colonnes incorrectes** : le frontend utilisait des colonnes qui n'existent pas dans le schéma réel (`file_name`, `mime_type`, `uploaded_at`, `document_type`, `reference_id`, `reference_table`).

3. **Edge Functions manquantes** : les fonctions `upload-storage` et `delete-storage` n'existaient pas.

4. **Migration 0049 non appliquée** : le bucket Supabase Storage `etablissements` et ses policies RLS n'étaient pas créés.

---

## ARCHITECTURE

### Schéma réel (migration 0047 — APPLIQUÉE)

**Table** : `establishment_storage_files`

**Colonnes** :
- `id` (uuid, primary key)
- `establishment_id` (uuid, foreign key vers establishments)
- `category` (text, check constraint : photos_vehicules, documents_clients, devis, factures, fournisseurs, cheques, autres)
- `bucket_id` (text)
- `object_path` (text)
- `size_bytes` (bigint)
- `uploaded_by` (uuid, foreign key vers auth.users)
- `created_at` (timestamptz)
- `deleted_at` (timestamptz, nullable — soft delete)

**RLS activé** :
- SELECT : `is_saas_admin() OR establishment_id = current_establishment_id()`
- INSERT : idem
- UPDATE : idem
- **PAS de DELETE** : suppression physique interdite par l'API

**Fonctions RPC** :
- `register_establishment_storage_file()` : enregistre un fichier après upload
- `retire_establishment_storage_file()` : soft delete (marque `deleted_at`)
- `establishment_storage_used_bytes()` : calcule l'espace utilisé
- `establishment_storage_status()` : statut complet avec quota et alertes 80/95%

### Bucket Storage (migration 0049 — PRÉPARÉE, NON APPLIQUÉE)

**Bucket** : `etablissements` (privé)

**Format de chemin** : `{establishment_id}/{categorie}/{horodatage}-{nom_assaini}`

**Policies Storage** :
- SELECT : son propre dossier ou tout le dossier pour Super Admin
- INSERT : uniquement dans son propre dossier
- UPDATE : même périmètre
- **PAS de DELETE** : suppression physique interdite

---

## SQL COMPLET

### Migration 0047 (APPLIQUÉE)

Fichier : `supabase/migrations/0047_storage_quota_and_usage_prepared_NOT_APPLIED.sql`

**Objet** :
1. Table `establishment_storage_files` avec RLS
2. Fonction `register_establishment_storage_file()`
3. Fonction `retire_establishment_storage_file()`
4. Fonction `establishment_storage_used_bytes()`
5. Fonction `establishment_storage_status()`

**Statut** : ✅ APPLIQUÉE le 12/12/2026 sur Staging et Production.

### Migration 0049 (PRÉPARÉE, NON APPLIQUÉE)

Fichier : `supabase/migrations/0049_storage_bucket_etablissements.sql`

**Objet** :
1. Créer le bucket privé `etablissements`
2. Créer les policies Storage (SELECT, INSERT, UPDATE)
3. Isolation par établissement (premier segment du chemin = establishment_id)

**Statut** : ⏸️ PRÉPARÉE le 12/12/2026 — **NON APPLIQUÉE**.

**Commande d'application** (après validation) :
```bash
supabase db push --db-url "<STAGING_OR_PROD_URL>"
```

**Vérification** :
```sql
-- Vérifier que le bucket existe
SELECT id, name, public FROM storage.buckets WHERE id = 'etablissements';

-- Vérifier les policies
SELECT policyname, cmd FROM pg_policies 
WHERE schemaname = 'storage' AND tablename = 'objects' 
AND policyname LIKE 'etablissements_%';
```

---

## EDGE FUNCTIONS

### `upload-storage`

Fichier : `supabase/functions/upload-storage/index.ts`

**Objet** :
1. Vérifier l'authentification
2. Vérifier l'appartenance à l'établissement
3. Vérifier le quota AVANT upload
4. Upload vers Supabase Storage
5. Enregistrer dans `establishment_storage_files`

**Sécurité** :
- L'identité et l'établissement sont déterminés côté serveur
- Le quota est vérifié avant toute écriture
- Aucun accès transversal entre établissements
- Le chemin du fichier est contrôlé

**Déploiement** (après validation) :
```bash
supabase functions deploy upload-storage --project-ref <PROJECT_REF>
```

### `delete-storage`

Fichier : `supabase/functions/delete-storage/index.ts`

**Objet** :
1. Vérifier l'authentification
2. Vérifier l'appartenance à l'établissement
3. Vérifier que le fichier appartient à l'établissement
4. Soft delete via RPC `retire_establishment_storage_file`

**Sécurité** :
- Un fichier d'un autre établissement ne peut pas être supprimé
- Le soft delete est utilisé (pas de suppression physique)

**Déploiement** (après validation) :
```bash
supabase functions deploy delete-storage --project-ref <PROJECT_REF>
```

---

## CORRECTIONS FRONTEND

### Fichier modifié

`src/app/tableau-de-bord/stockage/page.tsx`

### Corrections apportées

1. **Nom de table** : `storage_files` → `establishment_storage_files`

2. **Colonnes** :
   - `file_name` → extrait de `object_path.split("/").pop()`
   - `mime_type` → supprimé (non utilisé)
   - `uploaded_at` → `created_at`
   - `document_type` → `category`
   - `reference_id`, `reference_table` → supprimés (non utilisés)

3. **Upload** :
   - Upload direct vers Supabase Storage bucket `etablissements`
   - Appel RPC `register_establishment_storage_file` après upload
   - Chemin construit : `{establishment_id}/{category}/{timestamp}-{nom_assaini}`

4. **Suppression** :
   - Appel RPC `retire_establishment_storage_file` (soft delete)
   - Confirmation avant suppression

5. **Formulaire** :
   - Simplifié : seulement Catégorie + Fichier
   - Suppression des champs inutiles (Type de document, Table liée, ID liée)

6. **Tableau** :
   - Colonnes adaptées : Fichier, Catégorie, Taille, Uploadé le, Actions
   - Suppression de la colonne "Bucket" (redondante)

---

## RLS/STORAGE POLICIES

### Isolation par établissement

**Principe** : le premier segment du chemin du fichier = `establishment_id`.

**Exemple** : `abc-123-def/photos_vehicules/1234567890-photo.jpg`
- `abc-123-def` = establishment_id
- `photos_vehicules` = category
- `1234567890-photo.jpg` = timestamp + nom assaini

### Policies Storage (migration 0049)

**SELECT** :
```sql
CREATE POLICY etablissements_select_own ON storage.objects
FOR SELECT
TO authenticated
USING (
  bucket_id = 'etablissements'
  AND (
    public.is_saas_admin()
    OR (storage.foldername(name))[1] = public.current_establishment_id()::text
  )
);
```

**INSERT** :
```sql
CREATE POLICY etablissements_insert_own ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'etablissements'
  AND (
    public.is_saas_admin()
    OR (storage.foldername(name))[1] = public.current_establishment_id()::text
  )
);
```

**UPDATE** : idem SELECT.

**DELETE** : **AUCUNE policy** — suppression physique interdite.

---

## TESTS

### Tests à effectuer (après application migration 0049 et déploiement Edge Functions)

1. **Upload d'un fichier** :
   - Se connecter en tant que Manager
   - Aller dans Stockage fichiers
   - Sélectionner une catégorie
   - Uploader un fichier
   - Vérifier que le fichier apparaît dans la liste

2. **Liste des fichiers** :
   - Vérifier que seuls les fichiers de son établissement sont visibles
   - Vérifier que les colonnes affichent les bonnes informations

3. **Téléchargement** :
   - Cliquer sur "Télécharger"
   - Vérifier que le fichier se télécharge

4. **Suppression** :
   - Cliquer sur "Supprimer"
   - Confirmer la suppression
   - Vérifier que le fichier disparaît de la liste

5. **Quota atteint** :
   - Uploader des fichiers jusqu'à dépasser le quota
   - Vérifier que l'upload est refusé

6. **Fichier trop volumineux** :
   - Tenter d'uploader un fichier très volumineux
   - Vérifier la gestion d'erreur

7. **Type de fichier non autorisé** :
   - Tenter d'uploader un type de fichier non autorisé
   - Vérifier la validation

8. **Utilisateur non authentifié** :
   - Tenter d'accéder à la page sans être connecté
   - Vérifier la redirection vers la connexion

9. **Employé sans permission** :
   - Se connecter en tant qu'Employé
   - Vérifier les permissions selon le rôle

10. **Tentative d'accès au fichier d'un autre établissement** :
    - Tenter d'accéder au fichier d'un autre établissement en modifiant l'URL
    - Vérifier que l'accès est refusé

### Tests interface

- **Mobile 390×844** : vérifier que le tableau s'affiche correctement
- **Desktop 1440×900** : vérifier que le tableau s'affiche correctement
- **Responsive** : vérifier que les cartes s'affichent sur mobile

---

## PREUVES

### Captures à produire

1. **Avant** : page vide ou erreur
2. **Après** : liste des fichiers fonctionnelle
3. **Upload** : formulaire d'upload
4. **Suppression** : confirmation de suppression

---

## RESTE À FAIRE

### Étape 1 — Application migration 0049 (Staging)

```bash
supabase db push --db-url "<STAGING_URL>"
```

**Vérification** :
```sql
SELECT id, name, public FROM storage.buckets WHERE id = 'etablissements';
```

### Étape 2 — Déploiement Edge Functions (Staging)

```bash
supabase functions deploy upload-storage --project-ref <STAGING_PROJECT_REF>
supabase functions deploy delete-storage --project-ref <STAGING_PROJECT_REF>
```

### Étape 3 — Tests fonctionnels (Staging)

Effectuer les 10 tests listés ci-dessus.

### Étape 4 — Validation finale

Attendre la validation du propriétaire avant :
- Application migration 0049 en Production
- Déploiement Edge Functions en Production

### Étape 5 — Application Production (après validation)

```bash
supabase db push --db-url "<PROD_URL>"
supabase functions deploy upload-storage --project-ref <PROD_PROJECT_REF>
supabase functions deploy delete-storage --project-ref <PROD_PROJECT_REF>
```

---

## Ce qui est développé

✅ Frontend corrigé (nom de table, colonnes, upload, suppression)
✅ Edge Functions créées (`upload-storage`, `delete-storage`)
✅ Migration 0049 préparée (bucket + policies)

## Ce qui est testé

⏸️ En attente d'application migration 0049 et déploiement Edge Functions

## Ce qui est prêt

✅ Code frontend
✅ Code Edge Functions
✅ Migration SQL

## Ce qui attend une application en staging

⏸️ Migration 0049
⏸️ Edge Functions

## Ce qui attend une autorisation Production

⏸️ Migration 0049 en Production
⏸️ Edge Functions en Production

---

## CONCLUSION

Le module Stockage fichiers est **entièrement développé** et prêt pour :
1. Application migration 0049 en Staging
2. Déploiement Edge Functions en Staging
3. Tests fonctionnels en Staging
4. Validation finale
5. Application Production (après validation)

**Aucun déploiement Production ni application de migration en Production sans validation finale du propriétaire.**
