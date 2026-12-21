# AUTO DYALI — Procédure de test PHYSIQUE des chèques (PSR)

> **Statut : PRÉPARÉE, NON EXÉCUTÉE.** Le test d'un chèque physique est reporté
> jusqu'à ce que l'application soit opérationnelle chez **PSR** avec de **vrais
> chèques**. Ce document ne décrit que la procédure à suivre le moment venu.
> Aucun chèque réel n'a été créé, déposé ou encaissé durant le développement.

## 1. Préconditions

- [ ] Application accessible chez PSR (build déployé, connexion réelle).
- [ ] Au moins **un vrai chèque** (papier) disponible pour le test, avec :
  - numéro lisible, banque émettrice, montant, date d'émission, échéance.
- [ ] Un client de test (société ou particulier) existant dans la base PSR.
- [ ] Un utilisateur **Manager** et un utilisateur **Caissier** (pour tester les permissions).
- [ ] Module CHÈQUES fonctionnel sur l'environnement PSR : table `cheques` présente
      (migration `0019_cheques.sql` appliquée) — **à vérifier avant le test** :
      `select to_regclass('public.cheques');` doit retourner `public.cheques`.
      > Rappel : en Production (`nxmsqqoflskfajqrqddw`) au 21/12/2026, la table
      > `cheques` N'EXISTAIT PAS. Le test physique suppose donc un environnement
      > PSR où le module est déployé (comme Staging `yocufscgninxiihwiepa`).

## 2. Scénarios à exécuter (chèque réel)

### T1 — Création manuelle d'un chèque
1. Ouvrir `/tableau-de-bord/cheques`.
2. « Nouveau chèque » : saisir numéro, banque, titulaire (bénéficiaire), montant,
   date d'émission, échéance ; rattacher le client de test (et une vente si pertinent).
3. Enregistrer.
4. **Attendu** : chèque créé au statut `en_attente` (ou `recu`), visible dans la liste,
   journal d'événements tracé (`status_change`), notification interne émise.

### T2 — Cycle de vie : dépôt → encaissement confirmé
1. Sur le chèque T1 : passer au statut `a_deposer` puis `depose` (dates de dépôt).
2. Puis confirmer l'**encaissement effectif** (`encaisse`) — l'application doit demander
   une confirmation (« action comptable »).
3. **Attendu** : statut `encaisse`, horodatage/acteur d'encaissement tracés,
   notification `cheque_cashed`. Le montant est alors réellement encaissé.

### T3 — Rejet / annulation
1. Sur un autre chèque : tester `rejete` (motif) puis, sur un troisième, `annule`.
2. **Attendu** : statuts corrects, journal tracé, notifications `cheque_rejected` /
   `cheque_cancelled`. Un chèque rejeté/annulé ne doit jamais être compté comme encaissé.

### T4 — Chèque au POS (liaison centrale)
1. Au POS, créer une vente avec un règlement au **chèque** (numéro + banque renseignés).
2. Encaisser la vente.
3. **Attendu** :
   - la vente est créée (statut dérivé du règlement) ;
   - un chèque **central** est créé dans la table `cheques` (via `cheques-liaison.ts`),
     rattaché à la vente, au client et à l'établissement ;
   - **anti-doublon** : relancer la même vente ne crée pas un second chèque
     (contrainte sale_id / establishment_id+number) ;
   - le ticket affiche numéro/banque + lien « Fiche chèque » ;
   - tant que le chèque n'est pas `encaisse` dans le module CHÈQUES, il n'est **pas**
     compté comme argent encaissé.

### T5 — Rapprochement module CHÈQUES ↔ vente
1. Depuis la fiche d'un chèque POS : vérifier l'affichage de la vente d'origine, du client,
   du paiement d'origine, et la distinction chèque POS / chèque manuel.
2. **Attendu** : aucune double écriture — le chèque est enregistré UNE fois (table `cheques`),
   la vente UNE fois (table `sales`), le paiement différé n'est pas compté comme encaissé.

### T6 — Échéancier et rappels (scheduler)
1. Vérifier les échéances J-7 / J-3 / J-1 (fonction `cheques_echeances_proches`).
2. Si le scheduler `cheque-reminders` est actif sur l'environnement PSR : déclencher
   `workflow_dispatch` et vérifier le run.
3. **Attendu** : alertes d'échéance correctes, rappels envoyés sans doublon.
   > Rappel : le workflow `cheque-reminders-staging.yml` (PR #16) et la fonction edge
   > `cheque-reminders` doivent être présents/déployés sur l'environnement testé.

### T7 — Permissions Manager / Caissier
1. Avec le **Caissier** : vérifier les actions autorisées (création, dépôt) et refusées
   (selon les règles : ex. annulation réservée Manager, encaissement confirmé selon permissions).
2. Avec le **Manager** : vérifier les actions complètes.
3. **Attendu** : un utilisateur non autorisé ne peut pas confirmer arbitrairement un
   encaissement ; RLS : un établissement ne voit que ses propres chèques.

## 3. Critères d'acceptation globaux

- [ ] Un chèque reçu/enregistré n'est **jamais** compté automatiquement comme encaissé.
- [ ] L'encaissement effectif exige une confirmation explicite (action comptable) et est tracé.
- [ ] Aucune double écriture chèque (table `cheques` = registre central unique).
- [ ] Le règlement d'une créance au chèque (moteur crédits) reste **traçable** et suit le
      cycle de vie du module CHÈQUES ; il ne crée aucune nouvelle vente ni sortie de stock.
- [ ] Responsive téléphone/tablette (pas de débordement, zones tactiles suffisantes).
- [ ] Isolation par établissement (RLS) vérifiée.

## 4. Consignes de sécurité

- Utiliser des données de test PSR ; ne pas modifier de véritables créances.
- Ne jamais saisir de fausses informations bancaires comme si elles étaient réelles.
- Journaliser les résultats (captures, statuts obtenus) dans le rapport de test PSR.