# AUTO D — DOSSIER CONSOLIDÉ : TESTS D'INTÉGRATION IT-01→IT-11, CORRECTION B-02, VERDICT B-03

**Date** : 11 décembre 2026 — **GO exécuté** (voir §11)
**Session** : 2 — AUTO_D (continuation après fusion P-01→P-07 et correctif double menu)
**`main`** : `6fd2936` — *fix(super-admin): supprimer le double menu latéral de la souscription* (= `origin/main`, au-dessus de `f74af4b` et `bdee343` = Merge AUTO_D B-02/B-03)
**Branche de phase** : `feature/auto-d-b02-b03-refund-securise` = `51688f4` (conservée, entièrement fusionnée dans `main`)
**Branche AUTO_D d'origine** : `auto-d-dashboard-amelioration` = `4446223` (conservée, intacte)
**Déploiement en ligne** : runs GitHub Actions `48807133335` ✅ (sha `bdee343`), `48809344088` ✅ (sha `f74af4b`) et `48897172596` ✅ (sha `6fd2936`) — site https://auto-dyali.github.io/
**Staging** : migrations B-02 **et** B-03 **appliquées** le 11/12/2026 (§11)
**Production** : **jamais écrite** — dossier d'intervention complet **prêt à exécuter, non appliqué** (§13), en attente d'un GO explicite
**Organisation** : racine unique `/Users/hind/Documents/Default Project/auto-plus` — inventaire des worktrees et des dossiers dispersés en §14
**Anomalie hors paquet** : `decrement_product_stock` → fiche séparée `AUTO_D_ANOMALIE_DECREMENT_PRODUCT_STOCK.md` (§13.6)
**Chantier RM-GV5** : non touché — aucun fichier du dossier `gv5-97` modifié, aucun établissement RM-GV5 utilisé

> Ce dossier est le **livrable unique** de la séquence : il consolide les
> résultats IT-01→IT-11, les preuves, les corrections livrées, les SHA, les
> risques restants et le verdict GO/NO-GO. Il complète (sans les remplacer)
> `AUTO_D_RAPPORT_FINAL.md`, `AUTO_D_RAPPORT_FINAL_P01_P04.md` et
> `AUTO_D_TOUCH_TESTS.md`.

---

## 1. VERDICT

### 1.1 Verdict de la séquence — GO EXÉCUTÉ le 11/12/2026

| # | Objet | Verdict | Fondement |
|---|---|---|---|
| 1 | **B-02** — contrôle de rôle serveur du remboursement | ✅ **CORRIGÉ ET APPLIQUÉ** (code + migration + rollback, 69/69, ACL durcie) | Faille reproduite puis fermée, mesurée dans les deux sens (§5) · **appliqué sur Staging** (§12) |
| 2 | **B-03** — type de `products.stock` | ✅ **ARBITRÉ ET APPLIQUÉ** : `numeric(12,2)` — 0 produit modifié | Cycle vente→retour non réversible en `integer` (écart +1), exact en `numeric` (écart 0) (§7) · **appliqué sur Staging** (§12) |
| 3 | **IT-01 → IT-11** | ✅ **CONFORMES** sur base réelle migrée (69/69) | Vrai code de production exécuté contre PostgreSQL local migré (§5) |
| 4 | **Fusion + déploiement** | ✅ **FAIT** — `main` = `6fd2936`, runs `48807133335` ✅, `48809344088` ✅ et `48897172596` ✅ (correctif double menu Super Admin), code B-02 vérifié dans le bundle en ligne | §12 · §14 du rapport final |
| 5 | **Exécution app-level sur Staging** | 🔴 **TOUJOURS BLOQUÉE** — 4 variables manquantes | Aucun identifiant Manager/employee Staging n'est disponible (§6.2) |
| 6 | **B-02bis** — protection de la trace d'audit du remboursement | ✅ **CORRIGÉ ET VALIDÉ LOCALEMENT** (29/29, dont matrice par rôle et opérations d'administration) — **non appliqué** (Staging ni Production) | Écart de parité Staging↔Production détecté en lecture seule (§13.2) |
| 7 | **Préparation Production** | ✅ **DOSSIER COMPLET, PRÊT À EXÉCUTER, NON APPLIQUÉ** | Précontrôles, SQL complet, SHA-256, contrôles avant/après, non-régression, rollback (§13) |
| 8 | **Organisation du dépôt** | ✅ **RACINE UNIQUE** `auto-plus/` — 5 worktrees conservés, D1 examiné (procédure de regroupement préparée), D2 confirmé vide | §14 |
| 9 | **`decrement_product_stock` cassée (préexistant)** | ⛔ **HORS PÉRIMÈTRE** — fiche d'anomalie séparée, **non corrigée** | `AUTO_D_ANOMALIE_DECREMENT_PRODUCT_STOCK.md` (§13.6) |
| 10 | **Audit de sécurité du paquet (2ᵉ passe)** | ✅ **6 défauts trouvés et corrigés localement** — dont l'empreinte du stock **sensible au type** (faux positif au moment de B-03) ; contrôles préalables/postérieurs ajoutés au canal d'écriture | §13.7 |

### 1.2 GO / NO-GO

> ### 🟢 **GO EXÉCUTÉ** — correction B-02 et arbitrage B-03 livrés, appliqués et déployés
>
> **Fait le 11/12/2026** (détail et preuves en §12) :
>
> | Étape | Résultat |
> |---|---|
> | Migration **B-02** appliquée sur **Staging** | ✅ `refund_pos_sale` `SECURITY DEFINER` · ACL `{postgres, authenticated}` (anon et service_role révoqués) · **6 policies RLS restrictives** |
> | Migration **B-03** appliquée sur **Staging** | ✅ `products.stock` : `integer` → `numeric(12,2)` · **0 produit modifié** · 0 stock négatif |
> | Migrations tracées | ✅ `supabase_migrations.schema_migrations` : 64 → **66** |
> | Fusion dans `main` | ✅ `bdee343` (sur un `main` à jour, PR #11 incluse et préservée à l'identique) |
> | Déploiement | ✅ run `48807133335` · site https://auto-dyali.github.io/ · bundle POS vérifié : `refund_pos_sale`, RPC-first, message de refus manager, `getSession()` null-safe |
>
> **Ce qui reste ouvert (hors périmètre de ce GO)** :
>
> | # | Levier | Qui | Preuve attendue |
> |---|---|---|---|
> | **L2** | **Identifiants de test Staging** (Manager + employee) | Propriétaire / MOA | `TEST_MANAGER_EMAIL/PASSWORD`, `TEST_EMPLOYEE_EMAIL/PASSWORD` (§6.2) — **IT-01→IT-11 sur Staging n'ont donc pas encore été joués en conditions réelles** |
> | **L4** | **Migration B-02 (+ B-02bis) et B-03 sur Production** | Propriétaire / DBA | La Production n'a **pas** été écrite (interdiction explicite) : elle fonctionne encore via le repli client, et **la faille B-02 y reste ouverte**, la **trace d'audit y reste effaçable par un `employee`**, et la **dérive de stock fractionnaire y persiste**, jusqu'à application du paquet préparé (§13) |
>
> **Ordre obligatoire rappelé** : la migration doit précéder le client sur
> chaque cible. C'est respecté sur Staging (migration appliquée **avant**
> la fusion et le déploiement). Sur Production, le client déployé
> détecte l'absence de RPC (`PGRST202`) et bascule sur le repli contrôlé :
> **aucune régression**, mais **pas de fermeture de la faille** tant que
> la migration n'y est pas appliquée.

---

## 2. PÉRIMÈTRE ET INTERDICTIONS RESPECTÉES

| Consigne | Application | Preuve |
|---|---|---|
| Ne pas demander d'identifiants **Manager de Production** | Aucun identifiant Production demandé ; aucun test avec un compte Production | §6.2 (variables **Staging** uniquement) |
| IT-01→IT-10 sur Staging avec compte Manager de test | Protocole prêt ; **bloqué par L2** (identifiants absents) | §6 |
| IT-11 avec compte employee de **Staging** | Protocole prêt (section IT-11 du harnais) ; **bloqué par L2** ; **exécuté localement** contre une base réelle | §5, §6.2 |
| Ne créer aucun compte en Production | Aucun compte créé nulle part à distance | — |
| Persistance du motif dans `audit_log` | ✅ vérifié en base (18 assertions IT-01) | §5 |
| Remboursement sur le **montant encaissé** | ✅ vérifié (IT-01 : −100 sur 100 encaissés ; IT-04 : −60 sur 60 encaissés et non −100) | §5 |
| Quantité **exacte** réintégrée | ✅ vérifié (IT-01 : 2 ; IT-08 : 2.5 au grand livre) | §5 |
| Prestations **exclues** du réappro | ✅ vérifié (IT-03 : 0 mouvement, stock inchangé) | §5 |
| Refus des **doubles retours** | ✅ vérifié (IT-02 : refus + 0 écriture sur 4 tables) | §5 |
| Gestion d'erreurs **à chaque étape** | ✅ vérifié + **bug corrigé** (`getSession()` null levait une `TypeError`) | §4.3, §5 |
| Cohérence vente / paiement / stock / audit | ✅ vérifié (bloc de cohérence, 5 assertions) | §5 |
| B-02 : inspecter code + contrôles serveur | ✅ inspection complète (client, service, RLS, RPC) | §4 |
| B-02 : prouver qu'un employé ne peut pas contourner | ✅ **faille reproduite** (base non migrée) puis **contenu fermée** (base migrée) | §5, matrice A/B/C |
| B-02 : correction complète + tests + rollback | ✅ migration + rollback + service + 69 assertions | §6 |
| B-03 : type réel (migrations + Staging, **lecture seule**) | ✅ vérifié (`integer` vs `numeric(10,2)`) | §3.3 |
| B-03 : **ne pas modifier le schéma sans autorisation** | ✅ B-03 appliqué sur **Staging uniquement**, **après GO explicite** (11/12) ; **jamais** d'`ALTER TABLE` sur Production | §7, §11.5 |
| Aucun `--allow-production` **sur le harnais de tests** | ✅ le harnais `test-pos-return-integration.mjs` refuse Production sans ce drapeau : il n'a **jamais** été utilisé. Le drapeau `--allow-production` n'a servi **qu'au canal de LECTURE SEULE** (`psql-readonly.sh`), pour les relevés de contrôle | §4.4, §3.2 |
| Aucune écriture Supabase Production | ✅ canal pooler + `BEGIN READ ONLY`, enforcement prouvé — **0 écriture Production sur toute la séquence** | §3.2, §11.9 |
| Écritures distantes limitées à **Staging, sur GO** | ✅ **2 migrations** appliquées sur Staging (B-02, B-03 — 11/12, §11.3 et §11.5) ; **aucune** autre écriture distante. Le tableau ci-dessus était rédigé **avant** l'exécution du GO : la ligne « 0 écriture distante sur Staging comme Production » a été **remplacée** par la formulation exacte | §11 |
| Aucun nouveau déploiement hors GO | ✅ 2 déploiements, déclenchés **par la fusion dans `main`** après application des migrations sur Staging (§11.7) | §11.7, §11.8 |
| RM-GV5 non touché | ✅ aucun fichier `gv5-97` modifié ; établissement `c396fd8b…` exclu | §9 |

---

## 3. ÉTAT VÉRIFIÉ

### 3.1 Git — vérification du 11/12/2026 (post-consolidation)

| Élément | Valeur vérifiée |
|---|---|
| `main` | `6fd2936` — *fix(super-admin): supprimer le double menu latéral de la souscription* |
| `origin/main` | `6fd2936` (identique) |
| Commit de fusion AUTO_D | `bdee343` — *Merge AUTO_D B-02/B-03 (garde-fou serveur du remboursement)* (ancêtre de `main` ✅) |
| `2c7756b` — *relecture de stock non bloquante + `getSession()` null-safe* | **ancêtre de `main` ✅** |
| `c339437` — *ACL durcie (`anon` / `service_role` révoqués) + suivi des migrations* | **ancêtre de `main` ✅** |
| `936f927`, `51688f4` | ancêtres de `main` ✅ |
| `auto-d-dashboard-amelioration` | `4446223` (conservée, non modifiée par cette séquence) |
| **Branche de phase** | `feature/auto-d-b02-b03-refund-securise` = `51688f4` — **présente sur l'origin** (`git ls-remote`), conservée ✅ |
| Déploiements | run `48807133335` ✅ (sha `bdee343`) · run `48809344088` ✅ (sha `f74af4b`) · run `48897172596` ✅ (sha `6fd2936`) — site https://auto-dyali.github.io/ (HTTP 200) |
| Artefacts déployés | chunk POS `/_next/static/chunks/2ttyoj1wvr6op.js` — SHA-256 `5cbb8fc07d3a7e264be126f0bb9a6bcbf150f8256742872cc96ff3831cdaccc9` ; contient `refund_pos_sale` (index 33767) et `client_fallback` (index 37540, **après** la RPC ⇒ RPC-first) |
| Dépôt consolidé | `/Users/hind/Documents/Default Project/auto-plus` (référence unique) · worktree AUTO_D : `…/auto-plus/worktrees/swift-orchid` (branche `main`) |

### 3.2 Staging — inspection **lecture seule** (`scripts/pos-contract-staging-readonly.sql`)

