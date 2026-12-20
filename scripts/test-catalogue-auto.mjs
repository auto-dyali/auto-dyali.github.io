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
  statistiquesCatalogue,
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

test("enrichissement dataset : toutes les générations 2010–2026, aucune limite aux 2 récentes", () => {
  // gor3a/vehicle-makes-models v1.0.3 : enrichissement dédupliqué, aucune
  // motorisation inventée. Le générateur couvre TOUTES les générations dont la
  // plage de production chevauche la période obligatoire 2010–2026 (et non
  // plus seulement les deux plus récentes par modèle).
  assert.ok(GENERATIONS.length >= 1400, `générations attendues ≥ 1400, obtenu ${GENERATIONS.length}`);
  assert.ok(MOTORISATIONS.length >= 5000, `motorisations attendues ≥ 5000, obtenu ${MOTORISATIONS.length}`);
  const modelesAvecGenerations = MODELES.filter((m) => listerGenerations(m.id).length > 0).length;
  const modelesAvecMotorisations = MODELES.filter((m) => listerMotorisations(m.id).length > 0).length;
  assert.ok(modelesAvecGenerations >= 450, `modèles avec génération ≥ 450, obtenu ${modelesAvecGenerations}`);
  assert.ok(modelesAvecMotorisations >= 450, `modèles avec motorisation ≥ 450, obtenu ${modelesAvecMotorisations}`);

  // Période obligatoire : chaque génération du dataset chevauche 2010–2026.
  for (const gen of GENERATIONS) {
    if (!gen.id.includes("-dsg")) continue;
    assert.ok(gen.anneeDebut <= 2026, `génération dataset après 2026 : ${gen.id}`);
    assert.ok(
      gen.anneeFin === null || gen.anneeFin >= 2010,
      `génération dataset hors période 2010–2026 : ${gen.id} (${gen.anneeDebut}–${gen.anneeFin ?? "…"})`,
    );
  }
  // Aucun modèle ne reçoit de génération fabriquée : les identifiants dataset
  // sont séquentiels et alignés sur l'ordre du fichier généré.
  const parModele = new Map();
  for (const gen of GENERATIONS) {
    if (!gen.id.includes("-dsg")) continue;
    const liste = parModele.get(gen.modeleId) ?? [];
    liste.push(gen);
    parModele.set(gen.modeleId, liste);
  }
  for (const [modeleId, liste] of parModele) {
    const numeros = liste.map((g) => Number(g.id.slice(modeleId.length + "-dsg".length))).sort((a, b) => a - b);
    assert.deepEqual(
      numeros,
      liste.map((_, i) => i + 1),
      `identifiants de génération non séquentiels pour ${modeleId}`,
    );
  }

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

test("Peugeot : les 9 modèles demandés ont générations, années et motorisations documentées", () => {
  // Les 9 modèles sont tous présents et sélectionnables.
  const modeles = ["208", "2008", "308", "3008", "508", "5008", "Partner", "Expert", "Boxer"];
  for (const nom of modeles) {
    const modele = listerModeles("peugeot").find((m) => m.nom === nom);
    assert.ok(modele, `modèle Peugeot absent : ${nom}`);
  }
  // Cœur de gamme documenté par les sources sous licence : générations et
  // années réelles, au moins une génération active sur 2010–2026.
  const documents = ["208", "2008", "308", "3008", "508", "5008", "Partner"];
  for (const nom of documents) {
    const modele = listerModeles("peugeot").find((m) => m.nom === nom);
    const generations = listerGenerations(modele.id);
    assert.ok(generations.length > 0, `Peugeot ${nom} : aucune génération`);
    const dansPeriode = generations.filter(
      (g) => g.anneeDebut <= 2026 && (g.anneeFin === null || g.anneeFin >= 2010),
    );
    assert.ok(dansPeriode.length > 0, `Peugeot ${nom} : aucune génération 2010–2026`);
    for (const g of generations) {
      assert.ok(g.anneeDebut >= 1950 && g.anneeDebut <= 2026, `année début absurde : ${g.id}`);
      assert.ok(g.anneeFin === null || g.anneeFin >= g.anneeDebut, `plage inversée : ${g.id}`);
    }
  }
  // 208 : générations réelles depuis 2012 et motorisations documentées.
  const gens208 = listerGenerations("peugeot-208");
  assert.ok(gens208.some((g) => g.anneeDebut >= 2012 && g.anneeDebut <= 2019), "208 : génération débutant entre 2012 et 2019");
  const mots208 = listerMotorisations("peugeot-208");
  assert.ok(mots208.length >= 5, `208 : motorisations documentées attendues ≥ 5, obtenu ${mots208.length}`);
  assert.ok(mots208.some((m) => m.energie === "essence"), "208 : motorisation essence");
  assert.ok(mots208.some((m) => m.energie === "diesel"), "208 : motorisation diesel");
  assert.ok(mots208.some((m) => m.energie === "electrique"), "208 : motorisation électrique (e-208)");
  // 508 / 5008 : plusieurs générations issues du dataset (au-delà de 2).
  assert.ok(listerGenerations("peugeot-508").length >= 3, "508 : au moins 3 générations");
  assert.ok(listerGenerations("peugeot-5008").length >= 3, "5008 : au moins 3 générations");
  // Expert / Boxer / Partner : absents du dataset sous licence → aucune donnée
  // inventée. Ils restent sélectionnables (marque + modèle) avec saisie libre
  // contrôlée de la génération, de l'année et de la motorisation.
  for (const id of ["peugeot-expert", "peugeot-boxer"]) {
    assert.equal(listerGenerations(id).length, 0, `${id} : aucune génération inventée`);
    assert.equal(listerMotorisations(id).length, 0, `${id} : aucune motorisation inventée`);
    assert.ok(obtenirModele(id), `${id} : le modèle reste sélectionnable`);
  }
  // Partner : générations de base (fournisseur) mais aucune motorisation du
  // dataset après 2010 → rien n'est inventé.
  assert.ok(listerGenerations("peugeot-partner").length >= 1, "Partner : générations de base présentes");
});

test("détection des doublons : aucune génération ni motorisation dupliquée", () => {
  // Générations : même modèle + même nom + même année de début = doublon.
  const clesGenerations = new Map();
  for (const gen of GENERATIONS) {
    const cle = `${gen.modeleId}|${gen.nom.toLowerCase()}|${gen.anneeDebut}`;
    assert.ok(!clesGenerations.has(cle), `génération dupliquée : ${gen.id} (${cle})`);
    clesGenerations.set(cle, gen.id);
  }
  // Motorisations : même modèle + même libellé (insensible à la casse/accents)
  // ou même spécification technique = doublon.
  const normaliser = (v) =>
    String(v ?? "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]/g, "");
  const libelles = new Map();
  const specs = new Map();
  for (const mot of MOTORISATIONS) {
    const cleLibelle = `${mot.modeleId}|${normaliser(mot.libelle)}`;
    assert.ok(!libelles.has(cleLibelle), `motorisation dupliquée (libellé) : ${mot.id} (${cleLibelle})`);
    libelles.set(cleLibelle, mot.id);
    const cleSpec = `${mot.modeleId}|${mot.energie}|${mot.cylindree ?? ""}|${mot.puissance ?? ""}|${normaliser(mot.boite ?? "")}`;
    assert.ok(!specs.has(cleSpec), `motorisation dupliquée (spec) : ${mot.id} (${cleSpec})`);
    specs.set(cleSpec, mot.id);
  }
  // Aucune motorisation orpheline d'une génération inexistante (déjà vérifié
  // ailleurs) et aucune génération sans modèle.
  const idsModeles = new Set(MODELES.map((m) => m.id));
  for (const gen of GENERATIONS) assert.ok(idsModeles.has(gen.modeleId), `génération orpheline : ${gen.id}`);
});

test("statistiques réelles : aucune prétention de complétude mondiale sans preuve", () => {
  const stats = statistiquesCatalogue();
  assert.equal(stats.marques, MARQUES.length);
  assert.equal(stats.modeles, MODELES.length);
  assert.equal(stats.generations, GENERATIONS.length);
  assert.equal(stats.motorisations, MOTORISATIONS.length);
  assert.equal(stats.modelesAvecGeneration + stats.modelesSansGeneration, MODELES.length);
  assert.equal(stats.modelesAvecMotorisation + stats.modelesSansMotorisation, MODELES.length);
  assert.ok(stats.anneeMin >= 1950 && stats.anneeMax <= 2027, "plage d'années plausible");
  // Les lacunes sont affichées honnêtement (marques sans modèle connues).
  assert.ok(Array.isArray(stats.marquesSansModele));
  for (const nom of stats.marquesSansModele) {
    assert.ok(!listerModeles(MARQUES.find((m) => m.nom === nom).id).length, `${nom} annoncée sans modèle`);
  }
  // Couverture par année : 2010 → année courante, chaque année compte des modèles.
  const anneeCourante = new Date().getFullYear();
  assert.equal(stats.couvertureParAnnee.length, anneeCourante - 2010 + 1);
  for (const entree of stats.couvertureParAnnee) {
    assert.ok(entree.modeles > 0, `aucun modèle couvert en ${entree.annee}`);
    assert.ok(entree.modeles <= MODELES.length);
  }
  assert.ok(stats.modelesCouverts2010_2026 > 0);
  // Répartitions énergies et pays réelles.
  assert.ok(Object.keys(stats.repartitionEnergies).length >= 5, "plusieurs énergies documentées");
  let totalEnergies = 0;
  for (const valeur of Object.values(stats.repartitionEnergies)) totalEnergies += valeur;
  assert.equal(totalEnergies, MOTORISATIONS.length);
  assert.ok(stats.marquesParPays["France"] > 0, "marques françaises comptées");
  assert.ok(stats.marquesParPays["Chine"] > 0, "marques chinoises comptées");
  assert.ok(stats.marquesParPays["Japon"] > 0, "marques japonaises comptées");
  assert.ok(stats.marquesParPays["Corée du Sud"] > 0 || stats.marquesParPays["Corée"] > 0, "marques coréennes comptées");
  assert.ok(stats.marquesParPays["États-Unis"] > 0, "marques américaines comptées");
  assert.ok(stats.marquesParPays["Inde"] > 0, "marques indiennes comptées");
  assert.ok(stats.marquesParPays["Turquie"] > 0, "marque turque (TOGG) comptée");
  assert.ok(stats.marquesParPays["Iran"] > 0, "marques iraniennes comptées");
  let totalPays = 0;
  for (const valeur of Object.values(stats.marquesParPays)) totalPays += valeur;
  assert.equal(totalPays, MARQUES.length);
});

test("couverture internationale : Japon, Chine, Corée, États-Unis, Inde, Turquie, Iran, Europe", () => {
  const stats = statistiquesCatalogue();
  const parPays = stats.marquesParPays;
  for (const pays of ["Japon", "Chine", "Corée du Sud", "États-Unis", "Inde", "Turquie", "Iran"]) {
    assert.ok((parPays[pays] ?? 0) > 0, `aucune marque pour ${pays}`);
  }
  // Europe : plusieurs pays distincts couverts.
  const europe = ["France", "Allemagne", "Italie", "Royaume-Uni", "Espagne", "République tchèque", "Suède", "Roumanie"];
  for (const pays of europe) {
    assert.ok((parPays[pays] ?? 0) > 0, `aucune marque pour ${pays}`);
  }
  // Modèles couverts par pays sur la période obligatoire 2010–2026.
  const couverts = stats.modelesParPaysCouverts;
  for (const pays of ["France", "Japon", "Chine", "États-Unis", "Royaume-Uni", "Allemagne"]) {
    assert.ok((couverts[pays] ?? 0) > 0, `aucun modèle couvert 2010–2026 pour ${pays}`);
  }
});
