# AUDIT FONCTIONNEL P1 — Chaîne BC → BL → Facture & opérations financières

Date : 24/12/2026 · Worktree : `worktrees/achats-pro-p1` · Branche : `achats-pro/v2-p1` (base `main af46586`)
Périmètre : Fournisseurs & Achats uniquement. Production NON modifiée (interdit pendant P1).
Référence P0 : `docs/sessions/achats-pro-v2/CARTOGRAPHIE.md` (dans la branche achats-pro/v2-premium).

## 1. Modèle de données de la chaîne (STAGING, vérifié — Production identique après 0094/0095/0096)

### Liens documentaires
```
purchase_orders (BC/CD)  1─N  purchase_order_items (unit_price = NET unitaire, received_quantity,
│                                        discount_pct/tva_pct depuis 0096)
│ 1─N  supplier_delivery_notes (BL).purchase_order_id  (+ direct_order_id ORPHELIN, non utilisé)
│        1─N  supplier_delivery_note_items.purchase_order_item_id  ← liaison LIGNE BL↔BC
│              (quantity_ordered/delivered/accepted/rejected, unit_price, tva_pct, discrepancy_status)
│ 1─N  supplier_receptions (purchase_order_id + delivery_note_id, status, annulation_de_reception_id)
│        1─N  supplier_reception_items (purchase_order_item_id ← liaison LIGNE, delivery_note_item_id,
│              quantity_received/refused/damaged, stock_movement_id)
│ 1─N  supplier_invoices.purchase_order_id (+ delivery_note_id, reception_id, direct_order_id orphelin)
│        1─N  supplier_invoice_items (quantity, unit_price=NET, discount_pct, tva_amount, ttc_amount — montants DE LIGNE depuis 0095)
│        N─N  supplier_invoice_receptions (invoice_id ↔ reception_id, table 0077)
│ 1─N  supplier_payments (invoice_id nullable, amount≠0, mode, contre_ecrit_de, motif)
└─ 1─N  supplier_returns (purchase_order_id, linked_bl_id, linked_reception_id, status)
         1─N  supplier_return_items (quantity, unit_price, discount_pct, tva_pct)
supplier_credit_notes (supplier_return_id, supplier_invoice_id, amount_ht/vat/ttc, amount_used,
│                      amount_refunded, status)  — CONTRAINTE used+refunded ≤ ttc
└─ 1─N supplier_credit_note_usages (credit_note_id, supplier_invoice_id, amount>0, usage_type
                     ∈ {utilisation, remboursement})
```

### Domaines de statuts (CHECK constraints réelles)
| Table | Statuts |
|---|---|
| `purchase_orders.status` (enum po_status) | draft, sent, partially_received, received, cancelled |
| `supplier_delivery_notes.status` | enregistre, controle, valide, refuse, annule |
| `supplier_delivery_note_items.discrepancy_status` | a_controler, conforme, partiel, manquant, surplus, incorrect, endommage, inconnu |
| `supplier_receptions.status` | brouillon, validee, annulee |
| `supplier_invoices.status` | a_payer, partiellement_payee, payee, contestee, annulee |
| `supplier_payments.mode` | espece, cheque, virement, carte, traites, autre (amount ≠ 0) |
| `supplier_returns.status` | en_attente, expedie, valide, rembourse, annule |
| `supplier_credit_notes.status` | en_attente, recu, valide, utilise_partiellement, utilise_totalement, rembourse, solde, conteste, annule |

### RPC de la chaîne (toutes SECURITY DEFINER, owner postgres, search_path=public, anon révoqué)
`creer_bon_commande`, `creer_commande_directe`, `creer_commande_directe_depuis_bl`, `creer_bon_livraison`,
`receive_purchase_order_v2` (Manager+ uniquement, 0080 ; anti-double-traitement BL cumulatif, 0063/0081),
`annuler_reception` (contre-passation mouvements + audit), `creer_retour_fournisseur`,
`validate_supplier_return` (garde qty retournable = reçu − déjà retourné validé, advisory lock, 0073/0091),
`apply_supplier_credit_note_usage` (FOR UPDATE avoir, anti-dépassement TTC, même facture/fournisseur/établissement),
`creer_facture_fournisseur` (numéro unique par établissement via unique_violation, lignes net/TVA/TTC 0095),
`enregistrer_paiement_facture` (verrou anti-double-paiement, maj paid_amount/statut),
`contre_ecrir_paiement` (montant négatif tracé, motif), `get_supplier_balance` (agrégat solde),
`attacher_receptions_a_facture` (0077), `compute_request_total` (0093).