Canal : pooler `aws-0-eu-west-1.pooler.supabase.com:5432`, utilisateur
`postgres.yocufscgninxiihwiepa`, mot de passe lu dans `~/.pgpass` (jamais
affiché), transactions en `BEGIN READ ONLY` (enforcement prouvé :
`ERROR: cannot execute CREATE TABLE in a read-only transaction`).

| Objet | État observé sur Staging |
|---|---|
| Tables `public` | 38 |
| Migrations appliquées | 64 |
| `products.stock` | **`integer NOT NULL`** |
| `sale_items.quantity` / `stock_movements.quantity` | `numeric(10,2)` |
| `payments.amount` / montants de vente | `numeric(12,2)` |
| `refund_pos_sale` | **ABSENTE** |
| `pg_policies` sur `sales` / `payments` / `stock_movements` / `products` | `tenant_isolation` (ALL) — **aucun filtre de rôle** → un `employee` authentifié du tenant peut écrire |
| `audit_log` INSERT | réservé à `is_saas_admin() OR is_manager()` (le motif reste protégé) |
| RLS actif | 6 tables |

**Conclusion** : la faille B-02 est **réelle et actuelle** sur Staging ; la
migration B-02 la ferme intégralement.

### 3.3 Instance PostgreSQL locale (plateforme de preuve)

| Élément | Valeur |
|---|---|
| Moteur | PostgreSQL 18 local (`initdb` / `pg_ctl`), port `55432`, données dans `$TMPDIR/opencode/auto_d_pg` |
| Pourquoi | Ni Docker ni la CLI Supabase ne sont disponibles sur ce poste : impossible de lancer `supabase start`. L'instance locale permet d'exécuter le **vrai code** contre une **vraie base** (RLS, policies restrictives, RPC `SECURITY DEFINER`, contraintes `NOT NULL`, enums) |
| Migrations | 53/55 appliquées depuis le dépôt (2 ignorées : `20261124132000_reconcile_manager_onboarding.sql`, `20261125103000_prod_minimal_admin_fields.sql` — données de réconciliation, sans impact sur le parcours POS) |
| Alignement | types, policies, fonctions `current_establishment_id`, `is_manager`, `is_saas_admin`, `must_change_password`, `get_my_profile`, `my_permissions`, `create_pos_sale`, `create_pos_sale_v2` : identiques à Staging |
| Double client | `scripts/pos-local-pg-client.mjs` rejoue le contexte PostgREST : `SET LOCAL ROLE authenticated` + `request.jwt.claims` → `auth.uid()`, `auth.role()` ; surface API `from().select/insert/update/delete`, `eq()`, `in()`, `limit()`, `order()`, `single()`, `rpc()`, `auth.getSession()` |

---

## 4. B-02 — DIAGNOSTIC ET CORRECTION

### 4.1 Constat (chemin d'attaque)

```
Employé du tenant (rôle 'employee', authentifié)
   └─ appel direct POST /rest/v1/payments    { amount: -100 }        → ACCEPTÉ (tenant_isolation, ALL)
   └─ appel direct PATCH /rest/v1/sales      { status: 'refunded' }  → ACCEPTÉ
   └─ appel direct POST /rest/v1/stock_movements { reference: 'RET-…' } → ACCEPTÉ
   └─ appel direct DELETE /rest/v1/payments  / sales / stock_movements → ACCEPTÉ (effacement de la caisse)
```

Le contrôle de rôle n'existait **que dans l'interface**
(`peutRembourser`, calculé sur le rôle et les permissions). Le service
`retournerVente` ne le vérifiait pas ; aucune policy ne le restreint côté
serveur.

### 4.2 Correction livrée — 3 volets

| Volet | Contenu | Fichier |
|---|---|---|
| **1. RPC atomique + contrôle de rôle** | `refund_pos_sale(uuid, text)` `SECURITY DEFINER`, `search_path = public, pg_temp` : refus `42501` si ni `is_manager()` ni `is_saas_admin()` ; refus si `must_change_password()` ; verrou pessimiste `FOR UPDATE` (anti double-remboursement concurrent) ; refus si vente déjà `refunded`/`cancelled` ; remboursement de **`paid_total`** (encaissé) ; statut `refunded` posé en **dernier** ; motif normalisé et persisté dans `audit_log` ; `GRANT EXECUTE` à `authenticated` seulement | `supabase/migrations/20261211090000_refund_pos_sale_role_guard.sql` |
| **2. Policies RLS RESTRICTIVES** | Les policies restrictives sont **ETées** aux permissives existantes : `payments_refund_guard` (montant négatif réservé au manager), `sales_refund_guard` (passage à `refunded` réservé au manager), `stock_movements_refund_guard` (mouvements `RET-%` réservés au manager), `payments_delete_guard`, `sales_delete_guard`, `stock_movements_delete_guard` (suppression réservée au manager). **Aucune régression** : règlements positifs, réceptions de stock, cancellations de devis et création de ventes via les RPC POS restent ouverts aux rôles opérationnels | idem |
| **3. Service client RPC-first** | `retournerVente` appelle d'abord la RPC ; un refus métier du serveur est remonté **tel quel** (aucune tentative de contournement) ; repli explicite si la RPC est absente (`PGRST202`/`42883`) avec **contrôle de rôle côté client** en défense en profondeur ; le repli journalise `controle_role: 'client_fallback'` | `src/modules/new-pos/services/sales.service.ts` |

### 4.3 Bug de robustesse découvert et corrigé

`client.auth.getSession()` peut renvoyer `data: null` (session absente,
erreur d'authentification). Le code faisait `sessionData.session?.user.id` →
**`TypeError` non interceptée** au lieu d'un résultat contrôlé. Corrigé en
`sessionData?.session?.user?.id ?? null` (détecté par le mode « base non
migrée » de la suite locale).

### 4.4 Rollback

`supabase/rollbacks/auto-d/20261211090000_refund_pos_sale_role_guard.sql` :
supprime les 6 policies restrictives et la fonction `refund_pos_sale`,
**sans toucher** aux policies permissives d'origine (`tenant_isolation`,
`managers_insert_audit_log`). ⚠ Ce rollback **ré-ouvre la faille** : à
n'utiliser qu'en cas de blocage fonctionnel avéré, et à rejouer ensuite.

---

## 5. RÉSULTATS IT-01 → IT-11 (PREUVES)

### 5.1 Méthode

`scripts/test-pos-return-local.mjs` exécute le **vrai code de production**
(`retournerVente` de `src/modules/new-pos/services/sales.service.ts`) contre
l'instance PostgreSQL locale migrée avec les migrations du dépôt. Chaque
assertion lit la **base** (pas l'état retourné par le code) : statut de
vente, `paid_total`, mouvements de stock, stock produit, règlements, entrées
d'audit, compteurs globaux.

Pilote : `bash scripts/test-pos-return-local.sh` → rejoue les **3 états**
de base possibles et produit un rapport JSON par état.

### 5.2 Matrice de résultats

| État de base | Ce qu'il simule | IT-01→IT-10 | IT-11 | Total |
|---|---|---|---|---|
| **A — RPC + `stock` integer** | B-02 appliquée, B-03 en attente → **état recommandé pour Staging** | ✅ conformes | ✅ **employé entièrement bloqué** | **69/69** ✅ |
| **B — REPLI + `stock` integer** | B-02 **absente** → **état ACTUEL de Staging** | ✅ conformes | 🔴 **faille reproduite** (le test *attend* la faille) | **63/63** ✅ |
| **C — RPC + `stock` numeric** | B-02 **et** B-03 appliquées → **état cible** | ✅ conformes | ✅ employé entièrement bloqué | **69/69** ✅ |

> L'état B est un **succès** du harnais : son rôle est de **démontrer** la
> faille, ce qu'il fait (4 vecteurs d'écriture directe acceptés, 3
> suppressions acceptées). C'est la démonstration chiffrée de B-02, puis de
> sa fermeture en A.

### 5.3 Détail par test (état A — 69 assertions)

| ID | Assertions | Points vérifiés (lecture en base) | Résultat |
|---|---|---|---|
| **IT-01** (T-F-02) | 18 | retour accepté · motif normalisé (`"  Produit   défectueux  "` → `"Produit défectueux"`) · passage par la RPC serveur · `sales.status = refunded` · `paid_total = 0` · 1 mouvement `direction='in'` · **quantité exacte 2** · `establishment_id` renseigné · `actor_id` renseigné · stock 10 → 12 · 1 remboursement de **−100** (= encaissé) · paiement avec `establishment_id` · 1 entrée d'audit · `action = pos_sale_refund` · **motif persisté en base** · `entity = sale` | ✅ 18/18 |
| **IT-02** (T-F-02b) | 6 | 2ᵉ retour **refusé** · message explicite (`P0001: Vente déjà remboursée.`) · **0 écriture** sur `sales`, `payments`, `stock_movements`, `audit_log` (compteurs avant/après) | ✅ 6/6 |
| **IT-03** | 4 | prestation seule (`product_id` null) : retour accepté · **0 mouvement de stock** · stock inchangé (5) · remboursement de l'encaissé (−80) | ✅ 4/4 |
| **IT-04** | 3 | vente `partial` (total 100 / **encaissé 60**) : remboursement **−60** et **jamais −100** · `paid_total = 0` | ✅ 3/3 |
| **IT-05** | 2 | motif `"   "` → `payload_json.motif = "Non précisé"` **persisté** | ✅ 2/2 |
| **IT-06** | 2 | motif 400 caractères → compacté, **longueur ≤ 240**, insertion sans erreur | ✅ 2/2 |
| **IT-07** | 2 | vente `cancelled` → **refus** · aucun mouvement | ✅ 2/2 |
| **IT-08** | 5 | quantité 2,5 → **grand livre exact 2.5** · stock `integer` : 10 → 13 (delta arrondi 3) · dérive **mesurée** (−0.5) · dérive **journalisée** dans `audit_log` · *(état C : stock 12.5 exact, dérive 0)* | ✅ 5/5 |
| **IT-09** | 2 | ligne à quantité 0 → **aucune réintégration** (0 mouvement) — pas d'unité fantôme | ✅ 2/2 |
| **IT-10** | 4 | vente non encaissée : retour accepté · **0 paiement** (rien encaissé) · statut `refunded` · stock réintégré (10 → 11) | ✅ 4/4 |
| **IT-11** | 21 | **a)** service de remboursement **refusé** pour l'employé (`Remboursement réservé au rôle manager (rôle actuel : employee).`) · vente non touchée (`paid`) · **b)** paiement négatif direct **REFUSÉ** (`payments_refund_guard`) · passage direct à `refunded` **REFUSÉ** (`sales_refund_guard`) · mouvement `RET-` direct **REFUSÉ** (`stock_movements_refund_guard`) · 0 paiement créé · 0 mouvement créé · stock inchangé · vente inchangée · **c)** manager non bloqué (pas de régression) · trace de référence créée · **d)** suppression d'une trace de caisse **REFUSÉE** (la trace est toujours là) · règlement original intact · suppression d'un mouvement **REFUSÉE** · suppression de la vente **REFUSÉE** | ✅ 21/21 (état A) |
| **Cohérence** | 5 | vente `refunded` · `paid_total = 0` · **remboursement = encaissement** · 1 mouvement de stock · 1 audit | ✅ 5/5 |

### 5.4 IT-11 — détail de la preuve B-02

| Vecteur de contournement | État B (base non migrée = **Staging aujourd'hui**) | État A (base migrée) |
|---|---|---|
| Service de remboursement (`retournerVente`) | refus (contrôle rôle client) | refus **serveur** (`42501`) |
| `POST /rest/v1/payments` `{amount: -40}` | 🔴 **accepté** | ✅ refusé (`payments_refund_guard`) |
| `PATCH /rest/v1/sales` `{status: 'refunded'}` | 🔴 **accepté** | ✅ refusé (`sales_refund_guard`) |
| `POST /rest/v1/stock_movements` `{reference: 'RET-…'}` | 🔴 **accepté** | ✅ refusé (`stock_movements_refund_guard`) |
| `DELETE /rest/v1/payments` | 🔴 **accepté** (trace effacée) | ✅ refusé (trace conservée) |
| `DELETE /rest/v1/stock_movements` | 🔴 **accepté** | ✅ refusé |
| `DELETE /rest/v1/sales` | 🔴 **accepté** | ✅ refusé |

> **Note technique** : en PostgreSQL, une policy `DELETE` violée **filtre la
> ligne** (0 ligne supprimée, aucune erreur) — seule l'écriture viole
> `WITH CHECK` et remonte `42501`. Le critère de sécurité retenu est donc
> « **la trace existe encore** », pas « une erreur a été levée ». Ce point
> a été corrigé dans les assertions après une première exécution.

### 5.5 Vérifications globales

| Vérification | Résultat |
|---|---|
| `npm test` | ✅ **226/226** (68 tests du moteur POS dont 11 sur le retour) |
| `npx tsc --noEmit` | ✅ **0 erreur** |
| `npx eslint` (fichiers modifiés) | ✅ **0 erreur** |
| `npm run build` | ✅ (validé au commit `bdee343`, déployé par le run `48807133335`) |

---

## 6. EXÉCUTION SUR STAGING — PROTOCOLE PRÊT

### 6.1 Ce qui est prêt

`scripts/test-pos-return-integration.mjs` est le harnais **app-level** : il
appelle le vrai service via PostgREST (HTTP réel, RLS réel, RPC réelle).
Sa section **IT-11** a été étendue le 11/12 : authentification d'un **second
compte** (`employee`, client Supabase séparé), appel du service de
remboursement, 3 écritures directes, 3 suppressions directes, contrôle de
non-régression du manager, puis contrôle de cohérence globale.

### 6.2 Variables manquantes — **secrétariat bloquant**

```bash
# Cible (valeurs publiques, déjà présentes dans .github/workflows/preview-staging.yml)
export SUPABASE_URL="https://yocufscgninxiihwiepa.supabase.co"
export SUPABASE_PUBLISHABLE_KEY="sb_publishable_SkPOqfTxZ1drLBK8sxu83Q_6yr0OB7d"

# ⚠ LES 4 VARIABLES CI-DESSOUS SONT ABSENTES — à fournir par le propriétaire.
#   Elles ne doivent JAMAIS être écrites dans le dépôt ni partagées en clair.
export TEST_MANAGER_EMAIL="…"      # rôle manager, must_change_password = false
export TEST_MANAGER_PASSWORD="…"
export TEST_EMPLOYEE_EMAIL="…"     # rôle employee, même établissement que le manager
export TEST_EMPLOYEE_PASSWORD="…"
```

| Variable | Rôle | Contrainte |
|---|---|---|
| `TEST_MANAGER_EMAIL` / `TEST_MANAGER_PASSWORD` | IT-01→IT-10 | rôle `manager` (ou `saas_admin`), `must_change_password = false`, établissement de test |
| `TEST_EMPLOYEE_EMAIL` / `TEST_EMPLOYEE_PASSWORD` | IT-11 | rôle `employee`, **même établissement** que le manager, `must_change_password = false` |

> ⚠ **Contrainte de nettoyage** : seule la policy `saas_admin_all_audit_log`
> autorise le `DELETE` sur `audit_log`. Avec un compte **manager**, les
> traces d'audit des fixtures **restent en base** (sans impact
> fonctionnel) ; le harnais le signale explicitement. Pour un nettoyage à
> 100 %, utiliser un compte `saas_admin` de test.

