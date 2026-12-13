// AUTO DYALI — STOCK / POS : une seule source de vérité, 22 catégories.
// Exécution : node --experimental-strip-types --test scripts/test-stock-catalogue.mjs

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  CATEGORIES_BDD,
  estCategorieBdd,
  libelleCategorie,
  iconeCategorie,
} from "../src/modules/new-pos/core/categories.ts";
import { typesPos } from "../src/modules/new-pos/core/catalogue-cascade.ts";
import {
  ajouterMainOeuvre,
  panierVide,
  LIBELLE_MAIN_OEUVRE,
} from "../src/modules/new-pos/core/cart-engine.ts";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");
const service = lire("../src/modules/new-pos/services/products.service.ts");
const stock = lire("../src/components/stock-module.tsx");
const pos = lire("../src/components/pos/PosMaquette.tsx");

const ATTENDU = [
  "piece", "accessoire", "lubrifiant", "merchandise", "autrep", "pneumatique",
  "filtre", "moteur", "freinage", "embrayage", "suspension", "electricite",
  "batterie", "refroidissement", "climatisation", "jantes", "carrosserie",
  "eclairage", "injection", "outillage", "main_oeuvre", "autres",
];

test("les 22 catégories techniques sont conservées, sans renommage", () => {
  assert.deepEqual([...CATEGORIES_BDD], ATTENDU);
  assert.equal(CATEGORIES_BDD.length, 22);
  for (const c of CATEGORIES_BDD) {
    assert.ok(estCategorieBdd(c), `${c} acceptée`);
    assert.ok(libelleCategorie(c).length > 0, `${c} a un libellé français`);
    assert.ok(iconeCategorie(c).length > 0, `${c} a une icône`);
  }
  assert.equal(estCategorieBdd("categorie_fictive"), false);
});

test("une seule liste : products.service ré-exporte la source canonique", () => {
  assert.match(service, /export \{ CATEGORIES_BDD \};/);
  assert.doesNotMatch(service, /export const CATEGORIES_BDD/);
  assert.match(service, /estCategorieBdd\(nouveau\.category\)/);
  assert.match(service, /category: nouveau\.category/);
});

test("le service enregistre les champs réels du formulaire STOCK", () => {
  for (const champ of ["barcode", "manufacturer_ref", "oem_ref", "image_url", "purchase_price", "min_stock", "tax_rate", "unit"]) {
    assert.ok(service.includes(champ), `${champ} enregistré`);
  }
  assert.doesNotMatch(service, /limit\(500\)/, "aucune limite arbitraire du catalogue POS");
});

test("le formulaire STOCK contient les 4 sections et les 22 catégories", () => {
  for (const titre of ["1. Identification", "2. Informations commerciales", "3. Stock", "4. Présentation"]) {
    assert.ok(stock.includes(titre), `${titre} présent`);
  }
  for (const libelle of ["Code-barres", "Référence constructeur / OEM", "Prix d'achat HT", "Prix de vente HT", "TVA", "Unité", "Quantité initiale", "Seuil d'alerte", "Photo", "Description"]) {
    assert.ok(stock.includes(libelle), `${libelle} présent`);
  }
  assert.match(stock, /CATEGORIES_BDD\.map/);
  assert.match(stock, /required className=\{`\$\{INPUT\} mt-1`\}/, "catégorie obligatoire");
});

test("le tableau STOCK affiche les colonnes demandées sans limite d'affichage", () => {
  for (const colonne of ["Photo", "Type / catégorie", "Marque", "Modèle / désignation", "Référence", "Prix achat", "Prix vente", "Disponible", "Seuil", "État", "Actions"]) {
    assert.ok(stock.includes(colonne), `colonne ${colonne}`);
  }
  assert.match(stock, /Réinitialiser les filtres/);
  assert.match(stock, /marquesDisponibles\(duType, "tout"\)/);
  assert.match(stock, /modelesDisponibles\(duType, "tout", marqueFiltre\)/);
  assert.match(stock, /Ajuster/);
  assert.match(stock, /Mouvements/);
  assert.doesNotMatch(stock, /req\.order\("name"\)\.limit/);
});

test("emplacement et description : persistance conditionnelle + migration préparée", () => {
  assert.match(service, /insertion\.location = nouveau\.location/);
  assert.match(service, /insertion\.description = nouveau\.description/);
  assert.match(service, /avertissement/);
  assert.match(stock, /location: form\.location/);
  assert.match(stock, /description: form\.description/);
  const migration = lire("../supabase/migrations/20261213190000_product_location_description_PREPARED_NOT_APPLIED.sql");
  assert.match(migration, /add column if not exists location text/);
  assert.match(migration, /add column if not exists description text/);
  assert.match(migration, /NON APPLIQUÉE/);
});

test("alignement Staging 0021 : oem_ref et contrainte 22 catégories", () => {
  const alignement = lire("../supabase/migrations/20261213193000_staging_align_0021_products.sql");
  assert.match(alignement, /add column if not exists oem_ref text/);
  assert.match(alignement, /products_category_check/);
  for (const c of ATTENDU) assert.ok(alignement.includes(`'${c}'`), `${c} present dans la contrainte corrigée`);
  const ecriture = lire("../scripts/psql-write-staging.sh");
  assert.match(ecriture, /20261213193000_staging_align_0021_products/);
  assert.match(ecriture, /20261213190000_product_location_description/);
  const roulement = lire("../supabase/rollbacks/auto-d/20261213193000_staging_align_0021_products.sql");
  assert.match(roulement, /drop column if exists oem_ref/);
});

test("le POS conserve les 10 familles fixes et détecte les catégories réelles", () => {
  const types = typesPos([]);
  assert.deepEqual(types.map((t) => t.label), [
    "Lubrifiants", "Antigel", "Lave-glace", "AdBlue", "Additifs",
    "Huiles de frein", "Pneus", "Accessoires", "Injecteurs", "Bombes",
  ]);
  const reels = typesPos([
    { id: "1", nom: "Vis", marque: null, reference: "V1", categorie: "filtre", familles: ["filtre"], prixUnitaireCent: 100, tauxTva: 20, stock: 1, source: "bdd" },
  ]);
  assert.ok(reels.some((t) => t.cle === "cat:filtre"), "catégorie réelle supplémentaire conservée");
});

test("le POS ne crée plus de produit, de type, de marque ni de modèle", () => {
  for (const interdit of ["creerProduitCatalogue", "Ajouter un type", "ajoutOuvert", "CATEGORIES_BDD", "Ajouter un article"]) {
    assert.ok(!pos.includes(interdit), `${interdit} supprimé du POS`);
  }
  assert.match(pos, /recataloguer/, "actualisation du catalogue STOCK conservée");
  assert.match(pos, /marquesDisponibles|modelesDisponibles|filtrerProduits/, "cascade de lecture conservée");
});

test("la catégorie technique main_oeuvre ne remplace pas la ligne POS", () => {
  const p = ajouterMainOeuvre(panierVide(), 15000);
  assert.equal(p.lignes.length, 1);
  assert.equal(p.lignes[0].libelle, LIBELLE_MAIN_OEUVRE);
  assert.equal(p.lignes[0].mainOeuvre, true);
  assert.equal(p.lignes[0].productId, null, "aucune catégorie produit associée");
  assert.equal(p.lignes[0].tauxTva, 0);
  assert.ok(CATEGORIES_BDD.includes("main_oeuvre"), "catégorie technique conservée");
});