### RLS
Toutes les tables de la chaîne : politiques `*_tenant` (`establishment_id = current_establishment_id()`),
`supplier_payments` select+insert seulement (correction par contre-écriture), `supplier_audit_events` select
seulement. Isolation établissement vérifiée (smoke P0 étape 14).

## 2. Règles de quantités (réel du schéma)
- **Commandé** : `purchase_order_items.quantity` (BC/CD).
- **Reçu** : `supplier_reception_items.quantity_received` des réceptions `validee` uniquement
  (les `annulee` sont contre-passées — NE PAS utiliser `purchase_order_items.received_quantity` comme
  source de vérité après annulation : source fiable = lignes de réceptions validées, liées par
  `purchase_order_item_id`).
- **Refusé/endommagé** : `quantity_refused` / `quantity_damaged` (informatif réception).
- **Retourné** : `supplier_return_items.quantity` des retours `valide` uniquement.
- **Facturé** : `supplier_invoice_items.quantity` des factures non `annulee` (liées au BC par
  `purchase_order_id` ou via `supplier_invoice_receptions` → réceptions → BC).
- **Solde facture** : `total − paid_amount − usages d'avoirs liés` (RPC get_supplier_balance fait foi au
  niveau fournisseur).

## 3. Écarts à détecter (P1-A) — état ACTUEL vs ATTENDU
| Cas | Attendu (mission) | Actuel (avant P1-A) |
|---|---|---|
| Commande partiellement reçue | statut « en cours », pas d'écart | non distingué (table = écart TTC seul) |
| Réception > commande | écart quantité (origine réception) | NON détecté |
| Réception < commande (BC reçue/close) | écart quantité (origine réception) | NON détecté |
| Facture partielle | écart si BC clos, sinon « en cours » | NON détecté |
| Facture > quantités reçues | écart quantité (origine facture) | NON détecté |
| Écart prix / remise / TVA (BC vs facture, par ligne) | écart avec origine + détail | NON détecté |
| Retour > reçu | écart (anomalie) | NON détecté |
| Factures en attente / partiellement réglées / soldées | statuts affichés par facture | synthèse « reste » global seul |
| Conformité automatique en cas d'écart | JAMAIS conforme si écart | (le tableau simple ne classe pas) |

## 4. Écrans / composants concernés
- `src/components/suppliers-module.tsx` (monolithe) : onglet « historique » (rapprochement existant
  l.2551-2585 : écart TTC BC-level seulement + synthèse + suivi produits) ; types `Commande/BL/Reception/
  FactureF/RetourF/Avoir/BcItem` (l.42-60) — **`Reception` et `RetourF` n'exposent pas
  `purchase_order_id`** (à étendre dans les selects pour le moteur P1-A) ; `chargerSuiviProduits`
  (agrégation produits existante) ; KPI page (l.1833+, P0-B : comptage réel commandes en attente).
- KPI page actuels : Fournisseurs (count), Dettes (`balance_due` — champ JAMAIS alimenté par les RPC
  achats, à remplacer/enrichir par agrégats réels en P1-D), Commandes en attente (P0-B corrigé).