### 6.3 Commande exacte (ordre obligatoire)

```bash
# ÉTAPE 1 — migration B-02 sur Staging (écriture, GO L1) — ✅ FAIT le 11/12 (§11.3)
bash scripts/psql-write-staging.sh --go --migration=20261211090000_refund_pos_sale_role_guard
#   • canal STAGING uniquement (la production est refusée sans exception) ;
#   • GO explicite obligatoire ; liste blanche des migrations ;
#   • sauvegarde de l'état avant migration dans supabase/verification/auto-d/ ;
#   • contrôle post-application affiché (fonction + policies).
#   Dry-run sans écriture : --dry-run

# ÉTAPE 2 — vérification indépendante (lecture seule)
bash scripts/psql-readonly.sh --ref=yocufscgninxiihwiepa \
     --file=scripts/pos-contract-staging-readonly.sql
#   attendu : refund_pos_sale = présente, 6 policies restrictives présentes.

# ÉTAPE 3 — exécution de la suite (écriture sur Staging, GO requis L2)
node --import ./scripts/register-alias.mjs scripts/test-pos-return-integration.mjs \
  --execute --go --allow-host=yocufscgninxiihwiepa.supabase.co \
  --out=/chemin/preuve/retour-staging.json

# ÉTAPE 4 — rollback si blocage fonctionnel avéré
#   → supabase/rollbacks/auto-d/20261211090000_refund_pos_sale_role_guard.sql
#   ⚠ ce rollback RÉ-OUVRE la faille B-02 : à rejouer ensuite.
```

> 🔴 **Contrainte de déploiement** : le code client appelant `refund_pos_sale`
> **ne doit pas être mergé ni déployé avant** l'application de la migration sur
> la cible. Le repli client est une sécurité de transition, pas une
> solution : sans la migration, la faille B-02 reste ouverte.
> **Ordre obligatoire : migration → client.**

### 6.4 Garde-fous du harnais (vérifiés par exécution)

| Garde-fou | Test | Résultat |
|---|---|---|
| Refus sans `--go` | `--execute` seul | ✅ `REFUS : l'exécution exige --go` (code 2) |
| Refus sans URL/clé | `--execute --go` | ✅ `REFUS : URL Supabase et clé publiable absentes` (code 2) |
| Refus de Production | `--allow-host=nxmsqqoflskfajqrqddw.supabase.co` sans `--allow-production` | ✅ `REFUS : cible non autorisée` (code 2) |
| Refus rôle non manager | contrôle après `get_my_profile` | ✅ refus |
| Nettoyage des fixtures | `finally` | ✅ automatique (sauf `--keep`) |
| Mode plan par défaut | sans `--execute` | ✅ aucun appel réseau |
| Canal d'écriture : refus sans `--go` | `psql-write-staging.sh` sans `--go` | ✅ `REFUS : l'application d'une migration exige --go` |
| Canal d'écriture : migration hors liste blanche | `--migration=inexistante` | ✅ `REFUS : absente de la liste blanche AUTO_D` |
| Canal d'écriture : Production | `--allow-production` | ✅ `Argument inconnu` — la cible Staging est codée en dur |

---

## 7. B-03 — VERDICT : `products.stock` doit devenir `numeric(12,2)`

### 7.1 Mesure (reproductible : `node scripts/measure-b03-stock-symmetry.mjs`)

Le cycle **vente d'une quantité fractionnaire puis retour** a été exécuté
avec les **vraies** fonctions serveur (`create_pos_sale_v2` de la migration
0025, en production, et `refund_pos_sale` de la migration B-02).

| Étape | `products.stock` = `integer` | `products.stock` = `numeric(12,2)` |
|---|---|---|
| Stock initial | 10 | 10 |
| **Vente** serveur, qté 2,5 | 8 (10 − 2,5 = 7,5 → arrondi 8) | **7,5** (exact) |
| Grand livre (`stock_movements`) | 2,5 | 2,5 |
| **Retour** serveur, qté 2,5 | 11 (8 + arrondi(2,5) = 8 + 3) | **10** (exact) |
| Grand livre (`stock_movements`) | 2,5 | 2,5 |
| Dérive signalée par la RPC | −0,5 | **0** |
| **ÉCART après un cycle complet** | **+1 unité** ✗ | **0** ✅ |

### 7.2 Verdict

> **`products.stock` doit passer de `integer` à `numeric(12,2)`.**
>
> C'est le **seul** type qui rend le grand livre auto-cohérent : le
> compteur physique doit porter la même valeur que la ligne de vente et le
> mouvement de stock. `numeric ↔ numeric` = symétrie totale ;
> `integer ↔ numeric` = arrondi **non réversible**, qui se répète à chaque
> cycle.
>
> L'élargissement `integer → numeric(12,2)` est **non destructif** : toutes
> les valeurs entières existantes sont exactement représentables, aucune
> ligne n'est réécrite, aucune donnée n'est perdue. **Aucune modification de
> code applicatif n'est nécessaire** : les expressions serveur existent déjà
> (`stock = stock - v_qty` dans `create_pos_sale_v2`, `stock = stock +
> v_delta` dans `refund_pos_sale`) et deviennent exactes automatiquement.
>
> **Option de repli** (si le type ne peut pas changer) : imposer la règle
> métier « quantités entières uniquement » — la vente serveur doit alors
> **interdire** les quantités fractionnaires, faute de quoi la dérive
> revient. Cette option dégrade le métier (plus de vente au litre / au
> mètre, alors que le champ `unit` est libre et que le panier accepte
> 2 décimales via `arrondi2`). Elle n'est recommandée qu'en cas de refus
> du `numeric`.

### 7.3 Plan d'application — **APPLIQUÉ sur Staging le 11/12/2026** (voir §11.5)

| Élément | Chemin |
|---|---|
| Plan SQL (avec sauvegarde, ALTER, contrôles post-application) | `supabase/apply/0033_PLAN_B03_PRODUCTS_STOCK_NUMERIC.sql` |
| Rollback | `supabase/rollbacks/auto-d/20261211091500_products_stock_numeric.sql` |
| Emplacement | `supabase/apply/` = bucket « en attente d'exécution explicite » → **jamais auto-appliqué** par `supabase db push` |

Contrôles intégrés au plan : sauvegarde des valeurs avant migration,
`ALTER TABLE … TYPE numeric(12,2) USING stock::numeric(12,2)`, puis
vérification que le type est bien `numeric` **et** que **0 produit** n'a vu
sa valeur modifiée.

### 7.4 Comportement du code en attendant l'arbitrage

La RPC B-02 et le service client sont **agnostiques** du type de colonne :

- le serveur détecte le type réel de `products.stock` à l'exécution ;
- compteur `numeric` → quantité **exacte**, dérive **nulle** ;
- compteur `integer` → quantité **arrondie**, dérive **mesurée** puis
  **journalisée** dans `audit_log` (`derive_stock`) — elle n'est jamais
  silencieuse ;
- le client mesure le delta **réellement appliqué** par relecture après
  écriture (au lieu de le supposer) : la dérive rapportée est juste dans
  les deux cas.

→ L'état A (B-02 seule, `stock` encore `integer`) est **correct et
sûr** : la sécurité est fermée, la dérive résiduelle est mesurée et
tracée.

---

## 8. RISQUES RESTANTS

| ID | Risque | Sévérité | État | Traitement |
|---|---|---|---|---|
| **R1** | La faille B-02 est **ouverte sur Staging** tant que la migration n'est pas appliquée | ✅ **RÉSOLU sur Staging** (migration appliquée le 11/12, §11.3) ; ⚠ **reste ouverte sur Production** (aucune écriture Production autorisée) | Migration prête (`936f927`) ; **levier L4** pour la Production |
| **R2** | IT-01→IT-11 **non exécutés sur Staging** (identifiants absents) | 🔴 Haute | **Ouvert** | Protocole et variables listés (§6.2) ; levier **L2** |
| **R3** | Déployer le client **avant** la migration casserait le parcours de retour sur la cible | ✅ **RÉSOLU** — migrations appliquées **avant** la fusion et le déploiement (§11.1) ; en Production, le repli prend le relais (aucune régression) | Ordre obligatoire documenté (§6.3) |
| **R4** | Dérive de stock ±1 par cycle sur quantités fractionnaires (B-03) | ✅ **RÉSOLU sur Staging** — `products.stock` en `numeric(12,2)`, dérive nulle (§11.5) ; ⚠ reste `integer` en Production | Migration B-03 prête ; **levier L4** pour la Production |
| **R5** | Le code B-02 n'est **pas mergé** dans `main` ni déployé | ✅ **RÉSOLU** — fusion `bdee343`, déploiement `48807133335` ✅ | — |
| **R6** | Traces `audit_log` non supprimables par un manager (policy `saas_admin_all_audit_log`) | 🟡 Faible | **Documenté** | Signalé par le harnais ; utiliser un compte `saas_admin` de test pour un nettoyage complet |
| **R7** | Le dépôt n'est pas la source de vérité du schéma (B-05 : 22 catégories produit en base contre 5 dans `0001` ; 66 migrations en base après AUTO_D contre 55 dans le dépôt) | 🟠 Moyenne | **Ouvert** (hors périmètre AUTO_D) | Chaque migration corrective est vérifiée contre la base cible avant application ; le canal `psql-readonly.sh` permet ce contrôle |
| **R8** | Le MCP Supabase reste inaccessible (`OAuth refresh` en erreur) | 🟡 Faible | **Contourné** | Pooler + `BEGIN READ ONLY` ; le canal MCP reste à réautoriser |
| **R9** | L'instance PostgreSQL locale reproduit l'état du dépôt, pas celui de Staging (2 migrations ignorées, 66 vs 55) | 🟡 Faible | **Maîtrisé** | Les 2 migrations ignorées portent sur la réconciliation d'onboarding, hors parcours POS ; l'exécution sur Staging (L2) reste la preuve ultime |
| **R10** | `formatMad` importé d'un module de démonstration dans 10+ composants (A-01) | 🟡 Faible | **Hors périmètre** | Refactor transversal, non bloquant pour AUTO_D |

---

## 9. GARANTIES DE CETTE SÉQUENCE

> **Attention — cette section décrit les garanties de la phase de
> préparation (avant GO).** Après exécution du GO du 11/12/2026, ces
> garanties sont maintenues **sur Production**, et augmentées de §11.10
> (ce qui a été fait, et sur quelle cible).
> **La ligne « aucune migration ni modification de données distantes » a été
> reformulée en §2** : 2 migrations ont été appliquées sur **Staging** après
> GO explicite ; **0 écriture sur Production**.
- **Aucune écriture sur Production** : Production a été interrogé
  **exclusivement** en `BEGIN READ ONLY` (enforcement prouvé). Aucune
  migration, aucune donnée, aucun compte, aucun `db push` sur Production.
  Le harnais refuse Production sans `--allow-production` (drapeau jamais
  utilisé) ; aucun identifiant Manager de Production n'a été demandé.
- **Écritures distantes limitées à Staging, sur autorisation** : les
  migrations B-02 et B-03 ont été appliquées **sur Staging uniquement**,
  via `scripts/psql-write-staging.sh` (cible codée en dur, GO explicite,
  liste blanche, sauvegarde avant, contrôle après, enregistrement dans le
  suivi des migrations).
- **Aucune donnée métier modifiée** : les 2 produits de Staging ont une
  valeur de stock **identique** avant/après la migration B-03
  (contrôle independent : `produits_modifies = 0`), 0 stock négatif.
