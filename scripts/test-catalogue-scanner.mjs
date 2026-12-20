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
