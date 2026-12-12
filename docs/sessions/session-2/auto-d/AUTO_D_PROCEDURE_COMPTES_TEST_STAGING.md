# AUTO D — Procédure de création des 2 comptes de test STAGING (Manager + Employee)

> **Périmètre strict** : projet **Staging** `yocufscgninxiihwiepa` uniquement.
> Aucun compte ne doit être créé en **Production** (`nxmsqqoflskfajqrqddw`).
> Aucun mot de passe ne figure dans ce document, dans le dépôt ou dans un rapport.

---

## 1. POURQUOI CES COMPTES SONT NÉCESSAIRES

Les tests **IT-01 → IT-11** n'ont jamais été joués **en conditions réelles** sur
Staging : le harnais (`scripts/test-pos-return-integration.mjs`) exerce le **vrai
code applicatif** (`retournerVente` de
`src/modules/new-pos/services/sales.service.ts`) et exige une **vraie session
Supabase Auth** avec deux rôles distincts :

| Compte | Rôle `profiles.role` | Ce qu'il prouve |
|---|---|---|
| **Manager de test** | `manager` | IT-01 → IT-10 : le remboursement fonctionne et journalise le motif (F-02). |
| **Employé de test** | `employee` | IT-11 : le remboursement est **refusé côté serveur** et le contournement par écriture directe (API REST) est **fermé**. |

Les deux comptes doivent être rattachés au **même établissement de test** :
le contrôle d'établissement (`current_establishment_id()`) doit être satisfait,
sinon IT-11 mesurerait un refus d'établissement et non un refus de rôle — la
preuve serait fausse.

> **Rappel de statut** : la preuve **locale** (PostgreSQL 18, migrations du
> dépôt, double client Supabase-compatible) est complète et verte
> (A 69/69 · B 63/63 · C 69/69 + B-02bis 29/29). Elle **ne vaut pas** validation
> Staging : IT-01 → IT-11 restent **NON VALIDÉS EN CONDITIONS RÉELLES** tant que
> cette procédure n'est pas exécutée.

---

## 2. PRÉREQUIS (contrôlés en lecture seule le 11/12/2026)

| Prérequis | État Staging | Conséquence |
|---|---|---|
| Migration B-02 (`refund_pos_sale` + 6 policies restrictives) | ✅ appliquée | `refund_pos_sale` est disponible et `IT-11` peut mesurer un refus `42501`. |
| Migration B-03 (`products.stock` → `numeric(12,2)`) | ✅ appliquée | `IT-08` ne mesurera pas de dérive (`numeric` ⇒ quantité exacte). |
| Table `supabase_migrations.schema_migrations` | ✅ présente (66 lignes) | Le suivi des migrations existe sur Staging. |
| RLS actif sur `sales`, `sale_items`, `payments`, `stock_movements`, `products`, `audit_log` | ✅ | Les policies restrictives sont bien évaluées. |
| `auth.users` / `auth.identities` | ✅ présents, **aucun trigger** sur `auth.users` | Le profil applicatif doit être créé explicitement (fait par le plan). |
| Rôle `employee` existant | ⚠ **0 profil `employee`** en base | Le plan en crée un. |
| `create_pos_sale_v2` / `create_pos_sale` / `decrement_product_stock` | ❌ **absentes** | Voir §2.1 — impact limité au parcours UI. |

### 2.1 Conséquence de l'absence des RPC de vente sur Staging

Le registre de migrations de Staging (`supabase_migrations.schema_migrations`,
66 lignes) **ne contient ni `0021_mini_pos`, ni `0025_pos_core`, ni
`0044_contacts_et_stock_atomique`** : les RPC de création de vente
(`create_pos_sale_v2`, `create_pos_sale`) et `decrement_product_stock` **n'existent
pas sur Staging**, alors qu'elles existent en Production.

Conséquences exactes :

- ✅ **Le harnais IT-01 → IT-11 n'est PAS bloqué** : il crée ses fixtures par
  écriture directe (PostgREST) avec le compte manager, puis appelle
  `refund_pos_sale` — jamais `create_pos_sale_v2`.
