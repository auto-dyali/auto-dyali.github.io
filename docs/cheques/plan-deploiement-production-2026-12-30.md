# Plan de déploiement PRODUCTION — CHÈQUES MÉGA PRO — **EXÉCUTÉ le 30/12/2026**

> **STATUT : EXÉCUTÉ** sous GO « ORDRE D'EXÉCUTION — FINALISATION ET MISE EN
> PRODUCTION CHÈQUES MÉGA PRO ». Migrations 0052→0055 appliquées via
> `scripts/psql-write-production.sh` (--go --confirm-project, post-contrôles
> CONFORMES ×4) ; merge PR #33 (`558640d`) ; déploiement GitHub Pages
> **success** ; app `https://auto-dyali.github.io/` HTTP 200 ; smoke tests
> Production **10/10 + backend complet OK** ; comptes E2E PROD **révoqués**
> (baseline restaurée : 0 chèques / 12 ventes / 0 paiements fournisseur /
> 0 objet cheque-docs). Preuves : `supabase/verification/auto-d/production/`
> (résumé : `20261230203956_smoke_production_resume.txt`).
>
> ⚠ Toute nouvelle écriture Production exige un NOUVEAU GO explicite.

Pré-requis cumulatifs : PR #33 mergée (GO merge) + GO migrations Production +
GO déploiement applicatif. Chaque étape est séparable par un gate distinct.

## Pré-validation STAGING réalisée (30/12/2026) — appuie le GO Production

Tout le cycle a déjà été exercé en RÉEL sur STAGING `yocufscgninxiihwiepa` :

- Migrations 0052/0053/0054 appliquées et vérifiées (colonnes, contraintes,
  4 RPC + grants, bucket privé `cheque-docs`, policies Storage, index
  anti-doublons) ; 0055 préparée, whitelistée, NON appliquée (GO dédié).
- **Concurrence RPC réelle** (`scripts/verify-e2e-staging-reels.sh` §1) :
  deux appels PARALLÈLES même numéro de chèque → 1 succès HTTP 200, 1 refus,
  0 vente orpheline, 1 seul chèque central, stock consommé une seule fois.
- **Idempotence par référence** (§2) : rejeu même référence → HTTP 409,
  aucune double vente.
- **anon refusé** (§3) : RPC sans jeton → HTTP 401.
- **RLS isolation inter-établissements** (§4) : manager A voit ses chèques,
  manager2 (établissement B) voit 0 chèque de A.
- **Storage privé réel** (§5) : upload manager A → 200 ; URL signée 30 s →
  lecture 200 ; manager2 (B) : lecture directe 400, écriture dans le dossier
  de A 400 ; nettoyage 200.
- **E2E UI réels** (`tests/e2e/cheques-mega-pro-auth.spec.ts`, comptes E2E
  dédiés) : connexions manager/caissier/manager2, vente POS au chèque
  (RPC atomique + registre + photo privée URL signée + doublon refusé),
  paiement fournisseur par chèque (RPC 0053 + chèque émis au registre).
- CI `lint-test-build` verte ; 354 tests node + 106 vitest + build OK.

Comptes de test E2E STAGING créés le 30/12/2026 (traçables `e2e.*@autodyali-
e2e.test`, établissements `E2E-TEST-*`, données préfixe `E2E-*`) — **révocation
documentée** `docs/cheques/demande-provisionnement-e2e-staging-2026-12-30.md` §6.
Aucun compte/secret/mot de passe dans le dépôt, les logs ou les rapports.

## 0. Contrôle de l'état Production — EXÉCUTÉ le 30/12/2026 (lecture seule)

**Constat structurel important** : Production N'A PAS de table
`supabase_migrations.schema_migrations` (constat B-05 déjà documenté dans
`scripts/psql-write-production.sh`) — l'état des migrations s'apprécie par
l'inspection des OBJETS, pas par le ledger.

**État réel relevé (inspection objets, 30/12/2026)** :
- `public.cheques` : PRÉSENTE avec **25 colonnes** = 0019 + Phase B
  (holder, deposit_planned_date, deposit_actual_date, extra_delay_days,
  effective_due_date, validated_at, validated_by) → **prérequis 0019 +
  20261221160000 VALIDÉS en Production**.
- Tables Phase B : `cheque_events`, `cheque_messages`,
  `cheque_notifications` présentes.
