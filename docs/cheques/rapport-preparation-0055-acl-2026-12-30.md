# Rapport de préparation — Migration 0055 (durcissement ACL fonctions chèques)

Date : 30/12/2026 — Cible : STAGING `yocufscgninxiihwiepa`.
**Statut : APPLIQUÉE SUR STAGING le 30/12/2026** (GO explicite : « ORDRE
D'EXÉCUTION — FINALISATION ET MISE EN PRODUCTION CHÈQUES MÉGA PRO », §2).
Production : whitelistée dans `scripts/psql-write-production.sh` (0052→0055),
application selon le même ordre d'exécution — vérifications ACL à rejouer.

**Preuves d'application STAGING (30/12/2026) :**
- Post-check ACL : `supabase/verification/auto-d/20261230195216_postcheck_0055_staging.txt`
  — `cheques_echeances_proches` : authenticated=oui, anon=non, public=non,
  service_role=oui ; `generate_cheque_reminders` et
  `guard_cheque_sensitive_update` : service_role=oui uniquement (authenticated/
  anon/public = non) ; trigger `trg_guard_cheque_sensitive_update` INTACT.
- Test transactionnel du trigger (status non sensible, ROLLBACK, 0 résidu) :
  même fichier de preuve.
- Tests fonctionnels API réels : anon → **401 42501** sur les deux RPC ;
  caissier (authentifié) → `cheques_echeances_proches` **200** (app
  fonctionnelle), `generate_cheque_reminders` **403 42501** ; service_role
  conserve l'EXECUTE (grant explicite) — Edge Function `cheque-reminders`
  préservée.
- Non-régression complète après application : `verify-e2e-staging-reels.sh`
  (concurrence parallèle 1/2 + 0 résidu, idempotence 409, anon 401, RLS A≠B,
  Storage upload/URL signée/isolation) + suites E2E réelles et mockées.

## 1. Relecture intégrale de la migration

`supabase/migrations/0055_cheques_acl_hardening_PREPARED_NOT_APPLIED.sql`
(58 lignes) relue intégralement le 30/12/2026 :

- Portée : **exclusivement des ACL** (`revoke`/`grant execute`) sur 3 fonctions
  existantes. **Aucun DML, aucun DDL de structure, aucune donnée touchée**
  (test statique `npm test` le vérifie : regex DML sur le fichier = interdite).
- Idempotente : revoke/grant répétables sans effet de bord.
- Transaction unique `begin; … commit;` — compatible avec
  `scripts/psql-write-staging.sh` (qui enveloppe déjà BEGIN/COMMIT et applique
  `ON_ERROR_STOP=1`).

## 2. Dépendances vérifiées (STAGING, lecture seule, 30/12/2026)

| Dépendance | État vérifié |
|---|---|
| `public.generate_cheque_reminders(uuid)` | existe — SECURITY DEFINER, SANS contrôle d'appelant interne (définition relue : ni `auth.uid()`, ni rôle, ni restriction établissement) |
| `public.cheques_echeances_proches()` | existe — SECURITY DEFINER, filtrée par `current_establishment_id()` (anon ne reçoit aucune ligne) |
| `public.guard_cheque_sensitive_update()` | existe — fonction de trigger uniquement (`trg_guard_cheque_sensitive_update` BEFORE UPDATE, définition relue) |
| Trigger `trg_guard_cheque_sensitive_update` | présent sur `public.cheques` — les triggers s'exécutent par le système (contexte propriétaire), indépendamment des EXECUTE appelants |
| Policy `tenant_isolation` (cheques) | n'appelle AUCUNE des 3 fonctions (uniquement `current_establishment_id()`) — non impactée |
| Appelants applicatifs | `cheques_echeances_proches` : appelée par l'app authentifiée (cheques-module, assistant-ai, chatbot engine) — EXECUTE `authenticated` CONSERVÉ. `generate_cheque_reminders` : appelée UNIQUEMENT par l'Edge Function `cheque-reminders` via `admin.rpc` (service_role) — EXECUTE `service_role` CONSERVÉ explicitement. `guard` : aucun appelant applicatif. |
| Jobs pg_cron / vues / MV | aucun objet ne dépendant de ces EXECUTE publics n'a été trouvé (relecture des définitions Phase B) |

## 3. ACL actuelles (STAGING) vs ACL attendues après 0055

Sauvegarde des grants : `supabase/verification/auto-d/20261230144303_backup_grants_avant_0055_staging.txt`

| Fonction | Rôle | ACL actuel (proacl) | Attendu après 0055 |
|---|---|---|---|
| generate_cheque_reminders | authenticated | oui (grant explicite) | **non** (revoked) |
| | anon | oui (grant explicite) | **non** (revoked) |
| | public | **non** (pas de grant PUBLIC d'origine) | non (revoke public = no-op de sécurité) |
| | service_role | oui | **oui** (grant explicite conservé) |
| cheques_echeances_proches | authenticated | oui | **oui** (conservé — appel app) |
| | anon | oui | **non** (revoked — inutile) |
| | public | **oui** (`=X`) | **non** (revoked) |
| | service_role | oui | oui (conservé) |
| guard_cheque_sensitive_update | authenticated | oui | **non** (revoked — trigger seul) |
| | anon | oui | **non** (revoked) |
| | public | **oui** (`=X`) | **non** (revoked) |
| | service_role | oui | oui (non révoqué — conservé) |

## 4. Impact par profil

- **Manager / Caissier (authenticated)** : AUCUN impact fonctionnel — les deux
  modules chèques appellent `cheques_echeances_proches` (conservé) ; aucun
  module n'appelle `generate_cheque_reminders` ni `guard_cheque_sensitive_update`.
- **service_role (Edge Function `cheque-reminders`)** : inchangé (grants
  explicites) — la génération de rappels continues de fonctionner.
- **anon** : perd les 3 EXECUTE — c'est l'objectif (fin du spam de
  notifications internes possible par un anonyme).
- **postgres/propriétaire** : inchangé (privilèges implicites du propriétaire).

## 5. Rollback vérifié

`supabase/rollbacks/auto-d/0055_cheques_acl_hardening_PREPARED_NOT_APPLIED.sql`
corrigé le 30/12/2026 pour restaurer **l'état exact** pré-0055 relevé dans la
sauvegarde (notamment : `generate_cheque_reminders` n'avait PAS de grant
PUBLIC d'origine — le rollback ne doit pas en créer).

## 6. Précontrôle / postcontrôle

**Précontrôle** (avant application — déjà exécuté, sauvegarde ci-dessus) :

```sql
select p.proname,
       case when has_function_privilege('authenticated', p.oid, 'EXECUTE') then 'oui' else 'non' end as auth,
       case when has_function_privilege('anon', p.oid, 'EXECUTE') then 'oui' else 'non' end as anon,
       case when has_function_privilege('public', p.oid, 'EXECUTE') then 'oui' else 'non' end as public_role,
       case when has_function_privilege('service_role', p.oid, 'EXECUTE') then 'oui' else 'non' end as service_role
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname in ('generate_cheque_reminders', 'cheques_echeances_proches', 'guard_cheque_sensitive_update');
```

**Postcontrôle** (après application — bloc de vérification en commentaire de
la migration) : attendu `anon=non` et `public_role=non` pour les trois ;
`authenticated=oui` UNIQUEMENT pour `cheques_echeances_proches` ;
`service_role=oui` pour les trois. Plus le test fonctionnel Edge :
invoquer `cheque-reminders` (ou `select public.generate_cheque_reminders(null)`
en service_role) doit réussir ; un appel anon doit être refusé (42501).

## 7. Procédure d'application au GO (STAGING uniquement)

1. GO explicite utilisateur pour STAGING (ce document ne l'accorde pas).
2. Ajouter la ligne à la liste blanche de `scripts/psql-write-staging.sh` :
   `"0055_cheques_acl_hardening_PREPARED_NOT_APPLIED|supabase/migrations/0055_cheques_acl_hardening_PREPARED_NOT_APPLIED.sql"`
3. `bash scripts/psql-write-staging.sh --go --migration=0055_cheques_acl_hardening_PREPARED_NOT_APPLIED`
   (le script refusera la Production sans exception ; sauvegarde automatique
   + enregistrement `schema_migrations` inclus).
4. Exécuter le postcontrôle (§6) + test fonctionnel Edge Function.
5. Verser la sortie dans `supabase/verification/auto-d/`.

## 8. Périmètre résiduel (hors 0055)

L'audit a relevé **38 fonctions avec EXECUTE anon** (admin_*, storage, plan,
chatbot…) héritées du socle Supabase/Phase B — HORS périmètre chèques. Un
durcissement dédié (migration séparée + audit complet des appelants) est
recommandé après GO ; il ne sera pas entrepris unilatéralement (risque de
casser d'autres sessions/projets).