- **Aucun identifiant de test demandé en Production** : les 4 variables
  manquantes (`TEST_MANAGER_*`, `TEST_EMPLOYEE_*`) concernent **Staging**.
- **Déploiement** : un seul déploiement, déclenché par la fusion dans
  `main` (run `48807133335`, sha `bdee343`), après application des
  migrations sur Staging.
- **RM-GV5 intact** : aucun fichier de `docs/sessions/session-2/gv5-97/`
  modifié ni commité ; l'établissement de vérification
  `c396fd8b-5587-4665-829f-875db5f95d1a` est exclu de tout test ; le
  dossier de décision RM-GV5 reste hors AUTO_D.
- **Secrets** : le mot de passe du pooler n'a été lu que depuis `~/.pgpass`,
  jamais affiché ni recopié ; aucune clé, aucun mot de passe de test n'est
  présent dans le dépôt.
- **Reproductibilité** : toute la preuve est rejouable par
  `bash scripts/test-pos-return-local.sh` (instance locale) et
  `node scripts/measure-b03-stock-symmetry.mjs`.
- **Preuves non destructives** : les fixtures locales sont créées et
  supprimées dans une base éphémère ; aucune donnée métier n'est touchée.

---

## 10. LIVRABLES

### 10.1 Code, migrations et outillage — commit `936f927`

| Fichier | Rôle |
|---|---|
| `src/modules/new-pos/services/sales.service.ts` | Service `retournerVente` : RPC-first + repli contrôlé, mesure réelle de la dérive, correction `getSession()` null |
| `supabase/migrations/20261211090000_refund_pos_sale_role_guard.sql` | **B-02** : RPC `refund_pos_sale` + 6 policies RLS restrictives |
| `supabase/rollbacks/auto-d/20261211090000_refund_pos_sale_role_guard.sql` | **B-02** : rollback complet |
| `supabase/apply/0033_PLAN_B03_PRODUCTS_STOCK_NUMERIC.sql` | **B-03** : plan d'application du type `numeric` (non auto-appliqué) |
| `supabase/rollbacks/auto-d/20261211091500_products_stock_numeric.sql` | **B-03** : rollback du type |
| `scripts/pos-local-pg.sh` | Instance PostgreSQL locale (`init`/`reset`/`psql`/`stop`/`status`) |
| `scripts/pos-local-pg-bootstrap.sql` | Socle `auth`/`profiles` minimal |
| `scripts/pos-local-pg-apply-migrations.sh` | Application des migrations du dépôt |
| `scripts/pos-local-pg-client.mjs` | Double client Supabase-compatible (contexte PostgREST) |
| `scripts/test-pos-return-local.mjs` | Suite IT-01→IT-11 locale (vrai code, vraie base) |
| `scripts/test-pos-return-local.sh` | Pilote de la matrice A/B/C + rapports JSON |
| `scripts/measure-b03-stock-symmetry.mjs` | Mesure reproductible de B-03 |
| `scripts/psql-readonly.sh` | Canal SQL **lecture seule** (pooler, `BEGIN READ ONLY`, refus Production) |
| `scripts/psql-write-staging.sh` | Canal SQL **écriture Staging uniquement** (GO obligatoire, liste blanche, sauvegarde avant, contrôle après) |
| `scripts/pos-contract-staging-readonly.sql` | Contrat B-02/B-03 rejouable sur Staging |
| `scripts/test-pos-return-integration.mjs` | Harnais **Staging** étendu à IT-11 (compte employee) |
| `scripts/psql-write-staging.sh` | Canal SQL **écriture Staging uniquement** (GO obligatoire, liste blanche, sauvegarde avant, contrôle après) |
| `package.json` | scripts `test:pos:local` (matrice A/B/C) et `test:pos:b03` (mesure B-03) |

### 10.1bis Outillage « Préparation Production » et « B-02bis » (non commité)

