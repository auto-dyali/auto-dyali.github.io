# SCÉNARIO PRODUCTION — Création d'un compte CAISSIER autorisé (PRÉPARÉ, NON EXÉCUTÉ)

**État : SCÉNARIO PRÉPARÉ UNIQUEMENT — AUCUN COMPTE CRÉÉ, AUCUNE PERMISSION MODIFIÉE,
AUCUNE ÉCRITURE PRODUCTION À CE JOUR.** Chaque étape exige un **GO distinct et
explicite** ; les étapes 2 à 4 ne s'exécutent qu'après GO + sauvegarde/PITR vérifiée.

- Cible unique : **PRODUCTION `nxmsqqoflskfajqrqddw`**. Staging sert de référence
  (compte caissier E2E créé par `supabase/staging/chantier-2/e2e-caissier-setup.sh`).
- Constat Production (audit lecture seule 2026-12-19, toujours valable) :
  `public.profiles` = 3 manager (2 actifs) + 2 employee + 1 saas_admin, **aucun
  caissier** ; `public.permissions` = 21 lignes `manager` uniquement ;
  `interventions` = 0. Le paquet C2 (0070 enum + 0071 flux direct) est **déjà
  appliqué** en Production : le rôle `caissier` existe en enum et le flux direct
  Employé → Caisse est actif, mais aucun compte/permission caissier n'existe.

## 1. Permissions strictement nécessaires (rôle `caissier`)

| Objet | Valeur | Justification |
|---|---|---|
| `permissions(module='pos')` | `can_view=true, can_create=true, can_edit=true, can_delete=false` | `pos_checkout_intervention` et `intervention_get_checkout_payload` exigent `pos.can_edit` pour un rôle non-manager ; la policy RLS `interventions_select` n'autorise un caissier à lire que les fiches `a_encaisser` **si** `pos.can_edit` ; le shell laisse entrer le rôle `caissier`. |
| Autres modules (`stock`, `atelier`, `clients`, …) | **aucune ligne** | hors besoin du parcours caisse ; le moindre privilège reste la règle. |

Aucune autre table n'exige de ligne : `employees` n'est **pas** requis (le rôle
caissier n'a pas de fiche employé ; `_intervention_actor_context` l'autorise),
`cash_sessions`/`permissions` autres modules inchangés.

## 2. Contrôle RLS / RPC (lecture seule, à rejouer avant et après GO)

```sql
-- 1. enum caissier présent (0070 appliqué)
select exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid
  where t.typname = 'user_role' and e.enumlabel = 'caissier') as enum_ok;

-- 2. ACL des RPC du parcours caisse (doivent rester : authenticated OUI, anon/public NON)
select p.proname,
       'authenticated' = any (select a.mode from aclexplode(p.proacl) a) as acl_ok
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('pos_checkout_intervention','intervention_get_checkout_payload',
                    'intervention_submit_to_cashier','_intervention_actor_context');

-- 3. policy RLS caissier : seules les fiches a_encaisser + pos.can_edit
select pg_get_policydef('public', 'interventions_select') like '%a_encaisser%' as rls_ok;

-- 4. aucune ligne caissier avant GO (constat)
select count(*) as caissiers_avant from public.profiles where role = 'caissier';
select count(*) as perms_caissier_avant from public.permissions where role = 'caissier';
```

## 3. Déroulé après GO distinct (non exécuté)

1. **Compte d'authentification** — créer l'utilisateur dans Supabase
   (dashboard Authentication → *Add user*, ou Admin API avec `service_role`) :
   e-mail professionnel + mot de passe temporaire, **jamais** consignés dans le
   dépôt ni les journaux. L'identifiant `auth.users.id` récupéré sert à l'étape 2.
