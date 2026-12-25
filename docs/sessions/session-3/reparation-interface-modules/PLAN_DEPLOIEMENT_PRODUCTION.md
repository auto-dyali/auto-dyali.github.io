# PLAN DE DÉPLOIEMENT PRODUCTION — MODULE STOCKAGE FICHIERS

> BRANCHE : `session-3-premium-global` — SHA : `423c90d`
> **Projet Production : `nxmsqqoflskfajqrqddw` (auto-dyali.github.io)**
> **GO REQUIS AVANT TOUT DÉPLOIEMENT PRODUCTION**

---

## 1. ÉTAT ACTUEL

### Staging (`yocufscgninxiihwiepa`)

- ✅ Migration 0047 appliquée (table `establishment_storage_files`)
- ✅ Migration 0049 appliquée (bucket `etablissements` + policies)
- ✅ Edge Function `upload-storage` déployée (ACTIVE, version 8)
- ✅ Edge Function `delete-storage` déployée (ACTIVE, version 8)
- ✅ RLS activé
- ✅ Policies Storage créées

### Production (`nxmsqqoflskfajqrqddw`)

- ❌ Migration 0047 : **À VÉRIFIER** (peut-être déjà appliquée)
- ❌ Migration 0049 : **À APPLIQUER**
- ❌ Edge Function `upload-storage` : **À DÉPLOYER**
- ❌ Edge Function `delete-storage` : **À DÉPLOYER**

---

## 2. PRÉREQUIS AVANT DÉPLOIEMENT PRODUCTION

### 2.1 Vérification de l'état des migrations Production

```bash
# Se linker au projet Production
npx supabase link --project-ref nxmsqqoflskfajqrqddw

# Vérifier si la table establishment_storage_files existe
npx supabase db query --remote --read-only \
  "SELECT EXISTS (SELECT FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'establishment_storage_files') as table_exists;"

# Vérifier si le bucket etablissements existe
npx supabase db query --remote --read-only \
  "SELECT EXISTS (SELECT FROM storage.buckets WHERE id = 'etablissements') as bucket_exists;"
```

**Si la table existe déjà** : la migration 0047 est déjà appliquée, ne pas la réappliquer.
**Si le bucket existe déjà** : la migration 0049 est déjà appliquée, ne pas la réappliquer.

### 2.2 Tests fonctionnels sur Staging

**BLOCAGE ACTUEL** : Les tests fonctionnels nécessitent des identifiants d'utilisateurs authentifiés.

**Actions nécessaires pour débloquer** :
1. Créer deux utilisateurs de test dans Staging (via dashboard Supabase) :
   - Utilisateur 1 : Manager — Établissement A
   - Utilisateur 2 : Manager ou Employé — Établissement B
2. Ou fournir les identifiants d'utilisateurs existants

**Tests à réaliser** :
1. Upload d'un fichier
2. Liste des fichiers
3. Téléchargement
4. Suppression
5. Quota atteint
6. Fichier trop volumineux
7. Type de fichier non autorisé
8. Permissions Manager vs Employé
9. Isolation entre établissements A et B
10. Réponses des Edge Functions et erreurs de permission

---

## 3. COMMANDES DE DÉPLOIEMENT PRODUCTION

### 3.1 Application des migrations (si non déjà appliquées)

```bash
# Se linker au projet Production
npx supabase link --project-ref nxmsqqoflskfajqrqddw

# Appliquer la migration 0047 (si non déjà appliquée)
npx supabase db query --remote --yes -f supabase/migrations/0047_storage_quota_and_usage_prepared_NOT_APPLIED.sql

# Appliquer la migration 0049 (si non déjà appliquée)
npx supabase db query --remote --yes -f supabase/migrations/0049_storage_bucket_etablissements.sql
```

**⚠️ IMPORTANT** : Vérifier d'abord si les migrations sont déjà appliquées pour éviter les erreurs.

