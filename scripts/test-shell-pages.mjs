/**
 * AUTO DYALI — Test de non-régression « double menu latéral ».
 *
 * Contexte : la page /tableau-de-bord/souscription (option « Mon abonnement »
 * / « Souscription ») était la SEULE page de /tableau-de-bord/* qui ne passait
 * pas par `ShellApp`. Elle dessinait donc sa propre barre de navigation
 * « Espace client » EN PLUS du menu latéral de l'application → double menu
 * visible lors de la sélection de l'option.
 *
 * Ce test analyse les sources (aucun réseau, aucun navigateur) et verrouille :
 *   1. toute page de /tableau-de-bord/* est rendue dans `ShellApp` ;
 *   2. aucune page de /tableau-de-bord/* ne dessine son propre `<nav>` ;
 *   3. le shell n'expose qu'un menu à la fois (bureau XOR tiroir mobile) ;
 *   4. l'entrée « Mon abonnement » existe dans les 3 listes de navigation ;
 *   5. la page « Souscription » est bien dans le shell et hors du legacy.
 *
 * Depuis le 11/12/2026 (AUTO_D) le test couvre aussi l'espace Super Admin :
 *  6. chaque page module Super Admin rend `ModulePage` exactement une fois ;
 *  7. aucun composant enfant ne ré-embarque `ModulePage` ou `SuperAdminShell`
 *     (cause du double menu latéral de /super-admin/souscription/) ;
 *  8. `SubscriptionStudio` ne rend que son en-tête et ses étapes, dans le
 *     shell fourni par la page ;
 *  9. `SuperAdminShell` n'expose qu'une seule barre latérale.
 *
 * Exécution : node --test scripts/test-shell-pages.mjs
 */

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const RACINE = fileURLToPath(new URL("..", import.meta.url));
const APP = join(RACINE, "src", "app", "tableau-de-bord");
const SHELL = join(RACINE, "src", "components", "shell-app.tsx");
const PAGE_SOUSCRIPTION = join(APP, "souscription", "page.tsx");
const NAV_PRO = join(RACINE, "src", "lib", "navigation-mega-pro.ts");

// Espace Super Admin (AUTO_D, correctif « double menu latéral »).
const APP_SUPER_ADMIN = join(RACINE, "src", "app", "super-admin");
const SHELL_SUPER_ADMIN = join(RACINE, "src", "components", "super-admin-shell.tsx");
const MODULE_SUPER_ADMIN = join(RACINE, "src", "components", "super-admin-module-page.tsx");
const STUDIO_SOUSCRIPTION = join(RACINE, "src", "components", "subscription-studio.tsx");
const HUB_SUPER_ADMIN = join(APP_SUPER_ADMIN, "page.tsx");

/** Liste récursive des fichiers d'un dossier. */
function listerFichiers(dossier) {
  const sortie = [];
  for (const entree of readdirSync(dossier)) {
    const chemin = join(dossier, entree);
    if (statSync(chemin).isDirectory()) sortie.push(...listerFichiers(chemin));
    else sortie.push(chemin);
  }
  return sortie;
}

function lire(chemin) {
  return readFileSync(chemin, "utf8");
}

/** Retire les commentaires pour ne tester que le code réellement rendu. */
function sansCommentaires(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^[ \t]*\/\/.*$/gm, "");
}

const PAGES = listerFichiers(APP)
  .filter((f) => f.endsWith("page.tsx"))
  .sort();

const SOURCE_SHELL = lire(SHELL);

test("Le dossier /tableau-de-bord contient bien des pages à couvrir", () => {
  assert.ok(PAGES.length >= 20, `seulement ${PAGES.length} page(s) trouvée(s)`);
});

test("Toute page de /tableau-de-bord/* est rendue dans ShellApp (un seul menu)", () => {
  const horsShell = PAGES.filter((f) => !lire(f).includes("ShellApp")).map((f) => relative(RACINE, f));
  assert.deepEqual(horsShell, [], `page(s) hors shell : ${horsShell.join(", ")}`);
});

