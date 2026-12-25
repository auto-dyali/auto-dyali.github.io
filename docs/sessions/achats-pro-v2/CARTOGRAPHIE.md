# ACHATS PRO V2 — CARTOGRAPHIE COMPLÈTE (PHASE 0 + PHASE 1)

Date : 2026-12-24 · Worktree : `worktrees/achats-pro-v2` · Branche : `achats-pro/v2-premium`
Base : `main` = `82f6ea1691be7fe42b7d098d1ad25ec6e7e930ab` (conforme référence mission)
Règle : aucun code avant cartographie validée. Ce document est le livrable Phase 1.

---

## PHASE 0 — COORDINATION ET PROTECTION

| Contrôle | Résultat |
|---|---|
| SHA réel de `main` | `82f6ea1691be…` = référence mission ✅ |
| Dépôt local | worktree indépendant `achats-pro-v2` créé depuis `origin/main` ✅ |
| Branches récentes | `session-3-premium-global` (UX 6 modules autres, base antérieure à R3, ne touche AUCUN fichier achats/SQL — fusion future sans conflit), `feat/pos-renovation-20261220` (chatbot, base ancienne, coordination faite avec la session phase2), `achats-pro/prod-merge` (chantier clos) |
| Sessions actives | `auto-dyali-phase2-23c5` (chatbot/WhatsApp — coordonné, aucun fichier partagé), `session-3-0a50` (interventions/employé — hors périmètre) |
| Worktrees concurrents | `session-3` (interventions), `auto-dyali-phase2` (gv6/chatbot), `achats-pro-prod` (chantier clos, fichiers ops non commités connus) — aucun ne touche Fournisseurs/Achats/STOCK/Factures/Réceptions ✅ |
| Migrations appliquées | Production et STAGING : 0092 + 0093 (R3) appliquées aux DEUX bases (0093 appliquée Prod le 24/12 via `psql-write-production.sh`). Production n'a PAS de table `supabase_migrations.schema_migrations` (constat B-05). 0044 appliquée en PROD seulement (voir divergence ci-dessous). |
| 0092/0093 | JAMAIS rejouées. Corrections closées et stables. |

### Divergences de schéma STAGING ↔ PRODUCTION (mesurées, pas supposées)

Fonctions : **toutes les fonctions RPC achats (26 communes) sont identiques au byte près** entre les deux bases (seule divergence globale : `admin_get_abonne_details`, hors périmètre ; 3 fonctions `pre_purchase` en Staging seulement, module pré-achat SaaS distinct).

Tables/colonnes — divergences réelles :