### 3.2 Déploiement des Edge Functions

```bash
# Déployer upload-storage
npx supabase functions deploy upload-storage --project-ref nxmsqqoflskfajqrqddw --yes

# Déployer delete-storage
npx supabase functions deploy delete-storage --project-ref nxmsqqoflskfajqrqddw --yes
```

### 3.3 Vérification post-déploiement

```bash
# Vérifier que les Edge Functions sont déployées
npx supabase functions list --project-ref nxmsqqoflskfajqrqddw | grep -E "upload-storage|delete-storage"

# Vérifier que le bucket existe
npx supabase db query --remote --read-only \
  "SELECT id, name, public FROM storage.buckets WHERE id = 'etablissements';"

# Vérifier que les policies Storage existent
npx supabase db query --remote --read-only \
  "SELECT policyname, cmd FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname LIKE 'etablissements_%';"

# Vérifier que la table establishment_storage_files est accessible
npx supabase db query --remote --read-only \
  "SELECT COUNT(*) as total_files FROM establishment_storage_files;"
```

---

## 4. STRATÉGIE DE DÉPLOIEMENT FRONTEND

### 4.1 Merge de la branche vers main

```bash
# Vérifier qu'il n'y a pas de conflits
git fetch origin
git merge-tree $(git merge-base HEAD origin/main) HEAD origin/main

# Si pas de conflits, merger
git checkout main
git pull origin main
git merge session-3-premium-global
git push origin main
```

### 4.2 Déclenchement du déploiement GitHub Pages

Le déploiement GitHub Pages se déclenchera automatiquement après le push vers main.

**Vérifier le statut du déploiement** :
```bash
# Vérifier les GitHub Actions
gh run list --limit 5
```

### 4.3 Vérification post-déploiement frontend

1. Aller sur https://auto-dyali.github.io/
2. Se connecter en tant que Manager
3. Aller dans **Stockage fichiers**
4. Vérifier que la page se charge correctement
5. Tester l'upload d'un fichier
6. Tester la liste des fichiers
7. Tester le téléchargement
8. Tester la suppression

---

## 5. PLAN DE RETOUR ARRIÈRE

### 5.1 Rollback des migrations

**Si une migration cause un problème** :

```bash
# Pour la migration 0047 (supprimer la table et les fonctions)
npx supabase db query --remote --yes \
  "DROP TABLE IF EXISTS establishment_storage_files CASCADE;
   DROP FUNCTION IF EXISTS register_establishment_storage_file CASCADE;
   DROP FUNCTION IF EXISTS retire_establishment_storage_file CASCADE;
   DROP FUNCTION IF EXISTS establishment_storage_used_bytes CASCADE;
   DROP FUNCTION IF EXISTS establishment_storage_status CASCADE;"

# Pour la migration 0049 (supprimer le bucket et les policies)
npx supabase db query --remote --yes \
  "DROP BUCKET IF EXISTS etablissements;
   DROP POLICY IF EXISTS etablissements_select_own ON storage.objects;
   DROP POLICY IF EXISTS etablissements_insert_own ON storage.objects;
   DROP POLICY IF EXISTS etablissements_update_own ON storage.objects;"
```

**⚠️ ATTENTION** : Le rollback supprimera toutes les données. Sauvegarder avant toute opération.

### 5.2 Rollback des Edge Functions

```bash
# Supprimer les Edge Functions
npx supabase functions delete upload-storage --project-ref nxmsqqoflskfajqrqddw --yes
npx supabase functions delete delete-storage --project-ref nxmsqqoflskfajqrqddw --yes
```

### 5.3 Rollback du frontend

```bash
# Revenir au commit précédent
git revert HEAD
git push origin main
```

---

## 6. SCRIPTS DE VÉRIFICATION POST-DÉPLOIEMENT

### 6.1 Script de vérification complet

