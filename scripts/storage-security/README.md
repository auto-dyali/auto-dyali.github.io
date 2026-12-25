# DOCUMENTATION D'EXPLOITATION — SÉCURITÉ STORAGE AUTO DYALI

> Bucket `etablissements` (privé) — circuit canonique d'upload + quota + anti-contournement + audit/purge orphelins.
> Migrations : `0047` (registre+quota), `0049` (bucket+policies), `20261225120000` (quota atomique), `20261225130000` (audit orphelins), `20261225140000` (blocage upload direct).

---

## 1. CIRCUIT CANONIQUE D'UPLOAD

```
Frontend (stockage/page.tsx)
   │  supabase.functions.invoke("upload-storage", { file, category })
   ▼
Edge Function `upload-storage`  (client utilisateur JWT + client admin service_role)
   │  1. auth.getUser()           → identité réelle (JWT)
   │  2. get_my_profile           → établissement (côté serveur)
   │  3. establishment_storage_status → quota (contrôle exact pré-upload)
   │  4. supabaseAdmin.storage.upload()   → écriture Storage via service_role (BYPASSRLS)
   │  5. rpc register_establishment_storage_file → quota ATOMIQUE + métadonnée
   │     (en cas d'échec 5 : supabaseAdmin.storage.remove() → zéro orphelin)
   ▼
Réponse { ok, file_id, object_path, size_bytes }
```

**Règle d'or** : un utilisateur `anon`/`authenticated` ne peut **PAS** écrire directement dans le bucket `etablissements` (policy RESTRICTIVE `ad_storage_block_direct_insert`). Seul le `service_role` (Edge Function) le peut.

---

## 2. POLICIES STORAGE (bucket etablissements)

| Policy | Type | Cmd | Rôles | Effet |
|---|---|---|---|---|
| `ad_storage_block_direct_insert` | RESTRICTIVE | INSERT | anon, authenticated | **BLOQUE** tout INSERT direct dans `etablissements` (42501) |
| `etablissements_insert_own` | PERMISSIVE | INSERT | authenticated | (rendue inopérante par la restrictive pour anon/authenticated) |
| `etablissements_select_own` | PERMISSIVE | SELECT | authenticated | lecture dossier propio |
| `etablissements_update_own` | PERMISSIVE | UPDATE | authenticated | mise à jour dossier propio |
| *(aucune DELETE etablissements_**)* | — | DELETE | — | suppression physique réservée à l'API Storage / purge |

> La policy RESTRICTIVE est **ET** avec les PERMISSIVES. Comme sa condition (`bucket_id <> 'etablissements'`) est **fausse** pour ce bucket, tout INSERT anon/authenticated y est refusé. Les **autres buckets** ne sont pas affectés (condition vraie). Le `service_role` (BYPASSRLS + hors `TO anon, authenticated`) n'est pas visé.

---

## 3. QUOTA

- **Quota par plan** : `plans.storage_mb` (ex. standard = 1 Go).
- **Contrôle pré-upload** (Edge Function) : `used_bytes + taille_fichier > quota` → refus `403 QUOTA_DEPASSE` **avant** écriture Storage (zéro orphelin).
- **Contrôle atomique final** (RPC `register_establishment_storage_file`, migration `20261225120000`) : verrou `SELECT ... FOR UPDATE` sur la ligne établissement → **sérialise** les enregistrements concurrents → pas de dépassement par course concurrente. Exception `53100 QUOTA_DEPASSE`.
- **Libération du quota** : le quota compte les métadonnées `deleted_at IS NULL`. La purge orphelins marque `deleted_at` (soft delete) → le quota est libéré. La suppression physique (API Storage) ne touche que des fichiers **sans** métadonnée active (orphelins) → pas d'impact quota.

---

## 4. AUDIT DES ORPHELINS (lecture seule)

Fonction `public.storage_orphans_audit(p_retention_minutes)` — migration `20261225130000`. **Ne supprime rien.**

- **Orphelins `physique`** : objet Storage sans métadonnée active, créé depuis > rétention (exclut les uploads en cours).
- **Orphelins `metadonnee`** : métadonnée active sans objet Storage.

```bash
# Audit complet (service_role / Super Admin) :
supabase db query --remote --read-only -f scripts/storage-security/audit-orphans.sql
```

> Un Manager (authenticated) exécutant l'audit ne voit que **son** établissement (RLS). L'audit complet (tous établissements) requiert `service_role` (Edge Function) ou Super Admin.

---

## 5. PURGE DES ORPHELINS (Edge Function `purge-storage-orphans`)

**Sécurité** :
- Secret dédié `STORAGE_PURGE_SECRET` (en-tête `x-purge-secret`) — **jamais** la clé service_role, **jamais** exposé au frontend.
- `dry_run` **obligatoire par défaut** : sans `{"dry_run": false}` explicite, **aucune suppression** (seul le rapport des candidats est produit).
- Seuil de rétention configurable (`retention_minutes`, défaut 60).
- Idempotent, journalisé (console serveur).

**Mécanisme** :
- Orphelins **physiques** → suppression via **API Storage** (`storage.remove`) — le trigger `protect_delete` interdit le DELETE SQL direct sur `storage.objects`.
- Orphelins **métadonnées** → **soft delete** (`deleted_at`, réversible) sur `establishment_storage_files`.

