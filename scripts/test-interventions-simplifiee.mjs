// AUTO DYALI — Non-régression « Fiche intervention Employé simplifiée + catalogue véhicule ».
//
// Verrouille, sur les SOURCES (aucun réseau) :
//  1. la fiche Employé ne demande plus les 5 champs descriptifs et ne les envoie
//     plus à la RPC intervention_create ;
//  2. les anciennes données de réception restent lisibles (lecture seule) sur la
//     fiche détail — aucune suppression de l'historique ;
//  3. le sélecteur véhicule porte le parcours Type → Marque → Modèle →
//     Génération → Année → Motorisation, la recherche rapide et la saisie
//     manuelle contrôlée ;
//  4. le service véhicules lit/écrit les colonnes 0068 (version, color,
//     gearbox, vehicle_type, notes) avec les types autorisés par la contrainte ;
//  5. les pièces/lignes réelles (catalogue STOCK + main-d'œuvre) et le transfert
//     AUTO POS restent branchés (aucune régression Chantier 2).
//
// Exécution : node --test scripts/test-interventions-simplifiee.mjs

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const RACINE = fileURLToPath(new URL("..", import.meta.url));
const lire = (...segments) => readFileSync(join(RACINE, ...segments), "utf8");

const NOUVELLE = lire("src", "app", "employe", "interventions", "nouvelle", "page.tsx");
const DETAIL = lire("src", "app", "employe", "interventions", "detail", "intervention-detail-client.tsx");
const SELECTION = lire("src", "components", "selection-vehicule.tsx");
const CLIENTS_SERVICE = lire("src", "modules", "new-pos", "services", "customers.service.ts");

const CINQ_CHAMPS = [
  "Problème signalé par le client",
  "Symptômes / constat employé",
  "Diagnostic (mécanicien)",
  "Travaux demandés / à effectuer",
  "Observations réception / état véhicule",
];

const CINQ_RPC_CHAMPS = [
  "p_customer_complaint",
  "p_symptoms",
  "p_employee_diagnosis_text",
  "p_diagnosis_text",
  "p_requested_work",
  "p_employee_observations",
];

