# AUTO DYALI SIGNATURE — OBSIDIAN & CHAMPAGNE — LIVRAISON

**Date :** 2027-01-01
**Branche :** `feat/signature-obsidian-champagne` (depuis `origin/main` `dda742d`)
**Périmètre :** présentation visuelle uniquement — aucune fonctionnalité métier modifiée.

---

## 1. Direction artistique appliquée

Palette officielle (tokens `@theme` + variables `--signature-*` + défauts `--theme-*`) :

| Élément | Couleur | Code |
|---|---|---|
| Fond principal | Obsidian Black | `#111514` |
| Sidebar / Header | Carbon Graphite | `#1C2421` |
| Cartes | Dark Titanium | `#29322E` (survol `#323D37`) |
| Accent premium | Brushed Champagne | `#C6AA78` (survol `#D5BC91`) |
| Texte principal | Soft Platinum | `#D8DAD5` |
| Texte secondaire | Muted Platinum | `#A7AEA8` |
| Accent secondaire | Muted Sage | `#84998B` |
| Bordures | Graphite Border | `#39433E` |
| Erreur | Soft Coral | `#C5716B` |

Règles respectées : champagne = accent précieux (boutons primaires, états actifs, titres, focus) jamais dominant ; vert discret (états secondaires/positifs) ; aucun vert fluorescent ; pas de noir pur ; contrastes accessibles (voir §6).

Typographie : **Plus Jakarta Sans** (`next/font/google`, variable `--font-signature-sans`, repli Geist/system-ui) — remplace Geist comme fonte d'interface.

Identités distinctes :
- **Pro** : obsidienne chaude + champagne (défauts `:root --theme-*` et `DEFAULT_THEME`).
- **Super Admin** : institutionnel/technique — graphite **acier froid** (`#10161A` fond, `#151D23` sidebar/header, `#222C34` cartes, `#33404A` bordures, accent champagne conservé) via `DEFAULT_THEME_SUPER_ADMIN` + repli scopé `.ad-sa-shell`. Mécanisme de thème dynamic `super_admin` (Supabase) **préservé et prioritaire**.
- **Employé** : interface simplifiée conservée, harmonisée (mêmes tokens).
- **Point de Vente** : **préservé intégralement** (voir §7).

## 2. Fichiers modifiés (résumé)

- `src/app/globals.css` — cœur du design system : `@theme` remappé (noms de tokens préservés), `:root --theme-*` (défauts SIGNATURE), nouveau bloc `--signature-*`, boutons (`.btn-premium`/`.btn-or`/`.btn-or-3d`/`.btn-sec`/`.btn-premium-*` → champagne satiné), cartes (`.carte`/`.carte-2`), champs (`.champ`/`.champ-3d`/`.formulaire-3d`, focus champagne), `.titre-or`, `.panneau-connexion`, chrome `.maquette-shell` (sidebar/header/recherche/icônes → obsidienne/champagne), `.maquette-hero`, `.neon-panel`/`.neon-kpi`/`.ad-panel-satin` (dashboard), `.badge-pro`, `.ad-nav-btn`, `.ad-sa-*` (monogramme champagne + repli acier scopé), focus clavier champagne, scrollbars. **Règles `.maquette-pos`/`.neon-btn-*`/variables `--maquette-neon|gold|panel` : INTACTES.**
- `src/app/layout.tsx` — Plus Jakarta Sans + `themeColor #111514`.
- `src/app/page.tsx` (splash) — obsidienne, liseré champagne, halos retenus, lockup typographique, apparition discrète (classe `apparaitre`, `prefers-reduced-motion` respecté globalement).
- `src/app/connexion/page.tsx` — voile obsidien (image + cadrage inchangés), finitions champagne.
- `src/components/theme-customizer.tsx` — `DEFAULT_THEME` (SIGNATURE Pro), nouveau `DEFAULT_THEME_SUPER_ADMIN` (acier institutionnel), `DEFAULT_THEMES` par type, label palette « Obsidienne & Champagne » (id `graphite-vert` conservé — personnalisations existantes intactes).
- `src/components/super-admin-module-page.tsx` — merge avec `DEFAULT_THEMES.super_admin`.
- `src/components/super-admin-shell.tsx` — application du thème `super_admin` sur **toutes** les pages du portail (y compris la vue générale) ; mécanisme sauvegardé ?? défaut.
- `src/components/premium-button.tsx` — variantes SIGNATURE (principale champagne satiné, secondaire graphite, danger corail conservé, tertiaire champagne discret).
- `src/components/dashboard-graphiques.tsx` — palette graphiques SIGNATURE.
- `src/components/shell-app.tsx` — icône recherche champagne (+ balayage couleurs).
- **~110 fichiers de composants/pages** — balayage mécanique des anciennes couleurs (2 passes : palette officielle + accents résiduels), hors POS.

