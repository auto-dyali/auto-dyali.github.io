/**
 * AUTO DYALI — Tests « Stockage (Go) » et quotas par établissement.
 *
 * Aucun réseau : ces tests verrouillent les règles produit (5–30 Go,
 * personnalisé, validation, seuils 80/95 %, aucune suppression auto)
 * et le câblage des écrans.
 *
 * Exécution : node --test scripts/test-stockage.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

import {
  CATEGORIES_STOCKAGE,
  GO_MAX,
  GO_MIN,
  OPTIONS_GO,
  choixStockageDepuisMo,
  formaterGo,
  formaterOctets,
  formaterQuotaMo,
  goVersMo,
  libelleAlerteStockage,
  mbVersGo,
  niveauAlerteStockage,
  pourcentageStockage,
  validerGo,
} from "../src/lib/stockage.ts";

const RACINE = fileURLToPath(new URL("..", import.meta.url));
const lire = (...chemin: string[]) => readFileSync(join(RACINE, ...chemin), "utf8");

/* ------------------------------------------------------------------ *
 * 1. Liste 5 → 30 Go
 * ------------------------------------------------------------------ */

test("La liste propose chaque valeur de 5 à 30 Go", () => {
  assert.equal(GO_MIN, 5);
  assert.equal(GO_MAX, 30);
  assert.equal(OPTIONS_GO.length, 26);
  assert.equal(OPTIONS_GO[0], 5);
  assert.equal(OPTIONS_GO.at(-1), 30);
  for (let go = 5; go <= 30; go += 1) {
    assert.ok(OPTIONS_GO.includes(go), `${go} Go doit être proposé`);
  }
});

/* ------------------------------------------------------------------ *
 * 2. Conversion Mo ↔ Go
 * ------------------------------------------------------------------ */

test("Un quota de 10 Go est stocké en 10240 Mo", () => {
  assert.equal(goVersMo(10), 10240);
  assert.equal(mbVersGo(10240), 10);
  assert.equal(goVersMo(12.5), 12800);
});

test("Un quota absent reste « Non configuré », jamais 0 Go", () => {
  assert.equal(formaterQuotaMo(null), "Non configuré");
  assert.equal(formaterQuotaMo(undefined), "Non configuré");
  assert.equal(formaterGo(0), "0 Go");
  assert.equal(formaterQuotaMo(10240), "10 Go");
  assert.equal(formaterQuotaMo(12800), "12,5 Go");
});

test("Une valeur de liste existante est reconnue, sinon « Personnalisé »", () => {
  assert.deepEqual(choixStockageDepuisMo(10240), { mode: "liste", go: "10", optionListe: 10 });
  assert.deepEqual(choixStockageDepuisMo(1024), { mode: "personnalise", go: "1", optionListe: null });
  assert.deepEqual(choixStockageDepuisMo(null), { mode: "personnalise", go: "", optionListe: null });
});

/* ------------------------------------------------------------------ *
 * 3. Validation de la saisie personnalisée
 * ------------------------------------------------------------------ */

test("La saisie personnalisée refuse zéro, le négatif, le vide et le texte", () => {
  assert.equal(validerGo("0").ok, false);
  assert.equal(validerGo("-5").ok, false);
  assert.equal(validerGo("").ok, false);
  assert.equal(validerGo("abc").ok, false);
  assert.equal(validerGo("10 Go").ok, false);
  assert.equal(validerGo("1.234").ok, false);
});

test("La saisie personnalisée accepte un nombre positif, virgule française incluse", () => {
  assert.deepEqual(validerGo("12,5"), { ok: true, valeur: 12.5 });
  assert.deepEqual(validerGo("5"), { ok: true, valeur: 5 });
  assert.deepEqual(validerGo(30), { ok: true, valeur: 30 });
  assert.deepEqual(validerGo("0.5"), { ok: true, valeur: 0.5 });
});

test("Une capacité déraisonnable est refusée pour éviter une saisie erronée", () => {
  assert.equal(validerGo("10001").ok, false);
});

/* ------------------------------------------------------------------ *
 * 4. Occupation et alertes 80 / 95 %
 * ------------------------------------------------------------------ */

