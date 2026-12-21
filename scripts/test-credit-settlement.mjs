// NEW POS — Tests du moteur de règlement des crédits clients (pur).
// Exécution : node --experimental-strip-types --test scripts/test-credit-settlement.mjs
// Couvre la répartition d'un règlement, la validation des allocations et les
// règles métier (partiel, total, multi-véhicules, montants invalides).

import {
  repartirReglement,
  validerAllocations,
  totalAlloue,
  allocaterTotal,
} from "../src/modules/new-pos/core/credit-settlement-engine.ts";

let ok = 0, ko = 0;
function test(nom, fn) {
  try { fn(); ok++; console.log(`  ✓ ${nom}`); }
  catch (e) { ko++; console.log(`  ✗ ${nom} — ${e.message}`); }
}
function egal(a, b, msg) { if (a !== b) throw new Error(`${msg} : attendu ${b}, obtenu ${a}`); }
function vrai(c, msg) { if (!c) throw new Error(msg); }

const vente = (id, resteCent, opts = {}) => ({
  saleId: id, reference: `VNT-${id}`, vehicleId: opts.vehicleId ?? "veh1",
  resteCent, totalCent: opts.totalCent ?? resteCent, payeCent: 0, createdAt: opts.createdAt ?? "2026-12-01",
});

console.log("RÉPARTITION D'UN RÈGLEMENT");

test("règlement partiel : remplit la vente la plus ancienne d'abord", () => {
  const ventes = [
    vente("v2", 20000, { createdAt: "2026-12-02" }),
    vente("v1", 10000, { createdAt: "2026-12-01" }),
  ];
  const alloc = repartirReglement(ventes, 15000);
  egal(alloc.length, 2, "deux allocations");
  egal(alloc[0].saleId, "v1", "plus ancienne d'abord");
  egal(alloc[0].montantCent, 10000, "v1 soldée");
  egal(alloc[1].saleId, "v2", "reste sur v2");
  egal(alloc[1].montantCent, 5000, "partiel sur v2");
  egal(totalAlloue(alloc), 15000, "total alloué exact");
});

test("montant nul ou négatif : aucune allocation", () => {
  egal(repartirReglement([vente("v1", 10000)], 0).length, 0, "montant nul");
  egal(repartirReglement([vente("v1", 10000)], -500).length, 0, "montant négatif");
});

test("montant supérieur au reste total : plafonné, jamais de dépassement", () => {
  const ventes = [vente("v1", 10000), vente("v2", 20000)];
  const alloc = repartirReglement(ventes, 99999);
  egal(totalAlloue(alloc), 30000, "plafonné au reste total");
  egal(alloc.length, 2, "deux ventes");
});

test("règlement total : chaque vente reçoit son reste", () => {
  const ventes = [vente("v1", 10000), vente("v2", 20000), vente("v3", 5000)];
  const alloc = repartirReglement(ventes, 35000);
  egal(alloc.length, 3, "trois allocations");
  egal(alloc[0].montantCent, 10000, "v1");
  egal(alloc[1].montantCent, 20000, "v2");
  egal(alloc[2].montantCent, 5000, "v3");
});

console.log("VALIDATION DES ALLOCATIONS");

test("allocations valides : ok", () => {
  const ventes = [vente("v1", 10000), vente("v2", 20000)];
  const v = validerAllocations(ventes, [
    { saleId: "v1", montantCent: 10000 },
    { saleId: "v2", montantCent: 5000 },
  ]);
  vrai(v.ok, "validation ok");
  egal(v.erreurs.length, 0, "aucune erreur");
});

test("montant nul / négatif refusé", () => {
  const ventes = [vente("v1", 10000)];
  const v = validerAllocations(ventes, [{ saleId: "v1", montantCent: 0 }]);
  vrai(!v.ok, "montant nul refusé");
  const v2 = validerAllocations(ventes, [{ saleId: "v1", montantCent: -100 }]);
  vrai(!v2.ok, "montant négatif refusé");
});

test("montant supérieur au reste refusé", () => {
  const ventes = [vente("v1", 10000)];
  const v = validerAllocations(ventes, [{ saleId: "v1", montantCent: 15000 }]);
  vrai(!v.ok, "dépassement refusé");
});

test("vente en double refusée", () => {
  const ventes = [vente("v1", 10000)];
  const v = validerAllocations(ventes, [
    { saleId: "v1", montantCent: 5000 },
    { saleId: "v1", montantCent: 5000 },
  ]);
  vrai(!v.ok, "doublon refusé");
});

test("vente inconnue refusée", () => {
  const ventes = [vente("v1", 10000)];
  const v = validerAllocations(ventes, [{ saleId: "inconnue", montantCent: 5000 }]);
  vrai(!v.ok, "vente inconnue refusée");
});

console.log("ALLOCATION TOTALE (règlement complet de la sélection)");

test("allocaterTotal : une allocation par vente avec un reste", () => {
  const ventes = [vente("v1", 10000), vente("v2", 0), vente("v3", 5000)];
  const alloc = allocaterTotal(ventes);
  egal(alloc.length, 2, "deux ventes avec reste");
  egal(alloc[0].montantCent, 10000, "v1");
  egal(alloc[1].montantCent, 5000, "v3");
});

test("allocaterTotal + validerAllocations cohérents", () => {
  const ventes = [vente("v1", 10000), vente("v2", 20000)];
  const alloc = allocaterTotal(ventes);
  const v = validerAllocations(ventes, alloc);
  vrai(v.ok, "allocation totale valide");
  egal(totalAlloue(alloc), 30000, "total = reste total");
});

console.log(`\n${ok} réussi(s), ${ko} échec(s).`);
if (ko > 0) process.exit(1);