## 3. Corrections visuelles effectuées

1. Palette complète obsidienne/champagne/sage/platine (tokens + composants + classes).
2. Boutons primaires : émeraude 3D → **champagne brossé satiné** (relief, enfoncement tactile, focus champagne conservés).
3. Splash : présentation prestigieuse (liseré champagne, halos subtils, typographie).
4. Connexion : carte verre dépoli obsidienne + halo champagne, voile obsidien.
5. Dashboard Pro : sidebar/header chrome obsidienne/champagne (au lieu du néon vert fluorescent), KPI/panneaux satinés titane.
6. Super Admin : identité institutionnelle acier distincte + monogramme champagne.
7. Focus clavier : anneau champagne visible (accessibilité).
8. Badges/statuts : champagne/sage/corail harmonisés.
9. Typographie Plus Jakarta Sans.
10. Scrollbars, bordures de tableaux, séparateurs harmonisés.

## 4. Tests exécutés et résultats

| Contrôle | Résultat |
|---|---|
| `npx tsc --noEmit` | **exit 0** |
| `npm run lint` | **exit 0** (0 erreur ; warnings préexistants hors périmètre) |
| `npm run build` (prebuild garde route E2E incluse) | **exit 0** — `Compiled successfully` |
| `npm test` | **354 pass / 0 fail / 0 skip** |
| `npm run test:unit` (Vitest) | **12 files / 124 pass** |
| QA visuel Chromium (`scripts/visual-qa/signature-visual-qa.mjs`) | **15 PASS / 0 FAIL** |
| `git diff --check` | exit 0 |

Détail QA visuel (Chromium réel, Supabase mocké, **réseau externe bloqué — 0 appel** ) :
- Splash desktop ✓
- Connexion desktop 1280×800 / tablette 768×1024 / mobile 390×844 — débordement horizontal 0px ✓
- Dashboard Pro sidebar ouverte ✓ + thème défaut SIGNATURE (`--theme-sidebar-bg=#1c2421`) ✓
- Dashboard Pro sidebar réduite (toggle réel) ✓
- Dashboard Pro mobile 390×844 — débordement ≤ 40px ✓
- Super Admin rendu ✓ + thème institutionnel acier (`--theme-sidebar-bg=#151d23`) ✓
- Employé ✓
- Point de Vente : capture ✓ + **styles métier néon/or intacts** (assertion DOM sur règles `.maquette-pos`/`.neon-btn`) ✓
- Thème dynamique par établissement : thème custom `#3a1f1f` appliqué via `get_theme_settings` (**mécanisme préservé**) ✓ + 0 appel externe ✓

## 5. Preuves visuelles

`docs/signature-obsidian-champagne/preuves/` :
- `01-splash-desktop.png`
- `02-connexion-desktop.png` / `02-connexion-tablette.png` / `02-connexion-mobile.png`
- `03-dashboard-pro-sidebar-ouverte.png` / `04-dashboard-pro-sidebar-reduite.png` / `05-dashboard-pro-mobile.png`
- `06-super-admin.png`
- `07-employe.png`
- `08-point-de-vente.png`
- `09-theme-dynamique-etablissement.png`

Contrastes mesurés (WCAG, minimum AA 4.5:1) :
- Texte principal sur fond : **13.06** · sur carte : **9.38**
- Texte secondaire sur fond : **8.12** · sur carte : **5.83**
- Champagne sur fond : **8.26** · texte bouton sur champagne : **7.95**
- Erreur corail sur fond : **5.21**

Reproductibilité : `node scripts/visual-qa/signature-visual-qa.mjs` (lance Next.js local en env factice, mocks Supabase, allowlist réseau localhost uniquement).

## 6. Régressions éventuelles

