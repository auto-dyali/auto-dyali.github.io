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

## Revue finale P1 — mission GO GLOBAL (SHA base 9a74008 → correctif f4cf8a7 + suite)

### §1 Coordination / Git
- Refs re-vérifiées : `main` = `af465868` (inchangé) ; `achats-pro/v2-p1` = `9a74008` au départ, propre ;
  `session-3-premium-global` = `a2dd7cac` (Stockage en cours) ; `integration/chatbot-mega` = `b5eba89`.
- Peers contactés (send_message) : session-3 (`session-b3d662bc00affd831027ec61`) → ACK, zones disjointes
  confirmées (leurs modales = overlay/panel « Nouveau fournisseur » uniquement ; mes modales = inline Tailwind
  ailleurs ; pas de hunk commun). phase2 (`session-ce8c1ff1f29643f97afc54b6`) = propriétaire chatbot-mega.
- Aucun `git add .` / `git reset --hard` / `git clean`. Aucun fichier d'une autre session touché.

### §2 CORRECTION BLOQUANTE — annulation facture avec paiements (serveur)
**PROBLÈME** : l'interdiction n'existait QUE dans le frontend (`suppliers-module.tsx`).
**ANALYSE / chemins réels (STAGING, vérifiés)** : ACL réelles `supplier_invoices` =
`{postgres=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}` (UPDATE **et DELETE**
accordés) + RLS tenant (`trg_supplier_invoices_tenant`, RLS activée) → trou exact = UPDATE direct
PostgREST/SQL `status='annulee'` (ou DELETE) sur une facture payée, sans contrôle serveur. Fonctions :
`enregistrer_paiement_facture` (0076) pose uniquement a_payer/partiellement_payee/payee (jamais `annulee`) et
verrouille la facture `FOR UPDATE` (concurrence paiement/annulation déjà sérialisée au niveau ligne) ;
`contre_ecrir_paiement` (0076) idem ; `creer_facture_fournisseur` INSERT ; `attacher_receptions_a_facture` maj
`reception_id` seule. Aucun trigger/contrôle d'annulation.
**CORRECTION** : migration additive `0097_supplier_invoices_guard_annulation.sql` (nommage équivalent au
`0097_secure_supplier_invoice_cancellation.sql` demandé — 0097 libre, coordonné ; même objet). Trigger
`BEFORE UPDATE OR DELETE` FOR EACH ROW, fonction `SECURITY INVOKER` (RLS tenant préservée, pas de fuite),
`search_path=pg_catalog,public` :
- annulation (transition → `annulee`) BLOQUÉE si `solde_effectif = greatest(paid_amount, Σ supplier_payments.amount) + Σ supplier_credit_note_usages.amount > 0` ;
  suit le solde RÉEL (contre-écriture intégrale → solde nul → annulable) ; avoirs utilisés = règlement → bloqué.
- DELETE bloqué si solde effectif > 0 (traçabilité ; paiements/contre-écritures JAMAIS modifiés). Facture sans
  règlement = supprimable.
- S'applique à TOUT rôle/chemin (PostgREST, SQL, RPC, postgres). Aucune donnée/ACL/RLS/fonction existante modifiée.
**SQL complet** : `supabase/migrations/0097_supplier_invoices_guard_annulation.sql` ·
`scripts/achats-pro/{precheck,postcheck,rollback}-0097.sql` · `scripts/achats-pro/test-0097-{phase1,race-setup,race-a,race-b1,race-b2,race-clean}.sql`.
**STAGING** : precheck (garde absent, tenant/RLS/ACL OK) → application SHA256 `8118f01e…fb3da3bf` → postcheck 8/8 OK
(tgtype=27 BEFORE UPDATE OR DELETE ROW, invoker, search_path, RLS/ACL/tenant intacts).

**TESTS AVANT/APRÈS (rôles applicatifs RÉELS, STAGING)**
- AVANT : annulation d'une facture payée possible par UPDATE direct (trou confirmé par audit ACL/RLS).
- APRÈS (phase 1, transaction + ROLLBACK, 11 preuves) : sans paiement → annulation OK (métier) ; paiement 50
  puis annulation (rôle `authenticated` + JWT manager) → **refusée par le garde** ; contre-écriture −50
  (solde réel 0) → annulation OK ; facture payée 100 → annulation **et** suppression refusées (applicatif ET
  postgres) ; avoir utilisé 30 lié à la facture → annulation **et** suppression refusées ; autre établissement
  (JWT `000…020`) → 0 ligne modifiée, aucune fuite du message (RLS) ; paiement sur facture annulée → refusé.
