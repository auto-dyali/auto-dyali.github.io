/**
 * AUTO DYALI — Catalogue automobile : générations et motorisations.
 *
 * Couverture initiale volontairement concentrée sur les modèles à fort
 * passage en atelier (Maroc + marché international courant). Chaque niveau
 * de sélection propose toujours « Autre » : une fiche manquante ne bloque
 * jamais l'enregistrement. Enrichissement progressif prévu.
 */

import { TYPES_VEHICULE } from "./types.ts";
import type { Generation, Motorisation, TypeVehicule } from "./types";
import { GENERATIONS_DATASET, MOTORISATIONS_DATASET } from "./dataset.ts";

// ------------------------------------------------------------------------- Générations
// Format : [modeleId, nom, anneeDebut, anneeFin|null].
const GENERATIONS_BRUTES: [string, string, number, number | null][] = [
  ["renault-clio", "Clio II", 1998, 2005],
  ["renault-clio", "Clio III", 2005, 2012],
  ["renault-clio", "Clio IV", 2012, 2019],
  ["renault-clio", "Clio V", 2019, null],
  ["renault-megane", "Mégane II", 2002, 2008],
  ["renault-megane", "Mégane III", 2008, 2016],
  ["renault-megane", "Mégane IV", 2016, 2022],
  ["renault-kangoo", "Kangoo I", 1997, 2007],
  ["renault-kangoo", "Kangoo II", 2007, 2021],
  ["renault-kangoo", "Kangoo III", 2021, null],
  ["renault-master", "Master II", 1998, 2010],
  ["renault-master", "Master III", 2010, null],
  ["renault-scenic", "Scénic III", 2009, 2016],
  ["renault-symbol", "Symbol I", 1999, 2012],
  ["dacia-duster", "Duster I", 2010, 2017],
  ["dacia-duster", "Duster II", 2017, null],
  ["dacia-sandero", "Sandero II", 2012, 2020],
  ["dacia-sandero", "Sandero III", 2020, null],
  ["dacia-logan", "Logan MCV / Logan II", 2012, 2020],
  ["dacia-logan", "Logan III", 2020, null],
  ["dacia-spring", "Spring", 2021, null],
  ["dacia-jogger", "Jogger", 2021, null],
  ["dacia-lodgy", "Lodgy", 2012, 2022],
  ["dacia-dokker", "Dokker", 2012, 2021],
  ["peugeot-208", "208 I", 2012, 2019],
  ["peugeot-208", "208 II", 2019, null],
  ["peugeot-206", "206", 1998, 2010],
  ["peugeot-207", "207", 2006, 2014],
  ["peugeot-301", "301", 2012, 2021],
  ["peugeot-308", "308 I", 2007, 2013],
  ["peugeot-308", "308 II", 2013, 2021],
  ["peugeot-308", "308 III", 2021, null],
  ["peugeot-2008", "2008 I", 2013, 2019],
  ["peugeot-2008", "2008 II", 2019, null],
  ["peugeot-3008", "3008 I", 2009, 2016],
  ["peugeot-3008", "3008 II", 2016, 2023],
  ["peugeot-3008", "3008 III", 2023, null],
  ["peugeot-partner", "Partner I", 1996, 2018],
  ["peugeot-partner", "Partner III", 2018, null],
  ["citroen-c3", "C3 I", 2002, 2009],
  ["citroen-c3", "C3 II", 2009, 2016],
  ["citroen-c3", "C3 III", 2016, null],
  ["citroen-c4", "C4 I", 2004, 2010],
  ["citroen-c4", "C4 II / Cactus", 2010, 2020],
  ["citroen-c4", "C4 III", 2020, null],
  ["citroen-berlingo", "Berlingo M59", 1996, 2018],
  ["citroen-berlingo", "Berlingo K9", 2018, null],
  ["volkswagen-golf", "Golf VI", 2008, 2012],
  ["volkswagen-golf", "Golf VII", 2012, 2019],
  ["volkswagen-golf", "Golf VIII", 2019, null],
  ["volkswagen-polo", "Polo V", 2009, 2017],
  ["volkswagen-polo", "Polo VI", 2017, null],
  ["volkswagen-passat", "Passat B7", 2010, 2014],
  ["volkswagen-passat", "Passat B8", 2014, 2023],
  ["volkswagen-tiguan", "Tiguan I", 2007, 2015],
  ["volkswagen-tiguan", "Tiguan II", 2015, 2023],
  ["skoda-octavia", "Octavia II", 2004, 2013],
  ["skoda-octavia", "Octavia III", 2012, 2019],
  ["skoda-octavia", "Octavia IV", 2019, null],
  ["seat-leon", "León II", 2005, 2012],
  ["seat-leon", "León III", 2012, 2020],
  ["seat-leon", "León IV", 2020, null],
  ["opel-corsa", "Corsa D", 2006, 2014],
  ["opel-corsa", "Corsa E", 2014, 2019],
  ["opel-corsa", "Corsa F", 2019, null],
  ["opel-astra", "Astra J", 2009, 2015],
  ["opel-astra", "Astra K", 2015, 2021],
  ["mercedes-benz-classe-c", "W204", 2007, 2014],
  ["mercedes-benz-classe-c", "W205", 2014, 2021],
  ["mercedes-benz-classe-c", "W206", 2021, null],
  ["mercedes-benz-sprinter", "NCV3", 2006, 2018],
  ["mercedes-benz-sprinter", "VS30", 2018, null],
  ["bmw-serie-3", "F30", 2011, 2019],
  ["bmw-serie-3", "G20", 2018, null],
  ["audi-a3", "8V", 2012, 2020],
  ["audi-a3", "8Y", 2020, null],
  ["toyota-yaris", "Yaris III", 2011, 2020],
  ["toyota-yaris", "Yaris IV", 2020, null],
  ["toyota-corolla", "Corolla XI", 2013, 2019],
  ["toyota-corolla", "Corolla XII", 2019, null],
  ["toyota-rav4", "RAV4 IV", 2012, 2018],
  ["toyota-rav4", "RAV4 V", 2018, null],
  ["toyota-hilux", "Hilux VII", 2004, 2015],
  ["toyota-hilux", "Hilux VIII", 2015, null],
  ["toyota-land-cruiser", "Prado 150", 2009, 2021],
  ["toyota-land-cruiser", "300", 2021, null],
  ["nissan-qashqai", "J11", 2013, 2021],
  ["nissan-qashqai", "J12", 2021, null],
  ["nissan-micra", "K13", 2010, 2016],
  ["nissan-micra", "K14", 2016, null],
  ["hyundai-tucson", "Tucson III", 2015, 2020],
  ["hyundai-tucson", "Tucson IV", 2020, null],
  ["hyundai-kona", "Kona I", 2017, 2023],
  ["hyundai-kona", "Kona II", 2023, null],
  ["kia-sportage", "Sportage IV", 2015, 2021],
  ["kia-sportage", "Sportage V", 2021, null],
  ["fiat-500", "500 312", 2007, 2023],
  ["fiat-500", "New 500 (BEV)", 2020, null],
  ["fiat-panda", "Panda II", 2011, null],
  ["fiat-punto", "Punto II/III", 1999, 2018],
  ["ford-fiesta", "Fiesta VII", 2008, 2017],
  ["ford-fiesta", "Fiesta VIII", 2017, 2023],
];

