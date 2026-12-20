// AUTO DYALI — construction du module de données automobile enrichi.
//
// Source : gor3a/vehicle-makes-models v1.0.3 (MIT / données ODbL v1.0,
// attribution autoevolution.com). Le script ne fabrique aucune donnée : il
// reprend uniquement les générations et motorisations présentes dans le
// dataset, les rattache aux modèles AUTO DYALI existants, déduplique et
// couvre toutes les générations actives sur la période 2010–2026 (pas de
// limite aux deux plus récentes).
//
// Usage :
//   node --experimental-strip-types scripts/build-catalogue-auto-dataset.mjs \
//     /chemin/vers/vehicle-data-json/json/json
//
// Le dossier source contient un fichier <marque>.json par constructeur
// (release vehicle-data-json.zip de gor3a/vehicle-makes-models).

import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { MARQUES } from "../src/lib/catalogue-auto/marques.ts";
import { MODELES } from "../src/lib/catalogue-auto/modeles.ts";
import { GENERATIONS, MOTORISATIONS } from "../src/lib/catalogue-auto/fiches.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));
const sourceDir = process.argv[2];
if (!sourceDir) {
  console.error("Usage : node --experimental-strip-types scripts/build-catalogue-auto-dataset.mjs <dossier-json>");
  process.exit(64);
}

