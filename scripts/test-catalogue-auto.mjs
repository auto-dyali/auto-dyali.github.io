// AUTO DYALI — catalogue automobile international : intégrité et dépendances.
// Exécution : node --test scripts/test-catalogue-auto.mjs

import test from "node:test";
import assert from "node:assert/strict";
import {
  ANNEE_MAX,
  ANNEE_MIN,
  ENERGIES,
  TYPES_VEHICULE,
  anneeHorsGeneration,
  anneesPlausibles,
  listerGenerations,
  listerMarques,
  listerMarquesParType,
  listerModeles,
  listerModelesParType,
  listerMotorisations,
  listerMotorisationsParEnergie,
  listerTypesVehicules,
  obtenirMarque,
  obtenirModele,
  rechercherCatalogue,
  rechercherVehicules,
  typeDeModele,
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

test("enrichissement dataset : générations et motorisations structurées présentes", () => {
  // gor3a/vehicle-makes-models v1.0.3 : enrichissement dédupliqué, aucune
  // motorisation inventée. Seuils de non-régression sur la couverture réelle.
  assert.ok(GENERATIONS.length >= 850, `générations attendues ≥ 850, obtenu ${GENERATIONS.length}`);
  assert.ok(MOTORISATIONS.length >= 2500, `motorisations attendues ≥ 2500, obtenu ${MOTORISATIONS.length}`);
  const modelesAvecGenerations = MODELES.filter((m) => listerGenerations(m.id).length > 0).length;
  const modelesAvecMotorisations = MODELES.filter((m) => listerMotorisations(m.id).length > 0).length;
  assert.ok(modelesAvecGenerations >= 500, `modèles avec génération ≥ 500, obtenu ${modelesAvecGenerations}`);
  assert.ok(modelesAvecMotorisations >= 500, `modèles avec motorisation ≥ 500, obtenu ${modelesAvecMotorisations}`);

  const idsGenerations = new Set(GENERATIONS.map((g) => g.id));
  assert.equal(idsGenerations.size, GENERATIONS.length, "identifiant de génération dupliqué");
  const idsMotorisations = new Set(MOTORISATIONS.map((m) => m.id));
  assert.equal(idsMotorisations.size, MOTORISATIONS.length, "identifiant de motorisation dupliqué");
  for (const mot of MOTORISATIONS) {
    if (mot.generationId) {
      assert.ok(idsGenerations.has(mot.generationId), `génération référencée absente : ${mot.generationId} (${mot.id})`);
    }
    assert.ok(
      mot.cylindree === undefined || (Number.isInteger(mot.cylindree) && mot.cylindree >= 50 && mot.cylindree <= 10000),
      `cylindrée hors bornes : ${mot.id}`,
    );
    assert.ok(
      mot.puissance === undefined || (Number.isInteger(mot.puissance) && mot.puissance >= 1 && mot.puissance <= 2500),
      `puissance hors bornes : ${mot.id}`,
    );
    if (mot.transmission !== undefined) {
      assert.ok(["traction", "propulsion", "4x4"].includes(mot.transmission), `transmission invalide : ${mot.id}`);
    }
  }
  // Plusieurs énergies et transmissions issues du dataset.
  const energiesPresentes = new Set(MOTORISATIONS.map((m) => m.energie));
  for (const e of ["essence", "diesel", "hybride", "hybride_rechargeable", "electrique", "gpl"]) {
    assert.ok(energiesPresentes.has(e), `énergie absente du catalogue : ${e}`);
  }
  assert.ok(MOTORISATIONS.some((m) => m.transmission === "4x4" && m.boite), "transmission 4x4 renseignée");
});

test("type de véhicule : premier niveau de sélection dépendant", () => {
  assert.equal(listerTypesVehicules().length, 5);
  assert.deepEqual(
    TYPES_VEHICULE.map((t) => t.valeur),
    ["tourisme", "suv", "4x4", "utilitaire", "pickup"],
  );
  const suvRenault = listerModelesParType("renault", "suv").map((m) => m.nom);
  assert.ok(suvRenault.includes("Captur"));
  assert.ok(!suvRenault.includes("Clio"), "Clio n'est pas un SUV");
  const utilRenault = listerModelesParType("renault", "utilitaire").map((m) => m.nom);
  assert.ok(utilRenault.includes("Master"));
  assert.ok(listerModelesParType("toyota", "pickup").some((m) => m.nom === "Hilux"));
  assert.equal(typeDeModele(obtenirModele("renault-clio")), "tourisme");
  assert.equal(typeDeModele(obtenirModele("renault-captur")), "suv");
  assert.equal(typeDeModele(obtenirModele("toyota-hilux")), "pickup");
  const marquesSuv = listerMarquesParType("suv").map((m) => m.id);
  assert.ok(marquesSuv.includes("byd"), "BYD présent en SUV");
  assert.ok(!listerMarquesParType("pickup").some((m) => m.id === "ferrari"), "Ferrari sans pick-up");
  // Chaque marque listée pour un type a bien au moins un modèle de ce type.
  for (const type of TYPES_VEHICULE.map((t) => t.valeur)) {
    for (const marque of listerMarquesParType(type)) {
      assert.ok(listerModelesParType(marque.id, type).length > 0, `${marque.nom} sans modèle ${type}`);
    }
  }
});

test("modèles récents & motorisations : thermique, hybride, électrique, chinois", () => {
  assert.equal(typeDeModele(obtenirModele("byd-atto-3")), "suv");
  const atto3 = listerMotorisations("byd-atto-3");
  assert.ok(atto3.some((m) => m.energie === "electrique" && m.cylindree === undefined && (m.puissance ?? 0) > 0));
  assert.ok(listerGenerations("byd-atto-3").length >= 1, "Atto 3 : génération issue du dataset");
  const mg4 = listerMotorisations("mg-mg4");
  assert.ok(mg4.some((m) => m.energie === "electrique" && m.boite?.startsWith("Automatique")));
  const tiggo7 = listerMotorisations("chery-tiggo-7");
  assert.ok(tiggo7.some((m) => m.energie === "essence"), "Chery Tiggo 7 essence");
  assert.ok(tiggo7.some((m) => m.energie === "hybride_rechargeable"), "Chery Tiggo 7 PHEV");
  const bmw3 = listerMotorisations("bmw-serie-3");
  const bmwDataset = bmw3.find((m) => m.boite === "Automatique 8" && m.transmission === "propulsion");
  assert.ok(bmwDataset, "BMW Série 3 : motorisation dataset avec boîte et transmission");
  assert.ok(bmw3.some((m) => m.energie === "diesel"));
  assert.ok(listerMotorisations("toyota-corolla").some((m) => m.energie === "hybride"), "Corolla HEV");
  assert.ok(listerMotorisations("renault-clio").some((m) => m.cylindree === 999 && m.puissance === 90));
  // Marques chinoises présentes au catalogue (même sans fiche moteur : saisie libre possible).
  for (const id of ["byd", "mg", "chery", "geely", "haval", "tank", "ora", "jetour", "omoda", "jaecoo", "xiaomi"]) {
    assert.ok(listerModeles(id).length > 0, `modèles chinois attendus pour ${id}`);
  }
});

test("recherche rapide : marque, modèle, alias et filtre type", () => {
  const clio = rechercherCatalogue("clio");
  assert.ok(clio.some((r) => r.marque.id === "renault" && r.modele.nom === "Clio" && r.type === "tourisme"));
  const seal = rechercherCatalogue("seal");
  assert.ok(seal.some((r) => r.marque.id === "byd" && r.modele.nom === "Seal"));
  const suvByd = rechercherCatalogue("atto", { type: "suv" });
  assert.ok(suvByd.length >= 1 && suvByd.every((r) => r.type === "suv"));
  assert.equal(rechercherCatalogue("atto", { type: "pickup" }).length, 0);
  assert.ok(rechercherCatalogue("hilux").some((r) => r.type === "pickup"));
});