- Fonctions Phase B/POS présentes : `cheques_echeances_proches`,
  `generate_cheque_reminders`, `guard_cheque_sensitive_update`,
  `create_pos_sale_v2`, `pos_checkout_intervention`,
  `current_establishment_id`, `is_saas_admin`,
  `enregistrer_paiement_facture`.
- Dépendances du script d'écriture présentes : `is_manager`,
  `must_change_password`, `autoplus_current_role`.
- Tables fournisseurs : `suppliers`, `supplier_invoices`,
  `supplier_payments` présentes.
- Tables cœur + enums (`sale_status`, `payment_method`, `stock_move_dir`,
  `user_role`) présents.
- `cheque-docs` : bucket ABSENT (créé par 0054) ; RPC 0053 absentes (créées
  par 0053) ; colonne `direction` absente (créée par 0052) → chaîne
  0052→0055 applicable.

Critères d'arrêt (§8) : re-vérifier le pré-contrôle DOUBLONS ÉMIS avant 0054
(contrôle interne au fichier 0054 : arrêt propre avec message explicite) et
l'absence de bucket `cheque-docs` PUBLIC (contrôle interne 0054).

## 1. Sauvegarde préalable (obligatoire avant chaque migration)

- Sauvegarde complète du schéma `public` (cheques, sales, supplier_*) + données
  `cheques` : `pg_dump` projet Production par l'opérateur autorisé (tableau de
  bord Supabase → Backups, ou pg_dump service) — versionnée dans
  `supabase/verification/auto-d/production/` (empreintes, jamais les données
  clients dans le dépôt).
- Sauvegarde ciblée (même format que STAGING) :
  `scripts/psql-readonly.sh --ref=nxmsqqoflskfajqrqddw --allow-production --sql="…" > supabase/verification/auto-d/production/<horodatage>_backup_avant_0052.txt`
  (colonnes, contraintes, index, policies, RPC, buckets, volumétrie chèques).

## 2. Vérification des migrations déjà présentes

Contrôler dans `schema_migrations` (Production) :
- `0019_cheques` (table de base) — **pré-requis absolu** ;
- `20261221160000_cheques_phase_b_staging_align` (colonnes étendues Phase B :
  holder, dépôt, délai, échéance effective, validation, statuts 8,
  cheque_messages/notifications/events, guard/echeances/reminders) —
  **pré-requis** de 0052/0053/0054/0055 ;
- `20261222120000`, `20261222130000` (arrêt rappels dépôt, config WhatsApp) si
  présents en STAGING — vérifier leur existence en Production avant 0055
  (aucune dépendance directe, mais cohérence du module).

Si l'un des pré-requis manque : ARRÊT — appliquer d'abord les migrations
manquantes dans l'ordre (chaîne 0019 → Phase B → …), après GO spécifique.

## 3. Ordre exact d'application (Production)

Via le canal d'écriture encadré (`scripts/psql-write-staging.sh` refuse la
Production par conception — un script équivalent `psql-write-production.sh`
existe déjà dans le dépôt : l'utiliser UNIQUEMENT avec GO explicite, après
l'avoir relue et après avoir ajouté les migrations à sa liste blanche) :

1. `0052_cheques_mega_pro_PREPARED_NOT_APPLIED` (colonnes + statuts 13 + direction)
2. `0053_supplier_payment_cheque_atomic_PREPARED_NOT_APPLIED` (4 RPC)
3. `0054_cheque_photo_storage_private_PREPARED_NOT_APPLIED` (bucket + policies + index/contraintes)
4. `0055_cheques_acl_hardening_PREPARED_NOT_APPLIED` (ACL — seulement si GO dédié ;
   pré-contrôle des grants Production d'abord : les ACL Production peuvent
   différer de STAGING)

Entre chaque migration : postcontrôle SQL (blocs de vérification en commentaire
de chaque fichier) + journalisation dans `supabase/verification/auto-d/production/`.

## 4. Contrôle des ACL (avant/après 0053 et 0055)

- Après 0053 : `anon=non`, `public=non` pour `create_pos_sale_v2_avec_cheques`,
  `pos_checkout_intervention_avec_cheques`, `registrer_paiement_facture_avec_cheque` ;
  `_cheques_pos_inserer` sans EXECUTE pour `anon`/`authenticated`/`public`.
- Après 0055 (si GO) : `anon=non`/`public=non` sur les 3 fonctions Phase B ;
  `authenticated=oui` uniquement pour `cheques_echeances_proches` ;
  `service_role=oui` conservé (Edge Function `cheque-reminders`).
