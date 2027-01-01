# Procédure purge Storage — objets artificiels (Staging)

**Statut : BLOQUÉ sécurisé.** Ne pas exécuter de suppression physique sans environnement/secret autorisés. Ne jamais supprimer d’objets réels clients.

## Ce qui est déjà prouvé
- Reset SQL marque les enregistrements `establishment_storage_files` comme `deleted_at` (soft-delete) pour l’établissement cible uniquement. Preuve staging (ROLLBACK, artificiels registre) : A 3->0 actifs/3 soft-deleted, B 2->2 actifs/0 soft-deleted.
- Fonction `storage_orphans_audit(p_retention_minutes integer)` présente.

## Workflow existant examiné
- Edge Function : `supabase/functions/purge-storage-orphans/index.ts`.
- Sécurité : exige header `x-purge-secret` == `STORAGE_PURGE_SECRET` (secret dédié, **jamais** service_role exposé au front). Rejette sinon 401.
- `dry_run` **obligatoire par défaut** (`true` sauf `dry_run: false` explicite).
- Audit : `rpc('storage_orphans_audit', { p_retention_minutes })` (service role côté fonction).
- Orphelins physiques (objet bucket sans métadonnée, hors rétention) : `supabase.storage.from('etablissements').remove(paths)`.
- Orphelins métadonnées (métadonnée active sans objet) : `UPDATE establishment_storage_files SET deleted_at=now()` (soft-delete réversible).
- Journalisation JSON console (counts, supprimés, erreurs, horodatage).
- Bucket : `etablissements`.

## Prérequis propriétaire (obligatoires avant exécution)
1. `STORAGE_PURGE_SECRET` (valeur fournie de manière sécurisée, non loggée).
2. Autorisation d’invoquer la fonction sur Staging (`yocufscgninxiihwiepa`) uniquement.
3. Fenêtre de test contrôlée + 2 établissements jetables (A/B) confirmés sans données réelles.
4. Jeu de fichiers **artificiels** créé pour le test (noms préfixés `ZZ_RESET_STORAGE_TEST_`), jamais des fichiers clients.

## Préparation (artificiels uniquement)
1. Créer 2 objets artificiels dans bucket `etablissements` :
   - `ZZ_RESET_STORAGE_TEST_A/factures/a1.pdf` (appartient à A)
   - `ZZ_RESET_STORAGE_TEST_B/factures/b1.pdf` (appartient à B)
2. Insérer métadonnées registre correspondantes dans `establishment_storage_files` (établissement A/B respectifs). Conserver IDs/paths.
3. Capturer état AVANT (SQL lecture + listing storage) : présence A et B.

## Preflight automatisé (sans suppression)
```bash
# Vérifie env/ref staging/présence secret sans afficher les valeurs (aucun appel HTTP)
node scripts/reset-compte-pro/storage-purge-preflight.mjs --check-only

# Dry-run HTTP (UNIQUEMENT si env autorisés présents) — n'envoie jamais dry_run:false
STORAGE_PURGE_PROJECT_REF=yocufscgninxiihwiepa SUPABASE_URL="https://yocufscgninxiihwiepa.supabase.co" STORAGE_PURGE_SECRET="$STORAGE_PURGE_SECRET" node scripts/reset-compte-pro/storage-purge-preflight.mjs --dry-run --retention=60 --limit=200
```

## Exécution contrôlée
1. **Dry-run** (obligatoire d’abord) :
   ```bash
   curl -sS -X POST "https://yocufscgninxiihwiepa.supabase.co/functions/v1/purge-storage-orphans" \
     -H "Content-Type: application/json" \
     -H "x-purge-secret: $STORAGE_PURGE_SECRET" \
     -d '{"dry_run":true,"retention_minutes":0,"limit":100}'
   ```
   Attendu : `dry_run=true`, aucun `supprimés_physique`/`marqués_métadonnée` effectif.
2. **Reset A** (registre) sur établissement A jetable (via fonction SQL/mode prévu) — vérifier métadonnées A soft-deleted, B intact.
3. **Purge réelle** (uniquement si dry-run conforme et périmètre artificiel confirmé) :
   ```bash
   curl -sS -X POST "https://yocufscgninxiihwiepa.supabase.co/functions/v1/purge-storage-orphans" \
     -H "Content-Type: application/json" \
     -H "x-purge-secret: $STORAGE_PURGE_SECRET" \
     -d '{"dry_run":false,"retention_minutes":0,"limit":100}'
   ```
4. Capturer état APRÈS.

## Vérifications / preuves attendues
- A (cible) : métadonnée soft-deleted, objet physique orphelin traité selon règles ; aucune référence active cassée.
- B (voisin) : **aucun objet supprimé, aucune métadonnée modifiée**.
- Aucun objet partagé / chemin ambigu supprimé (vérifier préfixe établissement = `establishment_id`).
- Rapport JSON + horodatage + logs : candidats, supprimés_physique, marqués_métadonnée, erreurs.
- SQL avant/après sur `establishment_storage_files` filtré aux IDs artificiels.

## Interdits
- Pas de `dry_run:false` sans dry-run préalable réussi.
- Pas d’exécution sans secret dédié autorisé.
- Pas de suppression de fichiers réels clients.
- Pas d’exécution en Production.
## Contrôle intégrité registre (lecture seule)
Avant toute décision de purge:
```bash
node scripts/reset-compte-pro/run-staging-sql.mjs --file scripts/reset-compte-pro/storage-integrity-check.sql --ref yocufscgninxiihwiepa --dry-run
# exécution lecture seule autorisée uniquement après validation humaine:
# node scripts/reset-compte-pro/run-staging-sql.mjs --file scripts/reset-compte-pro/storage-integrity-check.sql --ref yocufscgninxiihwiepa --execute-authorized
```
Le script vérifie: owner/path/bucket/préfixe établissement/orphelins/doublons. Tout objet ambigu/partagé/sans propriétaire = NON ÉLIGIBLE.