const GENERATIONS_INITIALES: Generation[] = GENERATIONS_BRUTES.map(([modeleId, nom, anneeDebut, anneeFin], i) => ({
  id: `${modeleId}-gen${i + 1}`,
  modeleId,
  nom,
  anneeDebut,
  anneeFin,
}));

// ------------------------------------------------------------------------- Motorisations
// Format : [modeleId, libellé, énergie, cylindrée?, puissance?, boîte?].
const MOTORISATIONS_BRUTES: [string, string, Motorisation["energie"], (number | null)?, (number | null)?, string?][] = [
  // Renault / Dacia
  ["renault-clio", "1.0 TCe 90", "essence", 999, 90, "manuelle 5"],
  ["renault-clio", "1.0 TCe 100 GPL", "gpl", 999, 100, "manuelle 6"],
  ["renault-clio", "1.5 Blue dCi 95", "diesel", 1461, 95, "manuelle 6"],
  ["renault-clio", "1.5 Blue dCi 115", "diesel", 1461, 115, "manuelle 6"],
  ["renault-clio", "E-Tech 145 hybride", "hybride", 1598, 145, "automatique"],
  ["renault-megane", "1.3 TCe 115", "essence", 1332, 115, "manuelle 6"],
  ["renault-megane", "1.3 TCe 140", "essence", 1332, 140, "automatique 7"],
  ["renault-megane", "1.5 Blue dCi 115", "diesel", 1461, 115, "manuelle 6"],
  ["renault-megane", "E-Tech 160 électrique", "electrique", null, 160, "automatique"],
  ["renault-captur", "1.0 TCe 90", "essence", 999, 90, "manuelle 5"],
  ["renault-captur", "1.3 TCe 130", "essence", 1332, 130, "automatique 7"],
  ["renault-captur", "1.5 Blue dCi 95", "diesel", 1461, 95, "manuelle 6"],
  ["renault-austral", "1.3 TCe 140", "essence", 1332, 140, "automatique"],
  ["renault-austral", "1.2 TCe 160 hybride", "hybride", 1598, 160, "automatique"],
  ["dacia-duster", "1.0 TCe 100 GPL", "gpl", 999, 100, "manuelle 6"],
  ["dacia-duster", "1.3 TCe 130", "essence", 1332, 130, "automatique"],
  ["dacia-duster", "1.5 Blue dCi 115", "diesel", 1461, 115, "manuelle 6"],
  ["dacia-duster", "TCe 130 4x4", "essence", 1332, 130, "manuelle 6"],
  ["dacia-sandero", "1.0 SCe 65", "essence", 999, 65, "manuelle 5"],
  ["dacia-sandero", "1.0 TCe 90 GPL", "gpl", 999, 90, "manuelle 6"],
  ["dacia-sandero", "1.5 Blue dCi 95", "diesel", 1461, 95, "manuelle 5"],
  ["dacia-logan", "1.0 SCe 65", "essence", 999, 65, "manuelle 5"],
  ["dacia-logan", "1.0 TCe 100 GPL", "gpl", 999, 100, "manuelle 6"],
  ["dacia-spring", "Spring 45 électrique", "electrique", null, 45, "automatique"],
  ["dacia-spring", "Spring 65 électrique", "electrique", null, 65, "automatique"],
  ["dacia-jogger", "1.0 TCe 100 GPL", "gpl", 999, 100, "manuelle 6"],
  ["dacia-jogger", "1.5 Blue dCi 110", "diesel", 1461, 110, "manuelle 6"],
  ["renault-kangoo", "1.5 Blue dCi 95", "diesel", 1461, 95, "manuelle 6"],
  ["renault-master", "2.3 dCi 130", "diesel", 2299, 130, "manuelle 6"],

  // Peugeot / Citroën
  ["peugeot-208", "1.2 PureTech 75", "essence", 1199, 75, "manuelle 5"],
  ["peugeot-208", "1.2 PureTech 100", "essence", 1199, 100, "manuelle 6"],
  ["peugeot-208", "1.2 PureTech 130", "essence", 1199, 130, "automatique 8"],
  ["peugeot-208", "1.5 BlueHDi 100", "diesel", 1499, 100, "manuelle 6"],
  ["peugeot-208", "e-208 136 électrique", "electrique", null, 136, "automatique"],
  ["peugeot-301", "1.2 PureTech 82", "essence", 1199, 82, "manuelle 5"],
  ["peugeot-301", "1.6 BlueHDi 92", "diesel", 1560, 92, "manuelle 5"],
  ["peugeot-308", "1.2 PureTech 110", "essence", 1199, 110, "manuelle 6"],
  ["peugeot-308", "1.2 PureTech 130", "essence", 1199, 130, "automatique 8"],
  ["peugeot-308", "1.5 BlueHDi 130", "diesel", 1499, 130, "automatique 8"],
  ["peugeot-2008", "1.2 PureTech 100", "essence", 1199, 100, "manuelle 6"],
  ["peugeot-2008", "1.2 PureTech 130", "essence", 1199, 130, "automatique 8"],
  ["peugeot-2008", "1.5 BlueHDi 110", "diesel", 1499, 110, "manuelle 6"],
  ["peugeot-3008", "1.2 PureTech 130", "essence", 1199, 130, "automatique"],
  ["peugeot-3008", "1.5 BlueHDi 130", "diesel", 1499, 130, "automatique"],
  ["peugeot-3008", "1.6 Hybrid 225", "hybride_rechargeable", 1598, 225, "automatique"],
  ["citroen-c3", "1.2 PureTech 83", "essence", 1199, 83, "manuelle 5"],
  ["citroen-c3", "1.2 PureTech 110", "essence", 1199, 110, "manuelle 6"],
  ["citroen-c3", "1.5 BlueHDi 100", "diesel", 1499, 100, "manuelle 5"],
  ["citroen-c4", "1.2 PureTech 130", "essence", 1199, 130, "automatique"],
  ["citroen-c4", "1.5 BlueHDi 110", "diesel", 1499, 110, "manuelle 6"],
  ["citroen-c4", "Ë-C4 136 électrique", "electrique", null, 136, "automatique"],
  ["citroen-berlingo", "1.5 BlueHDi 100", "diesel", 1499, 100, "manuelle 5"],
  ["citroen-berlingo", "1.5 BlueHDi 130", "diesel", 1499, 130, "manuelle 6"],
  ["citroen-jumpy", "1.5 BlueHDi 120", "diesel", 1499, 120, "manuelle 6"],
  ["citroen-jumper", "2.2 BlueHDi 140", "diesel", 2179, 140, "manuelle 6"],

  // Volkswagen / Audi / Škoda / SEAT
  ["volkswagen-golf", "1.0 TSI 110", "essence", 999, 110, "manuelle 6"],
  ["volkswagen-golf", "1.5 TSI 130", "essence", 1498, 130, "manuelle 6"],
  ["volkswagen-golf", "2.0 TDI 150", "diesel", 1968, 150, "automatique 7"],
  ["volkswagen-golf", "2.0 TDI 115", "diesel", 1968, 115, "manuelle 6"],
  ["volkswagen-polo", "1.0 MPI 65", "essence", 999, 65, "manuelle 5"],
  ["volkswagen-polo", "1.0 TSI 95", "essence", 999, 95, "manuelle 5"],
  ["volkswagen-polo", "1.0 TSI 110", "essence", 999, 110, "automatique"],
  ["volkswagen-passat", "1.5 TSI 150", "essence", 1498, 150, "automatique"],
  ["volkswagen-passat", "2.0 TDI 150", "diesel", 1968, 150, "automatique"],
  ["volkswagen-tiguan", "1.4 TSI 150", "essence", 1395, 150, "automatique"],
  ["volkswagen-tiguan", "2.0 TDI 150", "diesel", 1968, 150, "automatique"],
  ["skoda-octavia", "1.0 TSI 110", "essence", 999, 110, "manuelle 6"],
  ["skoda-octavia", "1.5 TSI 150", "essence", 1498, 150, "automatique"],
  ["skoda-octavia", "2.0 TDI 115", "diesel", 1968, 115, "manuelle 6"],
  ["audi-a3", "1.0 TFSI 110", "essence", 999, 110, "manuelle 6"],
  ["audi-a3", "35 TFSI 150", "essence", 1498, 150, "automatique"],
  ["audi-a3", "30 TDI 116", "diesel", 1968, 116, "manuelle 6"],
  ["seat-leon", "1.0 TSI 110", "essence", 999, 110, "manuelle 6"],
  ["seat-leon", "1.5 TSI 150", "essence", 1498, 150, "automatique"],

  // Mercedes / BMW / Audi
  ["mercedes-benz-classe-c", "C180 turbo 156", "essence", 1595, 156, "automatique"],
  ["mercedes-benz-classe-c", "C220d 194", "diesel", 1993, 194, "automatique"],
  ["bmw-serie-3", "318i 136", "essence", 1499, 136, "automatique"],
  ["bmw-serie-3", "320d 190", "diesel", 1995, 190, "automatique"],

  // Toyota / Lexus
  ["toyota-yaris", "1.0 VVT-i 72", "essence", 998, 72, "manuelle 5"],
  ["toyota-yaris", "1.5 hybride 116", "hybride", 1490, 116, "automatique"],
  ["toyota-corolla", "1.2 Turbo 116", "essence", 1197, 116, "manuelle 6"],
  ["toyota-corolla", "1.8 hybride 140", "hybride", 1798, 140, "automatique"],
  ["toyota-rav4", "2.0 Valvematic 173", "essence", 1987, 173, "manuelle 6"],
  ["toyota-rav4", "2.5 hybride 218", "hybride", 2487, 218, "automatique"],
  ["toyota-hilux", "2.4 D-4D 150", "diesel", 2393, 150, "manuelle 6"],
  ["toyota-hilux", "2.8 D-4D 204", "diesel", 2755, 204, "automatique"],
  ["toyota-land-cruiser", "2.8 D-4D 177", "diesel", 2755, 177, "automatique"],

  // Hyundai / Kia
  ["hyundai-i10", "1.0 MPI 67", "essence", 998, 67, "manuelle 5"],
  ["hyundai-i20", "1.2 MPI 84", "essence", 1248, 84, "manuelle 5"],
  ["hyundai-i20", "1.0 T-GDi 100", "essence", 998, 100, "manuelle 6"],
  ["hyundai-tucson", "1.6 T-GDi 150", "essence", 1598, 150, "manuelle 6"],
  ["hyundai-tucson", "1.6 CRDi 115", "diesel", 1598, 115, "manuelle 6"],
  ["hyundai-tucson", "1.6 T-GDi hybride 230", "hybride", 1598, 230, "automatique"],
  ["hyundai-kona", "1.0 T-GDi 120", "essence", 998, 120, "manuelle 6"],
  ["kia-picanto", "1.0 MPI 67", "essence", 998, 67, "manuelle 5"],
  ["kia-sportage", "1.6 T-GDi 150", "essence", 1598, 150, "manuelle 6"],
  ["kia-sportage", "1.6 CRDi 115", "diesel", 1598, 115, "manuelle 6"],
  ["kia-sportage", "1.6 T-GDi HEV 230", "hybride", 1598, 230, "automatique"],
  ["kia-ceed", "1.0 T-GDi 120", "essence", 998, 120, "manuelle 6"],

  // Fiat / Opel / Ford / autres
  ["fiat-500", "1.2 69", "essence", 1242, 69, "manuelle 5"],
  ["fiat-500", "0.9 TwinAir 85 GPL", "gpl", 875, 85, "manuelle 5"],
  ["fiat-500", "e-500 118 électrique", "electrique", null, 118, "automatique"],
  ["fiat-panda", "1.0 Hybrid 70", "hybride", 999, 70, "manuelle 5"],
  ["fiat-punto", "1.3 Multijet 75", "diesel", 1248, 75, "manuelle 5"],
  ["fiat-ducato", "2.3 Multijet 130", "diesel", 2287, 130, "manuelle 6"],
  ["opel-corsa", "1.2 Turbo 75", "essence", 1199, 75, "manuelle 5"],
  ["opel-corsa", "1.5 Diesel 100", "diesel", 1499, 100, "manuelle 6"],
  ["opel-astra", "1.2 Turbo 110", "essence", 1199, 110, "manuelle 6"],
  ["ford-fiesta", "1.0 EcoBoost 95", "essence", 998, 95, "manuelle 5"],
  ["ford-fiesta", "1.5 TDCi 85", "diesel", 1499, 85, "manuelle 5"],
  ["ford-focus", "1.0 EcoBoost 125", "essence", 998, 125, "manuelle 6"],
  ["ford-ranger", "2.0 EcoBlue 170", "diesel", 1995, 170, "automatique"],
  ["nissan-qashqai", "1.3 DIG-T 140", "essence", 1332, 140, "manuelle 6"],
  ["nissan-qashqai", "1.3 DIG-T 158", "essence", 1332, 158, "automatique"],
  ["nissan-qashqai", "1.5 dCi 115", "diesel", 1461, 115, "manuelle 6"],
  ["nissan-juke", "1.0 DIG-T 117", "essence", 999, 117, "manuelle 6"],
  ["suzuki-swift", "1.2 Dualjet 83", "hybride", 1197, 83, "manuelle 5"],
  ["suzuki-vitara", "1.4 Boosterjet 129", "essence", 1373, 129, "manuelle 6"],
  ["suzuki-jimny", "1.5 AllGrip 102", "essence", 1462, 102, "manuelle 5"],
  ["mazda-cx-5", "2.0 Skyactiv-G 165", "essence", 1998, 165, "manuelle 6"],
  ["mazda-cx-5", "2.2 Skyactiv-D 150", "diesel", 2191, 150, "automatique"],
  ["honda-civic", "1.5 VTEC Turbo 182", "essence", 1498, 182, "manuelle 6"],
  ["honda-civic", "e:HEV 184 hybride", "hybride", 1993, 184, "automatique"],

  // Chinoiseries courantes
  ["byd-dolphin", "44.9 kWh électrique", "electrique", null, 95, "automatique"],
  ["byd-atto-3", "60.5 kWh électrique", "electrique", null, 204, "automatique"],
  ["byd-seal", "82.5 kWh électrique", "electrique", null, 313, "automatique"],
  ["mg-zs", "1.5 VTi-Tech 106", "essence", 1497, 106, "manuelle 5"],
  ["mg-zs", "51.1 kWh électrique", "electrique", null, 156, "automatique"],
  ["mg-mg4", "61.5 kWh électrique", "electrique", null, 170, "automatique"],
  ["chery-tiggo-7", "1.5 TCi 147", "essence", 1499, 147, "automatique"],
  ["omoda-omoda-5", "1.5 TCi 147", "essence", 1499, 147, "automatique"],
  ["jaecoo-jaecoo-7", "1.5 TCi 147", "essence", 1499, 147, "automatique"],
  ["haval-h6", "1.5 Turbo hybride 240", "hybride", 1497, 240, "automatique"],
  ["haval-jolion", "1.5 Turbo 143", "essence", 1497, 143, "automatique"],
  ["geely-coolray", "1.5 TD 177", "essence", 1477, 177, "automatique"],
  ["vinfast-vf8", "87.7 kWh électrique", "electrique", null, 349, "automatique"],
  ["togg-t10x", "88.5 kWh électrique", "electrique", null, 200, "automatique"],
  ["xiaomi-su7", "73.6 kWh électrique", "electrique", null, 299, "automatique"],
];