- APRÈS (phase 2 concurrence, 2 connexions réelles) : A verrouille la facture (`FOR UPDATE`) + paie 100 ;
  B1 annule PENDANT le verrou → `55P03 lock_timeout` (sérialisé, aucune incohérence) ; B2 annule APRÈS commit
  du paiement → refus garde (« 100.00 MAD »). Résidu 0/0.
- Rollback PROUVÉ sur STAGING (transactionnel, zéro fenêtre) : DROP dans tx → garde 0/0 (tenant intact 1) ;
  ROLLBACK tx → garde 1/1 revenu.
- Audit P1-E re-joué (étape 7 adaptée : annulation avec solde refusée par garde + paiement sur facture annulée
  refusé via fixture sans paiement) : **20/20 preuves OK**, zéro résidu.
- Smokes P0 re-passés : `smoke-0093` 0 échec ; `smoke-4ops-0094` 0 échec.

### §3 Validation navigateur RÉELLE (Playwright, 100 % mocks, AUCUNE donnée réelle)
**Harness** : `.env.local` gitignoré (URL factice `https://e2e-mock.supabase.co` interceptée par glob
`https://*.supabase.co/**` — aucun appel réseau réel) ; fixtures `tests/e2e/fixtures-achats-p1.ts` (monde
cohérent : 2 fournisseurs, 2 BC, 1 BL, 1 réception, 4 factures dont partiellement payée/payée/sans paiement/annulée,
2 paiements, 1 retour, 1 avoir, 1 usage, 1 document) ; spec `tests/e2e/achats-pro-p1-fournisseurs.spec.ts`.
**Exécution** : `npx playwright test tests/e2e/achats-pro-p1-fournisseurs.spec.ts` → **7/7 PASS (3.3 min)**.
**Écrans/flux couverts (captures réelles)** : liste fournisseurs (recherche/tri/pagination serveur) ; fiche
8 onglets (Bons de commande, BL, Réceptions, Factures, Retours & avoirs, Historique/rapprochement P1-A,
Documents, Informations) ; détail facture → lignes + **Paiements de cette facture** (migration 0076 affichée) ;
garde UI visible (facture payée sans bouton Annuler, facture sans paiement avec Annuler) ; dashboard ;
demandes d'achat Manager ; demandes d'achat Employé.
**Viewports** : 1920×1080, 1366×768, 768×1024, 390×844, 360×740 — assertion `overflow horizontal ≤ 2px` à
chaque capture (liste + chaque onglet fiche + détail facture + dashboard + demandes). Aucun overflow détecté.
**Captures** : `docs/sessions/achats-pro-p1/PREUVES/e2e/<viewport>/*.png` (12 captures × 5 viewports + 1 employé × 2).
**Bug réel trouvé & corrigé pendant la validation** : `Cannot access 'voirArchives' before initialization`
(TDZ runtime) — `pgDocs` référençait `voirArchives` avant sa déclaration (crash de la fiche dès qu'un
fournisseur avait des documents). Correctif : déclaration `voirArchives` déplacée avant `pgDocs`
(`src/components/suppliers-module.tsx`) + non-régression tsc/19 tests achats/7 E2E verts.
**Limites honnêtes** : E2E sur DONNÉES MOCKÉES (pas de comptes réels, pas de backend réel) — prouve le rendu
navigateur réel, la navigation, les modales, les onglets, l'affichage paiements/rapprochement et l'absence
d'overflow ; ne prouve PAS l'écriture bout-en-bout contre Supabase réel (couverte par smokes SQL + audit P1-E
rôles réels sur STAGING). Aucun test sur appareil physique.

### §4 Rapprochement / KPI — justification (P1-A/P1-D, revue)
- Source moteur : `src/lib/achats-rapprochement.ts` (fonctions pures, 24 tests) — `statutLigneBC` (non_recue /
  partielle / recue / excedent), `statutFactureLigne` (non_facturee / partielle / facturee / sur_facturee),
  `construireRapprochement` (groupes par BC, agrégation quantités/prix/écarts), `statutSyntheseBC`,
  `calculerKpisGlobaux`. Formules : qty commandée/reçue/facturée par `purchase_order_item_id` (réception)
  et par `product_id` (facture, P1 limitation documentée) ; écart qty = facturée−commandée ; écart montant =
  Σ(facturé×PU_facture) − Σ(commandé×PU_BC). Pas de jointure SQL → pas de double comptage par join.