- Requêtes : blocs « Vérification » en tête/fin de chaque migration +
  `has_function_privilege` (modèle STAGING :
  `supabase/verification/auto-d/20261230144303_backup_grants_avant_0055_staging.txt`).

## 5. Déploiement applicatif

- Merge PR #33 → `main` (GO merge) → déploiement Vercel/plateforme AUTO DYALI
  (pipeline existant) → vérifier la version déployée (build hash) puis :
  - fonctionnalité `cheques` activée pour les établissements concernés ;
  - Edge Function `cheque-reminders` déployée (si pas déjà) — dépend de 0055
    (service_role conservé).

## 6. Postchecks SQL Production (après 0054)

```sql
-- Bucket privé :
select id, public, file_size_limit, allowed_mime_types from storage.buckets where id='cheque-docs';
-- Attendu : public=f, 8388608, images uniquement.
-- Policies Storage chèques :
select policyname, cmd, permissive from pg_policies
 where schemaname='storage' and tablename='objects' and policyname like 'cheque_docs%';
-- Attendu : 4 policies PERMISSIVE (select/insert/update/delete own).
-- Policies restrictives préservées :
select policyname from pg_policies
 where schemaname='storage' and tablename='objects' and policyname like 'ad_storage%';
-- Attendu : 3 RESTRICTIVE (insert/update/delete).
-- Index anti-doublons :
select indexname from pg_indexes where schemaname='public' and tablename='cheques';
-- Attendu : cheques_emis_fournisseur_number_unique, cheques_supplier_payment_unique,
--           cheques_supplier_invoice_number_unique, cheques_photo_path_unique (+ existants).
-- Contraintes :
select conname from pg_constraint where conname in ('cheques_no_data_url_image','cheques_photo_meta_coherent');
-- RPC 0053 :
select p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and p.proname like '%avec_cheques%';
```

## 7. Vérification du bucket privé + URL signées (fonctionnel)

- Upload test (compte de test autorisé, données E2E) → contrôle : objet sous
  `{establishment_id}/cheques/…`, lecture par un utilisateur d'un AUTRE
  établissement refusée (403/RLS), URL signée 30 min fonctionnelle.
- Contrôle qu'aucune policy publique n'existe sur `cheque-docs`.

## 8. Critères d'arrêt (rollback immédiat) en cas d'anomalie

- Erreur SQL sur une migration (contrainte, doublon préexistant, dépendance
  manquante) → ARRÊT, ne pas poursuivre la chaîne, diagnostiquer.
- Doublons de numéros émis détectés au pré-contrôle 0054 → ARRÊT (déduplication
  manuelle d'abord).
- Bucket `cheque-docs` déjà public → ARRÊT (correction manuelle d'abord).
- Postcheck post-migration en échec → rollback de la migration courante
  (fichier `supabase/rollbacks/auto-d/`, ordre inverse 0055→0054→0053→0052).
- Régression POS/fournisseurs après déploiement applicatif → rollback
  applicatif (redéploiement version précédente) ; les migrations SQL restent
  (additif/rétrocompatible : colonnes NULLables, RPC nouvelles, index
  partiels — aucune rupture avec l'app antérieure).

## 9. Procédure de rollback (ordre inverse, après GO)

1. Applicatif : redéployer la version `main` précédente.
2. SQL (si requis) : rollbacks préparés `supabase/rollbacks/auto-d/0055…0052`
   via le canal d'écriture Production (GO dédié), sauvegarde d'état avant.
3. Bucket : ne supprimer `cheque-docs` que s'il est vide (rollbacks 0054) ;
   sinon examiner les objets (données métier privées).
4. Preuve : verser chaque sortie de rollback dans
   `supabase/verification/auto-d/production/`.

## 10. Smoke tests post-déploiement (Production, comptes réels autorisés)

1. Connexion Manager + Caissier (comptes réels, pas de comptes de test en PROD).
2. Vente POS au chèque d'un montant de test → chèque central au registre
   (rattachement vente/client), photo privée + URL signée.
3. Paiement facture fournisseur par chèque (facture de test) → chèque émis au
   registre, solde facture mis à jour.
4. Registre chèques : filtres, fiche, statuts, échéance effective.
5. Anti-doublon : tentative avec un numéro existant → refus propre.
6. Rappels échéance : Edge Function `cheque-reminders` (service_role) OK.

**Aucune de ces étapes ne sera exécutée sans GO explicite.**
