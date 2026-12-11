// AUTO DYALI — invariants « validation / annulation » de tous les formulaires.
// Exécution : node --test scripts/test-formulaires-validation.mjs
//
// Ce test structural garantit le chantier de bout en bout :
//   1. chaque <form> possède un bouton de soumission (direct ou via <Submit>) ;
//   2. chaque modale contenant un formulaire possède une sortie Annuler/Fermer ;
//   3. chaque handler de sauvegarde possède une garde anti double-soumission ;
//   4. la logique d'annulation (form-annulation) se comporte comme spécifié :
//      abandon direct sans modification, confirmation sinon, jamais d'écriture.

import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { objetModifie, peutAbandonner } from "../src/lib/form-annulation.ts";

const RACINE = decodeURIComponent(new URL("../src/", import.meta.url).pathname);

function fichiersTsx(dossier) {
  const sortie = [];
  for (const entree of readdirSync(dossier, { withFileTypes: true })) {
    const chemin = join(dossier, entree.name);
    if (entree.isDirectory()) sortie.push(...fichiersTsx(chemin));
    else if (entree.name.endsWith(".tsx")) sortie.push(chemin);
  }
  return sortie;
}

const FICHIERS = fichiersTsx(RACINE);

test("objetModifie : saisie inchangée → false, saisie modifiée → true", () => {
  const vide = { nom: "", tel: "", annee: "2019" };
  assert.equal(objetModifie({ nom: "", tel: "", annee: "2019" }, vide), false);
  assert.equal(objetModifie({ nom: "Dupont", tel: "", annee: "2019" }, vide), true);
  assert.equal(objetModifie({ nom: "", tel: "0612", annee: "2019" }, vide), true);
  // l'ordre des clés n'a pas d'importance fonctionnelle mais JSON si — documenté
});

test("peutAbandonner : sans modification → abandon immédiat, sans confirmation", () => {
  assert.equal(peutAbandonner(false), true);
});

test("peutAbandonner : modifié → confirme, et respecte la réponse", () => {
  const original = globalThis.window;
  try {
    globalThis.window = { confirm: () => false };
    assert.equal(peutAbandonner(true), false);
    globalThis.window = { confirm: () => true };
    assert.equal(peutAbandonner(true), true);
  } finally {
    if (original === undefined) delete globalThis.window;
    else globalThis.window = original;
  }
});

test("chaque <form> possède un bouton de soumission (direct ou <Submit>)", () => {
  const manquants = [];
  for (const fichier of FICHIERS) {
    const source = readFileSync(fichier, "utf8");
    let index = source.indexOf("<form");
    while (index !== -1) {
      const fin = source.indexOf("</form>", index);
      const bloc = source.slice(index, fin === -1 ? index + 4000 : fin);
      const aSubmit = bloc.includes('type="submit"') || /<Submit\b/.test(bloc);
      if (!aSubmit) manquants.push(`${fichier.replace(RACINE, "")} @${source.slice(0, index).split("\n").length}`);
      index = source.indexOf("<form", index + 1);
    }
  }
  assert.deepEqual(manquants, [], `Formulaires sans soumission : ${manquants.join(", ")}`);
});

test("chaque modale contenant un formulaire possède une sortie Annuler/Fermer", () => {
  const manquants = [];
  for (const fichier of FICHIERS) {
    const source = readFileSync(fichier, "utf8");
    let index = source.indexOf('role="dialog"');
    while (index !== -1) {
      // début de la <div> porteuse puis bloc par comptage de profondeur
      const debutDiv = source.lastIndexOf("<div", index);
      let profondeur = 0;
      let curseur = debutDiv;
      const rebalance = /<div\b|<\/div>/g;
      rebalance.lastIndex = debutDiv;
      let fin = source.length;
      let correspondance;
      while ((correspondance = rebalance.exec(source)) !== null) {
        if (correspondance[0] === "<div") profondeur += 1;
        else {
          profondeur -= 1;
          if (profondeur === 0) { fin = rebalance.lastIndex; break; }
        }
      }
      const bloc = source.slice(debutDiv, fin);
      if (bloc.includes("<form")) {
        const aSortie = /(>\s*Annuler\s*<|>\s*Fermer\s*<|aria-label="Fermer[^"]*")/.test(bloc);
        if (!aSortie) manquants.push(fichier.replace(RACINE, ""));
      }
      index = source.indexOf('role="dialog"', fin);
    }
  }
  assert.deepEqual(manquants, [], `Modales sans Annuler/Fermer : ${manquants.join(", ")}`);
});

test("chaque handler de sauvegarde possède une garde anti double-soumission", () => {
  const sans_garde = [];
  const MARQUEURS = /setSaving\(true\)|setEnCours\(true\)|setEnvoi\(true\)|setEnvoiReponse\(true\)|setEnregistre\(true\)|setTraitement\(/g;
  for (const fichier of FICHIERS) {
    const source = readFileSync(fichier, "utf8");
    for (const correspondance of source.matchAll(MARQUEURS)) {
      // fonction englobante la plus proche
      const avant = source.slice(0, correspondance.index);
      const debutFn = Math.max(
        avant.lastIndexOf("\n  async function "),
        avant.lastIndexOf("\n  function "),
        avant.lastIndexOf("\n  const "),
      );
      if (debutFn === -1) continue; // hors composant (callback isolé) : ignoré
      const entete = source.slice(debutFn, correspondance.index);
      const garde = /\bif \([^;]*?\b(saving|enCours|envoi|envoiReponse|enregistre|traitement)\b[^;]*?\)\s*(?:return|\{)/.test(entete);
      if (!garde) {
        const nom = entete.match(/(?:async )?function (\w+)|const (\w+) =/);
        sans_garde.push(`${fichier.replace(RACINE, "")} : ${nom ? nom[1] ?? nom[2] : "?"}`);
      }
    }
  }
  assert.deepEqual([...new Set(sans_garde)], [], `Handlers sans garde : ${[...new Set(sans_garde)].join(", ")}`);
});
