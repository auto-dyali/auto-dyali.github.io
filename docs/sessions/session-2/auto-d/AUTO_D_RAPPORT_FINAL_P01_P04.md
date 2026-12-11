# AUTO D — RAPPORT FINAL P-01 à P-07 ET TÂCHES 1-2-3-5-6-7

**Date** : 9 décembre 2026
**Dépôt** : `auto-dyali/auto-dyali.github.io`
**Branche** : `auto-d-dashboard-amelioration`
**Base** : `d5526cc` (GV5 §97)
**Branche distante** : `origin/main` = `3a0329b` au début de la session, passé à `09883b9` pendant la session par la **fusion du PR #4** (opération extérieure à cette session : `git log --stat origin/main` → « Merge PR #4 : correctif KPI tableau de bord + monnaie rendue POS ») — **aucun push de cette session sur `main`**
**HEAD local = HEAD distant** : `bd81c9d`

| Commit | Objet | État |
|---|---|---|
| `0dd6983` | `fix(pos,dashboard): fiabiliser stock, monnaie et TVA (P-01 à P-04)` | poussé |
| `d015720` | `fix(dashboard): supprimer la grille imbriquée des KPI (débordement des cartes)` | poussé |
| `4f3d84e` | `fix(pos): rendre visible l'absence de RPC et compter les règlements sans statut` | poussé |
| `004876f` | `fix(pos): déclarer v_qty_int et v_recu dans les RPC 0021/0025` | poussé |
| `32fb789` | `fix(pos): centraliser le retour et persister le motif (P-05 à P-07)` | **poussé (ce lot)** |
| `bd81c9d` | `fix(pos): cibles tactiles 44 px sur le parcours de retour et d'historique` | **poussé (ce lot)** |

---

## 1. TRAVAIL LIVRÉ (P-01 → P-04 — commit `0dd6983`)

7 fichiers, 209 insertions, 47 suppressions :

| Fichier | Correction |
|---|---|
| `src/modules/new-pos/components/stock-management.tsx` | P-01 : `quantityFor()` traite `in`/`out`, ignore `transfer`/`adjustment`, protège `NaN`/`Infinity` ; `select` inclut `direction` ; réception écrite avec `direction: "in"` ; P-02 : `afMAD` (centimes entiers) |
| `src/modules/new-pos/hooks/use-pos.ts` | P-02 : vérification du stock disponible avant validation du panier |
| `scripts/test-pos-core.mjs` | P-01 : 11 tests stock ; P-04 : 6 tests TVA (7 %, 10 %, arrondis, 3 taux, remise répartie) |
| `src/components/carte-kpi.tsx` | Dashboard : `min-h-44`, titres `text-base`, montants `text-3xl` champagne, icônes 20 px |
| `src/components/dashboard-kpis.tsx` | Dashboard : grille `lg:grid-cols-3 xl:grid-cols-4`, erreur en `col-span-full` |
| `src/components/dashboard/dashboard-maquette.tsx` | Dashboard : icônes 20 px, liens « Voir tout » en `text-xs` + `min-h-11` |
| `src/components/shell-app.tsx` | Dashboard : toggle avec icône, libellés masqués en mode réduit, offre Standard et profil améliorés |

---

## 2. TRAVAIL LIVRÉ (P-05 → P-07 — commit `32fb789`)

**Périmètre** : Phase 3 du plan `MEGA_POS_04_PLAN_IMPLEMENTATION.md` — anomalie **F-02** et risques **R-05 / R-06** de `MEGA_POS_07_RISQUES_BLOQUEURS.md`.

5 fichiers, 394 insertions, 72 suppressions :

| Fichier | Correction |
|---|---|
| `src/modules/new-pos/core/return-engine.ts` (nouveau) | Moteur **pur** du retour : `estRetourable`, `motifNormalise`, `quantiteReappro`, `planifierRetour`, `entreeAuditRetour`, `STATUTS_RETOURABLES`, `REFUS_DEJA_REMBOURSE`, `MOTIF_MAX` |
| `src/modules/new-pos/services/sales.service.ts` | `retournerVente` réécrite : source unique du parcours de retour, motif **persisté** dans `audit_log`, `establishment_id`/`actor_id` fournis, remboursement sur l'encaissé, chaque étape vérifiée |
| `src/components/sales-history-module.tsx` | L'interface délègue au service : suppression du bloc inline de retour (logique dupliquée) ; la notice affiche le motif réellement journalisé |
| `scripts/test-pos-core.mjs` | Section **RETOUR** : 11 contrôles (statuts, double retour, motif, quantités, prestations, encaissement, audit) |
| `package.json` | `scripts/test-pos-core.mjs` désormais inclus dans `npm test` ; script dédié `npm run test:pos` |