```bash
#!/bin/bash
# Script de vérification post-déploiement Production

set -e

PROJECT_REF="nxmsqqoflskfajqrqddw"

echo "=== Vérification des migrations ==="
npx supabase db query --remote --read-only \
  "SELECT EXISTS (SELECT FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'establishment_storage_files') as table_exists;"

echo "=== Vérification du bucket ==="
npx supabase db query --remote --read-only \
  "SELECT id, name, public FROM storage.buckets WHERE id = 'etablissements';"

echo "=== Vérification des policies Storage ==="
npx supabase db query --remote --read-only \
  "SELECT policyname, cmd FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname LIKE 'etablissements_%';"

echo "=== Vérification des Edge Functions ==="
npx supabase functions list --project-ref $PROJECT_REF | grep -E "upload-storage|delete-storage"

echo "=== Vérification de la table ==="
npx supabase db query --remote --read-only \
  "SELECT COUNT(*) as total_files FROM establishment_storage_files;"

echo "=== Déploiement vérifié avec succès ==="
```

### 6.2 Procédure de désactivation rapide du module

**Pour désactiver rapidement le module sans supprimer les données** :

```bash
# Option 1 : Supprimer les policies Storage (empêche tout accès)
npx supabase db query --remote --yes \
  "DROP POLICY IF EXISTS etablissements_select_own ON storage.objects;
   DROP POLICY IF EXISTS etablissements_insert_own ON storage.objects;
   DROP POLICY IF EXISTS etablissements_update_own ON storage.objects;"

# Option 2 : Supprimer les Edge Functions (empêche l'upload et la suppression)
npx supabase functions delete upload-storage --project-ref nxmsqqoflskfajqrqddw --yes
npx supabase functions delete delete-storage --project-ref nxmsqqoflskfajqrqddw --yes

# Option 3 : Masquer le menu "Stockage fichiers" dans le frontend
# (nécessite une modification du code frontend)
```

---

## 7. COMPARAISON STAGING VS PRODUCTION

### 7.1 État actuel

| Élément | Staging | Production |
|---------|---------|------------|
| Migration 0047 | ✅ Appliquée | ❓ À vérifier |
| Migration 0049 | ✅ Appliquée | ❌ À appliquer |
| Bucket `etablissements` | ✅ Créé | ❌ À créer |
| Policies Storage | ✅ Créées | ❌ À créer |
| Edge Function `upload-storage` | ✅ Déployée | ❌ À déployer |
| Edge Function `delete-storage` | ✅ Déployée | ❌ À déployer |
| RLS activé | ✅ Oui | ❓ À vérifier |

### 7.2 Actions nécessaires pour Production

1. Vérifier si la migration 0047 est déjà appliquée
2. Appliquer la migration 0049 (si non déjà appliquée)
3. Déployer les Edge Functions
4. Vérifier que les policies Storage sont créées
5. Tester le module frontend

---

## 8. CHECKLIST AVANT GO PRODUCTION

- [ ] Tests fonctionnels réalisés sur Staging (upload, liste, téléchargement, suppression)
- [ ] Tests de sécurité réalisés sur Staging (isolation entre établissements)
- [ ] Tests de permissions réalisés sur Staging (Manager vs Employé)
- [ ] Vérification de l'état des migrations Production
- [ ] Préparation du plan de rollback
- [ ] Préparation des scripts de vérification post-déploiement
- [ ] Coordination avec les autres sessions (pas de conflits)
- [ ] Validation du frontend (responsive, pas de débordement)
- [ ] GO explicite du propriétaire

---

## 9. CONCLUSION

Le module Stockage est **prêt pour le déploiement Production**, sous réserve de :

1. **Tests fonctionnels sur Staging** (nécessitent des identifiants d'utilisateurs)
2. **GO explicite du propriétaire**

**Aucun déploiement Production ne sera effectué sans GO explicite.**

Une fois le GO reçu, appliquer les commandes de la section 3 et vérifier avec les scripts de la section 6.