- Cas couverts (tests) : BC sans réception/facture, partielle, complète, excédent réception (>commandé),
  facturation partielle/excessive, écart prix/remise/TVA (via PU facturé vs BC), retours (qty_retournee,
  `statutRetourLigne` : conforme/sur_retour/retour_sans_reception), absence de lignes, commande sans items,
  arrondi 20.10.
- KPI dashboard (P1-D) : counts `head:true` (fournisseurs, commandes en cours, retards expected_at<today,
  retours en cours) + selects bornés (factures 1000, items 5000, avoirs 1000, BC 1000) — **cohérents avec les
  listes** (mêmes tables/statuts), aucune donnée doublée (pas de join) ; **limite de troncature documentée**
  (>1000 factures/BC ou >5000 lignes : KPI plafonné — le module affiche le volume réel via count/pagination).
  `Dettes (balance_due)` trompeur SUPPRIMÉ. Aucune formule inventée.

### §5 Non-régression finale (après correctif TDZ + 0097)
- `npm run test:unit` : 86/86 PASS (8 fichiers) — 1 run parallèle initial flaky (1 échec) puis 2 relances isolées vertes.
- `npm run test` (node --test) : 336/336 PASS, 0 fail.
- `npx tsc --noEmit` : 0 erreur.
- `npm run lint` : 0 erreur, 41 warnings préexistants (inchangés).
- `npm run build` : OK (export statique complet).
- `git diff --check` : OK.
- E2E Playwright (mocks, 5 viewports + employé) : 7/7 PASS.
- Smokes P0 STAGING : 0093 0 échec, 4-ops 0 échec. Audit P1-E : 20/20. 0097 phase1+race : OK, résidu 0.

### §6 Dossier PR (préparation — PR NON ouverte, merge NON fait)
- Branche : `achats-pro/v2-p1` (base `main af46586`, inchangée). Pas de merge main nécessaire (main n'a pas bougé).
- Diff complet à relire : `git diff --stat af46586..HEAD` (code P1 A→E + garde 0097 + harnais E2E + docs).
- Migrations : 0097 additive (STAGING appliquée + prouvée) ; rollback `scripts/achats-pro/rollback-0097.sql` testé
  transactionnellement. 0094/0095/0096 déjà en Production (P0). **Aucune migration appliquée en Production ici.**
- Secrets : aucun (aucune clé/secret commité ; `.env.local` gitignoré ; `.env.example` inchangé valeurs réelles).
- Conflit connu : `src/components/suppliers-module.tsx` partagé avec session-3 (zones disjointes, confirmé par pair)
  et potentiellement chatbot-mega sur d'autres fichiers — merge 3-way manuel recommandé sur ce fichier.
- Titre PR suggéré : `feat+fix(achats-pro): P1 premium (rapprochement/KPI/modales/pagination) + garde serveur annulation facture 0097`
- Description / test plan / risques / procédure déploiement : à reprendre de ce journal + `docs/sessions/achats-pro-v2/*`.

### §7 Risques résiduels / bloqueurs
- `supplier_invoices` garde 0097 vérifie les paiements (`supplier_payments`) et usages avoirs liés (`supplier_credit_note_usages`)
  — conforme au modèle réel. Les remboursements (`amount_refunded` sur l'avoir) ne sont pas liés à une facture :
  ils ne rendent pas une facture « réglée » → hors périmètre du garde facture (cohérent).
- KPI bornés (1000/5000) : troncature possible sur très gros volume (documenté).
- Rapprochement facture↔BC rapproché par `product_id` (pas `purchase_order_item_id`) — limitation P1 documentée.
- E2E = mocks (pas d'écriture Supabase réelle bout-en-bout) ; aucune validation appareil physique.
- Production NON modifiée par cette mission (0097 NON appliquée en Production) — déploiement/merge/Prod = GO distinct requis.
- Flaky Vitest observé 1× en run parallèle (repassé vert isolé) — à surveiller.

**Verdict revue finale (argumenté) : GO pour OUVERTURE DE PR (revue) — NO-GO pour merge/déploiement/écriture Production sans GO explicite.**
Justification GO PR : trou sécurité financier bloquant CORRIGÉ côté serveur (trigger 0097, prouvé rôles réels +
concurrence 55P03, rollback réversible), non-régressions vertes (86/86 + 336/336 + tsc + build + lint 0 err +
smokes P0 + audit P1-E 20/20), rendu navigateur réel validé 5 viewports (7/7) avec bug TDZ réel détecté et corrigé.
Justification NO-GO deploy/prod : 0097 appliquée STAGING uniquement ; PR non revue ; conflits inter-branches à arbitrer
(session-3/chatbot-mega) ; aucune autorisation merge/deploy/prod donnée.