| Objet | STAGING | PRODUCTION | Origine | Impact |
|---|---|---|---|---|
| `purchase_orders.order_kind` (text NOT NULL DEFAULT 'bon_commande') | ✅ | ❌ | **Migration « 0065 » JAMAIS COMMINTÉE** (l'en-tête 0079 déclare la dépendance ; le fichier 0065 du dépôt est une migration INTERVENTION — collision de numérotation, la migration supplier perdue) | `creer_commande_directe` et `creer_commande_directe_depuis_bl` ÉCHOUENT en Prod ; SELECT `order_kind` du frontend (l.401) ÉCHOUE en Prod |
| `purchase_orders.source_channel`, `ordered_by_name` | ✅ | ❌ | idem | idem |
| `supplier_invoice_items` (table entière) | ✅ | ❌ | 0072 (PRÉPARÉE, appliquée Staging seulement) | `creer_facture_fournisseur` ÉCHOUE en Prod ; lecture facture dégrade proprement (notice « migration 0072 non appliquée ») |
| `supplier_invoices.direct_order_id`, `supplier_delivery_notes.direct_order_id` (uuid NULL) | ✅ | ❌ | **Orphelins** : aucune migration, aucun code (src/ et supabase/ : 0 référence) | Aucun impact fonctionnel — dette de schéma Staging |
| `suppliers.category/ice/rc/address/city/payment_terms/delivery_delay` + trigger `trg_suppliers_ad_meta` | ❌ | ✅ | 0044 (appliqué Prod manuellement, jamais à Staging) | Staging en retard ; le frontend encode ces méta dans `notes` (rétro-compatible des deux côtés) |

**Conclusion Phase 0** : le module Fournisseurs & Achats est déployé en Production mais **4 opérations y sont cassées en puissance** (commandes directes, CD de rapprochement depuis BL, création facture fournisseur, liste commandes de la fiche fournisseur) — jamais exercées car **Production contient 0 fournisseur, 0 BC, 0 BL, 0 facture, 0 réception, 0 retour, 0 avoir, 0 paiement, 0 document** (module non démarré en Prod). Un harmonisation additive (migration 0094, idempotente, les deux sens) est REQUIRED avant toute mise en service Prod.

---

## PHASE 1.1 — ARCHITECTURE RÉELLEMENT EXISTANTE

### Pages et routes

| Route | Fichier | Composant | Rôle d'accès | Forfait | État |
|---|---|---|---|---|---|
| `/tableau-de-bord/fournisseurs` | `src/app/tableau-de-bord/fournisseurs/page.tsx` (17 l.) | `FournisseursModule` (`src/components/suppliers-module.tsx`, **2 806 lignes, monolithe**) | manager/saas_admin/caissier (shell) ; `requireManager()` en interne sur les créations | `suppliers` (tous forfaits) | Opérationnel, riche ; défauts listés §1.2 |
| `/tableau-de-bord/achats` | `src/app/tableau-de-bord/achats/page.tsx` (17 l.) | `AchatsModule` (`backoffice-modules.tsx` l.612-656) + `AchatsComplementsModule` (`achats-complements-module.tsx` l.61-308) | idem | `purchasing` (silver/gold) | **DOUBLON fonctionnel de /fournisseurs** (mêmes tables) |
| `/tableau-de-bord/demandes-achat` | `src/app/tableau-de-bord/demandes-achat/page.tsx` (17 l.) | `DemandeAchatModule` (1 381 l.) + `DemandeAchatFormulaire` | idem ; `isManager` pour valider/refuser/convertir/affecter | `suppliers` | Opérationnel, testé (33 tests Vitest, smoke SQL 0093) |
| `/tableau-de-bord/stock` | … | `StockModule` | idem | `stock` | Source de vérité produits (hors périmètre modif, dépendance) |
| `/tableau-de-bord/facturation` | … | `FacturationModule` | idem | `invoices` | Factures VENTES clients (`invoices`) — homonymie seulement, pas de chevauchement |
| Côté employé `/employe/*` | — | — | — | — | **AUCUNE route achats** : un employé ne peut pas créer une demande (redirigé vers `/employe/`), alors que 0092 vise « Employé ou Manager » et que la Phase 8 exige « Employé crée une demande » |

Navigation : `src/components/shell-app.tsx` — entrées « Achats » (l.46/74), « Fournisseurs & Achats » (l.47/75), « Demandes d'achat » (l.48/76). Deux tableaux (`modules` / `modulesMaquetteDashboard`) mutuellement exclusifs (l.321) : libellés dupliqués (dette de maintenance, pas de doublon visible). Barre mobile : aucune entrée achats. Gating rôles : shell réservé manager/saas_admin/caissier (l.272-281, 372-382) ; employé → `/employe/`.

### Tableau de bord

- **Dashboard global** (`/tableau-de-bord` + `dashboard-kpis.tsx` + `dashboard-maquette.tsx`) : 8 cartes, PAS de KPI achats dédiés (seuls : valorisation stock via `purchase_price`, coût marchandises, flux « Activité Récente » incluant 5 derniers `purchase_orders`).
- **KPI « Fournisseurs & Achats »** (suppliers-module l.1833-1848) : 3 cartes — nb fournisseurs, dettes (somme locale `balance_due`), « commandes en attente » = filtre local sur `commandes` qui n'est peuplé qu'à l'ouverture d'une fiche → **KPI toujours 0 au niveau page (défaut réel)**.
- **KPI « Demandes d'achat »** (demande-achat-module l.1106-1115) : 5 cartes (Total, En attente, Validées, Converties, Refusées/annulées) — réelles, calculées sur la liste chargée.
- → **Aucun dashboard achats unifié officiel** : information éclatée sur 3 écrans, dont un KPI faux.

### Fonctionnalités du monolithe `suppliers-module.tsx` (fiche fournisseur en modale plein écran, 8 onglets)

| Domaine | Implémentation | RPC / tables | État réel |
|---|---|---|---|
| Fournisseurs | Create ✅ (validation `validerFournisseur`, détection doublons `.or()`, méta ICE-RC/ville encodées dans `notes` via `encoderNotes`) ; Read ✅ liste + fiche ; **Update ❌ absent** ; Delete ❌ absent | `suppliers` (select/insert) | Métas non ré-éditables après création malgré les colonnes dédiées existant en Prod (0044) |
| Commandes directes | ✅ complet (form + lignes cascade + `ordered_by_name`) | `creer_commande_directe` (0079) | **Cassé en Prod** (colonnes manquantes) |
| Bons de commande | ✅ quasi-complet : création, détail, impression HTML (`imprimerBc` l.693), draft→sent, annulation (update direct avec garde `received_quantity`), édition lignes (`sauvegarderLignesBc` : delete+re-insert — **ignore remise/TVA au recalcul du total, incohérent**) | `creer_bon_commande` (0079), `purchase_orders(_items)` | Opérationnel ; incohérence de recalcul lignes |
| Bons de livraison | ✅ quasi-complet : form (réf fournisseur, date, BC lié optionnel, scan BarcodeDetector caméra, upload fichier best-effort), statuts (Contrôler/Valider/Refuser/Annuler — updates directs), « Réceptionner via BL » ou « Créer CD de rapprochement » si BL orphelin ; OCR assumé non opérationnel (section informative en dur) | `creer_bon_livraison` (0090, 7 versions successives), `supplier_delivery_notes(_items)` | Opérationnel ; CD de rapprochement **cassé en Prod** |
| Réceptions | ✅ complet : totale rapide + détaillée (accepté/refusé/endommagé) depuis BC ou BL (appariement lignes), annulation/contre-passation, détail lignes | `receive_purchase_order_v2` (0081, 5 versions), `annuler_reception` (0081) | Opérationnel, testé (smoke 0093) ; v1 `receive_purchase_order` = stub RAISE EXCEPTION conservé (mort-vivante) |
| Retours | ✅ flux complet : form lignes cascade, contrôle « retournable » côté CLIENT (N+1 : 3 requêtes/ligne), validation RPC (garde serveur 0073/0091 : reçu − retourné, advisory lock), annulation (update direct) | `creer_retour_fournisseur` (0079), `validate_supplier_return` (0091) | Opérationnel ; contrôle client redondant avec le serveur (le serveur fait foi) |
| Avoirs | Quasi-complet : création par **insert direct** `supplier_credit_notes` (pas de RPC — incohérence架构), validation `validerAvoir` (update direct, **aucun bouton ne la déclenche**), usage/remboursement via `prompt()` montant, statuts (Contester/Annuler, updates directs avec garde usages) | insert direct, `apply_supplier_credit_note_usage` (0060) | Incohérent : seul le module avec writes directs non RPC pour le cycle de vie |
| Factures | ✅ flux complet : form (liens PO + BL + réceptions multiples cochables), création RPC, détail lignes, statuts (updates directs, garde annulation si payée), reste à payer, historique paiements + contre-écriture | `creer_facture_fournisseur` (0088), `enregistrer_paiement_facture`/`contre_ecrir_paiement`/`get_supplier_balance` (0076), `supplier_payments` | Opérationnel ; création **cassée en Prod** (supplier_invoice_items) ; pas de modification de facture existante |
| Paiements | ✅ : `prompt()` ×3 (montant, **mode libre texte sans validation**, référence) → RPC ; historique ; contre-écriture tracée | 0076 | Opérationnel ; UX prompt() à remplacer |
| Documents | ✅ complet : upload Storage bucket privé `supplier-docs`, URL signée 120 s, aperçu portal, archivage logique/restauration (updates directs colonnes 0082) | `supplier_documents`, Storage | Opérationnel |
| Historique/audit | ✅ onglet « historique » : rapprochement BC→BL→Réception→Facture avec écart TTC, synthèse, « Suivi produits » agrégé JS (5 tables) | selects multi-tables | Opérationnel — base du rapprochement à 3 pièces (Phase 2.7) |
| Catalogue produits | Lecture seule `products` is_active limit 1000 | `products` | **DÉFAUT P0** : `prixUnitaireCent: 0`, `tauxTva: 20` EN DUR, `stock` jamais sélectionné (→ 0), `purchase_price`/`tax_rate` non selectés (l.344-362) |
| Recherche/filtres/pagination | Recherche texte client uniquement (nom/contact/tel/email/catégorie/ville/ICE via `decoderNotes`) ; **aucune pagination, aucun tri, aucun filtre statut** (limites SQL en dur 50/100/300/500/1000) | — | À améliorer (Phase 5) |

### Services partagés / hooks

`supabase-browser` (client singleton) · `features.ts` (`useFeatures` RPC `my_features`, `useProfil` RPC `get_my_profile` ; FeatureKey `purchasing`, `suppliers`, `advanced_suppliers` JAMAIS utilisé) · `cascade-stock.ts` (cascade TYPE→MARQUE→MODÈLE→PRODUIT, utilisée par demande-achat-formulaire seulement — suppliers-module a SA PROPRE copie `ChampCascadeStock` + ré-implémentations inline) · `form-annulation.ts` (`objetModifie`/`peutAbandonner`) · `contact-form.ts` (`decoderNotes`/`encoderNotes`/`metaFournisseur`/`validerFournisseur`) · `catalogue-test.ts` (**`formatMad` importé d'un fichier de TEST en production — dette**) · `CATEGORIES_BDD` (22 catégories, `modules/new-pos/core/categories`) · `data-table.tsx` (DataTable enterprise : recherche/pagination/cartes mobile — utilisée par Facturation/Rapports mais PAS par les modules achats) · `module-table.tsx` (**composant mort, 0 import**) · `toast.tsx`/`use-notification.tsx` (toasts globaux montés dans layout.tsx — **jamais utilisés par les modules achats**, qui réinventent des bannières locales `role=status/alert`) · `combo-recherche.tsx` (utilisé par AchatsModule).

### Fonctions RPC (26 achats communes aux 2 bases, corps identiques)

Helpers : `current_establishment_id()` (0007), `_supplier_moderator_context()` (0083), `enforce_supplier_tenant_integrity()` (trigger tenant 9 tables, 0062), `guard_supplier_bl_item_overdelivery()` (trigger, 0071), `ad_notes_meta()`/`ad_sync_contact_meta()` (0044, Prod seulement).
Création : `creer_bon_commande`, `creer_commande_directe`, `creer_commande_directe_depuis_bl`, `creer_bon_livraison` (0090), `creer_retour_fournisseur`, `creer_facture_fournisseur` (0088) — tous 0079.
Réception : `receive_purchase_order` (stub neutralisé 0062, grants révoqués 0064), `receive_purchase_order_v2` (0081), `annuler_reception` (0081).
Retours/avoirs : `validate_supplier_return` (0091), `apply_supplier_credit_note_usage` (0060).
Factures/paiements : `enregistrer_paiement_facture`, `contre_ecrir_paiement`, `get_supplier_balance` (0076), `attacher_receptions_a_facture` (0077).
Demandes d'achat : `creer/soumettre/valider/refuser/annuler/convertir/affecter_fournisseur_demande`, `compute_request_total` (0093).

### RLS

Toutes les tables achats : politiques `*_tenant` (`establishment_id = current_establishment_id()`), `for all to authenticated` (sauf `supplier_payments` select+insert seulement, `supplier_purchase_request_events` select+insert seulement = immuable, `supplier_audit_events` select seulement = insert par SECURITY DEFINER). Bucket Storage `supplier-docs` privé (policies foldername = establishment_id). Grants : authenticated complet sauf restrictions ci-dessus ; anon révoqué.

### Dépendances STOCK

- `products` : source de vérité catalogue (cascade, `purchase_price`, `tax_rate`, `stock`, `manufacturer_ref`, `category` 22 catégories).
- `stock_movements` : écrits UNIQUEMENT par les RPC (`receive_purchase_order_v2` entrée, `annuler_reception` contre-passation, `validate_supplier_return` sortie, `mouvement_stock` 0044 en Prod). Aucun écriture stock côté client ✅ (vérifié : 0 appel insert/update stock_movements dans suppliers-module).
- `mouvement_stock()` (0044, Prod) : point d'écriture stock atomique+journalisé ; `decrement_product_stock()` conservé compat. **Staging n'a pas 0044** (voir divergence) — vérification nécessaire de l'existence de `mouvement_stock` en Staging avant toute harmonisation.

### Tests disponibles

- Demandes d'achat : `demande-achat-module.test.tsx` (15), `demande-achat-formulaire.test.tsx` (7+3 reset), `cascade-stock.test.ts` (10) → 33 Vitest ; smoke SQL 0093 (22 étapes, rollback).
- **suppliers-module : AUCUN test.** AchatsModule/AchatsComplements : aucun test.
- E2E : `tests/e2e/` existe (spécifications interventions/whatsapp/session3) — aucun.spec achats.

---

## PHASE 1.2 — DÉTECTION DES DOUBLONS

| Fonctionnalité | Implémentation actuelle | Autre implémentation | Décision |
|---|---|---|---|
| **Page Achats** | `/tableau-de-bord/fournisseurs` (FournisseursModule, complet, feature `suppliers` tous forfaits) | `/tableau-de-bord/achats` (AchatsModule + AchatsComplementsModule, simplifié, feature `purchasing` silver/gold) — **mêmes tables** `purchase_orders`, `supplier_invoices`, `supplier_returns` ; en silver/gold les DEUX entrées de menu sont visibles | **Conserver `/fournisseurs` comme module officiel** (strictement plus complet : avoirs, suivi produits, annulations contrôlées, documents). `/achats` → redirection vers `/fournisseurs` ; entrée de menu « Achats » supprimée (la feature `purchasing` devient sans objet côté menu — conservée en base pour l'historique des forfaits) |
| Dashboard Achats | KPI internes FournisseursModule (3 cartes, dont 1 FAUSSE) | KPI DemandeAchatModule (5 cartes, réelles) + flux achats du dashboard global | **UN seul dashboard achats officiel** : enrichir la page d'entrée Fournisseurs & Achats (route et intégration conservées) ; supprimer le KPI faux ; les KPI demandes restent dans leur page (périmètre différent : circuit de validation) |
| Création BC | `creer_bon_commande` (RPC 0079) + form fiche fournisseur | AchatsModule « Nouvelle commande » (modal, insert direct `purchase_orders` réf. `ACH-…`) | **RPC 0079 canonique** (transactionnelle, contrôles rôle/établissement/produits). L'insert direct d'AchatsModule disparaît avec la consolidation |
| Réception | `receive_purchase_order_v2` (RPC 0081) | `receive_purchase_order` v1 (stub RAISE EXCEPTION, grants révoqués) | v2 canonique ; v1 = stub documenté, ne pas dropper (traçabilité), déjà neutralisé |
| Calcul TVA/totaux | 4 formules near-identiques éparpillées (creer_bon_commande/creer_commande_directe ; creer_facture_fournisseur par ligne ; creer_retour_fournisseur avec `*q` ; compute_request_total 0093 arrondi par ligne) + `calcBcTotals` frontend + HT ligne ré-écrit 4-5 fois + `sauvegarderLignesBc` qui IGNORE remise/TVA | — | **Une règle canonique** : convention 0093 (arrondi PAR LIGNE, net de remise × (1+TVA)) mutualisée dans un service TS partagé (`achats/totaux.ts`) + RPC ; corriger `sauvegarderLignesBc` |
| Suivi paiements/soldes | `supplier_payments` + `get_supplier_balance` (0076) | `suppliers.balance_due` (jamais alimenté par les RPC) + `purchase_orders.paid_amount` + cumul client local | `get_supplier_balance` (SQL) fait foi ; `balance_due`/`paid_amount` hérités : ne plus les afficher comme soldes concurrents (afficher le solde RPC) ; aligner `balance_due` via trigger/RPC ou documenter |
| Historique/audit | `supplier_audit_events` (0080, réceptions) + `supplier_purchase_request_events` (0092, demandes) + onglet historique UI | `audit_log` générique | **Pas de doublon strict** mais couverture trouée : paiements/factures/avoirs non journalisés dans `supplier_audit_events`. Décision : étendre `supplier_audit_events` (select-only, insert SECURITY DEFINER) aux écritures financières RPC — additive |
| Cascade STOCK | `ChampCascadeStock` (suppliers-module l.194) + ré-implémentations inline (form BL l.2296-2325, handlers facture/retour l.252-335) | `src/lib/cascade-stock.ts` (canonical, testé, utilisé par demande-achat) | **Mutualiser** : utiliser `cascade-stock.ts` partout ; supprimer les copies inline |
| Mapping produits | suppliers-module : mapping local avec prix/TVA/stock EN DUR (l.344-362) | `produitBrutVersCatalogue` (demande-achat-module, exporté, testé, prix/TVA/stock RÉELS) | **Mutualiser** : réutiliser `produitBrutVersCatalogue` + select incluant `purchase_price, tax_rate, stock` (P0 #1) |
| Notifications | bannières locales `notice/erreur` (les 3 modules) | toasts globaux `useNotification` (layout, ~15 pages) | Brancher les toasts globaux sur les modules achats (convention du dépôt) ; pas de second système métier |
| Menu | tableaux `modules`/`modulesMaquetteDashboard` dupliquent 3 entrées | — | Inoffensif (exclusivité d'affichage) ; factoriser si modification touchante, sinon laisser |
| Dead code | `raccourcisDashboard` (mock-data.ts, jamais importé), `module-table.tsx` (jamais importé), `loadingBc` (set jamais lu), `factureForm.reception_id` (jamais utilisé), `validerAvoir` (jamais déclenché) | — | Nettoyer dans le périmètre achats uniquement |

Faux doublons confirmés : « pré-achat » (`pre_purchase_requests`, souscription SaaS — module distinct, aucuns fichiers partagés) ≠ demandes d'achat (`supplier_purchase_requests`) ≠ devis (`quotes`) ; « Facturation » (`invoices` ventes clients) ≠ factures fournisseurs (`supplier_invoices`).

---

## PHASE 1.3 — ARCHITECTURE CIBLE (proposition respectueuse des conventions)

Aucune nouvelle route publique sauf **une** : l'entrée employé « Demandes d'achat » (requis par la Phase 8 « Employé crée une demande » et par l'intention 0092) — réutilise `DemandeAchatModule` en mode restreint, même contrat RPC. `/achats` devient une redirection (pas une suppression casser les favoris/bookmarks silver-gold).

Découpage du monolithe EN INTERNE (pas de changement de routes ni de contrats) — extraction progressive en composants spécialisés sous `src/components/achats/`, chacun reprenant un onglet existant :

```
src/components/achats/
  suppliers-module.tsx        (shell : liste fournisseurs + KPI + assemblage onglets — route inchangée)
  fiche-fournisseur.tsx       (modale plein écran, onglets)
  onglet-informations.tsx     onglet-commandes.tsx     onglet-bl.tsx
  onglet-receptions.tsx       onglet-factures.tsx      onglet-retours-avoirs.tsx
  onglet-historique.tsx       onglet-documents.tsx
  shared/cascade-produit.tsx  (utilise src/lib/cascade-stock.ts — copie unique)
  shared/totaux.ts            (convention canonique arrondi par ligne — copie unique)
  shared/mapping-produits.ts  (produitBrutVersCatalogue mutualisé)
  services/achats-rpc.ts      (wrapper RPC typé : plus de get_my_profile ×12, rôles mémorisés)
```

Contraintes respectées : routes publiques inchangées (sauf redirection /achats + nouvelle entrée employé), contrats SQL inchangés (0092/0093 intacts), composants UI communs du dépôt réutilisés (DataTable, toasts, classes `carte/btn-or/champ/badge-pro`), charte préservée.

---

## DÉFAUTS CONFIRMÉS (entrée Phase 2/7)

### P0 (bloquants / intégrité)
1. **Divergence de schéma Prod** : 4 opérations cassées en puissance (CD, CD depuis BL, facture fournisseur, select order_kind fiche) — migration d'harmonisation 0094 additive/idempotente (Prod : order_kind/source_channel/ordered_by_name + supplier_invoice_items ; Staging : colonnes suppliers 0044 + trigger + vérifier `mouvement_stock`).
2. **Prix/TVA/stock en dur** dans le mapping produits de suppliers-module (l.359-361) — mutualiser `produitBrutVersCatalogue` + select réel.
3. **KPI « Commandes en attente » toujours 0** (dépend de `commandes` chargé seulement à l'ouverture d'une fiche).
4. **`sauvegarderLignesBc` recalcule le total en ignorant remise et TVA** (incohérence financière).
5. **Employé inaccessible aux demandes d'achat** (shell) alors que le circuit 0093 le prévoit.
6. **Avoirs : cycle de vie en writes directs** (insert/validation/statuts) dont `validerAvoir` jamais déclenché — à passer en RPC transactionnelles (additif) ou au minimum à exposer/verrouiller côté serveur.

### P1
7. Rapprochement à 3 pièces : existe à l'état « historique » (écart TTC) — à compléter (contrôles produit/quantité/prix/TVA, blocage ou validation des écarts, sans modification silencieuse des montants).
8. 17 `prompt()`/`confirm()`/`alert()` natifs → modales professionnelles (conventions du dépôt : modales demande-achat, DataTable, toasts).
9. Aucune pagination/tri/filtres combinés ; limites SQL en dur.
10. Doublon `/achats` → redirection + suppression entrée menu (décision §1.2).
11. Notifications achats non branchées sur le système global (toasts).
12. N+1 contrôle retournable client (le serveur 0073/0091 fait déjà foi — supprimer le contrôle client redondant ou le mutualiser en 1 requête).
13. `get_my_profile` appelé 12× (à mémoriser) ; `formatMad` importé de `catalogue-test` (à déplacer) ; dead code (§1.2).
14. Trois systèmes d'audit : couverture trouée paiements/factures/avoirs (étendre `supplier_audit_events`, additif).

### P2 (évaluations, comparaison prix, délais, alertes, prévision) — non planifié avant P0/P1 validés.

### À NE PAS MODIFIER
- 0092/0093 et le circuit demandes d'achat (clos, testé, stable).
- `receive_purchase_order_v2` / `annuler_reception` (testés, robustes).
- Règles tarifaires POS, module pré-achat SaaS, Facturation clients, STOCK (lecture seule côté achats).
- Routes publiques existantes et contrats RPC.

---

## PLAN DE DÉVELOPPEMENT PROPOSÉ (ordre d'attaque)

1. **P0-A** Migration 0094 « harmonisation schéma achats » (additive, idempotente, les deux sens) + préchecks/postchecks/rollback + application STAGING (Prod : GO requis).
2. **P0-B** Front suppliers-module : mapping produits réel (mutualisation `produitBrutVersCatalogue`), KPI faux corrigé, `sauvegarderLignesBc` aligné sur la convention canonique.
3. **P0-C** Consolidation doublon : `/achats` → redirection `/fournisseurs`, entrée menu « Achats » supprimée (gating `purchasing` conservé en base).
4. **P0-D** Accès employé : entrée « Demandes d'achat » côté `/employe/` réutilisant le module existant (mode restreint : créer/soumettre/suivre ses demandes).
5. **P1** Rapprochement 3 pièces, modales (fin des prompt/confirm), pagination/tri/filtres, toasts, audits étendus, avoirs en RPC, découpage interne du monolithe par extraction progressive (sans changement de comportement).
6. **Tests** à chaque étape (Vitest + smoke SQL STAGING rollback) + régression complète Phase 8.

Livrable interim : ce document. Aucune écriture base ni code tant que la cartographie n'est pas validée (Phase 1 terminée ici) — le développement P0-A ci-dessus est la première étape autorisée par la mission (« Ensuite, développe toutes les améliorations confirmées nécessaires »).

---

## JOURNAL DES TRAVAUX — P0-A À P0-D (24/12/2026, GO propriétaire)

### P0-A — Harmonisation schéma (migration 0094, STAGING appliquée)
- `supabase/migrations/0094_supplier_schema_harmonization.sql` : additif + idempotent,
  extractions VERBATIM de 0072 (supplier_invoice_items) et 0044 (colonnes suppliers +
  ad_notes_meta/ad_sync_contact_meta/trg_suppliers_ad_meta/backfill) + colonnes
  purchase_orders.order_kind/source_channel/ordered_by_name (migration « 0065 » jamais
  commitée — collision de numérotation avec 0065_intervention).
- Préchecks/postchecks/rollback : `scripts/achats-pro/{precheck,postcheck,rollback}-0094.sql`.
- Preuves STAGING : postcheck 15/15 OK ; fingerprint fonctions identique
  STAGING↔PRODUCTION (1173baa58b41898f423b905e850e2217) ; idempotence (2e application
  sans effet) ; sonde trigger (insert [[AD]] → colonnes peuplées, rollback) ;
  round-trip rollback→re-application complet.
- Les 4 opérations cassées en puissance en Production vérifiées sur STAGING (smoke
  4-ops) : creer_commande_directe (order_kind/source_channel/ordered_by_name),
  creer_facture_fournisseur (supplier_invoice_items), creer_commande_directe_depuis_bl
  (BL orphelin → CD lié), SELECT order_kind UI.

### Correctif financier découvert par le smoke (migration 0095, STAGING appliquée)
- `creer_facture_fournisseur` (corps 0088/0079) calculait total et tva_amount/ttc_amount
  SANS multiplier par la quantité (preuve : 2×50€ TVA20 + 1×30€ rem10 TVA10 →
  89.70 au lieu de 149.70).
- `0095_fix_creer_facture_fournisseur_line_totals.sql` : corps 0088 verbatim hors
  calculs — total = Σ round(qty×pu×(1−rem/100)×(1+tva/100),2) ; lignes : unit_price
  net unitaire (convention BC conservée), tva_amount/ttc_amount = montants DE LIGNE,
  identité exacte ttc = ht + tva. Rollback : corps 0088 verbatim.
- Re-smoke 4-ops : TVA 22.70, TTC 149.70, total facture 149.70 (exact).

### P0-B — Mapping réel + calculs canoni ques + mutualisation
- `src/lib/achats-totaux.ts` (+ tests) : règles financières CANONIQUES unique
  (arrondi par ligne, quantité/remise/TVA, identité ttc=ht+tva) — alignées SQL.
  Tests avec les valeurs VÉRIFIÉES PostgreSQL (254.75 / 227.04 / 149.70).
- `src/lib/produit-catalogue.ts` (+ tests) : `produitBrutVersCatalogue` MUTUALISÉ
  (ex demande-achat-module, ré-exporté pour compatibilité) + barcode/unité ;
  plus de `prixUnitaireCent: 0` / `tauxTva: 20` en dur.
- `suppliers-module.tsx` : SELECT products incluant purchase_price/tax_rate/stock/unit ;
  cascade STOCK mutualisée (src/lib/cascade-stock.ts — closures locales supprimées,
  8 sites d'appel) ; pré-remplissage PRIX RÉEL + TVA RÉELLE à la sélection produit
  (BC, CD, BL, factures, retours, édition BC) ; `calcBcTotals` canonique ;
  KPI « Commandes en attente » = comptage RÉEL en base (sent+partially_received —
  l'ancien filtre utilisait les statuts inexistants "ordered"/"partial" → toujours 0).
- Migration 0096 : `purchase_order_items.discount_pct/tva_pct` (additifs) + persistance
  par creer_bon_commande, creer_commande_directe (0079 verbatim hors patch) et
  convertir_demande_en_commande (0093 R3 verbatim hors patch — corrections 0093 intactes).
  Édition de lignes BC : champ TVA % + recalcul TTC canonique (totalTTCFromPrixNet).
  Smokes STAGING : 0096 (BC 114.00, CD 77.40, conversion 113.99 + persistance colonnes),
  0093 (22 étapes, 0 échec), 4-ops, financier (254.75 == 254.75).

### P0-C — Consolidation du doublon « Achats »
- `/tableau-de-bord/achats` → redirection douce vers `/tableau-de-bord/fournisseurs`
  (rendu dans ShellApp, feature suppliers = tous forfaits, repli sans JS).
- Entrées de menu « Achats » supprimées (2 tableaux shell-app) — entrée officielle
  unique « Fournisseurs & Achats ».
- `AchatsModule` retiré de backoffice-modules.tsx (insert DIRECT purchase_orders hors
  RPC — la création canonique passe par creer_bon_commande/creer_commande_directe) ;
  `achats-complements-module.tsx` supprimé (formulaires retours/factures simplifiés,
  « Marquer payée » en update direct hors RPC 0076 — couverture complète déjà dans
  FournisseursModule). Test garde-fou test-shell-pages respecté SANS modification.

### P0-D — Accès employé aux demandes d'achat
- `/employe/demandes-achat` : RÉUTILISATION STRICTE de DemandeAchatModule (aucun
  deuxième workflow), garde employé/manager identique à l'espace employé, entrée nav
  accueil employé. Validation/refus/conversion réservés Manager côté UI (isManager)
  ET serveur (RPC 0093 — auto-validation employé refusée par la base, prouvé STAGING).

### Régression (tous verts)
`npm run test` 336/336 · `npm run test:unit` 43/43 · `npx tsc --noEmit` OK ·
`npm run lint` 0 erreur (41 warnings préexistants) · `npm run build` OK ·
`git diff --check` OK.

### Production — ÉTAT
Aucune écriture Production pendant cette mission (consigne). Migrations 0094/0095/0096
PRÊTES pour STAGING (appliquées + prouvées) ; Production en attente de GO distinct.