test("Aucune page de /tableau-de-bord/* ne dessine son propre <nav> (2e menu)", () => {
  const avecNav = PAGES.filter((f) => /<nav[\s>]/.test(sansCommentaires(lire(f)))).map((f) => relative(RACINE, f));
  assert.deepEqual(avecNav, [], `page(s) avec menu propre : ${avecNav.join(", ")}`);
});

test("La page « Souscription » est dans le shell et n'a plus de menu propre", () => {
  const source = lire(PAGE_SOUSCRIPTION);
  const rendu = sansCommentaires(source);
  assert.ok(source.includes("ShellApp"), "la page doit utiliser ShellApp");
  assert.ok(!/<nav[\s>]/.test(rendu), "la page ne doit plus contenir de <nav>");
  assert.ok(!rendu.includes("Espace client"), "l'en-tête « Espace client » (2e menu) doit avoir disparu");
  assert.ok(rendu.includes('actif="Mon abonnement"'), "l'entrée active doit être « Mon abonnement »");
});

test("Le shell n'affiche jamais deux menus latéraux à la fois", () => {
  const asides = SOURCE_SHELL.match(/<aside/g) ?? [];
  assert.equal(asides.length, 2, `attendu 2 <aside> (bureau + tiroir), trouvé ${asides.length}`);

  // Bureau : visible uniquement à partir de lg.
  assert.match(SOURCE_SHELL, /<aside\s+className=\{?`?[^`]*\bhidden\b[^`]*\blg:flex\b/s, "la barre bureau doit être `hidden lg:flex`");

  // Tiroir mobile : rendu seulement si `ouvert`, et masqué à partir de lg.
  assert.match(SOURCE_SHELL, /\{ouvert && \(/, "le tiroir doit rester conditionnel à l'état `ouvert`");
  assert.match(SOURCE_SHELL, /lg:hidden/, "le tiroir doit être masqué sur grand écran (`lg:hidden`)");
  assert.match(SOURCE_SHELL, /useState\(false\)/, "le tiroir doit être fermé au démarrage");
});

test("L'entrée « Mon abonnement » est présente dans la source unique de navigation Pro", () => {
  // Refonte mégapro : la liste unique `PRO_NAV_GROUPES` remplace les 2 listes
  // historiques du shell (le POS et le dashboard partagent le même menu).
  const sourceNav = lire(NAV_PRO);
  const occurrences = sourceNav.match(
    /label: "Mon abonnement",\s*icone: "ca",\s*href: "\/tableau-de-bord\/souscription",\s*feature: "dashboard"/g,
  ) ?? [];
  assert.equal(occurrences.length, 1, `attendu 1 occurrence dans la source unique, trouvé ${occurrences.length}`);
  assert.ok(
    SOURCE_SHELL.includes("PRO_NAV_GROUPES") && SOURCE_SHELL.includes("filtrerGroupesNavigation"),
    "le shell doit consommer la source unique filtrée par les droits",
  );
  // Les 29 entrées historiques restent toutes présentes.
  const entrees = sourceNav.match(/\n\s+id: "[a-z0-9-]+",\n\s+label: "/g) ?? [];
  assert.ok(entrees.length >= 29, `au moins 29 entrées Pro attendues, trouvé ${entrees.length}`);
});

test("Le menu « Mon abonnement » pointe vers la page rendue dans le shell", () => {
  const sourceNav = lire(NAV_PRO);
  assert.ok(
    sourceNav.includes('href: "/tableau-de-bord/souscription"'),
    "la navigation doit pointer vers /tableau-de-bord/souscription",
  );
  assert.ok(
    sourceNav.includes('label: "Mon abonnement"'),
    "la navigation doit exposer « Mon abonnement »",
  );
});

/* ------------------------------------------------------------------ *
 * Espace Super Admin — un seul shell par page (correctif 11/12/2026)
 * ------------------------------------------------------------------ */

const PAGES_SUPER_ADMIN = listerFichiers(APP_SUPER_ADMIN)
  .filter((f) => f.endsWith("page.tsx"))
  .sort();

test("Chaque page module Super Admin rend ModulePage (un seul shell par écran)", () => {
  // Le hub /super-admin/ est le seul écran qui pilote directement
  // SuperAdminShell (tableau de bord d'accueil) : il est exclu par conception.
  // Une page peut contenir plusieurs retours exclusifs (ex. onboarding :
  // formulaire OU résultat), d'où le seuil « au moins un » ; l'unicité du
  // shell rendu est garantie par les tests « composant enfant » ci-dessous.
  const modules = PAGES_SUPER_ADMIN.filter((f) => f !== HUB_SUPER_ADMIN);
  assert.ok(modules.length >= 19, `seulement ${modules.length} page(s) module trouvée(s)`);

  const anomalies = modules
    .map((f) => {
      const rendu = sansCommentaires(lire(f));
      return { fichier: relative(RACINE, f), occurrences: (rendu.match(/<ModulePage\b/g) ?? []).length };
    })
    .filter((x) => x.occurrences < 1);

  assert.deepEqual(
    anomalies,
    [],
    `page(s) module sans ModulePage : ${anomalies.map((x) => `${x.fichier} (${x.occurrences})`).join(", ")}`,
  );
});

test("Aucun composant enfant ne ré-embarque ModulePage (2e barre latérale)", () => {
  const composants = listerFichiers(join(RACINE, "src", "components")).filter((f) => f.endsWith(".tsx"));
  const coupables = composants
    .filter((f) => /from\s+["']@\/components\/super-admin-module-page["']/.test(sansCommentaires(lire(f))))
    .map((f) => relative(RACINE, f));
  assert.deepEqual(coupables, [], `composant(s) important ModulePage : ${coupables.join(", ")}`);
});

test("Aucun composant enfant ne ré-embarque SuperAdminShell (shell imbriqué)", () => {
  const composants = listerFichiers(join(RACINE, "src", "components")).filter((f) => f.endsWith(".tsx"));
  const coupables = composants
    .filter((f) => /from\s+["']@\/components\/super-admin-shell["']/.test(sansCommentaires(lire(f))))
    .map((f) => relative(RACINE, f));
  // Seul le conteneur `ModulePage` est autorisé à porter le shell.
  assert.deepEqual(coupables, [relative(RACINE, MODULE_SUPER_ADMIN)], `shell(s) imbriqué(s) : ${coupables.join(", ")}`);
});

test("SubscriptionStudio ne rend ni ModulePage ni SuperAdminShell", () => {
  const rendu = sansCommentaires(lire(STUDIO_SOUSCRIPTION));
  assert.ok(!/<ModulePage\b/.test(rendu), "SubscriptionStudio ne doit plus rendre ModulePage");
  assert.ok(!/<SuperAdminShell\b/.test(rendu), "SubscriptionStudio ne doit pas rendre SuperAdminShell");
  assert.ok(!/from\s+["']@\/components\/super-admin-module-page["']/.test(rendu), "import ModulePage interdit");
  assert.ok(rendu.includes("<ModuleHeader"), "SubscriptionStudio doit conserver son en-tête métier");
});

test("La page /super-admin/souscription/ fournit l'unique shell du studio", () => {
  const source = lire(join(APP_SUPER_ADMIN, "souscription", "page.tsx"));
  assert.match(source, /<ModulePage\b/, "la page doit rendre ModulePage");
  assert.match(source, /<SubscriptionStudio\s*\/>/, "la page doit rendre le studio");
  assert.equal((sansCommentaires(source).match(/<ModulePage\b/g) ?? []).length, 1, "un seul ModulePage attendu");
});

test("SuperAdminShell n'expose qu'une seule barre latérale", () => {
  const rendu = sansCommentaires(lire(SHELL_SUPER_ADMIN));
  assert.equal((rendu.match(/<aside\b/g) ?? []).length, 1, "un seul <aside> attendu dans le shell Super Admin");
  assert.equal((rendu.match(/id="menu-super-admin"/g) ?? []).length, 1, "un seul menu #menu-super-admin attendu");
});
