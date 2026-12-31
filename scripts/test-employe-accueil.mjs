// AUTO DYALI — Non-régression « Accueil Employé = nouvelle expérience (Chantier 2) ».
//
// Verrouille, sur les SOURCES (aucun réseau, aucun navigateur) :
//  1. /employe/ ne présente plus l'ancien tableau de bord (tuiles work_orders,
//     sections Pointage / Rendez-vous / Tâches, liste « Ordre de réparation ») ;
//  2. /employe/ présente la nouvelle expérience : dashboard Interventions réel
//     (KPI + filtres), accès direct création/suivi, raccourcis conservés
//     (Scanner, Pointage, Historique, Profil) ;
//  3. la garde d'authentification et de rôle est présente (session → /connexion/,
//     rôle employee/manager sinon accès refusé) ;
//  4. la navigation Employé est harmonisée entre accueil et page interventions
//     (aucun lien vers une ancienne interface, aucun ancre cassée /employe#…) ;
//  5. aucune page Employé ne pointe vers l'ancienne ancre « #interventions ».
//
// Exécution : node --test scripts/test-employe-accueil.mjs

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const RACINE = fileURLToPath(new URL("..", import.meta.url));
const ACCUEIL = join(RACINE, "src", "app", "employe", "page.tsx");
const INTERVENTIONS = join(RACINE, "src", "app", "employe", "interventions", "page.tsx");
const COQUILLE_EMPLOYE = join(RACINE, "src", "components", "employe-shell.tsx");
const NAV_EMPLOYE = join(RACINE, "src", "lib", "navigation-mega-pro.ts");

const lire = (chemin) => readFileSync(chemin, "utf8");

/** Retire les commentaires : seuls le code réellement rendu est testé. */
function sansCommentaires(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^[ \t]*\/\/.*$/gm, "");
}

const sourceAccueil = sansCommentaires(lire(ACCUEIL));
const sourceInterventions = sansCommentaires(lire(INTERVENTIONS));

test("L'accueil Employé ne contient plus l'ancien tableau de bord", () => {
  const anciens = [
    "work_orders",
    "appointments",
    "attendance",
    "Ordre de réparation",
    "Rendez-vous",
    "Tâches",
    'aria-label="Aperçu du jour"',
    'href="/employe#interventions"',
  ];
  for (const marqueur of anciens) {
    assert.ok(
      !sourceAccueil.includes(marqueur),
      `l'accueil Employé contient encore l'ancien élément : ${marqueur}`,
    );
  }
});

test("L'accueil Employé présente la nouvelle expérience Chantier 2", () => {
  assert.ok(sourceAccueil.includes("InterventionsDashboard"), "dashboard Interventions réel attendu");
  assert.ok(sourceAccueil.includes("useInterventionsDashboardData"), "données réelles RLS attendues");
  assert.ok(sourceAccueil.includes("/employe/interventions/nouvelle/"), "accès direct à la création");
  assert.ok(sourceAccueil.includes("/employe/interventions/detail/?id="), "accès direct au suivi");
  assert.ok(sourceAccueil.includes("employe-interventions.css"), "design system Employé partagé");
  for (const raccourci of ["/employe/scanner/", "/employe/plus/", "/employe/interventions/?filter=transmise"]) {
    assert.ok(sourceAccueil.includes(raccourci), `raccourci conservé attendu : ${raccourci}`);
  }
  assert.ok(sourceAccueil.includes('id="profil"'), "bloc Profil présent sur l'accueil");
});

test("L'accueil Employé garde la session et le rôle contrôlés", () => {
  assert.ok(sourceAccueil.includes("auth.getSession"), "session vérifiée avant toute donnée");
  assert.ok(sourceAccueil.includes('router.replace("/connexion/")'), "redirection sans session");
  assert.ok(sourceAccueil.includes('"employee"') && sourceAccueil.includes('"manager"'), "rôles autorisés contrôlés");
  assert.ok(sourceAccueil.includes("Accès refusé"), "écran d'accès refusé présent");
});

test("La navigation Employé est harmonisée entre accueil et interventions", () => {
  // Refonte mégapro : une coquille unique `EmployeShell` remplace les deux
  // barres dupliquées ; les liens sont définis dans la config partagée.
  for (const source of [sourceAccueil, sourceInterventions]) {
    assert.ok(source.includes("EmployeShell"), "coquille Employé partagée attendue");
    assert.ok(!/<nav[\s>]/.test(source), "aucune barre de navigation dupliquée dans la page");
  }
  const coquille = sansCommentaires(lire(COQUILLE_EMPLOYE));
  assert.ok(coquille.includes('aria-label="Navigation Employé"'), "navigation Employé accessible");
  assert.ok(coquille.includes("Déconnexion"), "déconnexion disponible");
  const nav = lire(NAV_EMPLOYE);
  for (const attendu of [
    'href: "/employe/"',
    'href: "/employe/interventions/"',
    'href: "/employe/interventions/nouvelle/"',
    'href: "/employe/interventions/?filter=transmise"',
    'href: "/employe/scanner/"',
    'href: "/employe/demandes-achat/"',
    'href: "/employe/plus/"',
    'href: "/employe/#profil"',
  ]) {
    assert.ok(nav.includes(attendu), `entrée Employé attendue : ${attendu}`);
  }
  for (const label of ["Accueil", "Interventions", "Nouvelle intervention", "Historique", "Scanner", "Demandes d'achat", "Pointage", "Profil"]) {
    assert.ok(nav.includes(`label: "${label}"`) || nav.includes(`label: "${label}"`), `libellé Employé attendu : ${label}`);
  }
});

test("Aucune page Employé ne renvoie vers une ancienne interface", () => {
  const fichiers = [ACCUEIL, INTERVENTIONS,
    join(RACINE, "src", "app", "employe", "scanner", "page.tsx"),
    join(RACINE, "src", "app", "employe", "plus", "page.tsx"),
  ];
  for (const chemin of fichiers) {
    const source = sansCommentaires(lire(chemin));
    assert.ok(!source.includes("/employe#"), `ancre ancienne dans ${chemin}`);
    assert.ok(!source.includes("work_orders"), `ancien work_orders dans ${chemin}`);
  }
});
