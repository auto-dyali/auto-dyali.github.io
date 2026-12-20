// AUTO DYALI — Non-régression « Complément Chantier 2 : 22 catégories + scanner ».
//
// Verrouille, sur les SOURCES (aucun réseau) :
//  1. la source unique des 22 catégories techniques (migration 0021) ;
//  2. l'ajout de pièces réutilise cette source + le ScanChamp existant
//     (douchette/caméra/manuel) — aucun catalogue parallèle ;
//  3. un code inconnu ne crée JAMAIS de produit (aucun INSERT produits dans
//     le composant ; ajout/quantité via les RPC serveur existantes) ;
//  4. la caméra réutilise le composant html5-qrcode existant (facingMode
//     environment = caméra arrière smartphone/tablette) ;
//  5. la page détail Employé branche bien le composant et conserve les RPC
//     serveur (intervention_add_item / intervention_update_item).
//
// Exécution : node --test scripts/test-catalogue-scanner.mjs

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { CATEGORIES_BDD } from "../src/modules/new-pos/core/categories.ts";

const RACINE = fileURLToPath(new URL("..", import.meta.url));
const COMPOSANT = join(RACINE, "src", "modules", "interventions", "components", "ajout-produit-intervention.tsx");
const DETAIL = join(RACINE, "src", "app", "employe", "interventions", "detail", "intervention-detail-client.tsx");
const CAMERA = join(RACINE, "src", "components", "scanner-camera.tsx");
const SCAN_CHAMP = join(RACINE, "src", "components", "scan-champ.tsx");

const lire = (chemin) => readFileSync(chemin, "utf8");

test("La source unique du catalogue compte exactement 22 catégories", () => {
  assert.equal(CATEGORIES_BDD.length, 22, `attendu 22 catégories, obtenu ${CATEGORIES_BDD.length}`);
  assert.equal(new Set(CATEGORIES_BDD).size, 22, "catégories dupliquées");
  for (const attendue of ["piece", "pneumatique", "filtre", "moteur", "freinage", "main_oeuvre", "autres"]) {
    assert.ok(CATEGORIES_BDD.includes(attendue), `catégorie attendue absente : ${attendue}`);
  }
});

test("L'ajout de pièces réutilise la source unique et le scanner existant", () => {
  const source = lire(COMPOSANT);
  assert.ok(source.includes('from "@/modules/new-pos/core/categories"'), "source unique des catégories attendue");
  assert.ok(source.includes("CATEGORIES_BDD"), "CATEGORIES_BDD utilisé (aucune liste parallèle)");
  assert.ok(source.includes("LIBELLES_CATEGORIES"), "libellés français réutilisés");
  assert.ok(source.includes('from "@/components/scan-champ"'), "ScanChamp réutilisé (douchette + caméra + manuel)");
  assert.ok(!/catalogueParallele|CATEGORIES_TEST|categoriesParallele/i.test(source), "aucun catalogue parallèle");
});