test("Le pourcentage d'occupation est calculé sur le quota de l'établissement", () => {
  assert.equal(pourcentageStockage(8 * 1024 * 1024 * 1024, 10 * 1024), 80);
  assert.equal(pourcentageStockage(9.5 * 1024 * 1024 * 1024, 10 * 1024), 95);
  assert.equal(pourcentageStockage(0, 10 * 1024), 0);
  assert.equal(pourcentageStockage(20 * 1024 * 1024 * 1024, 10 * 1024), 100);
  assert.equal(pourcentageStockage(100, null), null);
});

test("Les seuils 80 % et 95 % déclenchent les bons niveaux d'alerte", () => {
  assert.equal(niveauAlerteStockage(79.9), "ok");
  assert.equal(niveauAlerteStockage(80), "alerte_80");
  assert.equal(niveauAlerteStockage(94.9), "alerte_80");
  assert.equal(niveauAlerteStockage(95), "alerte_95");
  assert.equal(niveauAlerteStockage(null), "non_configure");
  assert.match(libelleAlerteStockage("alerte_95"), /Aucun document n'est supprimé automatiquement/);
  assert.match(libelleAlerteStockage("alerte_80"), /80 %/);
});

test("Les tailles sont affichées lisiblement", () => {
  assert.equal(formaterOctets(512), "512 o");
  assert.equal(formaterOctets(2048), "2 Ko");
  assert.equal(formaterOctets(5 * 1024 * 1024), "5 Mo");
  assert.equal(formaterOctets(2 * 1024 * 1024 * 1024), "2 Go");
  assert.equal(formaterOctets(null), "Non disponible");
});

/* ------------------------------------------------------------------ *
 * 5. Catégories couvertes par le quota
 * ------------------------------------------------------------------ */

test("Le quota couvre les photos, documents, devis, factures, fournisseurs, chèques et autres", () => {
  const cles = CATEGORIES_STOCKAGE.map((c) => c.cle);
  assert.deepEqual(cles, [
    "photos_vehicules",
    "documents_clients",
    "devis",
    "factures",
    "fournisseurs",
    "cheques",
    "autres",
  ]);
});

/* ------------------------------------------------------------------ *
 * 6. Câblage des écrans et du SQL préparé
 * ------------------------------------------------------------------ */

test("Le formulaire des forfaits propose « Stockage (Go) » et « Personnalisé »", () => {
  const source = lire("src", "app", "super-admin", "plans", "page.tsx");
  assert.match(source, /Stockage \(Go\)/);
  assert.match(source, /Personnalisé/);
  assert.doesNotMatch(source, /Stockage \(Mo\)/);
  assert.match(source, /OPTIONS_GO/);
  assert.match(source, /validerGo/);
});

test("La fiche établissement affiche le quota et l'alerte, sans suppression", () => {
  const source = lire("src", "components", "abonne-workspace.tsx");
  assert.match(source, /establishment_storage_status/);
  assert.match(source, /Stockage attribué/);
  assert.match(source, /formaterQuotaMo|formaterGo/);
  assert.match(source, /Aucune suppression/);
  assert.match(source, /automatique/);
});

test("Aucun autre écran n'affiche encore « Mo » pour le stockage", () => {
  for (const fichier of [
    ["src", "app", "offres", "page.tsx"],
    ["src", "app", "super-admin", "parametres", "page.tsx"],
    ["src", "app", "super-admin", "garages", "page.tsx"],
    ["src", "app", "super-admin", "sauvegarde", "page.tsx"],
  ]) {
    const source = lire(...fichier);
    assert.doesNotMatch(source, /storage_mb\} Mo/);
    assert.doesNotMatch(source, /Stockage Mo/);
  }
});

test("La migration 0047 prépare le registre, les seuils et n'efface jamais automatiquement", () => {
  const source = lire("supabase", "migrations", "0047_storage_quota_and_usage_prepared_NOT_APPLIED.sql");
  assert.match(source, /establishment_storage_files/);
  for (const cle of ["photos_vehicules", "documents_clients", "devis", "factures", "fournisseurs", "cheques", "autres"]) {
    assert.match(source, new RegExp(cle));
  }
  assert.match(source, /establishment_storage_status/);
  assert.match(source, /alerte_80/);
  assert.match(source, /alerte_95/);
  assert.doesNotMatch(source, /delete from public\.establishment_storage_files/i);
  assert.doesNotMatch(source, /drop table/i);
});