const norm = (value) =>
  String(value ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");

const slug = (value) =>
  String(value ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "x";

// Correspondance des libellés de marques entre AUTO DYALI et le dataset.
const ALIAS_MARQUES = {
  "ds-automobiles": "DS",
  "range-rover": "Land Rover",
  "defender": "Land Rover",
  "discovery": "Land Rover",
  "kg-mobility": "KGM",
  ssangyong: "SsangYong",
  "xiaomi-auto": "Xiaomi",
  "tata-motors": "Tata",
  gwm: "Great Wall",
  "ineos-automotive": "Ineos",
  "force-motors": "Force Motors",
  "hindustan-motors": "Hindustan",
  "maruti-suzuki": "Maruti Suzuki",
  "im-motors": "IM",
  "mercedes-benz": "Mercedes-Benz",
};

// Correspondances de modèles vérifiées manuellement (libellé AUTO DYALI →
// libellé dataset). Aucune motorisation ni année n'est inventée : le modèle
// sert uniquement à retrouver la fiche existante du dataset.
const ALIAS_MODELES = {
  "bmw|Série 1": "1 Series",
  "bmw|Série 2": "2 Series",
  "bmw|Série 3": "3 Series",
  "bmw|Série 4": "4 Series",
  "bmw|Série 5": "5 Series",
  "bmw|Série 6": "6 Series",
  "bmw|Série 7": "7 Series",
  "bmw|Série 8": "8 Series",
  "mercedes-benz|Classe A": "MERCEDES BENZ A-Klasse",
  "mercedes-benz|Classe B": "MERCEDES BENZ B-Klasse",
  "mercedes-benz|Classe C": "MERCEDES BENZ C-Klasse",
  "mercedes-benz|Classe S": "MERCEDES BENZ S-Class",
  "mercedes-benz|Classe G": "MERCEDES BENZ G-Klasse",
  "mercedes-benz|CLA": "MERCEDES BENZ CLA Klasse",
  "mercedes-benz|CLS": "MERCEDES BENZ CLS-Klasse",
  "mercedes-benz|GLA": "MERCEDES BENZ GLA",
  "mercedes-benz|GLB": "MERCEDES BENZ GLB",
  "mercedes-benz|GLC": "MERCEDES BENZ GLC Class",
  "mercedes-benz|GLE": "MERCEDES BENZ GLE-Class",
  "mercedes-benz|GLS": "MERCEDES BENZ GLS-Class",
  "mercedes-benz|EQA": "MERCEDES BENZ EQA",
  "mercedes-benz|EQB": "MERCEDES BENZ EQB",
  "mercedes-benz|EQE": "MERCEDES BENZ EQE",
  "mercedes-benz|EQS": "MERCEDES BENZ EQS",
  "honda|Jazz": "Jazz / Fit",
  "mazda|Mazda 2": "2 / Demio",
  "mazda|Mazda 3": "3 / Axela",
  "mazda|Mazda 6": "6 / Atenza",
  "mazda|MX-5": "MX-5 / Miata",
  "toyota|Land Cruiser": "Land Cruiser / Prado",
  "toyota|Highlander": "Highlander / Kluger",
  "nissan|Almera": "Almera / Pulsar",
  "nissan|Navara": "Navara / Frontier",
  "nissan|Patrol": "Patrol LWB",
  "hyundai|Tucson": "ix35 / Tucson",
  "kia|Carnival": "Carnival / Sedona",
  "chevrolet|Spark": "Matiz / Spark",
  "chevrolet|Aveo": "Aveo / Kalos",
  "fiat|Grande Punto": "Grande Punto / Punto Evo",
  "ford|Focus": "Focus US",
  "ford|F-150": "F-150 Regular Cab",
  "ford|Fusion": "Fusion European",
  "land-rover|Defender": "Defender 110",
  "mini|Cooper": "Hatch",
  "peugeot|Partner": "Partner Combi",
  "volkswagen|Transporter": "Transporter Kombi",
  "volkswagen|Jetta": "Jetta / Vento / Bora",
  "renault|R4 E-Tech": "4 E-Tech",
  "renault|R5 E-Tech": "5 E-Tech",
  "renault|Symbol": "Clio Symbol / Thalia",
  "ds|DS 3": "AUTOMOBILES DS 3",
  "ds|DS 4": "AUTOMOBILES DS 4",
  "ds|DS 7": "AUTOMOBILES DS 7",
  "ds|DS 9": "AUTOMOBILES DS 9",
  "porsche|911": "911 Carrera",
  "ferrari|296": "296 GTB",
  "mg|MG3": "MG 3",
  "mg|MG4": "MG 4",
  "mg|MG5": "MG 5",
  "mg|MG6": "MG 6",
  "jaecoo|Jaecoo 7": "7",
  "omoda|Omoda 5": "5",
  "omoda|Omoda 7": "7",
  "polestar|Polestar 2": "2",
  "polestar|Polestar 3": "3",
  "polestar|Polestar 4": "4",
  "geely|Coolray": "Coolray",
};

const ENERGY_MAP = {
  gasoline: "essence",
  petrol: "essence",
  "regular gasoline": "essence",
  "premium gasoline": "essence",
  diesel: "diesel",
  electric: "electrique",
  "plug-in hybrid": "hybride_rechargeable",
  hybrid: "hybride",
  "hybrid gasoline": "hybride",
  "hybrid diesel": "hybride",
  "mild hybrid": "hybride",
  "mild hybrid diesel": "hybride",
  lpg: "gpl",
  "liquefied petroleum gas (lpg)": "gpl",
  "natural gas": "gnv",
  "ng-biomethane": "gnv",
  gnl: "gnv",
  "hydrogen fuel cell": "hydrogene",
};

const DRIVETRAIN_MAP = {
  "front wheel drive": "traction",
  "rear wheel drive": "propulsion",
  "all wheel drive": "4x4",
  "four wheel drive": "4x4",
  "4wd": "4x4",
  "awd": "4x4",
};

function boiteLisible(brute) {
  const raw = String(brute ?? "").trim();
  if (!raw) return null;
  const bas = raw.toLowerCase();
  if (bas.includes("cvt")) return "CVT";
  if (bas.includes("dedicated hybrid")) return "Transmission hybride dédiée";
  const vitesse = bas.match(/(\d+)\s*[- ]?\s*speed/)?.[1];
  if (bas.includes("manual") || bas.includes("manuelle")) {
    return vitesse ? `Manuelle ${vitesse}` : "Manuelle";
  }
  if (
    bas.includes("automatic") ||
    bas.includes("automatique") ||
    bas.includes("dsg") ||
    bas.includes("steptronic") ||
    bas.includes("tiptronic")
  ) {
    return vitesse ? `Automatique ${vitesse}` : "Automatique";
  }
  return raw.slice(0, 60);
}

function libelleLisible(brute) {
  const raw = String(brute ?? "").trim();
  const nettoye = raw.replace(/\s*\(\d+(?:[.,]\d+)?\s*HP\)\s*$/i, "").replace(/\s+/g, " ").trim();
  return (nettoye || raw).slice(0, 100);
}

// ------------------------------------------------------------ dataset JSON
const datasetMakes = new Map();
for (const fichier of readdirSync(sourceDir)) {
  if (!fichier.endsWith(".json") || fichier === "all.json") continue;
  let contenu;
  try {
    contenu = JSON.parse(readFileSync(join(sourceDir, fichier), "utf8"));
  } catch {
    continue;
  }
  for (const make of contenu?.makes ?? []) {
    if (make?.name) datasetMakes.set(make.name, make);
  }
}

const datasetParNorm = new Map([...datasetMakes.keys()].map((nom) => [norm(nom), nom]));
const mappingMarques = new Map();
for (const marque of MARQUES) {
  const parNom = datasetParNorm.get(norm(marque.nom));
  const parAlias = ALIAS_MARQUES[marque.id];
  if (parNom) mappingMarques.set(marque.id, parNom);
  else if (parAlias && datasetMakes.has(parAlias)) mappingMarques.set(marque.id, parAlias);
  else if (datasetMakes.has(marque.nom)) mappingMarques.set(marque.id, marque.nom);
}

function indexModelesDataset(makeName) {
  const make = datasetMakes.get(makeName);
  const index = new Map();
  const makeNorm = norm(makeName);
  for (const modele of make?.models ?? []) {
    const brut = String(modele.name ?? "").trim();
    if (!brut) continue;
    const clefs = new Set([norm(brut)]);
    const sansMake = norm(brut).startsWith(makeNorm) ? norm(brut).slice(makeNorm.length) : null;
    if (sansMake) clefs.add(sansMake);
    if (makeNorm === "ds" && norm(brut).startsWith("automobilesds")) {
      clefs.add(norm(brut).slice("automobilesds".length));
    }
    for (const morceau of brut.split("/")) {
      const nm = norm(morceau);
      if (nm) clefs.add(nm);
      if (nm.startsWith(makeNorm) && nm.length > makeNorm.length) clefs.add(nm.slice(makeNorm.length));
    }
    for (const clef of clefs) if (clef && !index.has(clef)) index.set(clef, modele);
  }
  return index;
}

const indexParMake = new Map();
for (const makeName of new Set(mappingMarques.values())) {
  indexParMake.set(makeName, indexModelesDataset(makeName));
}

// ------------------------------------------------------- correspondances
const generationsExistantes = new Map();
for (const gen of GENERATIONS) {
  // La base initiale seule sert de référence : l'enrichissement est
  // reproductible (jamais dédupliqué contre une génération déjà importée).
  if (gen.id.includes("-dsg")) continue;
  if (!generationsExistantes.has(gen.modeleId)) generationsExistantes.set(gen.modeleId, []);
  generationsExistantes.get(gen.modeleId).push(gen);
}
const motorisationsExistantes = new Map();
for (const mot of MOTORISATIONS) {
  if (mot.id.startsWith("mot-ds")) continue;
  if (!motorisationsExistantes.has(mot.modeleId)) motorisationsExistantes.set(mot.modeleId, []);
  motorisationsExistantes.get(mot.modeleId).push(mot);
}

const generationsDataset = [];
const motorisationsDataset = [];
const stats = {
  marquesMappees: mappingMarques.size,
  modelesMappes: 0,
  generationsAjoutees: 0,
  motorisationsAjoutees: 0,
  modelesAvecDonnees: 0,
  energies: {},
  types: {},
};

function clesModeles(brut) {
  return [norm(brut), norm(brut.replace(/^AUTOMOBILES\s+/i, ""))];
}

for (const modele of [...MODELES].sort((a, b) => a.id.localeCompare(b.id))) {
  const makeName = mappingMarques.get(modele.marqueId);
  if (!makeName) continue;
  const index = indexParMake.get(makeName);
  const alias = ALIAS_MODELES[`${modele.marqueId}|${modele.nom}`];
  let ficheDataset = null;
  const candidats = [
    ...(alias ? [alias] : []),
    modele.nom,
    ...modele.nom.split("/").map((p) => p.trim()),
  ];
  for (const candidat of candidats) {
    for (const clef of clesModeles(candidat)) {
      ficheDataset = index.get(clef);
      if (ficheDataset) break;
    }
    if (ficheDataset) break;
  }
  if (!ficheDataset) continue;
  stats.modelesMappes += 1;

  // Générations utilisables : années valides, moteurs présents et période
  // couverte obligatoire 2010–2026 (une génération commencée avant 2010 mais
  // encore produite après 2010 est conservée). Aucune donnée inventée : seules
  // les générations réellement présentes dans le dataset sont retenues.
  const PERIODE_DEBUT = 2010;
  const PERIODE_FIN = 2026;
  const brutSource = (ficheDataset.generations ?? []).filter((g) => {
    const debut = Number(g?.yearStart);
    if (!Number.isFinite(debut) || debut > PERIODE_FIN) return false;
    const finBrute = g?.yearEnd;
    if (finBrute !== null && finBrute !== undefined) {
      const fin = Number(finBrute);
      if (!Number.isFinite(fin) || fin < PERIODE_DEBUT || fin < debut) return false;
    }
    return (g?.engines?.length ?? 0) > 0;
  });
  // Détection et fusion des doublons de générations : même nom et même année
  // de début = même génération (la source peut la décliner plusieurs fois avec
  // une année de fin divergente). On fusionne les moteurs réels et on retient
  // la plage la plus large (une fin absente = « toujours en production »).
  const parCleGeneration = new Map();
  for (const g of brutSource) {
    const anneeDebut = Math.max(1950, Number(g.yearStart));
    const anneeFin = g.yearEnd === null || g.yearEnd === undefined ? null : Number(g.yearEnd);
    const nom = String(g.name ?? "").trim() || `${modele.nom} (${anneeDebut})`;
    const cle = `${norm(nom)}|${anneeDebut}`;
    const existante = parCleGeneration.get(cle);
    if (existante) {
      existante.engines.push(...(g.engines ?? []));
      // Plage la plus large : une année de fin absente signifie « en production ».
      if (anneeFin === null || existante.anneeFin === null) existante.anneeFin = null;
      else existante.anneeFin = Math.max(existante.anneeFin, anneeFin);
      continue;
    }
    parCleGeneration.set(cle, { nom, anneeDebut, anneeFin, engines: [...(g.engines ?? [])] });
  }
  const generationsSource = [...parCleGeneration.values()].sort(
    (a, b) => b.anneeDebut - a.anneeDebut || (b.anneeFin ?? 9999) - (a.anneeFin ?? 9999),
  );
  if (generationsSource.length === 0) continue;

  const bases = generationsExistantes.get(modele.id) ?? [];
  const dejaDesGenerations = bases.length > 0;
  const generationsAjouteesPourModele = [];
  if (!dejaDesGenerations) {
    // Toutes les générations de la période 2010–2026 sont ajoutées (pas de
    // limite aux deux plus récentes) ; identifiants séquentiels alignés sur
    // `fiches.ts` (`${modeleId}-dsg1..N`).
    generationsSource.forEach((gen, idx) => {
      const id = `${modele.id}-dsg${idx + 1}`;
      generationsDataset.push([modele.id, gen.nom, gen.anneeDebut, gen.anneeFin]);
      generationsAjouteesPourModele.push({ ...gen, id });
    });
  }

  // Pour un modèle qui possède déjà des générations AUTO DYALI, les moteurs du
  // dataset sont rattachés à la génération de base qui chevauche le plus leurs
  // années réelles (aucune génération synthétique dupliquée).
  const generationBasePour = (gen) => {
    let meilleure = null;
    let meilleurScore = 0;
    for (const base of bases) {
      const debut = Math.max(gen.anneeDebut, base.anneeDebut);
      const fin = Math.min(
        gen.anneeFin === null ? PERIODE_FIN : gen.anneeFin,
        base.anneeFin === null ? PERIODE_FIN : base.anneeFin,
      );
      const chevauchement = fin - debut + 1;
      if (chevauchement > meilleurScore) {
        meilleurScore = chevauchement;
        meilleure = base;
      }
    }
    return meilleure?.id ?? null;
  };

  const labelExistants = new Set(
    (motorisationsExistantes.get(modele.id) ?? []).map((m) => norm(m.libelle)),
  );
  const specsExistantes = new Set(
    (motorisationsExistantes.get(modele.id) ?? []).map(
      (m) => `${m.energie}|${m.cylindree ?? ""}|${m.puissance ?? ""}|${norm(m.boite ?? "")}`,
    ),
  );
  const vus = new Set();
  let ajoutPourModele = false;

  generationsSource.forEach((gen) => {
    const gid = dejaDesGenerations
      ? generationBasePour(gen)
      : generationsAjouteesPourModele.find(
          (g) => g.nom === gen.nom && g.anneeDebut === gen.anneeDebut && g.anneeFin === gen.anneeFin,
        )?.id ?? null;
    for (const engine of gen.engines) {
      const energie = ENERGY_MAP[String(engine?.fuelType ?? "").trim().toLowerCase()];
      if (!energie) continue;
      const libelle = libelleLisible(engine?.label);
      if (!libelle) continue;
      const cylindreeBrute = Number(engine?.displacementCc);
      const cylindree =
        Number.isFinite(cylindreeBrute) && cylindreeBrute >= 50 && cylindreeBrute <= 10000
          ? Math.round(cylindreeBrute)
          : null;
      const puissanceBrute = Number(engine?.powerHp);
      const puissance =
        Number.isFinite(puissanceBrute) && puissanceBrute >= 1 && puissanceBrute <= 2500
          ? Math.round(puissanceBrute)
          : null;
      const boite = boiteLisible(engine?.transmission);
      const transmission = DRIVETRAIN_MAP[String(engine?.drivetrain ?? "").trim().toLowerCase()] ?? null;
      const cle = `${norm(libelle)}|${energie}|${cylindree ?? ""}|${puissance ?? ""}|${norm(boite ?? "")}`;
      const spec = `${energie}|${cylindree ?? ""}|${puissance ?? ""}|${norm(boite ?? "")}`;
      if (vus.has(cle) || labelExistants.has(norm(libelle)) || specsExistantes.has(spec)) continue;
      vus.add(cle);
      labelExistants.add(norm(libelle));
      specsExistantes.add(spec);
      // Une même motorisation peut apparaître sur deux générations : la
      // première occurrence (génération la plus récente) est conservée.
      motorisationsDataset.push([
        modele.id,
        gid,
        libelle,
        energie,
        cylindree,
        puissance,
        boite,
        transmission,
      ]);
      stats.energies[energie] = (stats.energies[energie] ?? 0) + 1;
      ajoutPourModele = true;
    }
  });
  if (generationsAjouteesPourModele.length > 0 || ajoutPourModele) {
    stats.modelesAvecDonnees += 1;
  }
}

stats.motorisationsAjoutees = motorisationsDataset.length;
stats.generationsAjoutees = generationsDataset.length;

const sortie = `/**
 * AUTO DYALI — Catalogue automobile international : enrichissement dataset.
 *
 * FICHIER GÉNÉRÉ par scripts/build-catalogue-auto-dataset.mjs — ne pas éditer
 * à la main. Source : gor3a/vehicle-makes-models v1.0.3 (licence code MIT,
 * données ODbL v1.0, attribution autoevolution.com). Voir DATASET-SOURCE.md.
 *
 * Format générations : [modeleId, nom, anneeDebut, anneeFin|null]
 * Format motorisations : [modeleId, generationId|null, libelle, energie,
 *   cylindree|null, puissance|null, boite|null, transmission|null]
 */

import type { Energie } from "./types";

export const GENERATIONS_DATASET: [string, string, number, number | null][] = ${JSON.stringify(generationsDataset)};

export const MOTORISATIONS_DATASET: [
  string,
  string | null,
  string,
  Energie,
  number | null,
  number | null,
  string | null,
  "traction" | "propulsion" | "4x4" | null,
][] = ${JSON.stringify(motorisationsDataset)};
`;

const cible = resolve(__dirname, "../src/lib/catalogue-auto/dataset.ts");
writeFileSync(cible, sortie, "utf8");
// Totaux RÉELS après régénération : base seule (fiches fournisseur) + dataset.
// `GENERATIONS`/`MOTORISATIONS` importés contiennent l'ANCIEN dataset : on
// retire ces entrées pour ne pas compter deux fois le même enrichissement.
const baseGenerations = GENERATIONS.filter((g) => !g.id.includes("-dsg")).length;
const baseMotorisations = MOTORISATIONS.filter((m) => !m.id.startsWith("mot-ds")).length;
console.log(
  JSON.stringify(
    {
      ...stats,
      fichier: cible,
      octets: Buffer.byteLength(sortie, "utf8"),
      marquesTotal: MARQUES.length,
      modelesTotal: MODELES.length,
      generationsBase: baseGenerations,
      generationsDataset: generationsDataset.length,
      generationsTotal: baseGenerations + generationsDataset.length,
      motorisationsBase: baseMotorisations,
      motorisationsDataset: motorisationsDataset.length,
      motorisationsTotal: baseMotorisations + motorisationsDataset.length,
    },
    null,
    2,
  ),
);