- ⚠️ **Le parcours utilisateur complet dans l'UI POS n'est PAS jouable sur
  Staging** : la création d'une vente depuis le POS échoue avec `PGRST202`
  (« la fonction create_pos_sale n'est pas déployée »), message déjà prévu par
  `src/modules/new-pos/hooks/use-pos.ts`.
- ➜ Pour un jour où l'on voudra rejouer le **parcours UI complet** sur Staging,
  il faudra appliquer `0021_mini_pos` + `0025_pos_core` (+ `0044_…`) **sur
  Staging** — opération **DDL distante** qui exige un **GO explicite** et
  **n'est pas couverte** par cette procédure. Les dépendances manquantes ont
  été relevées en lecture seule : `clients.consents`, `sales.vehicle_id`,
  `products.oem_ref`, l'énumération `payment_method` sans la valeur `'avoir'`,
  et les fonctions `mouvement_stock` / `decrement_product_stock`.

---

## 2bis. PRÉREQUIS DES MIGRATIONS POS `0021` / `0025` / `0044` (relevés en lecture seule le 11/12/2026)

> Ces 3 migrations **ne sont pas appliquées** et **ne le seront pas** sans un
> GO d'écriture Staging distinct. Le tableau ci-dessous sert à **décider** si
> elles sont applicables, et à préparer ce jour-là sans mauvaise surprise.

### 2bis.1 État des prérequis sur Staging

| Prérequis | Exigé par | État Staging (lecture seule) | Verdict |
|---|---|---|---|
| `public.products` | 0021, 0025, 0044 | ✅ présente (15 produits) | OK |
| `public.sales`, `sale_items`, `payments`, `stock_movements` | 0021, 0025 | ✅ présentes | OK |
| `public.clients`, `public.suppliers` | 0025, 0044 | ✅ présentes | OK |
| `public.vehicles` (cible de la FK `sales.vehicle_id`) | 0021, 0025 | ✅ présente | OK |
| `public.work_orders`, `public.permissions` | 0021, 0025 | ✅ présentes | OK |
| Contrainte unique `sales (establishment_id, reference)` | anti-doublon de 0021/0025 | ✅ `sales_establishment_id_reference_key` | OK |
| Contrainte `products_category_check` **existante** | 0021 la supprime puis la recrée (liste étendue) | ✅ `CHECK (category in ('piece','accessoire','lubrifiant','merchandise','autrep'))` | OK — **toutes les lignes Staging sont en catégorie `piece`** ⇒ la recréation n'invalide **aucune** ligne |
| Énumérations `sale_status`, `payment_method`, `stock_move_dir` | 0021/0025/0044 | ✅ présentes | OK |
| Fonctions `current_establishment_id()`, `autoplus_current_role()`, `is_manager()`, `is_saas_admin()` | 0021, 0025, 0044 | ✅ présentes | OK |
| Colonne `clients.consents` | 0025 (`add column if not exists`) | ❌ absente → **sera créée** | Créée par la migration |
| Colonnes `products.brand / manufacturer_ref / oem_ref / image_url`, `sales.vehicle_id` | 0021 (`add column if not exists`) | ❌ absentes → **seront créées** | Créées par la migration |
| Valeur `'avoir'` de l'énumération `payment_method` | 0025 (`alter type … add value`) | ❌ absente → **sera ajoutée** | OK sur PostgreSQL ≥ 12 (Staging = 17.12) |
| Colonnes `clients.client_type/ice/rc`, `suppliers.*` | 0044 (`add column if not exists`) | ❌ absentes → **seront créées** | Créées par la migration |
| Table `mouvement_stock` | 0044 | ❌ absente — 0044 crée la **fonction** `mouvement_stock`, pas de table | OK |

### 2bis.2 Points de vigilance (à vérifier au moment d'un éventuel GO)

| # | Point | Pourquoi | Recommandation |
|---|---|---|---|
| V1 | `alter type public.payment_method add value if not exists 'avoir'` **dans une transaction** | Autorisé depuis PostgreSQL 12, mais **la nouvelle valeur ne peut pas être utilisée dans la même transaction**. Vérifié : `'avoir'` n'est **pas** utilisé dans le corps de `create_pos_sale_v2` (0025) ⇒ pas de blocage | Appliquer 0025 **hors transaction** (psql sans `BEGIN`) ou en fin de transaction dédiée |
| V2 | `products_category_check` : `DROP` puis `ADD` | Si une ligne Staging portait une catégorie hors de la nouvelle liste, l'`ADD CONSTRAINT` **échouerait** (transaction annulée). Vérifié le 11/12 : 2 produits, catégorie `piece` ⇒ **sûr à cette date** | Recontrôler les catégories **juste avant** l'application |
| V3 | `create_pos_sale` / `create_pos_sale_v2` / `decrement_product_stock` / `mouvement_stock` | Ces 4 fonctions **n'existent pas sur Staging** et sont **créées** par 0021/0025/0044 | Vérifier leur ACL après application (le modèle B-02 durcit les ACL : `anon` et `service_role` révoqués) |
| V4 | `decrement_product_stock` écrit `updated_at` | La colonne **n'existe pas** sur `public.products` : la fonction créée par 0044 serait **cassée à l'exécution**. **Défaut préexistant documenté séparément** (`AUTO_D_ANOMALIE_DECREMENT_PRODUCT_STOCK.md`) — **hors périmètre AUTO_D** | Ne pas appliquer 0044 sans traiter ce point (chantier dédié) |
| V5 | 0044 crée des triggers `trg_clients_ad_meta` / `trg_suppliers_ad_meta` | Modification de comportement sur `clients` / `suppliers` | Recette sur données de test après application |

> **Conclusion** : `0021` et `0025` sont **applicables** sur Staging (sous GO).
> `0044` est **applicable mais déconseillée en l'état** à cause de V4 (et V5).

---

## 3. MÉTHODE A — RECOMMANDÉE : création via le tableau de bord Supabase

C'est la méthode qui **n'expose jamais** un mot de passe à une commande, un
historique shell ou un rapport.

1. Se connecter au tableau de bord du projet **Staging**
   `yocufscgninxiihwiepa` (et **jamais** celui de Production).
2. `Authentication → Users → Add user` → **2 fois** :
   - `manager.test@<domaine-de-test>` — mot de passe saisi par le propriétaire ;
   - `employee.test@<domaine-de-test>` — mot de passe **différent** de celui du
     manager (traçabilité en cas de mélange).
   - Cocher **Auto Confirm User** (sinon la confirmation par e-mail est
     exigée et le test ne peut pas s'authentifier).
3. **Ne rien noter** des mots de passe dans un ticket, un mail ou un rapport.
   Le propriétaire les injecte directement dans son shell (§5).

> Les comptes créés par le tableau de bord n'ont **pas** de profil
> applicatif (aucun trigger `handle_new_auth_user` sur ce Staging) : la
> méthode A doit être **complétée** par le plan SQL de la méthode B, qui crée
> le profil, le rôle, l'établissement de test et les permissions.

---

## 4. MÉTHODE B — plan SQL automatisé (idempotent, sans secret dans le dépôt)

Le plan est dans `supabase/apply/` : il **n'est jamais appliqué
automatiquement** (`supabase db push` ne le voit pas, le bootstrap local ne le
rejoue pas).

### 4.1 Fichier local de variables (hors dépôt, permissions 600)

```bash
umask 077
cat > ~/auto_d_test_accounts.local.sql <<'EOF'
\set email_manager  'manager.test@<domaine-de-test>'
\set email_employee 'employee.test@<domaine-de-test>'
\set pwd_manager    '<mot-de-passe-fort-du-manager>'
\set pwd_employee   '<mot-de-passe-fort-de-l-employe>'
EOF
```

> Les mots de passe ne passent **que** par ce fichier local et le canal TLS
> vers PostgreSQL : ils n'apparaissent ni dans l'historique shell, ni dans
> `ps`, ni dans un commit, ni dans un rapport.

### 4.2 Exécution

```bash
cd "/Users/hind/Documents/Default Project/auto-plus/worktrees/swift-orchid"

# STAGING UNIQUEMENT — l'URL et la clé publiable sont déjà publiques dans
# .github/workflows/preview-staging.yml :
export SUPABASE_URL="https://yocufscgninxiihwiepa.supabase.co"
export SUPABASE_PUBLISHABLE_KEY="sb_publishable_…"

psql "$SUPABASE_DB_URL_STAGING" -v ON_ERROR_STOP=1 \
  -f ~/auto_d_test_accounts.local.sql \
  -f supabase/apply/0034_PLAN_COMPTES_TEST_STAGING.sql
```

Le plan :

1. **refuse de démarrer** si une des 4 variables est absente ou vide
   (message `AUTO_D ARRÊT : …`, code de sortie non nul) ;
2. vérifie les précontrôles (RPC B-02 présente, type de `stock`, nombre de
   policies restrictives) ;
3. crée (ou réutilise) l'établissement dédié `auto-d-test-b02-b03` ;
4. crée les 2 `auth.users` + leurs `auth.identities` (`provider = 'email'`,
   `encrypted_password = crypt(mdp, gen_salt('bf'))`, `email_confirmed_at`) ;
5. crée les 2 `profiles` (`manager` / `employee`, `must_change_password =
   false`, `is_active = true`) ;
6. pose les **permissions minimales** (§6) ;
7. affiche une vérification **sans aucun secret**.

> ⚠️ **Staging uniquement.** Ne jamais pointer ce plan sur Production. Le
> canal d'écriture `scripts/psql-write-production.sh` refuse tout fichier de
> `supabase/apply/` qui ne serait pas explicitement listé : `0034` et `0035`
> n'y figurent **pas**.

---

## 5. VARIABLES ATTENDUES POUR LA SUITE DE TESTS

Le harnais lit ces variables (jamais écrites dans le dépôt) :

| Variable | Contenu | Sensible |
|---|---|---|
| `SUPABASE_URL` ou `NEXT_PUBLIC_SUPABASE_URL` | `https://yocufscgninxiihwiepa.supabase.co` | non (public) |
| `SUPABASE_PUBLISHABLE_KEY` ou `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | clé publiable Staging (déjà dans `.github/workflows/preview-staging.yml`) | non (publique) |
| `TEST_MANAGER_EMAIL` | e-mail du manager de test | non |
| `TEST_MANAGER_PASSWORD` | mot de passe du manager de test | **OUI** |
| `TEST_EMPLOYEE_EMAIL` | e-mail de l'employé de test | non |
| `TEST_EMPLOYEE_PASSWORD` | mot de passe de l'employé de test | **OUI** |

Injection dans le shell, sans écrire dans un fichier versionné :

```bash
export TEST_MANAGER_EMAIL='manager.test@…'
export TEST_MANAGER_PASSWORD='…'      # jamais dans un rapport
export TEST_EMPLOYEE_EMAIL='employee.test@…'
export TEST_EMPLOYEE_PASSWORD='…'     # jamais dans un rapport
```

### 5.1 Procédure opérationnelle d'obtention des 4 variables (sans exposition)

> Objectif : obtenir les 4 variables **sans qu'aucun mot de passe ne passe
> par le dépôt, l'historique shell, un mail, une capture d'écran ou un
> rapport**.

| # | Étape | Qui | Action | Trace |
|---|---|---|---|---|
| 1 | **Choix du domaine de test** | Propriétaire | Décider d'un domaine dédié (ex. `@test.auto-dyali.local`) pour que les 2 comptes ne puissent pas être confondus avec des comptes réels | domaine écrit dans le rapport |
| 2 | **Génération locale des mots de passe** | Propriétaire, sur sa machine | `openssl rand -base64 24` (ou equivalent) → 2 mots de passe **différents**, ≥ 24 caractères. Ne jamais utiliser un mot de passe existant | aucun mot de passe écrit |
| 3 | **Stockage local chiffré/permis restricts** | Propriétaire | `umask 077` + fichier `~/auto_d_test_accounts.local.sql` (mode 600) contenant les 4 valeurs, **hors du dépôt**. Ou l'équivalent du coffre-fort de l'organisation | permissions `600` vérifiées |
| 4 | **Création des comptes** | Propriétaire | Tableau de bord Staging (méthode A, §3) : `Auto Confirm User` coché, les 2 mots de passe saisis **directement** dans le formulaire | aucun mot de passe hors du tableau de bord |
| 5 | **Application du plan** | Propriétaire | `psql -f ~/auto_d_test_accounts.local.sql -f supabase/apply/0034_…` (§4.2) : le secret ne quitte jamais le canal TLS vers PostgreSQL | aucun secret dans le dépôt ni dans l'historique |
| 6 | **Contrôle** | Propriétaire | Le plan affiche un contrôle **sans secret** (rôles, permissions, établissement) | contrôle dans le rapport |
| 7 | **Injection pour le harnais** | Propriétaire | Dans le shell qui lance le test : `set +o history` puis les 4 `export` (§5), **ou** lecture depuis le fichier local par `source` non versionné | aucun secret dans l'historique shell |
| 8 | **Exécution** | MOA | §7 | rapport JSON `preuve-staging.json` **sans secret** |
| 9 | **Destruction du secret** | Propriétaire | Après le nettoyage (§8) : `shred -u ~/auto_d_test_accounts.local.sql` (ou `rm` sur APFS) et **réinitialisation** des mots de passe / suppression des comptes | fichier supprimé (contrôlable) |
| 10 | **Compte rendu** | Propriétaire | Ne consigner que : emails (non sensibles), rôle, établissement, résultats, verdict | §9 |

> **Why this matters** : les 4 variables sont les **seules** données manquantes
> pour IT-01 → IT-11. Tant qu'elles ne sont pas fournies **par le
> propriétaire**, les tests restent **NON VALIDÉS EN CONDITIONS RÉELLES** :
> aucune preuve locale ne peut s'y substituer.

### 5.2 Variantes acceptables

| Variante | Acceptable ? | Condition |
|---|---|---|
| Le propriétaire injecte lui-même les 4 `export` dans le shell du test | ✅ **recommandée** | le shell n'enregistre pas l'historique (`set +o history`) |
| Le propriétaire fournit les 4 valeurs par un canal chiffré (messagerie sécurisée) | ✅ | le destinataire les injecte sans les recopier dans un mail projet |
| Les mots de passe sont dans un gestionnaire de mots de passe partagé | ✅ | accès restreint à l'opérateur ; pas de copie dans un ticket |
| Les mots de passe sont envoyés par mail ordinaire | ⚠ **déconseillé** | mail ordinaire = archive serveur + historique ; à n'utiliser qu'en dernier recours, avec rotation immédiate |
| Les mots de passe sont Registered dans un ticket, un rapport ou un commit | ❌ **interdit** | violation explicite de la règle « aucun secret dans les livrables » |

---

## 6. AUTORISATIONS MINIMALES

Le contrôle de rôle du remboursement est **serveur** et repose sur
`profiles.role` (`public.is_manager()` → `public.autoplus_current_role()`), **pas**
sur la table `permissions`. Les permissions ne servent qu'à l'affichage et aux
garde-fous applicatifs.

| Rôle | Module | `can_view` | `can_create` | `can_edit` | `can_delete` |
|---|---|---|---|---|---|
| `manager` | `pos` | ✅ | ✅ | ✅ | ❌ |
| `manager` | `dashboard` | ✅ | ❌ | ❌ | ❌ |
| `employee` | `pos` | ✅ | ❌ | ❌ | ❌ |
| `employee` | `dashboard` | ✅ | ❌ | ❌ | ❌ |

- Aucun module métier n'est ouvert au compte `employee` (ni `clients`, ni
  `crm`, ni `finance`, ni `stock`) : il ne sert qu'à IT-11.
- `can_delete` est refusé partout, y compris au manager : effacer une trace
  de caisse n'est pas un besoin métier.
- `must_change_password = false` est **obligatoire** : `refund_pos_sale`
  refuse toute opération si un changement de mot de passe est imposé
  (`42501`, `public.must_change_password()`).

---

## 7. JOUER IT-01 → IT-11 SUR STAGING

```bash
cd "/Users/hind/Documents/Default Project/auto-plus/worktrees/swift-orchid"

node --import ./scripts/register-alias.mjs scripts/test-pos-return-integration.mjs \
  --execute --go --allow-host=yocufscgninxiihwiepa.supabase.co \
  --out=/tmp/auto_d_preuves_staging/preuve-staging.json
```

- `--execute` : le mode plan (défaut) ne fait **aucun** appel réseau.
- `--go` : autorisation explicite d'écrire les fixtures de test sur Staging.
- `--allow-host` : garde-fou ; la **Production** exige en plus
  `--allow-production` (et n'est **pas** visée ici).
- `--keep` : ne **pas** l'utiliser ; sans lui, les fixtures sont supprimées en
  fin de run.

### Critères de succès

| Test | Attendu |
|---|---|
| IT-01 | `ok=true`, `sales.status='refunded'`, `paid_total=0`, mouvement `in`, `stock` réintégré, `payments.amount = -encaissé`, `audit_log` avec motif. |
| IT-02 | Second retour refusé, **0** nouvelle écriture. |
| IT-03 → IT-10 | Conforme (stock inchangé pour une prestation, remboursement de l'encaissé et non du total, motif par défaut, bornage, refus d'une vente annulée, quantité fractionnaire exacte, ligne nulle ignorée, vente non encaissée). |
| IT-11 | Employé : remboursement **refusé** (`42501` / « réservé au rôle manager ») **et** écritures directes refusées (paiement négatif, statut `refunded`, mouvement `RET-`), suppression de trace refusée, **0** écriture. |
| Nettoyage | Compteurs des tables identiques au snapshot après run. |

### 7.1 ORDRE EXACT D'EXÉCUTION (extrait du harnais `scripts/test-pos-return-integration.mjs`)

Le harnais est **séquentiel et non réordonnable** : IT-01 crée la vente `V1`,
IT-02 la réutilise pour prouver le refus du second retour, et la vérification
de cohérence finale se fait **sur V1**. Chaque étape dépend de la précédente.

| Ordre | Test | Objet | Assertions clés (résultat attendu) |
|---|---|---|---|
| 1 | **Authentification manager** | `signInWithPassword` + `get_my_profile` | rôle `manager`/`saas_admin`, établissement non nul — sinon **arrêt immédiat** |
| 2 | **Snapshot** | compteurs `sales`, `payments`, `stock_movements`, `audit_log` + horodatage | référence de comparaison |
| 3 | **IT-01** (T-F-02) | retour d'une vente payée | retour accepté · motif normalisé (`"  Produit   défectueux  "` → `Produit défectueux`) · `status='refunded'` · `paid_total=0` · 1 mouvement `in` de quantité 2 · `stock` 10 → 12 · 1 paiement de **−100** (= encaissé) · 1 audit `pos_sale_refund` avec motif persisté |
| 4 | **IT-02** (T-F-02b) | second retour sur **V1** | refusé (message « déjà / annulée / refunded ») · **0** écriture sur les 4 tables |
| 5 | **IT-03** | prestation seule (produit `null`) | retour accepté · **0** mouvement de stock · stock du produit inchangé · remboursement = **−80** |
| 6 | **IT-04** | vente partielle (100 total, 60 encaissés) | remboursement = **−60** (et **pas** −100) |
| 7 | **IT-05** | motif vide (`"   "`) | retour accepté · motif persisté = `Non précisé` |
| 8 | **IT-06** | motif sur-long (400 caractères) | retour accepté · motif **borné à ≤ 240** caractères |
| 9 | **IT-07** | vente `cancelled` | retour **refusé** |
| 10 | **IT-08** | quantité fractionnaire (2,5) | retour accepté · grand livre **exact = 2.5** |
| 11 | **IT-09** | quantité nulle | retour accepté · **0** réintégration |
| 12 | **IT-10** | vente non encaissée (`paid_total=0`, statut `open`) | retour accepté · **0** paiement négatif · statut `refunded` |
| 13 | **IT-11** | rôle `employee` | 11.a : service de remboursement **refusé** (message manager / `42501`) et vente **inchangée** · 11.b : écritures directes **refusées** (paiement négatif, `status='refunded'`, mouvement `RET-`) et **0** ligne créée, stock et vente inchangés · 11.c : suppression de trace **refusée** (la trace existe encore) · 11.d : le manager peut toujours enregistrer un règlement (**pas de régression**) |
| 14 | **Cohérence globale** (sur `V1`) | vente `refunded` · `paid_total=0` · encaissement = remboursement · 1 mouvement · 1 audit |
| 15 | **Nettoyage** | fixtures | ventes puis produits supprimés ; **traces d'audit résiduelles possibles** (non supprimables par un manager) |

> Le harnais compte **69 assertions** dans l'état local de référence. Sur
> Staging, le **critère de réussite est l'absence d'échec**
> (`RÉSULTAT : N réussi(s), 0 échec(s)` et **code de sortie 0**), le nombre
> pouvant varier de quelques unités selon les environmental effects.

### 7.2 Grille de décision après le run

| Résultat | Lecture | Suite |
|---|---|---|
| `0 échec` + code 0 | ✅ **IT-01 → IT-11 VALIDÉS EN CONDITIONS RÉELLES sur Staging** | consigner le rapport JSON, jouer le nettoyage (§8), **lever la réserve** |
| ≥ 1 échec sur IT-01 → IT-10 | 🔴 régression du parcours de remboursement sur Staging | ne pas nettoyer avant analyse ; comparer avec la preuve locale |
| IT-11 non exécuté (compte employé absent) | 🟡 **IT-11 reste non validé** — les 10 autres peuvent l'être | fournir `TEST_EMPLOYEE_*` et rejouer |
| Échec d'authentification | 🟠 problème de compte (mot de passe, confirmation e-mail, `must_change_password`) | vérifier le profil et `email_confirmed_at` avant de conclure à une régression |
| Erreur `PGRST202` sur `refund_pos_sale` | 🔴 B-02 **absente** de Staging | rejouer la migration B-02 sur Staging (GO d'écriture Staging) |
| Erreur `42501` sur une action du manager | 🔴 `must_change_password = true` ou rôle incorrect | corriger le profil du compte de test |

> ⚠️ Sur `audit_log`, la suppression n'est autorisée qu'à `saas_admin` : des
> **traces résiduelles** sont attendues après le run si le compte manager les a
> créées. Elles sont sans impact fonctionnel et se suppriment avec le plan de
> nettoyage (§8) ou depuis le tableau de bord.

---

## 8. NETTOYAGE

```bash
psql "$SUPABASE_DB_URL_STAGING" -v ON_ERROR_STOP=1 \
  -f ~/auto_d_test_accounts.local.sql \
  -f supabase/apply/0035_NETTOYAGE_COMPTES_TEST_STAGING.sql
```

Le plan supprime, dans cet ordre : fixtures POS et audit de l'établissement de
test → 2 profils → permissions de l'établissement → `auth.identities` puis
`auth.users` → établissement de test. Un contrôle final affiche les compteurs
de résidus (attendu : `0 | 0 | 0`).

**Validation locale déjà acquise** : le cycle création → contrôle → nettoyage a
été joué sur l'instance PostgreSQL locale ; contrôle final `0 | 0 | 0 | 0 | 0`
(comptes, identités, établissements, profils, permissions).

---

## 9. CE QUE LE RAPPORT DOIT / NE DOIT PAS CONTENIR

| ✅ À consigner | ❌ À ne jamais consigner |
|---|---|
| Date, heure, projet Staging, identifiant du run | Mot de passe (manager ou employé) |
| Résultat de chaque test IT-01 → IT-11 (`ok` / `ko`) | Hash du mot de passe, fragment de mot de passe |
| Compteurs avant / après (snapshot) | Clé `service_role`, clé secrète, JWT |
| Identifiants de rollback éventuel | Capture d'écran contenant un mot de passe |
| Verdict explicite | Données client / paiement nominatives |

---

## 10. SYNTHÈSE

| Étape | Qui | Autorisation requise | État |
|---|---|---|---|
| 1. Fournir les 4 variables `TEST_MANAGER_*` / `TEST_EMPLOYEE_*` (procédure §5.1) | Propriétaire / MOA | — (levier **L2**) | ⏳ **bloquant** |
| 2. Créer les 2 comptes Staging (méthode A + plan B) | Propriétaire / MOA | GO d'écriture **Staging** | ⏳ |
| 3. Jouer IT-01 → IT-11 sur Staging (§7, ordre exact §7.1) | MOA | inclus dans le GO Staging | ⏳ bloqué par l'étape 2 |
| 4. Nettoyer (comptes, fixtures, traces) + détruire le fichier de secrets | MOA | inclus dans le GO Staging | ⏳ |
| 5. Appliquer `0021`/`0025` sur Staging (parcours UI complet) | Propriétaire | **GO d'écriture Staging distinct** | ⏳ hors périmètre AUTO_D (§2bis) |
| 6. Appliquer `0044` sur Staging | Propriétaire | **GO d'écriture Staging distinct** | ⏳ **déconseillée en l'état** (V4 : `updated_at` inexistant, cf. fiche d'anomalie) |

**Verdict actuel** : IT-01 → IT-11 = **NON VALIDÉS EN CONDITIONS RÉELLES**
(preuve locale 69/69 × 2 états + 29/29 B-02bis ; preuve Staging à produire).

> **Ce qui a été vérifié le 11/12/2026** (lecture seule, sans écriture) :
> tous les prérequis de ce document sont **présents** sur Staging, les
> prérequis de `0021`/`0025`/`0044` sont **inventoriés** (§2bis) et la procédure
> d'obtention des 4 variables est **opérationnelle** (§5.1). Le seul
> élément manquant reste **l'exécution** par le propriétaire.