const MOTORISATIONS_INITIALES: Motorisation[] = MOTORISATIONS_BRUTES.map(
  ([modeleId, libelle, energie, cylindree, puissance, boite], i) => ({
    id: `mot-${i + 1}`,
    modeleId,
    energie,
    libelle,
    ...(cylindree ? { cylindree } : {}),
    ...(puissance ? { puissance } : {}),
    ...(boite ? { boite } : {}),
  }),
);

// Enrichissement structuré (gor3a/vehicle-makes-models v1.0.3) : la base
// initiale reste prioritaire, les générations/motorisations du dataset sont
// ajoutées avec des identifiants stables et dédupliquées à la génération.
const compterParModele = new Map<string, number>();
const GENERATIONS_DATASET_TYPees: Generation[] = GENERATIONS_DATASET.map(
  ([modeleId, nom, anneeDebut, anneeFin]) => {
    const n = (compterParModele.get(modeleId) ?? 0) + 1;
    compterParModele.set(modeleId, n);
    return { id: `${modeleId}-dsg${n}`, modeleId, nom, anneeDebut, anneeFin };
  },
);

const MOTORISATIONS_DATASET_TYPees: Motorisation[] = MOTORISATIONS_DATASET.map(
  ([modeleId, generationId, libelle, energie, cylindree, puissance, boite, transmission], i) => ({
    id: `mot-ds${i + 1}`,
    modeleId,
    ...(generationId ? { generationId } : {}),
    energie,
    libelle,
    ...(cylindree ? { cylindree } : {}),
    ...(puissance ? { puissance } : {}),
    ...(boite ? { boite } : {}),
    ...(transmission ? { transmission } : {}),
  }),
);

export const GENERATIONS: Generation[] = [
  ...GENERATIONS_INITIALES,
  ...GENERATIONS_DATASET_TYPees,
];

export const MOTORISATIONS: Motorisation[] = [
  ...MOTORISATIONS_INITIALES,
  ...MOTORISATIONS_DATASET_TYPees,
];

/** Types de véhicule normalisés (source unique de vérité UI + filtres). */
export const TYPE_VEHICULE_PAR_CATEGORIE = new Map<string, TypeVehicule>(
  TYPES_VEHICULE.flatMap((t) => t.categories.map((c) => [c, t.valeur] as const)),
);
