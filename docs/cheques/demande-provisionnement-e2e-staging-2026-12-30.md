# Demande de provisionnement sécurisé — E2E STAGING réels (CHÈQUES MÉGA PRO)

Date : 30/12/2026 — Session : finalisation mission CHÈQUES MÉGA PRO (PR #33).

## Constat vérifié le 30/12/2026

- `.env.playwright.local` : **ABSENT** du dépôt et du worktree.
- Variables d'environnement `E2E_MANAGER_EMAIL`, `E2E_MANAGER_PASSWORD`,
  `E2E_CAISSIER_EMAIL`, `E2E_CAISSIER_PASSWORD` : **absentes** de l'environnement.
- `tests/e2e/fixtures/cheques-auth.ts` lit ces variables et lève
  « Identifiants E2E manquants pour {role} (.env.playwright.local non configuré) »
  si elles manquent — comportement attendu, aucun compte n'a été fabriqué.
- Aucun compte de test STAGING connu n'a pu être utilisé : les mots de passe
  ne sont pas récupérables (hachage auth), et la création de comptes réclame
  le tableau de bord Supabase / la clé `service_role`, non disponibles ici.

## Ce qui est demandé (provisionnement sécurisé)

1. **Deux comptes de test sur STAGING** (`yocufscgninxiihwiepa`) :
   - un compte **Manager** (rôle `manager`, rattaché à un établissement de test) ;
   - un compte **Caissier** (rôle `caissier`, même établissement, permission
     `pos.can_edit = true` pour les tests de vente au chèque).
   Idéalement dédiés aux tests E2E (prénoms explicites type
   `e2e.manager@…` / `e2e.caissier@…`), avec données de test limitées.
2. **Fichier `.env.playwright.local`** à la racine du dépôt (déjà exclu de Git —
   vérifier `.gitignore` avant dépôt), au format :

   ```bash
   E2E_BASE_URL=https://yocufscgninxiihwiepa.supabase.co   # URL app STAGING si hébergée, sinon URL de l'app de test
   E2E_MANAGER_EMAIL=…
   E2E_MANAGER_PASSWORD=…
   E2E_CAISSIER_EMAIL=…
   E2E_CAISSIER_PASSWORD=…
   ```

   Remise préférentielle par canal sécurisé (jamais en clair dans un chat,
   un commit ou un rapport).
3. Optionnel : un **troisième établissement de test** (deuxième establishment)
   avec un utilisateur rattaché, pour vérifier l'isolation inter-établissements
   (test §6.8 de la mission).

## Ce qui sera exécuté dès provisionnement (sans nouvel accès)

Scénarios `tests/e2e/cheques-mega-pro-auth.spec.ts` (déjà écrits) :
connexion Manager/Caissier, vente POS au chèque (RPC atomique
`create_pos_sale_v2_avec_cheques`), encaissement intervention
(`pos_checkout_intervention_avec_cheques`), paiement facture fournisseur
(`registrer_paiement_facture_avec_cheque`), registre central, rattachements
vente/client/facture/fournisseur, photo privée + URL signée, statuts/dates,
anti-doublons et isolation inter-établissements, plus le test de concurrence
(RPC simultanées même numéro de chèque) — qui ne peut PAS être réalisé en
simulé sans faux succès.

## Ce qui a déjà été prouvé SANS comptes (preuves réelles STAGING, 30/12/2026)

- Migrations 0052/0053/0054 appliquées et vérifiées (colonnes, contraintes,
  4 RPC + grants, bucket privé `cheque-docs`, policies Storage, index
  anti-doublons dont `cheques_emis_fournisseur_number_unique`).
- Test transactionnel de concurrence sur l'index unique (insertion dupliquée
  refusée puis ROLLBACK — aucune donnée résiduelle) : voir
  `supabase/verification/auto-d/` (sortie horodatée).
- E2E mockés Playwright 5/5 + 353 tests node + 103 vitest + build.

**Aucun compte, secret ou résultat n'a été fabriqué.** Tant que le
provisionnement ci-dessus n'est pas fait, les E2E STAGING réels restent
formellement bloqués (condition de levée : points 1 et 2).
