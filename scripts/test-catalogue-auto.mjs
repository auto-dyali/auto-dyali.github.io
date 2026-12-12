// AUTO DYALI — catalogue automobile international : intégrité et dépendances.
// Exécution : node --test scripts/test-catalogue-auto.mjs

import test from "node:test";
import assert from "node:assert/strict";
import {
  ANNEE_MAX,
  ANNEE_MIN,
  ENERGIES,
  anneeHorsGeneration,
  anneesPlausibles,
  listerGenerations,
  listerMarques,
  listerModeles,
  listerMotorisations,
  listerMotorisationsParEnergie,
  obtenirMarque,
  obtenirModele,
  rechercherVehicules,
} from "../src/lib/catalogue-auto/index.ts";
import { MARQUES } from "../src/lib/catalogue-auto/marques.ts";
import { MODELES } from "../src/lib/catalogue-auto/modeles.ts";
import { GENERATIONS, MOTORISATIONS } from "../src/lib/catalogue-auto/fiches.ts";

test("couverture : la base initiale est intégralement présente", () => {
  assert.ok(MARQUES.length >= 150, `marques attendues ≥ 150, obtenu ${MARQUES.length}`);
  assert.ok(MODELES.length >= 600, `modèles attendus ≥ 600, obtenu ${MODELES.length}`);
  // marques emblématiques de la demande
  for (const nom of ["Renault", "Peugeot", "Citroën", "DS Automobiles", "Alpine", "Bugatti",
    "Volkswagen", "Audi", "BMW", "Mercedes-Benz", "Opel", "Porsche", "Smart",
    "Fiat", "Alfa Romeo", "Lancia", "Ferrari", "Lamborghini", "Maserati",
    "Jaguar", "Land Rover", "Range Rover", "Defender", "Discovery", "MINI",
    "Toyota", "Lexus", "Nissan", "Honda", "Mazda", "Suzuki", "Subaru",
    "Hyundai", "Kia", "Genesis", "KG Mobility",
    "Ford", "Chevrolet", "Cadillac", "Jeep", "RAM", "Tesla", "Rivian", "Lucid",
    "BYD", "Denza", "Yangwang", "Fangchengbao",
    "Geely", "Zeekr", "Lynk & Co", "Chery", "Omoda", "Jaecoo", "Exeed", "Jetour",
    "Haval", "Tank", "Wey", "Ora", "MG", "Wuling", "Changan", "Deepal", "Avatr",
    "Voyah", "M-Hero", "Hongqi", "Aion", "NIO", "XPeng", "Li Auto", "AITO",
    "Xiaomi Auto", "Leapmotor", "JAC", "BAIC",
    "Tata Motors", "Mahindra", "Maruti Suzuki",
    "Dacia", "SEAT", "Cupra", "Volvo", "Polestar", "Škoda", "Lada", "VinFast", "TOGG", "Proton"]) {
    const marque = MARQUES.find((m) => m.nom === nom);
    assert.ok(marque, `marque manquante : ${nom}`);
  }
});

test("intégrité : identifiants uniques et références valides", () => {
  const idsMarques = MARQUES.map((m) => m.id);
  assert.equal(new Set(idsMarques).size, idsMarques.length, "doublon d'id de marque");
  const idsModeles = MODELES.map((m) => m.id);
  assert.equal(new Set(idsModeles).size, idsModeles.length, "doublon d'id de modèle");
  const idsMarquesSet = new Set(idsMarques);
  for (const modele of MODELES) {
    assert.ok(idsMarquesSet.has(modele.marqueId), `modèle orphelin : ${modele.id} (marque ${modele.marqueId})`);
    assert.ok(modele.nom.trim().length > 0, `modèle sans nom : ${modele.id}`);
  }
  const idsModelesSet = new Set(idsModeles);
  for (const gen of GENERATIONS) {
    assert.ok(idsModelesSet.has(gen.modeleId), `génération orpheline : ${gen.id}`);
  }
  for (const mot of MOTORISATIONS) {
    assert.ok(idsModelesSet.has(mot.modeleId), `motorisation orpheline : ${mot.id}`);
  }
});