- **Aucune régression fonctionnelle** : 354 tests node + 124 Vitest + build + tsc + lint verts ; aucune règle métier/permission/calcul/abonnement/Supabase modifiée (aucune migration SQL, aucune Edge Function).
- **Point de Vente** : `src/modules/new-pos/` et `src/components/pos/` **non touchés** (diff git vide) ; assertion QA confirme que les styles métier (néon `#31ffb0`/or `#212,179,106`) sont toujours résolus. Le chrome partagé (sidebar/header `.maquette-shell`) passe au thème SIGNATURE — le contenu métier POS est inchangé.
- Thème dynamique par établissement : mécanisme intact (sauvegarde Supabase prioritaire sur les défauts ; testé avec thème custom).
- `prefers-reduced-motion` : garde globale existante conservée (aucune animation permanente ajoutée).
- Responsive : aucun débordement horizontal constaté (390/768/1280).

## 7. Préservation du Point de Vente (détail)

- Exclusion du balayage automatique : `src/modules/new-pos/**`, `src/components/pos/**`.
- `globals.css` : rules `.maquette-pos .pos-*`, `.neon-btn-gold`, `.neon-btn-ghost`, variables `--maquette-neon*`, `--maquette-gold*`, `--maquette-panel*` laissées strictement intactes (vérifié par diff + assertion QA).
- Seule adaptation : le chrome de shell partagé (sidebar/header) sur les pages Dashboard/POS suit la cohérence globale SIGNATURE — sans impact sur le parcours, les calculs, les interactions ou les raccourcis de vente.

## 8. GO / NO-GO

- **GO livraison** (périmètre visuel local) : tous les contrôles verts, preuves capturées, POS préservé, thème dynamique préservé, accessibilité contrastes AA/AAA.
- **BLOQUÉ (autorisations externes)** : push / merge / déploiement — non explicitement autorisés pour cette mission. **Production non touchée.**

## 9. État de livraison

| Étape | État |
|---|---|
| Direction artistique | TERMINÉ |
| Implémentation (tokens/composants/shells/splash/connexion/typo) | TERMINÉ |
| Tests automatisés (354+124+tsc+lint+build) | TESTÉ / VALIDÉ |
| QA visuel Chromium 15 scénarios | TESTÉ / VALIDÉ |
| Préservation POS + thème dynamique | VALIDÉ (preuves) |
| Commit local branche `feat/signature-obsidian-champagne` | TERMINÉ |
| Push / Merge / Déploiement | BLOQUÉ (autorisation externe requise) |
| Production | NON TOUCHÉE |

---

## COMPLÉMENT — Deux exigences fonctionnelles Super Admin (implémentées + validées)

### Exigence 1 — Couleurs personnalisées Super Admin répercutées + persistance
- **Cause bloquante retirée** : le verrou scopé `.ad-sa-shell{--theme-bg}` (ajouté lors de la refonte visuelle) empêchait la couleur de fond personnalisée de se répercuter dans l'interface Super Admin. Il est supprimé ; l'identité « acier institutionnel » est désormais fournie par le thème `super_admin` (`DEFAULT_THEME_SUPER_ADMIN`) appliqué au shell — un thème personnalisé/sauvegardé reste prioritaire.
- **Reflétage automatique** : le customizer (`ThemeCustomizer`, page « Personnalisation des thèmes ») applique déjà les couleurs éditées en direct (`livePreview` → `applyThemeToDOM`) ; l'interface SA lit `var(--theme-*)` → les couleurs personnalisées se répercutent automatiquement (fond, sidebar, cartes, textes, bordures, accents).
- **Persistance** : inchangée — `save_theme_settings` (base Supabase) ; au rechargement, `get_theme_settings` restitue le thème personnalisé (shell SA + module pages).
- **Preuve QA** : `06c-super-admin-theme-personnalise.png` — thème `super_admin` personnalisé → `--theme-sidebar-bg=#3a1f1f`, fond shell `rgb(32,20,20)` (= `#201414`). **PASS**.

### Exigence 2 — Sélecteur Clair/Sombre dans le Header Super Admin + mémorisation
- **Sélecteur visible** : bouton bascule (icône lune/soleil) dans la zone d'actions du header Super Admin (`ad-sa-topbar`), même emplacement fonctionnel que les actions du header Pro (WhatsApp/recherche/réduire/déconnexion). `aria-label` + `aria-pressed` + `title` accessibles.
- **Mode clair** : `data-sa-mode="clair"` sur le shell + surcharges CSS scopées (palette claire « champagne minéral » : fond `#f4f1ea`, sidebar/header/cartes `#ffffff`, texte `#3a4b43`, accents champagne). **Strictement scopé au shell SA** — le thème dynamique par établissement (Pro), le Point de Vente et les permissions ne sont pas affectés.
- **Mémorisation** : choix persisté en `localStorage` (`auto-dyali-sa-affichage`), conservé après rechargement. Défaut : sombre (identité SIGNATURE acier).
- **Preuve QA** : `06b-super-admin-mode-clair.png` — bascule → `data-sa-mode=clair`, fond `rgb(244,241,234)` ; `localStorage=clair` ; **conservé après rechargement**. **PASS**.