### 2.0 Correctif tactile associé (commit `bd81c9d`)

| Élément | Avant | Après |
|---|---|---|
| Boutons d'action de l'historique des ventes (Encaisser, Facture, Ticket, Imprimer, Retour) | `px-2.5 py-1.5 text-xs` (~30 px de haut) | `min-h-11` (44 px) — critère tactile documenté |
| Modale de retour (Annuler, Confirmer le remboursement) | `px-4 py-2 text-sm` (~36 px) | `min-h-11` (44 px) |

Le champ « Motif » était déjà à `min-h-11`. Détail et preuves : `AUTO_D_TOUCH_TESTS.md` §2.6.

### 2.1 Anomalies corrigées

| Réf. | Anomalie (avant) | Correction (après) |
|---|---|---|
| **F-02** | `void motif` — le motif saisi par l'utilisateur était **perdu** (aucune traçabilité) | Motif normalisé (trim, espaces compactés, max 240 caractères, défaut « Non précisé ») puis **journalisé dans `audit_log`** (`action = pos_sale_refund`, `entity = sale`) — aucune migration nécessaire (table existante `0001`, policies `0010`) |
| **R-05** | Motif de retour non persisté | Idem F-02 — risque levé côté code |
| **R-06** | Aucun test unitaire sur les moteurs POS | 68 contrôles dans `scripts/test-pos-core.mjs`, dont 11 sur le moteur de retour ; suite **intégrée à `npm test`** (plus de suite orpheline) |
| **Anomalie R-01 (bis)** | Unité fantôme en stock (`Math.max(1, …)`) : une quantité nulle ou fractionnaire réintégrait une unité | Quantité **exacte** réintégrée, symétrique avec le décrément serveur de `0025_pos_core.sql` (lignes 185-203) — `2.5 → 2.5`, `0 → 0`, négatif/`NaN` → `0` |
| **Duplication** | Deux implémentations divergentes du retour (service + interface) | L'interface ne calcule plus : elle appelle `retournerVente` (source unique) |
| **Contraintes NOT NULL** | `establishment_id` absent des inserts `stock_movements` et `payments` → échec SQL | `establishment_id` (issu de la vente) et `actor_id` (session) fournis sur chaque écriture |
| **Sur-remboursement** | Remboursement calculé sur le total théorique | Remboursement de l'**encaissé** (`paid_total`), converti en centimes entiers |
| **Faux succès** | Chaque étape ignorait l'erreur renvoyée | Chaque étape est vérifiée : à la première erreur, on s'arrête et on renvoie l'erreur (jamais de « faux succès ») |

### 2.2 Règles du moteur de retour