test("intégrité : années, énergies et catégories valides", () => {
  for (const gen of GENERATIONS) {
    assert.ok(gen.anneeDebut >= 1950 && gen.anneeDebut <= 2030, `année début absurde : ${gen.id}`);
    assert.ok(gen.anneeFin === null || gen.anneeFin >= gen.anneeDebut, `plage inversée : ${gen.id}`);
  }
  const energies = new Set(ENERGIES.map((e) => e.valeur));
  for (const mot of MOTORISATIONS) {
    assert.ok(energies.has(mot.energie), `énergie inconnue : ${mot.energie} (${mot.id})`);
    assert.ok(mot.libelle.trim().length > 0, `motorisation sans libellé : ${mot.id}`);
  }
  for (const marque of MARQUES) {
    assert.ok(marque.groupe.trim().length > 0, `groupe manquant : ${marque.nom}`);
    assert.ok(marque.pays.trim().length > 0, `pays manquant : ${marque.nom}`);
  }
});

test("dépendances : les modèles listés appartiennent bien à leur marque", () => {
  const modelesRenault = listerModeles("renault");
  assert.ok(modelesRenault.some((m) => m.nom === "Clio"));
  assert.ok(modelesRenault.some((m) => m.nom === "Master"));
  assert.ok(!modelesRenault.some((m) => m.marqueId !== "renault"));
  assert.ok(listerModeles("byd").length >= 10, "BYD : au moins 10 modèles");
  assert.ok(listerModeles("zeekr").length >= 4, "Zeekr : au moins 4 modèles");
  assert.ok(listerModeles("dacia").length >= 5, "Dacia : au moins 5 modèles");
  assert.equal(obtenirMarque("renault")?.groupe, "Renault Group");
  assert.equal(obtenirModele("renault-clio")?.nom, "Clio");
});

test("générations : ordonnées et plausibles, l'année courante gérée dynamiquement", () => {
  const gens = listerGenerations("renault-clio");
  assert.ok(gens.length >= 4, "Clio : 4 générations attendues");
  for (let i = 1; i < gens.length; i += 1) {
    assert.ok(gens[i].anneeDebut >= gens[i - 1].anneeDebut, "générations non triées");
  }
  const cinquieme = gens.find((g) => g.nom === "Clio V");
  assert.ok(cinquieme && cinquieme.anneeFin === null, "Clio V : en production (fin null)");
  const bornes = anneesPlausibles("renault-clio");
  assert.ok(bornes.debut <= 1998, "borne début de Clio");
  assert.ok(bornes.fin >= new Date().getFullYear(), "borne fin = année courante");
  assert.equal(anneeHorsGeneration(gens[0].id, 2026), true, "Clio II en 2026 = hors plage");
  assert.equal(anneeHorsGeneration(gens[0].id, 2003), false, "Clio II en 2003 = dans la plage");
  assert.ok(ANNEE_MAX >= new Date().getFullYear(), "ANNEE_MAX dynamique");
  assert.ok(ANNEE_MIN === 1950);
});

test("motorisations : par modèle et filtrables par énergie", () => {
  const duster = listerMotorisations("dacia-duster");
  assert.ok(duster.some((m) => m.energie === "gpl"), "Duster : motorisation GPL");
  assert.ok(duster.some((m) => m.energie === "diesel"), "Duster : motorisation diesel");
  const e208 = listerMotorisationsParEnergie("peugeot-208", "electrique");
  assert.ok(e208.length >= 1, "208 : motorisation électrique");
  assert.equal(listerMotorisations("marque-inexistante").length, 0);
});

test("recherche : insensible aux accents (Škoda, Citroën)", () => {
  assert.ok(rechercherVehicules("skoda").some((r) => r.modele.nom === "Octavia"));
  assert.ok(rechercherVehicules("peuge").some((r) => r.modele.nom === "208"));
  assert.ok(rechercherVehicules("clio").some((r) => r.marque.nom === "Renault"));
  assert.equal(rechercherVehicules("").length, 0);
});

test("distinction groupe / marque : BYD ≠ Denza, Geely ≠ Volvo", () => {
  const byd = obtenirMarque("byd");
  const denza = obtenirMarque("denza");
  assert.equal(byd?.groupe, "BYD Group");
  assert.equal(denza?.groupe, "BYD Group");
  assert.notEqual(byd?.nom, denza?.nom);
  const volvo = obtenirMarque("volvo");
  assert.equal(volvo?.groupe, "Geely Holding");
  assert.equal(volvo?.pays, "Suède");
});
