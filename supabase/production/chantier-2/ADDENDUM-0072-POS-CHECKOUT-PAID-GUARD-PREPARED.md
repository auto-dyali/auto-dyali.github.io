# ADDENDUM PRODUCTION — DURCISSEMENT `pos_checkout_intervention` (PRÉPARÉ, NON APPLIQUÉ)

**État : PRÉPARÉ UNIQUEMENT — HORS PAQUET C2 APPLIQUÉ — AUCUNE ÉCRITURE PRODUCTION.**
Ce document et le fichier
`supabase/migrations/0072_pos_checkout_intervention_paid_guard_PREPARED_NOT_APPLIED.sql`
ne sont **pas** inclus dans `SHA256SUMS.txt` et ne sont **jamais** exécutés par
`c2-prod-apply.sh`. Application unique après GO distinct, explicite et
documenté (fenêtre + sauvegarde/PITR vérifiées).

- Fichier : `supabase/migrations/0072_pos_checkout_intervention_paid_guard_PREPARED_NOT_APPLIED.sql`
- SHA256 (figé au 2026-12-19) :
  `60605dd9b6132ad8c4b73ead3d86c7a99aef594b74503e8a9aef96332ce0bbbd`
- Cible unique : **PRODUCTION `nxmsqqoflskfajqrqddw`** (après GO). Staging
  `yocufscgninxiihwiepa` sert uniquement à la validation transactionnelle.

## 1. Défauts corrigés (constatés en audit code/migrations)

1. **Fiche marquée `payee` sans vente réellement encaissée.**
   `pos_checkout_intervention` passait l'intervention en `payee` dès que
   `create_pos_sale_v2` renvoyait un identifiant de vente, sans vérifier le
   statut réel de cette vente. Un paiement partiel, un crédit client ou un
   chèque `en_attente` (non compté comme encaissé par `create_pos_sale_v2`,
   migration 0025/0063) clôturait donc la fiche à tort.
2. **Idempotence par référence détournable.** Si une vente portant la même
   référence existait déjà (autre origine), la branche d'idempotence la
   rattachait à la fiche sans vérifier lignes, montants, stock ni statut :
   une vente étrangère pouvait devenir « l'encaissement » de cette fiche.
3. **Réponse RPC sans réalité serveur.** Le retour ne transportait ni
   `sale_status`, ni `sale_total`, ni `paid_total` : le frontend affichait un
   ticket « paid » avec le total client, sources de divergence possibles.

## 2. Comportement après application

- La transaction d'encaissement est **atomique** : si la vente n'est pas
  `paid` (ou `paid_total < total`), la fonction lève
  `intervention_payment_incomplete` et **tout** est annulé (vente, lignes,
  paiements, mouvements de stock, fiche). Aucun état partiel n'est possible.
- Une référence déjà portée par une vente non liée à la fiche lève
  `reference_already_used_by_other_sale` (aucun détournement).
- Les retours RPC (succès et idempotence) incluent `sale_id`, `status`,
  `sale_status`, `sale_total`, `paid_total` : le ticket et la facture
  affichent la réalité serveur.
- Aucun autre objet n'est modifié (`create_pos_sale_v2`, RLS, ACL, enums,
  données). Seule la fonction `pos_checkout_intervention` est remplacée
  (`CREATE OR REPLACE`) ; ses ACL (`revoke public/anon`, `grant authenticated`)
  sont réémises à l'identique.

## 3. Validations déjà exécutées (sans écriture Production)

- **Staging, transactionnel avec ROLLBACK** (aucune persistance, corps 0072
  appliqué dans la transaction puis annulé) :
  `supabase/scripts/interventions/test-pos-checkout-0072-staging.sh`
  — PASS 0 (corps actif), T1 paiement partiel refusé sans écriture,
  T2 référence collision refusée sans liaison, T3 chèque `en_attente` refusé
  sans écriture, T4 espèces complètes → vente `paid` + fiche `payee` +
  `sale_total`/`sale_status` exacts, T5 re-checkout idempotent (1 vente,
  stock inchangé). Staging vérifié **inchangé** après exécution
  (`pos_checkout_intervention` md5 `ecd36d6b1fb2606a94c6e3a6f0aa849c`,
  `intervention_get_checkout_payload` md5 `7f8392fb6a7cfa564316c9fcce460e55`).
- **E2E Staging réels** (comptes employés/caissier autorisés, données de test) :
  `tests/e2e/interventions-caissier-staging.spec.ts`,
  `tests/e2e/interventions-dashboard-staging.spec.ts`,
  `tests/e2e/interventions-kpi-tactile-staging.spec.ts` — tous PASS avec le
  frontend corrigé (préremplissage client/véhicule réel, mapping paiements,
  totaux serveur, verrou anti double-clic). Le parcours encaissement complet
  fonctionne donc avec le corps **actuel** (pré-0072) comme avec le corps 0072
  (le chemin « espèces complètes » est identique ; 0072 ne change que les
  chemins incomplets/conflits).
- **Local** : `npx tsc --noEmit`, `npm run lint` (0 erreur), `npm test`
  (303/303), `npm run build` (export statique OK, route
  `/tableau-de-bord/interventions/detail/` générée).

## 4. Procédure après GO distinct (non exécutée)

```bash
# Opérateur habilité, ~/.pgpass postgres.nxmsqqoflskfajqrqddw (jamais affiché) :
shasum -a 256 supabase/migrations/0072_pos_checkout_intervention_paid_guard_PREPARED_NOT_APPLIED.sql
# Doit afficher 60605dd9b6132ad8c4b73ead3d86c7a99aef594b74503e8a9aef96332ce0bbbd

psql --host=aws-0-eu-west-1.pooler.supabase.com --port=5432 \
     --dbname=postgres --username=postgres.nxmsqqoflskfajqrqddw \
     --no-password --set=ON_ERROR_STOP=1 \
     -f supabase/migrations/0072_pos_checkout_intervention_paid_guard_PREPARED_NOT_APPLIED.sql
```

Vérification lecture seule après application :

```sql
select md5(prosrc) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname = 'pos_checkout_intervention';
-- Le md5 change (nouveau corps) ; les ACL restent :
select proacl from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname = 'pos_checkout_intervention';
```

## 5. Rollback (décision explicite uniquement)

Réappliquer le corps précédent (équivalent 0061+0062, md5 prosrc
`ecd36d6b1fb2606a94c6e3a6f0aa849c`) via `CREATE OR REPLACE` + réémission des
ACL. Aucune donnée n'est créée ni modifiée par 0072 : le rollback ne touche
que la définition de la fonction. Ne jamais appliquer `0054` ni `0065`.