test("Un code inconnu ne crée jamais de produit", () => {
  const source = lire(COMPOSANT);
  assert.ok(!/insert\s+into\s+products|from\(["']products["']\)\s*\.insert|\.insert\(/i.test(source), "aucun INSERT produit dans le composant");
  assert.ok(!/supabase/i.test(source), "aucun accès direct Supabase : tout passe par les RPC serveur");
  assert.ok(/inconnu/i.test(source), "message explicite pour un code inconnu");
  assert.ok(/onAdd|onIncrease/.test(source), "ajout/quantité délégués aux RPC serveur");
});

test("La caméra réutilise le décodeur existant (smartphone/tablette)", () => {
  const source = lire(CAMERA);
  assert.ok(source.includes("html5-qrcode"), "décodeur html5-qrcode existant");
  assert.ok(source.includes('facingMode: "environment"'), "caméra arrière privilégiée");
  assert.ok(source.includes("QR_CODE"), "QR pris en charge");
  const scanChamp = lire(SCAN_CHAMP);
  assert.ok(scanChamp.includes("ScannerCamera"), "ScanChamp ouvre bien la caméra");
  assert.ok(/douchette/i.test(scanChamp), "écouteur douchette HID présent");
});

test("La page détail Employé branche le composant et conserve les RPC serveur", () => {
  const source = lire(DETAIL);
  assert.ok(source.includes("AjoutProduitIntervention"), "composant branché dans la page détail");
  assert.ok(source.includes("addInterventionItem"), "RPC intervention_add_item conservée");
  assert.ok(source.includes("updateInterventionItem"), "RPC intervention_update_item conservée");
  assert.ok(source.includes("finalizeIntervention"), "validation finale conservée (transfert AUTO POS)");
  assert.ok(!/products["']\)\s*\.insert/.test(source), "aucune création produit côté page");
});

// ---------------------------------------------------------------------------
// Création d'intervention Employé : scanner EAN intégré SANS terminer la fiche
// (exigence « Ajouter une pièce ou fourniture → Scanner ou rechercher un
// produit »), 22 catégories officielles, quantité contrôlée, aucun stock
// décrémenté avant encaissement, doublon de bouton de création retiré.
// ---------------------------------------------------------------------------

const NOUVELLE = join(RACINE, "src", "app", "employe", "interventions", "nouvelle", "page.tsx");
const PAGE_EMPLOYE = join(RACINE, "src", "app", "employe", "page.tsx");
const PAGE_INTERVENTIONS = join(RACINE, "src", "app", "employe", "interventions", "page.tsx");

test("La création d'intervention contient le scanner (ScanChamp réutilisé)", () => {
  const source = lire(NOUVELLE);
  assert.ok(source.includes('from "@/components/scan-champ"'), "ScanChamp importé dans la création");
  assert.ok(source.includes("<ScanChamp"), "ScanChamp rendu dans la création (caméra + douchette + manuel)");
  assert.ok(/Scanner un produit/.test(source), "bloc « Scanner un produit » présent");
  assert.ok(/EAN-13, EAN-8, UPC, Code 128, QR/.test(source), "formats annoncés (EAN-13/8, UPC, Code 128, QR)");
  assert.ok(source.includes("traiterCodeScan"), "traitement du code scanné branché");
  // Aucun second composant caméra : ScanChamp/ScannerCamera existants réutilisés.
  assert.ok(!/Html5Qrcode|html5-qrcode/.test(source), "pas de second décodeur caméra dans la page");
});

test("La création utilise les 22 catégories officielles du STOCK", () => {
  const source = lire(NOUVELLE);
  assert.ok(source.includes('from "@/modules/new-pos/core/categories"'), "source unique des catégories importée");
  assert.ok(source.includes("CATEGORIES_BDD"), "CATEGORIES_BDD utilisé (aucune liste parallèle)");
  assert.ok(source.includes("LIBELLES_CATEGORIES"), "libellés officiels réutilisés");
  assert.ok(source.includes("ICONES_CATEGORIES"), "icônes officielles réutilisées");
  assert.ok(source.includes('aria-label="Catégorie du catalogue STOCK"'), "filtre catégorie accessible");
  // L'ancienne liste dérivée des produits (catégories brutes) a disparu.
  assert.ok(!/catTypes\.map/.test(source), "plus de liste de catégories dérivée des produits");
});

test("Le scan gère code connu, code inconnu et produit déjà présent", () => {
  const source = lire(NOUVELLE);
  // Code connu : recherche exacte code-barres / référence / OEM puis libre.
  assert.ok(/codeBarres/.test(source) && /referenceOem/.test(source), "recherche exacte sur code-barres et réf. OEM");
  assert.ok(/rechercherProduits/.test(source), "recherche libre du catalogue STOCK réutilisée");
  // Code inconnu : message explicite, aucune création de produit.
  assert.ok(/inconnu/i.test(source), "message explicite pour un code inconnu");
  assert.ok(!/\.insert\(|insert into products/i.test(source), "aucune création de produit");
  // Produit déjà présent : la quantité est portée, pas de seconde ligne.
  assert.ok(/ligneExistante/.test(source), "détection du produit déjà dans l'intervention");
  assert.ok(/Augmenter la quantité/.test(source), "proposition d'augmentation de quantité");
  assert.ok(!/prev\.push\(\{\s*id: produit\.id/.test(source), "pas d'ajout en doublon");
});

test("La création contrôle la quantité et le stock sans décrémenter", () => {
  const source = lire(NOUVELLE);
  assert.ok(/quantiteValidee/.test(source), "validation de la quantité (entier positif)");
  assert.ok(/Stock insuffisant/.test(source), "contrôle du stock disponible");
  assert.ok(/Aucun stock décrémenté/.test(source), "aucune déduction de stock à l'ajout");
  assert.ok(/encaissement AUTO POS/.test(source), "déduction rappelée à l'encaissement uniquement");
  assert.ok(source.includes("addInterventionItem"), "enregistrement des pièces via la RPC existante");
  assert.ok(source.includes("createIntervention"), "création de l'intervention conservée");
  // Fiche produit : désignation, référence, catégorie, prix, stock affichés.
  for (const champ of ["Référence :", "Code-barres :", "En stock :", "DH"]) {
    assert.ok(source.includes(champ), `fiche produit : information manquante « ${champ} »`);
  }
});

test("Doublon du bouton de création retiré sur les pages Employé", () => {
  for (const page of [PAGE_EMPLOYE, PAGE_INTERVENTIONS]) {
    const source = lire(page);
    // Le CTA de l'en-tête et le lien de navigation sont conservés…
    assert.ok(/iv-btn-primary[^>]*>\s*<Icone nom="plus"/.test(source) || source.includes("Nouvelle intervention"),
      "CTA « Nouvelle intervention » conservé");
    assert.ok(source.includes("/employe/interventions/nouvelle/"), "destination de création conservée");
    // …mais le bouton dupliqué dans la barre du tableau de bord est retiré.
    assert.ok(!/newHref=/.test(source), `pas de second bouton de création (newHref) sur ${page}`);
  }
});