| Règle | Mise en œuvre |
|---|---|
| Statuts remboursables | `open`, `paid`, `partial` (cohérent avec l'existant) |
| Statuts refusés | `refunded`, `cancelled` (motif de refus explicite : « Cette vente est déjà annulée/remboursée. ») |
| Prestation (`product_id` null) | **Ne touche jamais au stock** (aucune ligne de réintégration) |
| Ligne à quantité nulle | Aucune réintégration (pas d'unité fantôme) |
| Montant remboursé | `paid_total` encaissé, jamais le total théorique ; `0` si rien encaissé |
| Motif | Normalisé, borné à 240 caractères, défaut « Non précisé » |
| Journalisation | `audit_log.payload_json` = `{ source, reference, motif, articles, lignes, quantites, remboursement }` |

### 2.3 Contrôle RLS du parcours de retour (lecture seule, code source)

| Table | Écriture | Politique applicable | Verdict |
|---|---|---|---|
| `stock_movements` | insert | `tenant_isolation` (for all, `0001` ligne 487) | ✅ autorisé si `establishment_id = current_establishment_id()` |
| `products` | update `stock` | `tenant_isolation` | ✅ autorisé (même établissement) |
| `payments` | insert (montant négatif) | `tenant_isolation` ; colonne `amount numeric(12,2)` | ✅ autorisé ; `establishment_id`/`sale_id` NOT NULL fournis |
| `sales` | update `status`/`paid_total` | `tenant_isolation` | ✅ autorisé ; statut `refunded` présent dans l'enum `0001` |
| `audit_log` | insert | `tenant_isolation` (for all) **+** `managers_insert_audit_log` (`0010` ligne 19) | ✅ autorisé pour tout utilisateur authentifié du même établissement (pas de manager imposé) |

**Conclusion** : aucune migration n'est nécessaire pour F-02 (B-03 « table `audit_log` POS absente » est levé par la table existante `audit_log`).

---

## 3. PREUVES TECHNIQUES (LOCALES — 9 décembre 2026)

| Contrôle | Commande | Résultat |
|---|---|---|
| TypeScript | `npx tsc --noEmit` | ✅ 0 erreur |
| ESLint (fichiers modifiés) | `npx eslint src/modules/new-pos/core/return-engine.ts src/modules/new-pos/services/sales.service.ts src/components/sales-history-module.tsx scripts/test-pos-core.mjs` | ✅ 0 erreur / 0 warning |
| Tests unitaires | `npm test` | ✅ **177/177** (inclut désormais `scripts/test-pos-core.mjs`) |
| Moteurs POS (détail) | `node scripts/test-pos-core.mjs` | ✅ **68/68** (dont 11 RETOUR, 11 stock, 6 TVA) |
| Build Next.js | `npm run build` | ✅ `Compiled successfully in 5.7s`, exit 0 (relance après le correctif tactile : `Compiled successfully in 7.1s`, exit 0) |
| Push | `git push origin auto-d-dashboard-amelioration` | ✅ `004876f..32fb789` puis `32fb789..bd81c9d` (branche distante = HEAD local, 0/0) |

**Correction de preuve** : la première exécution de `node scripts/test-pos-core.mjs` affichait 1 échec — l'assertion de test attendait `1.2 MAD` pour un encaissement de `120 MAD`. L'assertion était erronée (le moteur calcule bien 12000 centimes → 120 MAD). Assertif corrigée, suite verte à 68/68. **Le code n'a pas été modifié pour cette correction.**

---

## 4. ÉTAT DES TÂCHES 1, 2, 3, 5, 6, 7

| # | Tâche | Statut | Preuve / blocage |
|---|---|---|---|
| 1 | Validation distante Supabase | ⛔ BLOQUÉ | Le serveur MCP Supabase est de nouveau exposé dans la session, mais **aucune interrogation distante n'a été lancée** (lecture seule admise, aucune écriture sans GO explicite). Historique : `Could not refresh the OAuth token: server_error (temporarily_unavailable)` (8 tentatives). |
| 2 | Vérification du chevauchement GV5 | ✅ TERMINÉ | Un seul fichier commun modifié : `src/components/shell-app.tsx`. Les hunks GV5 (`120-328`, `458`) et AUTO D (`275-394`) ne se recouvrent pas. Patch applicable sur le worktree GV5 : `git apply --check` → 5/5 hunks OK, 0 conflit. |
| 3 | Tests d'intégration réels | ⛔ BLOQUÉ | Nécessite la base distante ; aucun identifiant local (`.env` absent, pas de CLI Supabase). Les tests **unitaires** du moteur de retour sont désormais verts en local (68/68). |
| 5 | Déploiement production | 🔶 PARTIEL | ✅ Push Git effectué sur `auto-d-dashboard-amelioration` (compte `auto-dyali`, HEAD `bd81c9d`). ⛔ Fusion `main` et déploiement **hors périmètre** (aucun GO explicite) ; `main` a été fusionné pendant la session par le PR #4 (opération extérieure : `09883b9`). |
| 6 | RPC `create_pos_sale` / `_v2` | ✅ LOCAL / ⛔ DISTANT | Vérifié dans les migrations : `0021_mini_pos.sql:184` et `0025_pos_core.sql:189` font `SELECT stock ... FOR UPDATE`, refusent si stock insuffisant, puis insèrent `direction='out'` et décrémentent `products.stock` (quantité **exacte** → symétrie du retour). Existence en base distante non vérifiable (MCP bloqué). |
| 7 | Dépendances manquantes | ✅ LOCAL / ⛔ DISTANT | `supabase/seed.sql` fournit établissement, employés, clients, véhicules, services et interventions. La présence réelle en base (permissions, clients, véhicules) reste à confirmer à distance (MCP bloqué). |

---

## 5. ACTIONS REQUISES POUR DÉBLOQUER

1. **Supabase** : réautoriser le serveur MCP `supabase` (refresh OAuth en échec côté fournisseur) pour la validation distante **en lecture seule**. Projet ciblé : `nxmsqqoflskfajqrqddw`.
2. **Tests d'intégration du retour** (T-F-02, T-F-02b de `MEGA_POS_05_CORRECTIONS.md`) : exiger une base de test avec 2 ventes (`paid` et `refunded`) et un profil `manager`. La logique est couverte unitairement ; seule la preuve bout-en-bout reste à produire.
3. **Fusion `main` + déploiement** : nécessite un **GO explicite**. Après fusion, le workflow `.github/workflows/deploy-pages.yml` se déclenche sur `push` vers `main`. Aucun push `main`/`rehearsal` n'a été effectué par cette session.
4. **MATÉRIAUX** : le dossier RM-GV5 (`docs/DECISION_GO_STAGING_MODULE_MANAGERS_232.md`) reste **conservé séparément, intact**, et n'a fait l'objet d'aucune écriture, migration ou déploiement.

---

## 6. GARANTIES

- Aucune écriture distante, aucune migration appliquée, aucun déploiement Staging/Production.
- Aucun commit ni push sur `main` ni sur `rehearsal` : seuls `auto-d-dashboard-amelioration` (`bd81c9d`) et ses ancêtres AUTO D ont été poussés. (`main` a été fusionné pendant la session par le PR #4, opération extérieure à cette session — vérifié par `git log --stat origin/main`.)
- Push effectué avec le compte GitHub `auto-dyali` (jeton lu depuis le trousseau macOS, jamais affiché ni écrit dans un fichier).
- `docs/sessions/` reste non suivi : documents préexistants, volontairement non committés (le push ne contient que du code et des tests).
- Aucun fichier RM-GV5 modifié, commité ou poussé.
- Le code du parcours de retour n'est actif qu'après déploiement : le push de la branche ne déclenche aucun déploiement (workflow sur `main` uniquement).

---

## 7. CONTINUATION DU 10 DÉCEMBRE 2026 — TESTS D'INTÉGRATION ET CONDITIONS DE LA PROCHAINE ÉTAPE

Dossier complet : **`docs/sessions/session-2/auto-d/AUTO_D_TESTS_INTEGRATION_P05_P07.md`**.

| Élément | Résultat |
|---|---|
| Outillage | `scripts/test-pos-return-integration.mjs` (11 cas IT-01→IT-11 sur le **vrai service**), `scripts/pos-contract-readonly.sql` (contrat de données rejouable en `READ ONLY`), résolveur d'alias `@/…` pour Node — commit `e6894c6` poussé sur `auto-d-dashboard-amelioration` |
| Base de production | Diagnostic **en lecture seule** (transaction `READ ONLY`, enforcement prouvé) : RPC POS présentes et alignées avec le dépôt, `NOT NULL` confirmés, enum `sale_status` conforme, permissions `pos` correctes, compte manager utilisable identifié |
| État `main` | `3eea230` (PR #10, déployé) ; PR #4→#10 fusionnés depuis la clôture — **la production utilise encore la logique de retour inlined dans l'interface : le motif n'est pas persisté** (B-01) |
| Conflits de fusion | 8 fichiers (`git merge-tree`, hors worktree) — dont `sales.service.ts` : la règle de résolution doit retenir la version P-05→P-07 |
| Décisions à arbitrer | **B-02** remboursement non limité par rôle côté serveur ; **B-03** `products.stock` en `integer` → dérive sur quantités fractionnaires |
| Écritures distantes | **aucune** ; aucune fusion ; aucun déploiement ; RM-GV5 intact |