2. **Profil** — SQL gardé et idempotent (refuse si le profil existe déjà avec un
   autre rôle ; refuse si l'établissement est absent/inactif) :

   ```sql
   -- -v user_id='<UUID auth.users>' -v estab='<UUID establishment>' -v nom='<NOM COMPLET>'
   do $$
   declare v_user uuid := :'user_id'; v_estab uuid := :'estab'; v_nom text := :'nom';
   begin
     if not exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid
                    where t.typname = 'user_role' and e.enumlabel = 'caissier') then
       raise exception 'enum_caissier_absent';
     end if;
     if not exists (select 1 from public.establishments e
                    where e.id = v_estab and coalesce(e.is_active, true)) then
       raise exception 'etablissement_absent_ou_inactif';
     end if;
     if exists (select 1 from public.profiles where id = v_user and role <> 'caissier') then
       raise exception 'profil_existant_autre_role';
     end if;
     insert into public.profiles (id, role, establishment_id, full_name, is_active)
     values (v_user, 'caissier', v_estab, v_nom, true)
     on conflict (id) do update
       set role = 'caissier',
           establishment_id = excluded.establishment_id,
           full_name = coalesce(nullif(excluded.full_name, ''), public.profiles.full_name),
           is_active = true;
   end $$;
   ```

3. **Permission** — appliquer l'addendum déjà préparé
   (`ADDENDUM-PERMISSIONS-CAISSIER-PREPARED_NOT_APPLIED.sql`,
   `-v establishment_id='<UUID establishment>'`) : une seule ligne
   `(établissement, caissier, pos)`, idemponte, hors paquet C2.
4. **Vérification lecture seule** — rejouer les contrôles §2 ; attendre
   `caissiers_avant → 1`, `perms_caissier_avant → 1`.
5. **Test fonctionnel autorisé** (données de l'établissement choisi uniquement) :
   connexion du compte → `/tableau-de-bord/interventions/a-encaisser/` (file
   visible si des fiches `a_encaisser` existent) → « Ouvrir dans AUTO POS » →
   encaissement espèces complet → sortie de file. Aucun scénario de test n'est
   simulé ni forcé en Production.

## 4. Retour arrière (décision explicite uniquement)

Préférer la **désactivation** à la suppression :

```sql
update public.profiles set is_active = false where id = :'user_id';
update public.permissions set can_view = false, can_create = false,
       can_edit = false, can_delete = false
 where establishment_id = :'estab' and role = 'caissier' and module = 'pos';
```

La suppression définitive (ligne `profiles` + ligne `permissions` + compte Auth)
n'est envisageable que sur décision écrite du propriétaire ; aucune donnée
commerciale n'est créée par ce scénario, donc aucun retour arrière de données
n'est nécessaire.

## 5. Script préparé (préparé, NON exécuté à ce jour)

`supabase/production/chantier-2/c2-prod-caissier-provision.sh` exécute les
étapes 3 à 4 en une commande verrouillée :

```bash
C2_PROD_CAISSIER_EMAIL='<EMAIL FOURNI PAR LE PROPRIÉTAIRE>' \
C2_PROD_CAISSIER_PASSWORD='<mot de passe temporaire, variable d environnement uniquement>' \
C2_PROD_CAISSIER_NAME='<NOM COMPLET>' \
supabase/production/chantier-2/c2-prod-caissier-provision.sh --go \
  --confirm-project=nxmsqqoflskfajqrqddw \
  --establishment-id='<UUID_ÉTABLISSEMENT_CHOISI>'
```

Gardes intégrées : cible unique Production, `--go` + `--confirm-project`,
e-mail/mot de passe/nom obligatoires (rien n'est inventé), établissement
obligatoire et **GV5 interdit** (`c396fd8b-5587-4665-829f-875db5f95d1a` refusé),
enum `caissier` présent, établissement actif, profil existant avec un autre
rôle refusé ; `must_change_password=true` par défaut (changement obligatoire
du mot de passe temporaire à la première connexion, d'où
`--no-force-password-change` pour désactiver explicitement) ; mot de passe
jamais affiché ni journalisé (sorties masquées). La permission reste
strictement limitée au module `pos` via l'addendum préparé.

## 6. Sauvegarde / restauration (préparée pour le GO)

- Sauvegarde fraîche Production du 2026-12-20T00:57Z :
  `~/Backups/AUTO-DYALI/CHANTIER-2/prod-full-20261220T005745Z.dump`
  SHA256 `f400d29a81156fbdec161f7ea03dc64a259d0f2ebe6008fb28cb5410f8354a76`
  (+ `prod-public-20261220T005745Z.dump`, SHA `7a8ea240c3a5b7c86031f0910c4676943f15944d2df976aac5365b0d62f656f6`).
- Restauration VÉRIFIÉE le 2026-12-20 sur cluster PostgreSQL local éphémère :
  `pg_restore --exit-on-error` exit 0, stderr vide (TOC filtré : seule
  l'extension propriétaire `supabase_vault`/schéma `vault`, indisponible hors
  Supabase, est exclue) ; compteurs identiques à la baseline Production
  (tables=59, functions=111, policies=111, interventions=0, sales=7,
  payments=8, sale_items=11, stock_movements=13, permissions=21, profiles=6,
  stock_total=150, md5 `pos_checkout_intervention=ecd36d6b…`).
- La commande de sauvegarde fraîche est rejouée automatiquement par
  `c2-prod-0072-apply.sh` juste avant l'écriture (même procédé).

## 7. État exécuté (GO du propriétaire — 2026-12-20)

- **0072 appliquée en Production** le 2026-12-20T01:35Z via
  `c2-prod-0072-apply.sh --go --confirm-project=nxmsqqoflskfajqrqddw` :
  sauvegarde fraîche préalable `prod-full-0072-20261220T013550Z.dump`
  (SHA256 `a0f745e54aac41f1177d3a3ad3cb60a0221e96cb12f86b4a31111cbefcec709a`),
  post-contrôle GLOBAL = OK (md5 prosrc `a496132984f3beb2e50cfb77837177d1`,
  garde `intervention_payment_incomplete` présente, ACL `authenticated` oui /
  `anon`+`public` non, compteurs métier inchangés).
- **Permission `pos` caissier appliquée** le 2026-12-20 sur l'établissement
  choisi par le propriétaire **Test Établissement PROD**
  (`dd314a47-3c98-4256-8f9e-e7be60cf5ec2`) via l'addendum préparé :
  `can_view=true, can_create=true, can_edit=true, can_delete=false`
  (résultat `ADDENDUM_CAISSIER_POS|dd314a47-…|true|true|true|false`).
  Aucun autre module, aucun autre établissement.
- **Compte Caissier : REPORTÉ** sur décision du propriétaire (e-mail et mot de
  passe non fournis à ce jour ; rien n'a été inventé). Le propriétaire exécutera
  lui-même la commande ci-dessous quand e-mail + mot de passe seront décidés ;
  la permission déjà appliquée est idempotente et sera re-vérifiée par le
  script.

Commande exacte réservée au propriétaire (une fois e-mail/mot de passe/nom
décidés ; le mot de passe ne doit transiter que par variable d'environnement) :

```bash
C2_PROD_CAISSIER_EMAIL='<E-MAIL DÉCIDÉ PAR LE PROPRIÉTAIRE>' \
C2_PROD_CAISSIER_PASSWORD='<MOT DE PASSE TEMPORAIRE, VARIABLE D ENVIRONNEMENT>' \
C2_PROD_CAISSIER_NAME='<NOM COMPLET>' \
supabase/production/chantier-2/c2-prod-caissier-provision.sh --go \
  --confirm-project=nxmsqqoflskfajqrqddw \
  --establishment-id=dd314a47-3c98-4256-8f9e-e7be60cf5ec2
```

## 8. Rappels de périmètre

- Ne pas toucher : GV5-97, dossier privé GV5, `dar-maroc`, PHARMA+, tarifs /
  abonnements, autres modules.
- Aucune dépense / mise à niveau Supabase ; aucun `git reset --hard` / `git clean`.
- Ce scénario ne remplace pas le GO de la migration `0072` (durcissement serveur
  `pos_checkout_intervention`) : les deux GO restent distincts.