test("Fiche Employé : les 5 champs descriptifs ont disparu et ne sont plus envoyés", () => {
  for (const label of CINQ_CHAMPS) {
    assert.ok(!NOUVELLE.includes(label), `champ supprimé encore présent dans la fiche : ${label}`);
  }
  for (const champ of CINQ_RPC_CHAMPS) {
    assert.ok(!NOUVELLE.includes(champ), `champ RPC encore envoyé par la fiche : ${champ}`);
  }
  assert.ok(!/<textarea/i.test(NOUVELLE), "aucun textarea descriptif ne doit rester sur la fiche");
  // Le motif court reste le seul libellé de réception.
  assert.ok(NOUVELLE.includes("Motif de visite"), "Motif de visite conservé");
  assert.ok(/createIntervention\s*\(/.test(NOUVELLE), "création de l'intervention conservée");
  assert.ok(/vehicle_id\s*:/.test(NOUVELLE), "le véhicule sélectionné est enregistré dans l'intervention");
});

test("Fiche détail : historique de réception conservé en lecture seule, récap allégé", () => {
  for (const champ of ["customer_complaint", "symptoms", "diagnosis_text", "requested_work", "employee_observations"]) {
    assert.ok(DETAIL.includes(champ), `données historiques non affichées : ${champ}`);
  }
  assert.ok(/lecture seule/i.test(DETAIL), "les anciens champs sont affichés en lecture seule");
  assert.ok(!DETAIL.includes("Diagnostic & travaux renseignés"), "ancien récapitulatif descriptif retiré");
  assert.ok(DETAIL.includes("Motif de visite"), "le motif court reste éditable");
  // Aucun ancien champ n'est réenvoyé lors de la mise à jour de la fiche.
  assert.ok(!/updateIntervention\([^)]*customer_complaint/s.test(DETAIL), "les champs historiques ne sont pas réécrits");
});

test("Sélection véhicule : parcours dépendant Type → Marque → Modèle → Génération → Année → Motorisation", () => {
  assert.ok(SELECTION.includes("listerMarquesParType"), "marques filtrées par type");
  assert.ok(SELECTION.includes("listerModelesParType"), "modèles filtrés par type");
  assert.ok(SELECTION.includes("generationActive"), "motorisations dépendantes de la génération/année");
  for (const libelle of ["Type de véhicule", "Marque du véhicule", "Modèle du véhicule", "Génération du véhicule", "Année du véhicule", "Motorisation du véhicule"]) {
    assert.ok(SELECTION.includes(libelle), `niveau de sélection manquant : ${libelle}`);
  }
  for (const champ of ["Version / finition", "Carburant ou énergie", "Boîte de vitesses", "Cylindrée", "Puissance", "Transmission"]) {
    assert.ok(SELECTION.includes(champ), `caractéristique technique manquante : ${champ}`);
  }
});

test("Sélection véhicule : recherche rapide, saisie libre contrôlée et validation partagée", () => {
  assert.ok(SELECTION.includes("rechercherCatalogue"), "recherche rapide catalogue branchée");
  assert.ok(SELECTION.includes("Recherche rapide catalogue"), "champ de recherche rapide présent");
  assert.ok(SELECTION.includes("Autre marque…"), "saisie marque libre possible");
  assert.ok(SELECTION.includes("Autre modèle…"), "saisie modèle libre possible");
  assert.ok(SELECTION.includes("Autre génération…"), "saisie génération libre possible");
  assert.ok(SELECTION.includes("Autre motorisation…"), "saisie motorisation libre possible");
  assert.ok(SELECTION.includes("verifierValeurVehicule"), "validation partagée des valeurs");
  assert.ok(SELECTION.includes("anneeHorsGeneration"), "contrôle année / génération");
  assert.ok(NOUVELLE.includes("verifierValeurVehicule"), "la fiche véhicule utilise la validation partagée");
});

test("Fiche Employé : véhicule créé avec colonnes 0068 et types mappés sur la contrainte BDD", () => {
  for (const champ of ["vehicleType", "gearbox", "fuelType", "version", "color", "observations"]) {
    assert.ok(NOUVELLE.includes(champ), `colonne véhicule non transmise : ${champ}`);
  }
  for (const type of ["voiture", "utilitaire"]) {
    assert.ok(NOUVELLE.includes(`"${type}"`), `type BDD attendu : ${type}`);
  }
  assert.ok(NOUVELLE.includes("TYPE_VEHICULE_BDD"), "mapping type catalogue → type contraint");
  assert.ok(NOUVELLE.includes("Recherche rapide véhicule"), "recherche rapide des véhicules existants");
  assert.ok(NOUVELLE.includes("filteredVehicules"), "filtrage des véhicules du client");
});

test("Service véhicules : lecture/écriture 0068 avec liste blanche de vehicle_type", () => {
  for (const colonne of ["version", "color", "gearbox", "vehicle_type", "notes"]) {
    assert.ok(CLIENTS_SERVICE.includes(colonne), `colonne 0068 non gérée : ${colonne}`);
  }
  assert.ok(CLIENTS_SERVICE.includes('["voiture", "utilitaire", "camion", "moto", "autre"]'), "liste blanche alignée sur vehicles_vehicle_type_chk");
  assert.ok(CLIENTS_SERVICE.includes("listerVehicules"), "liste des véhicules existants conservée");
});

test("Non-régression Chantier 2 : pièces STOCK réelles, main-d'œuvre et transfert AUTO POS conservés", () => {
  assert.ok(DETAIL.includes("AjoutProduitIntervention"), "ajout pièces catalogue STOCK conservé");
  assert.ok(DETAIL.includes("finalizeIntervention"), "transfert AUTO POS conservé");
  assert.ok(DETAIL.includes("setInterventionLabor"), "ligne main-d'œuvre distincte conservée");
  assert.ok(NOUVELLE.includes("addInterventionItem"), "les pièces réelles restent rattachées à l'intervention");
});