## 5. Permissions Manager / Employé
- Shell manager : manager/saas_admin/caissier ; employé → espace `/employe/` (dont nouvelles demandes
  d'achat P0-D). RPC critiques côté serveur : réception Manager+ (0080), validation/refus/conversion
  demandes Manager+ (0093), créations documentaires via `_supplier_moderator_context` (Manager/saas_admin).
- Les updates directs de statuts (BL/facture/avoir/retour/BC) passent par RLS tenant + garde UI ;
  P1-E audite les protections serveur réelles (annulation facture payée, double paiement, double usage
  d'avoir, qty retournable).

## 6. Décisions d'architecture P1 (anti-doublon)
- **P1-A** : moteur de rapprochement PUR dans `src/lib/achats-rapprochement.ts` (testable Vitest),
  consommé par l'onglet « historique » existant (REMPLACE le tableau écart TTC superficiel — une seule
  vue, pas de doublon). Données de lignes chargées paresseusement à l'ouverture de l'onglet
  (`.in()` sur les ids déjà chargés — pas de surcharge). AUCUNE nouvelle table/RPC/colonne (liens
  existants suffisent : `purchase_order_item_id`, `purchase_order_id`, `supplier_invoice_receptions`).
- **P1-B** : modales professionnelles partagées (`src/components/achats/modales-achats.tsx`) remplaçant
  les 17 `prompt/confirm/alert` natifs restants (conventions demande-achat : `role=dialog`, fermeture
  Échap/×, états chargement/erreur, anti-double-clic via `saving/traitement` existants).
- **P1-C** : pagination/tri/filtres — réutilisation du patron `DataTable` existant où pertinent +
  pagination client sur les listes de fiche déjà chargées (limites SQL assommées), tri par colonne,
  filtres statut ; page fournisseurs : pagination serveur (`range`) + count.
- **P1-D** : KPI page = agrégats RÉELS (count/sum PostgREST, RLS établissement) sur en-têtes uniquement
  (purchase_orders, supplier_receptions, supplier_invoices, supplier_payments, supplier_credit_notes,
  supplier_returns) — cohérence avec les listes garanties par l'origine des données commune.
- **P1-E** : suite de tests SQL STAGING (rollback, zéro résidu) sur arrondis/remises/TVA, paiements
  partiels/doubles, annulations, usages d'avoirs, qty retournables, cohérence total facture = Σ lignes ;
  + tests Vitest des totaux client. Toute correction SQL éventuelle = migration additive 0097 testée
  STAGING uniquement (Production interdite pendant P1).

## 7. Non-régression P0 (à re-prouver après P1)
Smokes STAGING : 0093 (22 étapes), 4-ops, 0096, financier (254.75) ; Production : smoke complet 14/14
(déjà prouvé post-migrations — à re-prouver si une migration P1 est un jour appliquée en Prod, GO distinct).

---

## JOURNAL DES TRAVAUX P1 (24-25/12/2026, GO propriétaire « Option A »)

Branche : `achats-pro/v2-p1` (base `main af46586`) — poussée sur origin.
**Aucune migration SQL P1** (travaux frontend + audit uniquement ; schéma P0 intact).
**Production NON touchée. Aucun merge main. Aucun déploiement.**

### P1-A — Rapprochement trois pièces (commit c8ca992)
- `src/lib/achats-rapprochement.ts` (moteur PUR, 24 tests Vitest) : sources de
  vérité (réceptions VALIDEES uniquement / retours valides / factures hors annulées,
  contestées affichées mais non comptées), écarts typés avec origine + détail
  (quantités reçu sup/inf, facturé sup/inf, prix, remise, TVA effective, retour
  excessif, total TTC inexpliqué), statuts conforme/ecart/en_cours/annulee —
  jamais « conforme » automatiquement en cas d'écart ni par défaut (BC sans lignes).
- UI : onglet « historique » REMPLACÉ (vue unique, pas de doublon) — tableau
  rapprochement (quantités cmdé/reçu/retourné/facturé, BL/réceptions, factures avec
  statut de règlement + reste dû, TTC, écarts dépliables type+origine+détail),
  synthèse enrichie (resumerRapprochement), lignes chargées PARESSEUSEMENT à
  l'ouverture de l'onglet (.in sur ids déjà chargés, retry sans discount_pct/tva_pct).
- Selects étendus : receptions + purchase_order_id, retours + purchase_order_id/
  linked_bl_id/linked_reception_id (colonnes vérifiées STAGING+Production).

### P1-B — Modales professionnelles (commit 4644212 + correctif gardes bd4cbf9)
- `src/components/achats/modales-achats.tsx` (11 tests) : ModaleAction (dialog/
  aria-modal, Échap/×/overlay, busy « En cours… », erreur role=alert, danger,
  confirmerDesactive) + ModaleMotif (obligatoire/facultatif).
- 16 interactions natives remplacées (0 restant — vérifié grep) : 8 confirmations
  simples, 3 motifs (archivage facultatif, annulation réception obligatoire,
  contre-écriture obligatoire), paiement (montant + MODE EN SELECT aux valeurs CHECK
  supplier_payments + référence, validation 0 < montant ≤ solde dû), avoir (montant +
  TYPE EN RADIO — remplace l'anti-pattern confirm()-comme-sélecteur, validation ≤ solde),
  3 alert() scan → setError.
- Pattern opener/executor Promise<boolean> ; gardes métier existantes préservées ;
  gardes anti-double-soumission dans les 12 exécuteurs (règle du dépôt
  test-formulaires-validation.mjs — defense in depth au busy des modales).

### P1-C — Pagination/tri/filtres (commit 2663070)
- `src/components/achats/pagination-achats.tsx` (8 tests) : usePagination (clamp,
  reset par clé en phase de rendu) + BarrePagination accessible.
- Liste fournisseurs : pagination CÔTÉ SERVEUR (range+count 25/page), tri serveur
  (nom A→Z/Z→A, solde dû ↓, récents), recherche serveur ilike (name/contact/tel/
  email + ice/city/catégorie — assainissement syntaxe or(), repli auto si colonnes
  dédiées absentes), debounce 300 ms, compteur total réel, KPI dettes = agrégat
  toutes pages.
- 7 tables de fiche : pagination client + barres ; BC : filtre statut (po_status réel)
  + tri (récentes/anciennes/référence/montant) ; Factures : filtre statut + compteur.

### P1-D — Dashboard 9 KPI RÉELS (commit 9fcf804)
Fournisseurs (count) · Commandes en cours (draft+sent+partially_received) ·
Réceptions en retard (expected_at < aujourd'hui) · Factures à traiter (+dont en retard) ·
TTC facturé (+HT = TTC−Σ TVA lignes) · Réglé · Reste dû · Avoirs disponibles (+retours
en cours) · Écarts TTC BC→factures (détail ligne à ligne dans l'historique de fiche).
Nettoyage audit : KPI « Dettes » (balance_due jamais alimenté — trompeur) remplacé ;
requêtes au chargement = en-têtes/counts légers uniquement.

### P1-E — Audit financier (commit ac10d26)
`scripts/achats-pro/audit-p1e-financier.sql` — 15/15 preuves OK (STAGING, transaction
+ ROLLBACK, zéro résidu vérifié) : arrondis/remises/TVA (254.75 canonique), réception
(+4/+2) + double réception refusée, facture 149.70 identités exactes (0095), doublon
numéro refusé, paiements partiels/totaux/surpaiement refusé/contre-écriture tracée
(Σ 49.70, statut recalculé), facture annulée → paiement refusé, retour validé (stock
−1) + re-validation sans doublon + qty excessive refusée (retournable = reçu − retourné),
avoir usage 30/50 + dépassement refusé + remboursement (used+refunded = 50, statut solde),
get_supplier_balance (formule documentée), isolation inter-établissements (BC+paiement
refusés), permissions employé (paiement/réception/retour refusés).

### Régressions (finales)
336/336 node · 86/86 Vitest · tsc 0 · lint 0 erreur (41 warnings préexistants) ·
build OK · git diff --check OK · smokes P0 re-passés (0093 : 0 échec, 4-ops : RESULTAT,
financier : total_bc == total_demande).

### Coordination sessions (avant commit/push)
- phase2 (chatbot) : info P1 + vérification 0093 R3 intact sur leur branche ; ils
  attendent le GO propriétaire pour la PR — aucun fichier partagé modifié de mon côté.
- session-3 : info P1 ; leurs hunks non mergés (suppliers-module l.2671/2696,
  backoffice Modal/PremiumButton) sont dans des zones distinctes ; ils finalisent
  Stockage et n'ont pas confirmé d'intégration — branche non intégrée (règle respectée).

### Limitations réelles
- E2E navigateur authentifié : impossible (aucun identifiant, création de comptes
  interdite) — compensé par smoke SQL 15/15 + audits P0 + 86 tests Vitest.
- Tests responsive sur appareils réels : non exécutés (environnement) — barres/KPI/
  tables utilisent les classes responsives existantes (sm:/xl:, flex-wrap, overflow-x).
- P2 (évaluation fournisseurs, comparaison prix, analyse délais, alertes, prévision) :
  non planifié — hors périmètre P1.
