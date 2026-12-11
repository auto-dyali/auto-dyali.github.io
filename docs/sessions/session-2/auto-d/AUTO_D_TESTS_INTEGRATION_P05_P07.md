# AUTO D — DOSSIER CONSOLIDÉ : TESTS D'INTÉGRATION IT-01→IT-11, CORRECTION B-02, VERDICT B-03

**Date** : 11 décembre 2026 — **GO exécuté** (voir §12)
**Session** : 2 — AUTO_D (continuation après fusion P-01→P-07 et correctif double menu)
**`main`** : `bdee343` — *Merge AUTO_D B-02/B-03 (garde-fou serveur du remboursement) dans main* (= `origin/main`)
**Branche de phase** : `feature/auto-d-b02-b03-refund-securise` = `51688f4` (conservée, entièrement fusionnée dans `main`)
**Branche AUTO_D d'origine** : `auto-d-dashboard-amelioration` = `4446223` (conservée, intacte)
**Déploiement en ligne** : run GitHub Actions `48807133335` ✅ (sha `bdee343`) — site https://auto-dyali.github.io/
**Staging** : migrations B-02 **et** B-03 **appliquées** le 11/12/2026 (§12)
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
| 4 | **Fusion + déploiement** | ✅ **FAIT** — `main` = `bdee343`, run `48807133335` ✅, code B-02 vérifié dans le bundle en ligne | §12 |
| 5 | **Exécution app-level sur Staging** | 🔴 **TOUJOURS BLOQUÉE** — 4 variables manquantes | Aucun identifiant Manager/employee Staging n'est disponible (§6.2) |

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
> | **L4** | **Migration B-02 sur Production** | Propriétaire / DBA | La Production n'a **pas** été écrite (interdiction explicite) : elle fonctionne encore via le repli client, et **la faille B-02 y reste ouverte** jusqu'à application de la même migration |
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
| B-03 : **ne pas modifier le schéma sans autorisation** | ✅ aucun `ALTER TABLE` distant ; le plan est dans `supabase/apply/` (non auto-appliqué) | §7 |
| Aucun `--allow-production` | ✅ jamais utilisé ; le harnais refuse Production sans ce drapeau | §4.4 |
| Aucune écriture Supabase Production | ✅ canal pooler + `BEGIN READ ONLY`, enforcement prouvé | §3.2 |
| Aucune migration ni modification de données distantes | ✅ **0 écriture distante** sur Staging comme Production | §9 |
| Aucun nouveau déploiement | ✅ aucun workflow déclenché | §9 |
| RM-GV5 non touché | ✅ aucun fichier `gv5-97` modifié ; établissement `c396fd8b…` exclu | §9 |

---

## 3. ÉTAT VÉRIFIÉ

### 3.1 Git

| Élément | Valeur |
|---|---|
| `main` | `bdee343` — *Merge AUTO_D B-02/B-03 (garde-fou serveur du remboursement) dans main* |
| `origin/main` | `bdee343` (identique) |
| `auto-d-dashboard-amelioration` | `4446223` (conservée, non modifiée par cette séquence) |
| **Branche de phase** | `feature/auto-d-b02-b03-refund-securise` ← `936f927` (+1 898 lignes / −31, 15 fichiers) |
| Déploiement | run `48807133335` ✅ (sha `bdee343`) — site https://auto-dyali.github.io/ |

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

### 10.2 Dossier

| Livrable | Chemin |
|---|---|
| **Ce dossier (livrable unique)** | `docs/sessions/session-2/auto-d/AUTO_D_TESTS_INTEGRATION_P05_P07.md` |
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
```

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

| # | Action | Autorisation requise | Responsable |
|---|---|---|---|
| 1 | Fournir `TEST_MANAGER_*` et `TEST_EMPLOYEE_*` de **Staging** | — (levier **L2**) | Propriétaire / MOA |
| 2 | Exécuter IT-01→IT-11 sur Staging (`--execute --go --allow-host=…`) | inclus dans le GO déjà donné | MOA |
| 3 | Appliquer la migration B-02 sur **Production** (fermeture de la faille) | **GO d'écriture Production** (levier **L4**) | Propriétaire / DBA |
| 4 | Appliquer la migration B-03 sur **Production** (cohérence du type de stock) | inclus dans le même GO | Propriétaire / DBA |
| 5 | Vérifier Production après migration (ACL, policies, type) | inclus dans le même GO | DBA |

> Le site public est sur `bdee343` (run `48807133335`). Staging est dans
> l'état cible B-02 + B-03. La Production fonctionne via le repli client
> (sans régression) mais **sa faille B-02 reste ouverte** jusqu'à
> l'action 3.
