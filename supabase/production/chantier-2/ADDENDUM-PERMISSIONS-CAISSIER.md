# ADDENDUM PRODUCTION — PERMISSIONS `caissier` (PRÉPARÉ, NON APPLIQUÉ)

**État : PRÉPARÉ UNIQUEMENT — HORS PAQUET C2 — AUCUNE ÉCRITURE PRODUCTION.**
Ce document et le fichier
`ADDENDUM-PERMISSIONS-CAISSIER-PREPARED_NOT_APPLIED.sql` ne sont **pas**
inclus dans `SHA256SUMS.txt` et ne sont **jamais** exécutés par
`c2-prod-apply.sh`.

## 1. Pourquoi cet addendum est séparé

- `0070` ajoute uniquement la valeur d'enum `caissier` à `public.user_role`.
- La RPC `pos_checkout_intervention` exige, pour un rôle non-manager, une
  ligne `public.permissions` avec
  `establishment_id = <établissement de la fiche>`, `role = 'caissier'`,
  `module = 'pos'`, `can_edit = true`.
- En Production, `public.permissions` ne contient que 21 lignes `manager`
  (aucune ligne `caissier`), et aucun profil `caissier` n'existe à ce jour.
- L'ajout de permissions est une décision métier par établissement, distincte
  de l'application du paquet de migrations C2. Il ne doit pas être appliqué
  implicitement pendant la fenêtre C2.

## 2. Contenu préparé

Fichier :
`supabase/production/chantier-2/ADDENDUM-PERMISSIONS-CAISSIER-PREPARED_NOT_APPLIED.sql`

- **Paramétré par établissement** : exige `-v establishment_id=<uuid>` ; si la
  variable manque, le script s'arrête sans exécuter de SQL.
- **Garde d'existence** : refuse si l'établissement est absent ou inactif.
- **Garde d'enum** : refuse si la valeur `caissier` de `user_role` est absente
  (donc après application de `0070` uniquement).
- **Idempotent** : `INSERT ... ON CONFLICT (establishment_id, role, module)
  DO UPDATE` ; réexécuter ne crée pas de doublon.
- **Effet limité** : une seule ligne `(établissement, caissier, pos)` avec
  `can_view=true, can_create=true, can_edit=true, can_delete=false`.
- **Non destructif** : aucune suppression, aucun autre rôle/module modifié.
- **Aucun compte créé** : la création d'un compte caissier Production
  (`auth.users`, `auth.identities`, `public.profiles`) reste une décision et un
  canal séparés, non fournis ici.
- **Rollback** : suppression manuelle de la ligne après décision explicite ;
  aucun rollback automatique.

## 3. Procédure après GO séparé (non exécutée)

```bash
# Opérateur habilité, entrée ~/.pgpass postgres.nxmsqqoflskfajqrqddw
# (mot de passe jamais affiché ni journalisé) :
psql --host=aws-0-eu-west-1.pooler.supabase.com --port=5432 \
     --dbname=postgres --username=postgres.nxmsqqoflskfajqrqddw \
     --no-password --set=ON_ERROR_STOP=1 \
     -v establishment_id='<UUID_ÉTABLISSEMENT_CHOISI>' \
     -f supabase/production/chantier-2/ADDENDUM-PERMISSIONS-CAISSIER-PREPARED_NOT_APPLIED.sql
```

Puis vérifier en lecture seule :

```sql
select establishment_id, role, module, can_view, can_create, can_edit, can_delete
from public.permissions
where role = 'caissier' and module = 'pos';
```

Attendu : une seule ligne pour l'établissement choisi, valeurs
`true,true,true,false`. Les 21 lignes `manager` existantes restent inchangées.

## 4. Décision requise avant application

1. Confirmer les établissements Production qui doivent autoriser le rôle
   `caissier` à encaisser dans AUTO POS.
2. Confirmer la création séparée des comptes caissier Production nécessaires.
3. Donner un GO distinct pour cet addendum ; ne pas le mélanger au GO du
   paquet C2 et ne pas le rendre automatique.