```bash
# 1. Configurer le secret (une fois, côté serveur) :
supabase secrets set STORAGE_PURGE_SECRET="<secret-fort>" --project-ref <REF> --yes

# 2. Dry-run (LISTER les candidats, sans supprimer) :
curl -s -X POST "https://<REF>.supabase.co/functions/v1/purge-storage-orphans" \
  -H "apikey: <ANON_KEY>" -H "x-purge-secret: <STORAGE_PURGE_SECRET>" \
  -H "Content-Type: application/json" -d '{"dry_run": true, "retention_minutes": 60}'

# 3. Réelle (APRÈS validation du dry-run) :
curl -s -X POST "https://<REF>.supabase.co/functions/v1/purge-storage-orphans" \
  -H "apikey: <ANON_KEY>" -H "x-purge-secret: <STORAGE_PURGE_SECRET>" \
  -H "Content-Type: application/json" -d '{"dry_run": false, "retention_minutes": 60}'
```

**Procédure sûre** : dry_run → inspecter `candidats` → dry_run false → revérifier l'audit (0 orphelin).

---

## 6. SCRIPTS DE TEST (vrais rôles)

```bash
# Contrôle des policies :
supabase db query --remote --read-only -f scripts/storage-security/check-policies.sql
# Upload direct refusé (anon/authenticated) + autre bucket non affecté + service_role autorisé :
supabase db query --remote --yes -f scripts/storage-security/test-direct-upload-blocked.sql
# Quota atomique + isolation multi-établissements :
supabase db query --remote --yes -f scripts/storage-security/test-quota-and-concurrency.sql
# Audit orphelins :
supabase db query --remote --read-only -f scripts/storage-security/audit-orphans.sql
```

> `test-direct-upload-blocked.sql` et `test-quota-and-concurrency.sql` **échouent volontairement** sur les INSERT/INSERT-refusés (c'est le comportement attendu : les écritures directes/refusées doivent lever une erreur 42501/53100). Lire les messages d'erreur pour conclure.

---

## 7. ROLLBACK

| Migration | Rollback | Effet |
|---|---|---|
| `20261225120000` (quota atomique) | `supabase/rollback/20261225120000_storage_quota_atomic_check_ROLLBACK.sql` | Rétablit la fonction sans contrôle quota atomique (l'Edge Function garde son contrôle pré-upload) |
| `20261225140000` (blocage upload direct) | `supabase/rollback/20261225140000_storage_block_direct_insert_ROLLBACK.sql` | Supprime la policy restrictive (rétablit l'accès direct — **déconseillé**, rouvre le contournement) |

```bash
supabase db query --remote --yes -f supabase/rollback/<fichier>_ROLLBACK.sql
```

---

## 8. DÉPLOIEMENT (ordre exact)

```bash
# Staging puis Production (GO explicite requis pour Production) :
supabase link --project-ref <REF>
# 1. Migrations (ordre) :
supabase db query --remote --yes -f supabase/migrations/0047_storage_quota_and_usage_prepared_NOT_APPLIED.sql   # si absent
supabase db query --remote --yes -f supabase/migrations/0049_storage_bucket_etablissements.sql                    # si absent
supabase db query --remote --yes -f supabase/migrations/20261225120000_storage_quota_atomic_check.sql
supabase db query --remote --yes -f supabase/migrations/20261225130000_storage_orphans_audit.sql
supabase db query --remote --yes -f supabase/migrations/20261225140000_storage_block_direct_insert.sql
# 2. Edge Functions :
supabase functions deploy upload-storage --project-ref <REF> --yes
supabase functions deploy delete-storage --project-ref <REF> --yes
supabase functions deploy purge-storage-orphans --project-ref <REF> --yes
# 3. Secret purge (Production) :
supabase secrets set STORAGE_PURGE_SECRET="<secret-fort>" --project-ref <REF> --yes
# 4. Vérifications : check-policies.sql + audit-orphans.sql + dry_run purge
```

---

## 9. CONstats / limites connues

- **GoTrue Staging** : `Database error querying schema` (validation email rejette même `@example.com`) → **E2E HTTP authentifié bloqué** (infra plateforme externe au SQL). Les tests SQL/RPC ci-dessus utilisent de **vrais rôles** (authenticated/anon/service_role via `set_config`) et sont indépendants de GoTrue.
- **Concurrence réelle** : le verrou `FOR UPDATE` sérialise les enregistrements (logique PostgreSQL garantie) ; un test de charge simultanée (pgbench/k6) est recommandé en complément (voir `test-quota-and-concurrency.sql`).
- **`storage_objects_insert/update/delete`** (policies globales, `name ~~ establishment_id/%`, tous buckets) : permettent à un utilisateur authenticated d'écrire/modifier/supprimer des objets **nommés sous son dossier** dans **d'autres buckets** (photos, documents, etc.). Pour `etablissements`, la restrictive `ad_storage_block_direct_insert` bloque l'INSERT. **UPDATE/DELETE sur `etablissements`** via ces policies globales : constat P1 documenté (le design « soft delete » exclut la suppression physique par l'utilisateur ; une policy restrictive DELETE/UPDATE ciblée `etablissements` serait le prolongement naturel — à valider, car la purge utilise le service_role/BYPASSRLS).