### QA visuel complet : 22 PASS / 0 FAIL
Scénarios : splash, connexion (desktop/tablette/mobile), dashboard Pro (sidebar ouverte/réduite/mobile + thème défaut `#1c2421`), Super Admin (acier `#151d23` + sélecteur Clair/Sombre + mémorisation + rechargement + thème personnalisé), Employé, Point de Vente (styles métier néon/or intacts), thème dynamique par établissement (mécanisme préservé `#3a1f1f`). Réseau externe bloqué (0 appel) sur tous les scénarios.

### Contrôles finaux (post-exigences)
`npx tsc --noEmit` exit 0 · `npm run lint` exit 0 (0 erreur) · `npm run build` exit 0 · `npm test` **354/354** · `npm run test:unit` **124/124** · QA visuel **22/22** · `git diff --check` exit 0.

---

## COMPLÉMENT — Vérification « Reset PSR : quantités de stock » (demande utilisateur)

**Constat : le traitement du stock du reset est CORRECT — les quantités de stock de PSR sont bien remises à zéro en base. Aucune écriture Production n'est nécessaire ; aucun reset relancé.**

### Preuve Production (lecture seule uniquement — utilisateur/transaction READ ONLY, aucun write)
Établissement PSR (`40ea985e-e2b1-402e-a6b3-64cb3b11c624`, slug `prs-uto`) :
- `products.stock` : somme = **0**, 0 produit non-nul (3 produits — **catalogue conservé**).
- `stock_movements` = 0, `inventory_counts` = 0, `product_lots` = 0.
- `sales` = 0, `sale_items` = 0, `purchase_orders` = 0, `supplier_receptions` = 0, `interventions` = 0, `invoices` = 0, `cheques` = 0.
- Audit `reset_establishment_operations` : mode **complet**, le 2027-01-01 21:20:47, `avant.stock_movements=19` → `apres=0`.

### Cause exacte des « anciennes quantités » constatées
- Le **traitement SQL du stock est conforme** : le mode `complet` (comme `stocks`) exécute `update products set stock = 0 where establishment_id = …` et supprime `stock_movements`/`inventory_counts`/`product_lots` (filtré par établissement), avec contrôle de résidus → rollback en cas d'échec. Le catalogue produits est conservé.
- Il n'existe **aucune table « stock par dépôt »** ni vue matérialisée de stock dans le schéma ; toutes les quantités de stock dérivent de `products.stock` (KPI « Valeur du stock », alertes « stock faible », module Stock, POS).
- Le **service worker ne met jamais en cache les données API** (`public/sw.js` : « réseau uniquement, aucune donnée API en cache ») et le module Stock recharge les produits au montage. → **Un rechargement de la page Stock affiche 0.** Les anciennes quantités observées provenaient d'un **affichage obsolète** (page ouverte avant le reset, non rechargée), pas d'une donnée non remise à zéro.

### Démonstration sur base de test (reproductible)
`node scripts/test-reset-compte-pro-pglite.mjs` → **SUCCES_GLOBAL**, dont :
- `A_complet_stock_zero` (mode complet → `product_stock=0`), `stock_B_a_zero` (mode stocks → mouvements+stock=0), `D_stock_zero` ;
- `A_conserve_produits` / `B_conserve_produits` (catalogue conservé) ;
- rollback complet sur échec SQL.

### Périmètre vérifié (demande utilisateur)
Stocks par dépôt (nécéssaire : aucune table dédiée), mouvements (`stock_movements`=0), inventaires (`inventory_counts`=0), données calculées (toutes dérivées de `products.stock`=0). Achats/fournisseurs/interventions (quantités) : tables vides pour PSR (reset complet).

### Authorisation
Aucune nouvelle écriture destructive en Production n'a été effectuée ni n'est nécessaire. Toute future réinitialisation PSR resterait soumise à autorisation explicite distincte.

**Production : intacte pour cette vérification (lectures seules). Point de Vente, thème dynamique par établissement, permissions et données existants : préservés.**
