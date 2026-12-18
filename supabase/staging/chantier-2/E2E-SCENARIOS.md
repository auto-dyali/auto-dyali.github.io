# SCÉNARIOS E2E — CHANTIER 2 AUTO DYALI (Staging)

**État : PRÉPARÉS — AUCUN EXÉCUTÉ.** Identifiants Staging non disponibles à
ce jour. Aucun résultat inventé. Les specs existent et sont prêtes à jouer
dès que les identifiants (employé + caissier/manager) et l'URL Staging sont
fournis.

## Specs disponibles

| Fichier | Couverture |
|---|---|
| `tests/e2e/interventions-staging.spec.ts` | Routes protégées (redirection connexion), smoke caisse, param `interventionId` du POS, parcours authentifié, chronomètres indépendants A/B/C/D, validation individuelle, idempotence AUTO POS |
| `tests/e2e/interventions-transfer-staging.spec.ts` | Scénario complet : création « En attente » → validation avec confirmation → transfert → encaissement AUTO POS → protection doublons ; bouton dashboard « Valider et terminer » |
| `supabase/scripts/interventions/test-interventions-validation-finale-staging.sh` | Test fonctionnel SQL de la validation finale + transfert |
| `supabase/scripts/interventions/run-interventions-staging-tests.sh` | Orchestrateur des tests SQL interventions |
| `playwright.config.ts` | Configuration Playwright du dépôt |

## Scénarios et résultats attendus

### S1 — Création de fiche (employé)
1. Employé connecté → `/employe/interventions/nouvelle/`.
2. Renseigner client, véhicule, type, motif, problème client, symptômes,
   diagnostic, travaux, observations, kilométrage, niveau carburant.
3. Ajouter 2 pièces du catalogue STOCK (quantités 1 et 3).
4. Soumettre.

**Attendu** : fiche créée en `brouillon` (numéro `INT-AAAAMMJJ-NN` attribué
côté serveur) ; **colonnes 0068 persistées** (`mileage_km`, `fuel_level`,
`customer_complaint`, `symptoms`, `diagnosis_text`, `requested_work`,
`employee_observations`) ; 2 lignes `intervention_items` ; `description` =
motif seul ; **aucun débit de stock** ; redirection vers le tableau de bord.

### S2 — Chronomètre serveur + multi-timers (0069)
1. Démarrer le chronomètre de la fiche S1.
2. Créer une seconde fiche S2 et la démarrer aussi.
3. Mettre S1 en pause, la reprendre, vérifier que S2 continue.
4. Terminer S1.

**Attendu** : chaque fiche a son propre chronomètre persistant (rechargement
de page compris) ; plusieurs fiches `en_cours` simultanées pour le même
employé (0069) ; pause/reprise sans interference croisée ; `ended_at` et
`active_seconds` mis à jour à la fin.

### S3 — Pièces STOCK : contrôle serveur (0066)
1. Tenter d'ajouter une pièce en quantité **supérieure au stock disponible**.
2. Modifier la quantité d'une ligne existante à une valeur invalide (0, négatif).
3. Modifier une quantité valide.

**Attendu** : (1) erreur `insufficient_stock` (bloquée côté serveur) ;
(2) erreur `invalid_quantity` ; (3) succès, `line_total` et totaux
recalculés (`_intervention_recalc`).

### S4 — Validation finale → transfert AUTO POS (parcours principal)
1. Fiche S1 `en_cours` ou `terminee` → bouton unique
   « Valider et terminer l'intervention » (page détail) ou « Valider et
   terminer » (carte dashboard).
2. Modale de confirmation avec récapitulatif (client, véhicule, durée,
   lignes, totaux) → « Confirmer la validation et le transfert ».

**Attendu** : chronomètre arrêté (`terminee`) ; statut `a_encaisser` ;
fiche présente dans `/tableau-de-bord/interventions/a-encaisser/` ;
**aucune vente créée**, **aucun débit de stock** à cette étape ; fiche
verrouillée (plus d'édition).

### S5 — Idempotence de la validation (non-duplication)
1. Re-déclencher la validation sur une fiche déjà `a_encaisser` (double clic,
   second onglet, rejeu RPC).

**Attendu** : `intervention_submit_to_cashier` renvoie `idempotent:true`
sans créer de doublon d'événement ni de changement d'état ; aucune seconde
vente, aucune seconde réservation.

### S6 — Encaissement AUTO POS (caissier)
1. Caissier : « À encaisser » → « Ouvrir dans AUTO POS »
   (`/tableau-de-bord/point-de-vente?interventionId=<uuid>`).
2. POS charge le dossier (client, véhicule, pièces, main-d'œuvre, total) —
   confirmation si panier non vide.
3. Ajouter de la main-d'œuvre via la fonctionnalité POS existante
   (ligne distincte `LIBELLE_MAIN_OEUVRE`, jamais une remise).
4. Encaisser (espèces).

**Attendu** : `pos_checkout_intervention` crée UNE vente via
`create_pos_sale_v2` (transaction unique) ; débit de stock **unique et
final** ; intervention → `payee` + `sale_id` (traçabilité) ; ticket AUTO POS
affiché.

### S7 — Idempotence et anti-doublon de l'encaissement
1. Rejouer l'encaissement (double soumission, même référence, second appel RPC).

**Attendu** : garde `payee + sale_id` → `idempotent:true` ; garde référence →
pas de seconde vente ; garde `sale_id` non null → `intervention_already_linked_to_sale` ;
`invalid_status_for_payment` si statut incohérent. **Jamais de double vente,
jamais de double débit de stock.**

### S8 — Droits et erreurs RLS (0067)
1. Employé et caissier naviguent (liste, détail, file à encaisser).

**Attendu** : plus aucun `permission denied for table permissions` ;
l'employé voit ses fiches, le caissier les fiches `a_encaisser`, le manager
celles de l'établissement (politiques 0061 inchangées).

### S9 — Responsive / navigation
1. Parcourir dashboard → création → détail → caisse sur viewports
   mobile (390px), tablette (768px), desktop (1440px).

**Attendu** : grilles et cartes adaptables (breakpoints CSS 1024/640px),
menus non coupés, modale de validation lisible, chronomètre visible.

## Prérequis d'exécution (bloquant actuel)

- [ ] Identifiants Staging : compte employé + compte caissier/manager.
- [ ] URL de base Staging de l'application déployée (ou `npm run start` local
      sur la export).
- [ ] Paquet migrations 0066–0070 appliqué (voir MANIFEST.md) — sinon S1
      (colonnes 0068), S3 (contrôle stock serveur) et S8 (grant 0067) échoueront.
- [ ] `npx playwright test tests/e2e/interventions-*.spec.ts`
