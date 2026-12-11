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

test("L'entrée « Mon abonnement » est présente dans les 3 listes de navigation", () => {
  const occurrences = SOURCE_SHELL.match(
    /\{ label: "Mon abonnement", icone: "ca", href: "\/tableau-de-bord\/souscription", feature: "dashboard" \}/g,
  ) ?? [];
  assert.equal(occurrences.length, 3, `attendu 3 occurrences, trouvé ${occurrences.length}`);
});

test("Le menu « Mon abonnement » pointe vers la page rendue dans le shell", () => {
  assert.ok(
    SOURCE_SHELL.includes('href: "/tableau-de-bord/souscription"'),
    "le shell doit pointer vers /tableau-de-bord/souscription",
  );
  assert.ok(
    SOURCE_SHELL.includes('label: "Mon abonnement"'),
    "le shell doit exposer « Mon abonnement »",
  );
});