| Fichier | Rôle |
|---|---|
| `supabase/migrations/20261211091600_audit_log_delete_guard.sql` | **B-02bis** : policy restrictive DELETE sur `audit_log` (ferme l'effacement de trace par un `employee`) |
| `supabase/rollbacks/auto-d/20261211091600_audit_log_delete_guard.sql` | **B-02bis** : rollback (supprime la policy) |
| `scripts/psql-write-production.sh` | Canal SQL **écriture Production** : cible codée en dur, `--go` **+** `--confirm-project=<ref>`, liste blanche (fichier **+ rollback**), **contrôles préalables** (mode `--check`, lecture seule), sauvegarde avant, **assertions post-application** (empreinte du stock **invariante de type**) |
| `scripts/pos-contract-production-readonly.sql` | Précontrôles Production rejouables (types, fonctions, policies, dépendances, volumétrie, **empreinte du stock invariante de type**) |
| `scripts/test-audit-log-delete-guard-local.mjs` | Preuve dédiée B-02bis : **6 phases** (A Staging / B Production / C correctif / D rollback / E matrice par rôle / F opérations d'administration) — **29/29** |
| `supabase/apply/0034_PLAN_COMPTES_TEST_STAGING.sql` | Création **idempotente** des 2 comptes de test Staging (Manager + Employee), permissions minimales, **aucun secret dans le fichier** |
| `supabase/apply/0035_NETTOYAGE_COMPTES_TEST_STAGING.sql` | Nettoyage complet des comptes, fixtures, permissions et établissement de test |
| `scripts/pos-local-pg-bootstrap.sql` | Socle `auth` aligné sur Supabase (`auth.identities`, `email_confirmed_at`, `raw_app_meta_data`) pour valider la procédure de comptes en local |
| `supabase/verification/auto-d/production/20261211_avant_B02_B02bis_B03_production.txt` | Relevé **READ ONLY** de l'état Production avant intervention (structure + agrégats, aucune valeur individuelle, aucun secret) |
| `supabase/rollbacks/auto-d/20261211091500_products_stock_numeric.sql` | Rollback B-03 **durci** (refus si la table de sauvegarde a disparu + contrôle de dérive résiduelle) — testé en exécution réelle |

### 10.2 Dossier

| Livrable | Chemin |
|---|---|
| **Ce dossier (livrable unique)** | `docs/sessions/session-2/auto-d/AUTO_D_TESTS_INTEGRATION_P05_P07.md` |
| **Dossier d'intervention Production B-02/B-03** (prêt à exécuter, non appliqué) | `docs/sessions/session-2/auto-d/AUTO_D_PRODUCTION_B02_B03_DOSSIER_INTERVENTION.md` |
| **Procédure des 2 comptes de test Staging** (sans secret) | `docs/sessions/session-2/auto-d/AUTO_D_PROCEDURE_COMPTES_TEST_STAGING.md` |
| **Fiche d'anomalie séparée** — `decrement_product_stock` (hors paquet AUTO_D) | `docs/sessions/session-2/auto-d/AUTO_D_ANOMALIE_DECREMENT_PRODUCT_STOCK.md` |
| Rapport final AUTO_D (§12 double menu, §13 fusion + déploiement) | `docs/sessions/session-2/auto-d/AUTO_D_RAPPORT_FINAL.md` |
| Rapport P-01→P-04 | `docs/sessions/session-2/auto-d/AUTO_D_RAPPORT_FINAL_P01_P04.md` |
| Tests tactiles | `docs/sessions/session-2/auto-d/AUTO_D_TOUCH_TESTS.md` |

### 10.3 Chaîne de commits

```
main                      e76d403  Merge AUTO_D (P-01→P-07 + correctif double menu)
                          1cbec74  Merge PR #11 (boutons logiques, libellés accessibles)
feature/auto-d-b02-b03-…  936f927  feat(pos): garde-fou serveur du remboursement (B-02)
                                  + arbitrage B-03
                          ed644a6  docs(auto-d): dossier consolidé + canal d'écriture Staging
                          578127b  chore(pos): scripts npm de la preuve locale
                          b2dd700  docs(auto-d): réconciliation des SHA du dossier
                          2c7756b  fix(pos): la relecture de stock ne doit jamais faire
                                  échouer le retour
                          c339437  fix(pos): révoquer EXECUTE à anon et service_role
                          51688f4  chore(auto-d): preuves de l'application B-02/B-03
main                      bdee343  Merge AUTO_D B-02/B-03 (garde-fou serveur du remboursement)
main                      f74af4b  docs(auto-d): consigner l'exécution du GO
```

> **À commiter au prochain jalon** (aucun commit, push, merge ou déploiement
> n'a été réalisé dans cette séquence) : B-02bis (migration + rollback + preuve
> locale), le canal d'écriture Production, les précontrôles Production, le plan
> de comptes de test Staging et son nettoyage, le dossier d'intervention
> Production et la procédure des comptes Staging.

---

## 11. EXÉCUTION DU GO — 11/12/2026 (chronologie et preuves)

### 11.1 Ordre effectivement respecté

```
1. Correctif de robustesse (relecture de stock non bloquante)   2c7756b
2. Durcissement ACL de la RPC (revoke anon / service_role)      c339437
3. Preuves d'application + suivi des migrations                  51688f4
4. ➜ MIGRATION B-02 APPLIQUÉE SUR STAGING      (avant fusion)
5. ➜ MIGRATION B-03 APPLIQUÉE SUR STAGING      (avant fusion)
6. Fusion dans main (sur main à jour, PR #11 incluse)           bdee343
7. ➜ DÉPLOIEMENT                                                48807133335 ✅
```

> L'ordre « migration → client » a été **tenu** : les deux migrations
> ont été appliquées sur Staging **avant** la fusion et le déploiement du
> client qui les appelle.

### 11.2 État « avant » (pré-vol lecture seule sur Staging)

| Objet | Avant |
|---|---|
| `refund_pos_sale` | **absente** (0) |
| policies `_guard` | **0** |
| `products.stock` | `integer` |
| migrations enregistrées | 64 |

### 11.3 Application B-02 sur Staging

Commande : `bash scripts/psql-write-staging.sh --go --migration=20261211090000_refund_pos_sale_role_guard`

Contrôle post-application (retour de la commande) :

```
     proname     | prosecdef |             args
-----------------+-----------+------------------------------
 refund_pos_sale | t         | p_sale_id uuid, p_motif text

    tablename    |          policyname          |  cmd   | permissive
-----------------+-------------------------------+--------+-------------
 payments        | payments_delete_guard        | DELETE | RESTRICTIVE
 payments        | payments_refund_guard        | INSERT | RESTRICTIVE
 sales           | sales_delete_guard           | DELETE | RESTRICTIVE
 sales           | sales_refund_guard           | UPDATE | RESTRICTIVE
 stock_movements | stock_movements_delete_guard | DELETE | RESTRICTIVE
 stock_movements | stock_movements_refund_guard | INSERT | RESTRICTIVE
```

### 11.4 Découverte en cours d'application — privilèges par défaut Supabase

> ⚠ **Constat** : après la première application, l'ACL de la RPC était
> `{postgres, anon, authenticated, service_role}` — alors que la migration
> ne révoquait que `PUBLIC`. **Les privilèges par défaut de Supabase
> accordent `EXECUTE` à `anon` et `service_role` sur toute fonction
> créée** : un `REVOKE … FROM public` ne les retire pas.
>
> **Correction** (`c339437`) : la migration révoque désormais
> **explicitement** `anon` et `service_role`.
>
> ACL après correction (vérification indépendante, lecture seule) :

| Contrôle | Avant correction | Après correction |
|---|---|---|
| `anon` EXECUTE | ❌ `true` | ✅ **`false`** |
| `service_role` EXECUTE | ❌ `true` | ✅ **`false`** |
| `authenticated` EXECUTE | ✅ `true` | ✅ `true` |
| ACL brute | `{postgres,anon,authenticated,service_role}` | ✅ **`{postgres,authenticated}`** |

### 11.5 Application B-03 sur Staging

Commande : `bash scripts/psql-write-staging.sh --go --migration=20261211091500_products_stock_numeric`

```
CREATE TABLE
INSERT 0 2
ALTER TABLE
DO
✓ B-03 : products.stock est désormais numeric(12,2) — aucune valeur modifiée.
```

Vérification indépendante (lecture seule) :

| Contrôle | Résultat |
|---|---|
| `type_stock` | `numeric(12,2)` ✅ |
| produits sauvegardés | 2 |
| **produits dont la valeur a changé** | **0** ✅ |
| stocks négatifs | 0 ✅ |
| valeur produit 1 | `1` → `1.00` (identique) ✅ |
| valeur produit 2 | `8` → `8.00` (identique) ✅ |

### 11.6 Suivi des migrations

Les 2 migrations ont été enregistrées dans
`supabase_migrations.schema_migrations` **dans la même transaction** que
leur application (corrigé dans le canal d'écriture) : sans cela, un futur
`supabase db push` les aurait rejouées.

| Indicateur | Avant | Après |
|---|---|---|
| migrations enregistrées | 64 | **66** ✅ |

### 11.7 Fusion et déploiement

| Contrôle | Résultat |
|---|---|
| `main` local vs `origin/main` au moment de la fusion | ⚠ `main` avait **2 commits de retard** (PR #11 poussée entre-temps) → fusion refaite sur `1cbec74` plutôt que sur `e76d403` |
| Conflits | **aucun** (PR #11 : 12 fichiers `src/app` + `src/components` ; AUTO_D : `scripts/`, `supabase/`, `sales.service.ts`, `docs/` — zéro chevauchement) |
| PR #11 préservée | ✅ `git diff 1cbec74 HEAD -- src/app src/components` → **vide** (identique) |
| Commit de fusion | `bdee343` |
| Preuves avant push | `tsc` 0 · ESLint 0 · `npm test` **226/226** · `npm run build` ✅ · matrice locale A 69/69, B 63/63, C 69/69 |
| Run de déploiement | **`48807133335`** ✅ *success* |
| Site | https://auto-dyali.github.io/ → HTTP 200 ✅ |

### 11.8 Contrôle du bundle déployé (site public)

| Contrôle | Résultat |
|---|---|
| Chunk POS identifié | `/_next/static/chunks/2ttyoj1wvr6op.js` |
| `refund_pos_sale` présent | ✅ (index 33767) |
| **Ordre RPC-first** | ✅ `client_fallback` (index 37540) **après** la RPC |
| Détection `PGRST202` | ✅ présente |
| Message de refus manager | ✅ `Remboursement réservé au rôle manager (rôle actuel : …)` (échappement `\xe9`) |
| Contrôle de rôle client | ✅ `manager` / `saas_admin` |
| `getSession()` null-safe | ✅ |
| `deriveStock` / `viaRpc` | ✅ |

### 11.9 Non-régression de la Production (aucune écriture)

Contrôles **lecture seule** sur `nxmsqqoflskfajqrqddw` avant déploiement :

| Objet | État Production | Conséquence |
|---|---|---|
| `refund_pos_sale` | absente | le client bascule sur le **repli contrôlé** (rôle vérifié via `get_my_profile`) |
| `get_my_profile` | **présente**, retourne `role` et `establishment_id` | le contrôle de rôle du repli fonctionne ✅ |
| `products.stock` | `integer` | le repli applique la quantité exacte, la base arrondit (comportement identique à l'existant) |

→ **Aucune régression attendue en Production**, et **aucune écriture
Production** n'a été faite (la migration y reste à appliquer par le
propriétaire — levier **L4**).

### 11.10 Ce qui n'a PAS été fait (par respect des consignes)

- ❌ aucune écriture sur **Production** (ni migration, ni données, ni comptes) ;
- ❌ aucun identifiant Manager/employee demandé en **Production** ;
- ❌ aucun compte créé en **Production** ;
- ❌ aucune donnée métier existante modifiée (les 2 produits de Staging ont
  une **valeur identique** avant/après) ;
- ❌ RM-GV5 : aucun fichier du dossier `gv5-97` modifié ni commité ;
- ❌ IT-01→IT-11 **sur Staging** : non joués, faute d'identifiants de test
  (levier **L2**) — la preuve équivalente a été produite en local contre
  une base migrée (§5).

---

## 12. PROCHAINES ACTIONS

| # | Action | Autorisation requise | Responsable | État |
|---|---|---|---|---|
| 1 | Fournir `TEST_MANAGER_*` et `TEST_EMPLOYEE_*` de **Staging** | — (levier **L2**) | Propriétaire / MOA | ⏳ bloquant |
| 2 | Créer les 2 comptes de test Staging (procédure dédiée, §13.4) | GO d'écriture **Staging** | Propriétaire / MOA | ⏳ |
| 3 | Exécuter IT-01→IT-11 sur Staging (`--execute --go --allow-host=…`) | inclus dans le GO Staging | MOA | ⏳ (après #2) |
| 4 | Nettoyer les comptes et fixtures de test Staging | inclus dans le GO Staging | MOA | ⏳ |
| 5 | Appliquer **B-02** sur **Production** (fermeture de la faille) | **GO d'écriture Production** (levier **L4**) | Propriétaire / DBA | ⏳ dossier prêt (§13.5) |
| 6 | Appliquer **B-02bis** sur **Production** (protection de la trace d'audit) | inclus dans le même GO | Propriétaire / DBA | ⏳ |
| 7 | Appliquer **B-03** sur **Production** (cohérence du type de stock) | inclus dans le même GO | Propriétaire / DBA | ⏳ |
| 8 | Vérifier Production après migration (ACL, policies, type, empreinte) | inclus dans le même GO | DBA | ⏳ |
| 9 | Appliquer **B-02bis** sur **Staging** (parité de la protection d'audit) | GO d'écriture **Staging** | Propriétaire / DBA | ⏳ |
| 10 | Établir `0021`/`0025`/`0044` sur **Staging** (parcours UI POS complet) | GO d'écriture **Staging** distinct | Propriétaire / DBA | ⏳ hors périmètre AUTO_D |
| 11 | Ouvrir un **chantier dédié** pour `decrement_product_stock` (colonne `updated_at` absente) | GO d'écriture Production **distinct** | Propriétaire / DBA | ⏳ fiche d'anomalie prête (§13.6) — **non corrigé par le paquet AUTO_D** |
| 12 | Exécuter le **regroupement D1** (copie des métadonnées CLI vers le worktree AUTO_D) | accord explicite | Propriétaire | ⏳ procédure prête (§14.5) — **rien déplacé** |
| 13 | Trancher le sort de **D2** (squelette vide) | accord explicite | Propriétaire | ⏳ **rien supprimé** (§14.6) |
| 14 | Commiter le paquet AUTO_D (16 fichiers, plan en 2 lots) | accord explicite | Propriétaire | ⏳ **aucun commit effectué** (§15.3) |
| 15 | Durcir `scripts/psql-readonly.sh` (redaction du secret) — hors paquet AUTO_D | — | Propriétaire / DBA | ⏳ risque **latent** documenté (dossier Production §16.3) |

> Le site public est sur `f74af4b` (run `48809344088`, après le run
> `48807133335` sur `bdee343`). Staging est dans l'état cible B-02 + B-03.
> La Production fonctionne via le repli client (sans régression) mais **sa
> faille B-02 reste ouverte** jusqu'à l'action 5, et sa **trace d'audit
> reste effaçable par un `employee`** jusqu'à l'action 6.
> **Aucune de ces actions n'a été engagée** : la séquence s'est arrêtée à
> la préparation.

---

## 13. PRÉPARATION PRODUCTION B-02/B-03

> **Statut : PRÊT À EXÉCUTER — NON APPLIQUÉ.**
> **Aucune écriture Production** n'a été effectuée : tout ce qui suit est un
> relevé en **lecture seule** (`BEGIN READ ONLY`, `--allow-production`
> explicite) et une préparation locale.
> Dossier complet : **`AUTO_D_PRODUCTION_B02_B03_DOSSIER_INTERVENTION.md`**.

### 13.1 Continuité Git vérifiée (post-consolidation)

| Contrôle | Résultat |
|---|---|
| `HEAD` réel de `main` | `f74af4b` = `origin/main` |
| Commit de fusion AUTO_D | `bdee343` (ancêtre de `main` ✅) |
| `2c7756b` (relecture non bloquante + `getSession()` null-safe) | ancêtre de `main` ✅ |
| `c339437` (ACL durcie `anon`/`service_role` + suivi des migrations) | ancêtre de `main` ✅ |
| Branche `feature/auto-d-b02-b03-refund-securise` | `51688f4`, **présente sur l'origin** ✅ (conservée) |
| Workflows GitHub Actions | run `48807133335` ✅ (sha `bdee343`) · run `48809344088` ✅ (sha `f74af4b`) |
| Artefacts déployés | chunk POS `/_next/static/chunks/2ttyoj1wvr6op.js` — SHA-256 `5cbb8fc07d3a7e264be126f0bb9a6bcbf150f8256742872cc96ff3831cdaccc9` ; `refund_pos_sale` présent, ordre RPC-first confirmé (index 33767 < 37540) |

### 13.2 Découverte majeure — écart de parité sur `audit_log`

Relevé en lecture seule sur les deux cibles :

| `public.audit_log` | Staging | Production |
|---|---|---|
| `managers_insert_audit_log` | ✅ | ✅ |
| `saas_admin_all_audit_log` | ✅ | ✅ |
| `tenant_select_audit_log` | ✅ | ✅ |
| `password_rotation_required` | ✅ | ✅ |
| **`tenant_isolation` (PERMISSIVE ALL)** | ❌ **absente** | ✅ **présente** |

Sur `tenant_isolation` (`USING establishment_id = current_establishment_id()`),
le `DELETE` est autorisé à **tout membre du tenant** : un rôle `employee`
peut donc **effacer la trace** `pos_sale_refund` écrite par `refund_pos_sale` —
alors que sur Staging cette suppression lui est impossible. La garantie
centrale de B-02 (« le motif est journalisé et la trace survit ») **n'était
donc pas tenue sur Production**.

**Correctif : B-02bis** — `supabase/migrations/20261211091600_audit_log_delete_guard.sql`
(policy RESTRICTIVE DELETE réservée à `manager`/`saas_admin`), alignée sur les
3 guards DELETE déjà posés par B-02.

**Preuve locale dédiée** (`scripts/test-audit-log-delete-guard-local.mjs`, **29/29**) :

| Phase | État | Résultat mesuré |
|---|---|---|
| A | état Staging | l'employé **ne supprime pas** la trace |
| B | **état Production** | **l'employé supprime la trace** → faille confirmée |
| C | B-02bis appliqué | l'employé **ne supprime plus** ; le manager peut toujours le faire (pas de régression) |
| D | rollback B-02bis | état Staging restauré |
| E | **matrice par rôle** (base Production + guard) | `employee` bloqué · `manager`, `saas_admin`, `service_role` **inchangés** · Staging plus strict que Production |
| F | **opérations d'administration** | écriture d'audit, RPC de purge et lecture des traces **préservées** ; refus éventuel = métier, jamais RLS |

> Détail de l'analyse d'interactions (politiques, rôles, administration) :
> §11.5 du dossier d'intervention Production.

### 13.3 Comparaison exacte Staging ↔ Production (périmètre B-02/B-02bis/B-03)

| Objet | Staging | Production | Écart |
|---|---|---|---|
| `products.stock` | `numeric(12,2)` | `integer` | Production en retard → **B-03** |
| `sale_items.quantity`, `stock_movements.quantity` | `numeric(10,2)` | `numeric(10,2)` | — |
| `payments.amount` | `numeric(12,2)` | `numeric(12,2)` | — |
| `sale_status` / `stock_move_dir` | identiques | identiques | — |
| Policies permissives `tenant_isolation` + `password_rotation_required` | présentes | présentes | B-02 s'y ET exactement |
| Policies restrictives `*_guard` | 6 | 0 | → **B-02** |
| `refund_pos_sale` | présente | **absente** | → **B-02** |
| `audit_log` DELETE par `employee` | bloqué | **possible** | → **B-02bis** |
| Dépendances B-02 (`is_manager`, `is_saas_admin`, `must_change_password`, `autoplus_current_role`, `current_establishment_id`, enums) | présentes | **toutes présentes** | — |
| Déclencheurs utilisateur sur `public` | — | **0** | aucun à invalider |
| Vues / materialized views | — | **0** | aucune à recréer |
| Contrainte `CHECK` sur `stock` | aucune | **aucune** | stock négatif à contrôler manuellement |
| `create_pos_sale_v2`, `create_pos_sale`, `decrement_product_stock` | **absentes** | présentes | Staging en retard (§13.6) |
| `supabase_migrations.schema_migrations` | présente (66) | **absente** (B-05) | aucune inscription automatique |

> **Conclusion** : sur le périmètre B-02/B-02bis/B-03, le schéma Production est
> **strictement compatible** avec les migrations préparées. Les trois écarts
> detected hors périmètre sont documentés, non traités.

### 13.4 Procédure des 2 comptes de test Staging

Dossier : **`AUTO_D_PROCEDURE_COMPTES_TEST_STAGING.md`**
Plans SQL : `supabase/apply/0034_PLAN_COMPTES_TEST_STAGING.sql` (création) et
`supabase/apply/0035_NETTOYAGE_COMPTES_TEST_STAGING.sql` (nettoyage).

| Élément | Contenu |
|---|---|
| Autorisations minimales | `manager` → `pos` view/create/edit (**pas** delete) ; `employee` → `pos` **lecture seule** ; aucun module métier ouvert à l'employé |
| Variables attendues | `TEST_MANAGER_EMAIL`, `TEST_MANAGER_PASSWORD`, `TEST_EMPLOYEE_EMAIL`, `TEST_EMPLOYEE_PASSWORD` (+ URL et clé **publiable** Staging) |
| Secrets | **jamais** dans le dépôt, dans un rapport, dans l'historique : les mots de passe passent par un fichier local `~/auto_d_test_accounts.local.sql` (permissions 600) joué dans la même session `psql` que le plan |
| Nettoyage | plan dédié : fixtures POS + audit → profils → permissions → `auth.identities` → `auth.users` → établissement de test |
| Validation locale | cycle création → contrôle → nettoyage **rejoué** sur l'instance PostgreSQL locale : `manager`/`employee` créés, 4 lignes de permissions minimales, contrôle final `0 \| 0 \| 0 \| 0 \| 0` (aucun résidu) |

> ⚠️ **IT-01→IT-11 restent NON VALIDÉS EN CONDITIONS RÉELLES** tant que cette
> procédure n'est pas jouée sur Staging : la preuve disponible est **locale**.

### 13.5 Intervention Production — composition et verdict

| Étape | Fichier | Objet |
|---|---|---|
| 1 | `supabase/migrations/20261211090000_refund_pos_sale_role_guard.sql` | **B-02** — RPC `SECURITY DEFINER` + ACL durcie + 6 policies restrictives |
| 2 | `supabase/migrations/20261211091600_audit_log_delete_guard.sql` | **B-02bis** — protection de la trace d'audit |
| 3 | `supabase/apply/0033_PLAN_B03_PRODUCTS_STOCK_NUMERIC.sql` | **B-03** — `products.stock` `integer` → `numeric(12,2)` |

Canal d'exécution : `scripts/psql-write-production.sh` — cible Production
codée en dur, **double confirmation** (`--go` + `--confirm-project=nxmsqqoflskfajqrqddw`),
liste blanche de fichiers, sauvegarde structurelle avant, application en **une
seule transaction**, contrôles après, rappel du rollback.

Preuves de compatibilité et de non-régression (détail dans le dossier
d'intervention) :

- **Aucune valeur de stock existante n'est modifiée** : conversion
  élargissante + table `auto_d_b03_stock_backup` + contrôle
  `p.stock <> b.stock_old::numeric` (avorte la transaction) + **empreinte md5
  inchangée** (`c32f7b6c2b23cd06d0165cca12327727`) — formule désormais
  **invariante de type**, donc valable **avant et après** B-03 (§13.7, D1).
- **Compatibilité `integer` → `numeric(12,2)`** : inventaire exhaustif des
  objets qui touchent `products.stock` en Production — `create_pos_sale`,
  `create_pos_sale_v2` (déclarent **déjà** `v_stock_actuel numeric`),
  `refund_pos_sale` (détecte le type réel à l'exécution), et
  `decrement_product_stock` (**déjà cassée** en Production : elle écrit une
  colonne `updated_at` inexistante — défaut préexistant, hors périmètre).
  **0 déclencheur, 0 vue, 0 contrainte** sur `stock`.
- **Contrôle de rôle serveur** : garde `42501` en tête de `refund_pos_sale`
  (`is_manager()`/`is_saas_admin()`), ACL `{postgres, authenticated}`,
  6 policies restrictives + B-02bis ⇒ un `employee` ne peut ni rembourser,
  ni écrire directement, ni effacer la trace. Mesuré par la matrice locale
  **69/69** (migré) vs **63/63** (non migré : la faille y est démontrée).

> ### Verdict
>
> **GO technique : OUI** — dossier complet, vérifié, prêt à exécuter.
> **NO-GO d'exécution : NON APPLIQUÉ**, en attente d'un **GO EXPLICITE** du
> propriétaire. D'ici là : la faille B-02 reste ouverte en Production (le
> repli client protège l'interface, pas l'API), la trace d'audit reste
> effaçable par un `employee`, et la dérive de stock persiste sur les
> quantités fractionnaires.

### 13.6 Points signalés, hors périmètre AUTO_D

| Point | Constat | Recommandation |
|---|---|---|
| **Staging en retard sur les migrations POS** | `0021_mini_pos`, `0025_pos_core`, `0044_contacts_et_stock_atomique` **absentes du registre** de migrations de Staging ⇒ `create_pos_sale_v2` et `create_pos_sale` **n'existent pas sur Staging** (alors qu'elles existent en Production) | Le harnais IT-01→IT-11 **n'est pas bloqué** (il crée ses fixtures en écriture directe), mais le **parcours UI POS complet n'est pas jouable sur Staging**. Application possible sur Staging, sous GO distinct |
| **`decrement_product_stock` déjà cassée en Production** | écrit `updated_at = now()` alors que `public.products` n'a pas de colonne `updated_at` | **Fiche d'anomalie séparée** : `docs/sessions/session-2/auto-d/AUTO_D_ANOMALIE_DECREMENT_PRODUCT_STOCK.md` (constat, impact neutre sur le paquet AUTO_D, options de correction). **AUTO_D n'y touche pas** |
| **Pas de ledger de migrations en Production** | `supabase_migrations.schema_migrations` absente (constat B-05) | Consigner manuellement la migration dans le registre du projet |
| **`products.oem_ref` absent de Staging** | écart inverse, sans rapport avec B-02/B-03 | aucun |

### 13.7 Audit de sécurité du paquet — 2ᵉ passe (11/12/2026)

6 défauts réels ont été trouvés et corrigés **localement** (détail complet et
preuves dans **§16 du dossier d'intervention Production**) :

| # | Défaut | Correction |
|---|---|---|
| D1 | **Empreinte du stock sensible au type** (`stock::text` ⇒ `10.00` en `numeric`) : l'empreinte aurait changé à tort au moment de B-03 | formule **invariante de type** `trim_scale(stock::numeric)::text` partout ; valeur de référence Production **inchangée** |
| D2 | Canal d'écriture **sans contrôles préalables** (double application possible) | contrôles préalables + mode `--check` (lecture seule) : `REFUS` sur double application, dépendance manquante, table B-03 existante, état illisible |
| D3 | Contrôles post-application **informatifs** | assertions : fonction + 6 policies, guard B-02bis, type `numeric(12,2)`, table de sauvegarde, **empreinte inchangée** ⇒ échec explicite (code 4) |
| D4 | Rollback B-03 **sans garde-fou** | refus si la table de sauvegarde est absente ; contrôle de dérive résiduelle après arrondi |
| D5 | Message de B-02bis **trompeur** (compte `polcmd='d'` au lieu de `('d','*')`) | comptage corrigé → affiche **2** policies permissives DELETE en Production |
| D6 | Fragilités du canal (chemins relatifs, redaction `sed` fragile, pas de garde-fou « état illisible ») | racine déduite du script, redaction Perl robuste, garde-fou explicite, rollback obligatoire dans la liste blanche |

> **Preuves rejouées après correction** : matrice A/B/C **69/69 · 63/63 · 69/69**,
> B-02bis **29/29**, cycle B-03 complet (rollback + ré-application, empreinte
> **invariante**), `--check` Production ⇒ `PRÊT` ×3, `--check` local (déjà
> migré) ⇒ `REFUS` ×3, dry-runs 3/3, refus 4/4, `npm test` 226/226,
> `tsc` 0 erreur, `eslint` 0 erreur.

---

## 14. ORGANISATION DU DÉPÔT PRINCIPAL, DES WORKTREES ET DES DOSSIERS DISPERSÉS

> Relevé du **11/12/2026**, en **lecture seule** (`git worktree list`,
> `git status`, `find`). **Aucun dossier n'a été déplacé, supprimé ni fusionné.**

### 14.1 Racine officielle unique

| Élément | Valeur vérifiée |
|---|---|
| **Racine de regroupement** | `/Users/hind/Documents/Default Project/auto-plus/` — **unique** |
| Dépôt principal (RM-GV5) | branche `gv5-107-prod-final` @ `437d994` — **169 fichiers modifiés non commités, préservés et non touchés** |
| **Worktree AUTO_D** | `/Users/hind/Documents/Default Project/auto-plus/worktrees/swift-orchid` — branche `main` @ `6fd2936` (= `origin/main`) |
| Dossier privé GV5 | `~/gv5-private/` — hors Git, hors livrables publics (**non ouvert en écriture**) |

### 14.2 Worktrees Git reconnus (5 — tous conservés)

| Worktree | Branche | HEAD | Nature |
|---|---|---|---|
| `/Users/hind/Documents/Default Project/auto-plus` | `gv5-107-prod-final` | `437d994` | dépôt principal — **RM-GV5** |
| `…/auto-plus/worktrees/swift-orchid` | `main` | `6fd2936` | **AUTO_D** (chantier courant) |
| `…/auto-plus/worktrees/auto-dyali-phase2` | `fix/formulaires-validation-annulation` | `f74af4b` | AUTO DYALI Phase 2 — **re-pointé pendant la session** (voir note) · 22 modifications non commitées |
| `…/auto-plus/worktrees/auto-plus-next-security` | `security/next-16.4.6` | `64359da` | sécurité Next.js (conservé) |
| `…/auto-plus/worktrees/tidy-harbor` | *(detached)* | `437d994` | archive technique (conservée) |

> Aucune branche, aucun worktree, aucun commit validé n'a été modifié par
> AUTO_D.
>
> ⚠ **Observation (hors de ma portée)** : le worktree `auto-dyali-phase2` a
> été re-pointé sur une **nouvelle** branche `fix/formulaires-validation-annulation`
> créée depuis `origin/main` à `f74af4b` le **11/12/2026 à 21:45:12 UTC**
> (reflog : `branch: Created from origin/main`) — **action externe à ma
> session** : je n'ai exécuté aucune commande `git branch`/`checkout`/`reset`
> dans ce worktree. Il porte **22 modifications non commitées** qui ont été
> laissées **strictement intactes**. L'ancienne branche
> `fix/formulaires-boutons-et-libelles` (**`1399ab5`**) existe toujours et
> reste présente sur l'origin. **Aucun nettoyage n'a été fait.**

### 14.3 Dossiers dispersés — inventaire et destination prévue (rien déplacé)

| # | Chemin | Nature | Contenu | Destination prévue | Action |
|---|---|---|---|---|---|
| D1 | `/Users/hind/Documents/auto-dyali/` | **AUTO DYALI** — hors racine officielle | 44 Ko, **non-Git** : uniquement `supabase/.temp/` (9 fichiers de métadonnées CLI + 1 `.DS_Store`), projet **Staging** `yocufscgninxiihwiepa` | `…/auto-plus/worktrees/swift-orchid/supabase/.temp/` (déjà ignoré par `.gitignore`) | **Procédure de regroupement préparée** (§14.5) — **exécutée ? NON** |
| D2 | `/Users/hind/Documents/Default Project/Project/auto-plus/` | **AUTO DYALI** — racine concurrente vide | **0 fichier** : 4 répertoires vides (`auto-plus/`, `src/`, `src/app/`, `src/app/mot-de-passe-oublie`), **non-Git**, aucune référence outil | archive ou suppression après confirmation explicite | **Signalé — aucune action** (§14.6) |
| D3 | `~/.local/share/auto-dyali/` | **AUTO DYALI** — caches/sauvegardes | 262 Mo, contenu **RM-GV5** (`gv5-audit-20261125`, `gv5-reprise-20261125-1309`, backups Supabase Prod) | conservation en tant qu'archives RM-GV5 | **Hors périmètre AUTO_D** — non touché |
| D4 | `~/.config/auto-dyali/` | AUTO DYALI — configuration | **vide** | sans objet | aucune action |
| D5 | `~/.local/share/opencode/worktree/20cec8/{crisp-garden,quiet-moon}` | **DAR-MAROC** (≠ AUTO DYALI) | worktrees Git du dépôt `dar-maroc-audit` (`dar-maroc/dar-maroc.github.io`), detached @ `6fbdce4`, 0 modification | gestion par le chantier DAR-MAROC | **Hors périmètre — non touché, non mélangé** |
| D6 | `~/.local/share/opencode/worktree/2bd38f/` | résidu de session | vide (0 octet) | sans objet | aucune action |
| D7 | `~/gv5-private/` | **GV5 privé** | certificats, secrets, sauvegardes | **rester hors Git et hors livrables publics** | non ouvert en écriture |
| D8 | `…/auto-plus/archives/` | archives du dépôt principal | `fragment-auto-plus-20261116` (76 Ko), `preuves-b02-b03-20261211` (184 Ko), `preuves-section52` (12 Ko) | **conservées** (instruction : conserver les archives existantes) | aucune action |

> **Aucun second dossier racine concurrent n'a été créé.**
> Les seuls dossiers AUTO DYALI hors `auto-plus/` sont **D1** (métadonnées CLI
> Staging, 44 Ko) et **D2** (vide) : tous deux sont inoffensifs et leur
> destination est documentée ci-dessus, **en attente d'un accord explicite**
> avant tout déplacement.

### 14.4 Périmètre AUTO_D respecté

| Contrainte | État |
|---|---|
| `docs/sessions/session-2/gv5-97/` (RM-GV5) | **intact**, non modifié, non commité |
| Branches et commits validés | **inchangés** (`main` = `f74af4b`, `feature/auto-d-b02-b03-refund-securise` = `51688f4`) |
| Secrets / certificats GV5 | hors Git, hors livrables publics |
| Aucun commit, push, merge, déploiement, déplacement de dossier | **respecté** |

### 14.5 D1 — examen détaillé et procédure de regroupement (**préparée, non exécutée**)

#### 14.5.1 Contenu exact de D1 (relevé du 11/12/2026)

| Fichier | Taille | Contenu | SHA-256 (8 premiers) |
|---|---|---|---|
| `.DS_Store` | 6 148 o | métadonnées Finder | `1feb3335` |
| `supabase/.temp/cli-latest` | 6 o | `v3.3.0` (version de la CLI) | `445c1ee0` |
| `supabase/.temp/postgres-version` | 11 o | `17.12.0.000` | `feacc139` |
| `supabase/.temp/pooler-url` | 92 o | `postgresql://postgres.yocufscgninxiihwiepa@aws-0-eu-west-1.pooler.supabase.com:5432/postgres` (**sans mot de passe**) | `191f7120` |
| `supabase/.temp/storage-migration` | 38 o | `revoke-extra-lifecycle-postgres-grants` | `bb472f31` |
| `supabase/.temp/gotrue-version` | 8 o | `v2.198.0` | `04daba1c` |
| `supabase/.temp/linked-project.json` | 142 o | `{"ref":"yocufscgninxiihwiepa","name":"auto-dyali-staging",…}` | `91d2470b` |
| `supabase/.temp/project-ref` | 20 o | `yocufscgninxiihwiepa` (**Staging**) | `724658a1` |
| `supabase/.temp/rest-version` | 6 o | `v14.18` | `6e0ed20f` |
| `supabase/.temp/storage-version` | 7 o | `v1.96.4` | `967dac53` |

> **Aucun secret** : scan de motifs `password|secret|token|api_key|bearer|JWT`
> ⇒ **0 occurrence**. Le `pooler-url` ne contient que l'**utilisateur**, jamais
> le mot de passe. D1 est donc un **état local de CLI**, sans valeur
> sensible.

#### 14.5.2 État de la CLI et de la liaison

| Contrôle | Résultat |
|---|---|
| Binaire `supabase` dans le `PATH` | ❌ **absent** |
| Processus `supabase` en cours | ❌ **aucun** |
| Dernière écriture dans D1 | **23/11/2026 23:07** (18 jours avant le relevé) ⇒ CLI **inactive** |
| Liaison du **worktree AUTO_D** (`swift-orchid/supabase/.temp`) | ❌ **inexistante** (CLI non liée dans ce worktree) |
| Liaison du **dépôt principal** (`auto-plus/supabase/.temp`) | ✅ `project-ref = nxmsqqoflskfajqrqddw` (**Production**) — **non touchée** |
| `.gitignore` du dépôt | `supabase/.temp/` (ligne 61) ⇒ un `.temp` créé dans le worktree est **ignoré par Git** |

> **Conséquence importante** : la liaison **Production** du dépôt principal
> (RM-GV5) reste **intacte et séparée**. Le regroupement de D1 ne la touche
> pas : il crée une liaison **Staging** propre au worktree AUTO_D.

#### 14.5.3 Procédure de regroupement (**PRÉPARÉE — À N'EXÉCUTER QU'AVEC ACCORD**)

> ⚠ Aucune commande de cette procédure n'a été exécutée. Elle est en 4 étapes,
> toutes **locales**, et **réversible**.

```bash
# ── 0. Préconditions (à vérifier juste avant) ───────────────────────────────
#    a) aucun processus supabase ; b) D1 inchangé ; c) accord du propriétaire.
ps aux | grep -i '[s]upabase' || echo "CLI inactive"
shasum -a 256 ~/Documents/auto-dyali/supabase/.temp/*

# ── 1. COPIE (jamais « mv ») vers le worktree AUTO_D ────────────────────────
WT="/Users/hind/Documents/Default Project/auto-plus/worktrees/swift-orchid"
mkdir -p "$WT/supabase/.temp"
cp -p ~/Documents/auto-dyali/supabase/.temp/. "$WT/supabase/.temp/"

# ── 2. Contrôle d'intégrité : les 9 empreintes doivent être identiques ─────
shasum -a 256 "$WT"/supabase/.temp/*

# ── 3. Vérification que Git n'en voit rien (ignoré) + liaison Production intacte
cd "$WT" && git status --short supabase/.temp/     # attendu : aucune sortie
cat "/Users/hind/Documents/Default Project/auto-plus/supabase/.temp/project-ref"
# attendu : nxmsqqoflskfajqrqddw   (dépôt principal NON modifié)

# ── 4. Optionnel : archiving de D1 (déplacement UNIQUE, à la fin seulement) ─
#    mv ~/Documents/auto-dyali ~/Documents/auto-dyali.regrouped-20261211
```

| Étape | Action | Réversibilité |
|---|---|---|
| 1 | **Copier** (pas déplacer) les 9 fichiers vers `…/swift-orchid/supabase/.temp/` | suppression du dossier copié |
| 2 | Comparer les 9 SHA-256 | — |
| 3 | Vérifier `git status` (rien) et la liaison Production du dépôt principal (inchangée) | — |
| 4 | **Déplacer** D1 en archive datée — **seulement si** le propriétaire le demande | déplacement inverse |

> **Pourquoi une copie et pas un déplacement** : D1 est un état de CLI
> potentiellement **récupéré par une session encore ouverte** ; une copie est
> sans risque, et l'archivage (étape 4) ne se fait qu'après contrôle.
> Le dossier `supabase/.temp/` est **ignoré par Git** : le regroupement
> n'introduit **aucun fichier dans le paquet AUTO_D** (§15).

### 14.6 D2 — confirmation de vacuité (11/12/2026)

| Contrôle | Résultat |
|---|---|
| Nombre de **fichiers** (récursif, fichiers cachés inclus) | **0** |
| Arborescence | 4 répertoires vides : `auto-plus/` → `src/` → `src/app/` → `src/app/mot-de-passe-oublie/` |
| Taille totale | **0 octet** (constat inchangé depuis le 10/11/2026) |
| Référence Git (`.git`, `.gitmodules`, worktree) | ❌ **aucune** |
| Référence dans les configurations d'outils (`~/.config`, `~/.local/share/opencode`, `.git/config` du dépôt) | ❌ **aucune** — les seules occurrences sont le **journal interne** d'OpenCode (historique de commandes), sans effet |
| Lien symbolique / point de montage | ❌ aucun |
| Contenu applicatif, code, configuration ou donnée | ❌ **rien** |

> **Conclusion** : D2 est un **squelette de répertoires vide**, sans valeur et
> sans référence : il n'a jamais contenu de dépôt Git. **Il n'est pas
> supprimé** (accord requis) ; sa destination reste « archive ou
> suppression, à l'accord du propriétaire ». Son maintien ne bloque rien.

---

## 15. PAQUET AUTO_D NON COMMITÉ — LISTE EXACTE (16 fichiers)

> Relevé du **11/12/2026**, worktree `…/auto-plus/worktrees/swift-orchid`,
> branche `main` @ `f74af4b`. **Aucun commit, push, merge ou déploiement
> n'a été effectué.**

### 15.1 Les 16 fichiers

| # | Statut | SHA-256 | Fichier | Rôle |
|---|---|---|---|---|
| 1 | `M` | *(auto-référentiel)* | `docs/sessions/session-2/auto-d/AUTO_D_TESTS_INTEGRATION_P05_P07.md` | **ce dossier** — dossier consolidé (auto-référentiel : relever après la dernière écriture) |
| 2 | `??` | `f5447e94b5d4e705c5ef901d76145ec68b09d9642ecdabbcfe4a9b0ba9560055` | `docs/sessions/session-2/auto-d/AUTO_D_PRODUCTION_B02_B03_DOSSIER_INTERVENTION.md` | dossier d'intervention Production (prêt à exécuter, non appliqué) |
| 3 | `??` | `e5017756f3cb1db74de9f7abb7da7a2b5ba8a5133c55701d5bfa523475da9458` | `docs/sessions/session-2/auto-d/AUTO_D_PROCEDURE_COMPTES_TEST_STAGING.md` | procédure des 2 comptes de test Staging (sans secret) |
| 4 | `??` | `5dfc2ab3d040c8b14eee8b57ddc33be230ab9ad62ca0942d33114d8446f61aad` | `docs/sessions/session-2/auto-d/AUTO_D_ANOMALIE_DECREMENT_PRODUCT_STOCK.md` | fiche d'anomalie **séparée** (`decrement_product_stock`, hors paquet) |
| 5 | `??` | `f0d1241d44a1d6e8dca226083d4d145756b58483f6b5ede7dab6c7c2028871e5` | `supabase/migrations/20261211091600_audit_log_delete_guard.sql` | **B-02bis** — policy RESTRICTIVE DELETE sur `audit_log` |
| 6 | `??` | `77857bc5371a01963846a76ef9d7f7d2593d3a466e5f6cc95c38bd3e5aff6b95` | `supabase/rollbacks/auto-d/20261211091600_audit_log_delete_guard.sql` | rollback B-02bis |
| 7 | `M` | `d3c7f1cb35bc641698d8e45349533c0be04dbc453f27bc7b5abb84871f28dae8` | `supabase/rollbacks/auto-d/20261211091500_products_stock_numeric.sql` | rollback B-03 **durci** (refus sans table de sauvegarde + contrôle de dérive) |
| 8 | `??` | `0f5cf9371b614284148126c68314c9615bca974f28a52e18b594c52f4b8e76ac` | `scripts/psql-write-production.sh` | canal d'écriture **Production** (refus, `--check`, assertions, empreinte invariante de type) |
| 9 | `??` | `33c306b1591052eec16c43093def4e8f8c8cfc1c730eed409ad7f5d714589035` | `scripts/pos-contract-production-readonly.sql` | précontrôles Production (empreinte **invariante de type**) |
| 10 | `??` | `81f1dbd5d60f46640e2ce91edfaf7315a6a76b7a14cb37982321008d6c622d8f` | `supabase/verification/auto-d/production/20261211_avant_B02_B02bis_B03_production.txt` | relevé **READ ONLY** de référence Production (avant intervention) |
| 11 | `??` | `39298b764d372fa01528193c65f1f4a2095be8c7da45dc0ceaa859d690f18ef0` | `scripts/test-audit-log-delete-guard-local.mjs` | preuve B-02bis (6 phases — **29/29**) |
| 12 | `??` | `0e9b569302871f5ab3472e9eb344544cc649c90eb75b738edb9868555cf48875` | `supabase/apply/0034_PLAN_COMPTES_TEST_STAGING.sql` | création idempotente des 2 comptes Staging (aucun secret) |
| 13 | `??` | `682bfbfad1e5c89254d9cb572f7a245ec9bde5dd3dd4fca6c454e744d6e22061` | `supabase/apply/0035_NETTOYAGE_COMPTES_TEST_STAGING.sql` | nettoyage complet des comptes et fixtures Staging |
| 14 | `M` | `76452862e15da5833b340936fe708f927035b14c3a2e0c0a5fed2eed16df646b` | `scripts/pos-local-pg-bootstrap.sql` | socle `auth` local aligné Supabase (validation de la procédure de comptes) |
| 15 | `M` | `54f01120ed9d692854420d02ae76ee9a80ed6261a957fac18b5218f5e77d0eb9` | `scripts/psql-write-staging.sh` | canal d'écriture **Staging** (liste blanche élargie à B-02bis) |
| 16 | `M` | `4d5734356d4adb41f84bbf890015db61bc239c86d752486edeb5631f970aaeff` | `scripts/test-pos-return-local.sh` | pilote de la matrice locale A/B/C (rejouée après les corrections) |

**Récapitulatif** : **5 modifiés** (`M`) + **11 ajoutés** (`??`) = **16 fichiers AUTO_D**.

> **Complément du 11/12/2026** — le correctif « double menu Super Admin »
> (§14 du rapport final) a ajouté **4 fichiers modifiés** :
> `docs/sessions/session-2/auto-d/AUTO_D_RAPPORT_FINAL.md`,
> `scripts/test-shell-pages.mjs`,
> `src/app/super-admin/souscription/page.tsx`,
> `src/components/subscription-studio.tsx`.
> Les **3 fichiers UI/test** sont **commités et déployés** (`6fd2936`) ;
> le paquet **non commité** courant compte donc **17 fichiers**
> (6 `M` + 11 `??`, dont les 2 documents). Les SHA de la présente table
> restent ceux du paquet B-02/B-02bis/B-03 (inchangés).

> La ligne 1 est **auto-référentielle** : ce document ne peut pas contenir
> sa propre empreinte (l'écrire modifierait le fichier). La commande ci-dessous
> donne la valeur **exacte à l'instant T** pour les 16 fichiers — et garantit
> qu'aucune dérive n'est introduite avant commit.
>
> ```bash
> cd "/Users/hind/Documents/Default Project/auto-plus/worktrees/swift-orchid"
> { git diff --name-only; git ls-files --others --exclude-standard \
>     | grep -v '^docs/sessions/session-2/gv5-97/'; } | sort -u \
>   | while read -r f; do shasum -a 256 "$f"; done
> ```

### 15.2 Exclusion du chantier RM-GV5 — preuve

| Contrôle | Résultat |
|---|---|
| Le dossier `docs/sessions/session-2/gv5-97/` est-il dans la liste ? | ❌ **NON** — filtré explicitement (il est non suivi, donc absent de `git diff`) |
| Fichiers du paquet contenant du **code** GV5 ? | ❌ **aucun** |
| Fichiers du paquet contenant l'**établissement** RM-GV5 (`c396fd8b-…`)? | ❌ **aucun** |
| Occurrences de « GV5 » dans le paquet | **2 fichiers, 13 occurrences — toutes des mentions d'EXCLUSION** (constat « RM-GV5 non touché », inventaire de l'organisation, divergence de version de `admin_purge_establishment` entre le dépôt et Production). **Aucune décision, aucun code, aucune donnée GV5.** |
| Le dépôt principal (RM-GV5, `gv5-107-prod-final`) est-il modifié ? | ❌ **NON** — 169 fichiers modifiés **préservés tels quels**, aucun touché par AUTO_D |
| `~/gv5-private/` | ❌ **non ouvert** en écriture |

### 15.3 Plan de commit **proposé** (non exécuté — nécessite un GO)

| Lot | Fichiers | Message proposé |
|---|---|---|
| **1 — code & migrations** | #5, #6, #7, #8, #9, #11, #12, #13, #14, #15, #16 | `feat(auto-d): B-02bis (garde d'audit) + canal d'écriture Production durci + comptes de test Staging` |
| **2 — documentation & preuves** | #1, #2, #3, #4, #10 | `docs(auto-d): dossier d'intervention Production, procédure Staging, fiche d'anomalie et organisation` |

> **Aucun de ces commits n'a été créé.** Ils sont proposés pour que le
> propriétaire n'ait qu'un GO à donner le moment venu.

---

## 16. VERDICT PAR ENVIRONNEMENT

| Environnement | Ce qui est en place | Verdict | Autorisation requise pour la suite |
|---|---|---|---|
| **Local** (PostgreSQL 18) | Matrice A/B/C **69/69 · 63/63 · 69/69** · B-02bis **29/29** · cycle B-03 complet (rollback + ré-application, empreinte invariante) | 🟢 **GO** — preuve locale complète et rejouée | aucune |
| **Site public** (`auto-dyali.github.io`) | `main` = `f74af4b`, runs `48807133335` ✅ et `48809344088` ✅ | 🟢 **GO** — code B-02 vérifié dans le bundle | aucune |
| **Staging** | B-02 + B-03 appliqués ; **B-02bis NON appliqué** ; migrations POS `0021`/`0025`/`0044` absentes | 🟡 **GO PARTIEL** — l'existant est conforme ; B-02bis et le parcours UI complet restent à faire | **GO d'écriture Staging** (2 actions distinctes) |
| **Staging — tests IT-01→IT-11** | harnais prêt, comptes prêts à créer, procédure d'obtention des 4 variables prête (§5.1 de la procédure) | 🔴 **NO-GO d'exécution** — bloqué par l'absence des 4 variables | variables fournies par le propriétaire (**L2**) |
| **Production** | paquet B-02 + B-02bis + B-03 **complet et vérifié**, dossier prêt à exécuter, canal durci, **aucune écriture faite** | 🔴 **NO-GO d'exécution** — la faille B-02 et l'effacement de trace restent ouverts | **GO d'écriture Production** explicite |
| **RM-GV5** | dépôt principal intact (169 modifiés préservés), dossier `gv5-97` non touché, `~/gv5-private/` fermé | 🟢 **HORS PÉRIMÈTRE** — aucune action AUTO_D | aucune |

---

## 17. RAPPORT FINAL CONSOLIDÉ — SYNTHÈSE EXÉECUTIVE

> **Phase AUTO_D — état au 11/12/2026.**
> **0 écriture Production · 0 commit · 0 push · 0 merge · 0 déplacement ·
> 0 suppression de dossier.**
> Les seules écritures distantes de la séquence restent les **2 migrations
> B-02 et B-03 sur Staging**, appliquées le 11/12 **après GO explicite**
> (§11.3, §11.5).

### 17.1 Organisation finale et dossiers à traiter

| Élément | État | Suite |
|---|---|---|
| **Racine officielle** | `/Users/hind/Documents/Default Project/auto-plus/` — **unique** | aucune |
| **Worktrees Git** | **5 conservés**, aucun supprimé, aucun re-pointé par AUTO_D | aucune |
| **D1** `~/Documents/auto-dyali/` (métadonnées CLI Staging, 10 fichiers, **0 secret**) | **non déplacé** — procédure de **copie** prête (§14.5) | accord explicite du propriétaire |
| **D2** `~/Documents/Default Project/Project/auto-plus/` (4 répertoires, **0 fichier**, 0 octet, aucune référence Git/outil) | **non supprimé** — orphelin confirmé (§14.6) | accord explicite du propriétaire |
| **D3** `~/.local/share/auto-dyali/` (262 Mo, archives RM-GV5) | hors périmètre | aucune |
| **D5** worktrees OpenCode `20cec8/*` | **DAR-MAROC**, hors périmètre — non mélangé | aucune |
| **D7** `~/gv5-private/` | fermé (non ouvert en écriture) | aucune |
| **D8** `…/auto-plus/archives/` (3 archives) | **conservées** | aucune |

### 17.2 État fichiers et worktrees

| Contrôle | Résultat |
|---|---|
| Worktree AUTO_D (`swift-orchid`) | branche `main` @ `6fd2936` (= `origin/main`) |
| Paquet AUTO_D non commité | **17 fichiers** = **6 modifiés** + **11 ajoutés** — statut + SHA-256 en §15.1 ; le **correctif double menu Super Admin** (3 fichiers UI/test) est **commité et déployé** (`6fd2936`, run `48897172596`) |
| Dépôt principal (RM-GV5) | `gv5-107-prod-final` @ `437d994` — **169 modifiés préservés**, **aucun touché** |
| Dossier `docs/sessions/session-2/gv5-97/` | non suivi, **intact**, **exclu** du paquet (preuve §15.2) |
| Branches / commits validés | **inchangés** (seule `auto-dyali-phase2` a été re-pointée par une action **externe** à cette session — consignée §14.2, **non touchée**) |
| Plan de commit | §15.3 — **2 lots proposés, aucun commit créé** |

### 17.3 Preuves de sécurité et de cohérence

| Domaine | Preuve | Résultat |
|---|---|---|
| B-02 (contrôle de rôle serveur) | matrice locale A/B/C | **69/69 · 63/63 · 69/69** |
| B-02bis (traçabilité d'audit) | harnais 6 phases | **29/29** |
| B-03 (type de stock) | cycle complet `integer → numeric → integer → numeric` | **empreinte invariante** `062aa995…` (local) · **0 produit modifié** |
| Rollback B-03 **durci** | exécution **réelle** en local | table de sauvegarde **conservée** (19 lignes), **0 écart** produit |
| Audit de sécurité du paquet | 2ᵉ passe | **6 défauts trouvés et corrigés** (§13.7) |
| Anti-double-application | `--check` local (déjà migré) | **REFUS ×3**, code 3 |
| Anti-double-application | `--check` Production | **PRÊT ×3** (lecture seule) |
| État illisible | port fermé | **REFUS** explicite (« la lecture de l'état a ÉCHOUÉ ») — pas de refus trompeur |
| Intégrité du dossier Production | 14 SHA-256 + 3 SQL embarqués | **14/14 conformes**, **3/3 byte-identiques** |
| Non-régression applicative | `npm test` / `tsc` / `eslint` | **232/232** · **0 erreur** · **0 erreur** (warnings préexistants) |
| Production intacte | relevé final en lecture seule | `refund_pos_sale`=0 · guards=0 · `stock`=**integer** · **15 produits / 133** · empreinte **`c32f7b6c2b23cd06d0165cca12327727`** (inchangée) |
| Exposition audit Production | comptage corrigé `polcmd IN ('d','*')` | **2 policies permissives DELETE** (`saas_admin_all_audit_log` + `tenant_isolation`) — l'écart est **réel et mesuré** |
| Secrets | scan + redaction | **0 secret** dans les livrables ; secret lu depuis `~/.pgpass`, **jamais affiché** |

### 17.4 Procédure des tests Staging (prête, non exécutée)

1. **Obtenir les 4 variables** (`TEST_MANAGER_EMAIL/PASSWORD`, `TEST_EMPLOYEE_EMAIL/PASSWORD`) — procédure sécurisée en 10 étapes : génération locale, fichier `~/auto_d_test_accounts.local.sql` en `600` **hors dépôt**, injection en shell sans historique, destruction après nettoyage (procédure §5.1).
2. **Vérifier les prérequis POS** `0021` / `0025` / `0044` — inventaire fait en lecture seule (§2bis de la procédure) : `0021` et `0025` **applicables**, `0044` **déconseillée en l'état** (V4 : `updated_at` inexistant).
3. **Créer les 2 comptes** (tableau de bord + plan `0034`, idempotent, sans secret).
4. **Jouer IT-01 → IT-11** dans l'**ordre exact** documenté (§7.1 de la procédure) : IT-01 → IT-10 (manager) puis IT-11 (employé) puis cohérence globale puis nettoyage.
5. **Décider** selon la grille (§7.2) : `0 échec` + code 0 ⇒ **IT-01 → IT-11 validés en conditions réelles**.

### 17.5 Risques ouverts

| ID | Risque | Sévérité | État |
|---|---|---|---|
| **R2** | IT-01 → IT-11 **non joués sur Staging** (4 variables absentes) | 🔴 Haute | **ouvert** — procédure prête |
| **R1** | **Faille B-02 ouverte en Production** (repli client ≠ fermeture API) | 🔴 Haute | **ouvert** — dossier prêt, en attente de GO |
| **R4** | **Dérive de stock fractionnaire en Production** (`stock` = `integer`) | 🔴 Haute | **ouvert** — B-03 prêt |
| **R-B02bis** | **Trace d'audit effaçable en Production** (2 policies permissives DELETE) | 🔴 Haute | **ouvert** — B-02bis prêt |
| **R-B02bis-Stg** | **B-02bis non appliqué sur Staging** (parité) | 🟠 Moyenne | **ouvert** — GO Staging distinct |
| **R-UIPOS** | Migrations POS `0021`/`0025`/`0044` absentes de Staging ⇒ **parcours UI complet non jouable** | 🟠 Moyenne | hors périmètre AUTO_D |
| **R-B05** | Le dépôt n'est pas la source de vérité du schéma (dérive entre dépôt et bases) | 🟠 Moyenne | hors périmètre — chaque migration vérifiée sur la cible |
| **R-DEC** | `decrement_product_stock` cassée (colonne `updated_at` absente) | 🟠 Moyenne | **hors paquet** — fiche d'anomalie séparée, **non corrigée** |
| **R-RO** | `scripts/psql-readonly.sh` : redaction `sed` fragile | 🟡 Faible | **latent** (le secret en vigueur ne contient aucun caractère à risque) — hors paquet |
| **R-SHELL-SA** | Double menu latéral **Super Admin** sur `/super-admin/souscription/` | 🟡 Faible | ✅ **RÉSOLU** — correctif commité `6fd2936` et déployé (run `48897172596`, bundle vérifié : un seul `ModulePage`) |

### 17.6 Actions nécessitant une autorisation explicite

| # | Action | Autorisation | Statut |
|---|---|---|---|
| 1 | Fournir les 4 variables de test Staging | — (levier **L2**) | ⏳ bloquant |
| 2 | Créer les 2 comptes Staging + jouer IT-01 → IT-11 + nettoyer | GO d'écriture **Staging** | ⏳ |
| 3 | Appliquer **B-02bis** sur Staging | GO d'écriture **Staging** (distinct) | ⏳ |
| 4 | Appliquer `0021` / `0025` (et `0044`) sur Staging | GO d'écriture **Staging** (distinct) | ⏳ hors périmètre |
| 5 | Appliquer **B-02 + B-02bis + B-03** sur Production + contrôles | GO d'écriture **Production** (levier **L4**) | ⏳ dossier prêt |
| 6 | Ouvrir le chantier `decrement_product_stock` | GO d'écriture **distinct** | ⏳ hors paquet |
| 7 | Exécuter le regroupement **D1** (copie) | accord explicite | ⏳ rien déplacé |
| 8 | Trancher le sort de **D2** | accord explicite | ⏳ rien supprimé |
| 9 | Commiter le paquet AUTO_D (16 fichiers, 2 lots) | accord explicite | ⏳ aucun commit |
| 10 | Durcir `scripts/psql-readonly.sh` | — | ⏳ hors paquet |

### 17.7 Verdict par environnement

| Environnement | Verdict | Fondement |
|---|---|---|
| 🟢 **Local** | **GO** | preuve complète et rejouée (69/69 ×3, 29/29, cycle B-03, 232/232) |
| 🟢 **Site public** | **GO** | `main` = `6fd2936`, run `48897172596` ✅, bundle `souscription` vérifié (un seul `ModulePage`) |
| 🟡 **Staging** | **GO PARTIEL** | B-02 + B-03 conformes ; B-02bis et parcours UI complet à faire (2 GO distincts) |
| 🔴 **Staging — IT-01→IT-11** | **NO-GO d'exécution** | bloqué par l'absence des 4 variables (procédure prête) |
| 🔴 **Production** | **NO-GO d'exécution** | paquet complet et vérifié, **aucune écriture** ; la faille B-02, l'effacement de trace et la dérive de stock restent **ouverts** tant que le GO n'est pas donné |
| 🟢 **RM-GV5** | **HORS PÉRIMÈTRE** | dépôt intact (169 modifiés préservés), `gv5-97` non touché, `~/gv5-private/` fermé |

### 17.8 Verdict global

> ### 🟡 **CHANTIER AUTO_D NON CLÔTURÉ — PRÊT POUR DÉCISION**
>
> - **Ce qui est acquis et vérifié** : le paquet B-02 / B-02bis / B-03 est
>   **complet, durci et rejoué** ; l'organisation du dépôt est **normée** ;
>   la procédure Staging est **opérationnelle** ; le paquet AUTO_D non commité
>   (**17 fichiers**) est **inventorié et empreinté** ; le correctif
>   « double menu Super Admin » est **déployé** (`6fd2936`, run `48897172596`)
>   et couvert par 6 tests (§14 du rapport final).
> - **Ce qui reste ouvert, par nature** : tout ce qui exige une autorisation
>   (Production, Staging, D1, D2, commit) et tout ce qui exige des
>   identifiants que **seul le propriétaire peut fournir** (4 variables).
> - **Aucune action bloquante ne peut être levée par un agent** : chacune
>   est explicitement listée en §17.6 avec son autorisation requise.
>
> **Prochaine action unique recommandée** : donner le **GO d'écriture
> Staging** (création des comptes + IT-01 → IT-11 + B-02bis) ou le **GO
> d'écriture Production** (paquet B-02 + B-02bis + B-03), en partant du
> dossier `AUTO_D_PRODUCTION_B02_B03_DOSSIER_INTERVENTION.md` (§7) et du
> mode `--check` (lecture seule) qui doit précéder chaque étape.
