// NEW POS CORE — Tests réels des moteurs de vente.
// Exécution : . ~/.local/node-env.sh && node scripts/test-pos-core.mjs
// Aucune dépendance : les moteurs sont purs.

import {
  versCentimes,
  depuisCentimes,
  afMAD,
  repartir,
} from "../src/modules/new-pos/core/money.ts";
import { remiseLigneCent, baseLigneNetteCent, remiseGlobaleEffectiveCent, repartitionRemiseGlobale } from "../src/modules/new-pos/core/discount-engine.ts";
import { tvaLigneCent, groupesTva, tauxValide } from "../src/modules/new-pos/core/tax-engine.ts";
import { calculerTicket } from "../src/modules/new-pos/core/pricing-engine.ts";
import {
  ajouterProduit, ajouterPrestation, ajouterPrestationLibre, ajouterMainOeuvre,
  majQuantite, majRemiseLigne, supprimerLigne, majRemiseGlobale, majClient, panierVide,
  incrementerQuantite, majPrixUnitaire, LIBELLE_MAIN_OEUVRE,
} from "../src/modules/new-pos/core/cart-engine.ts";
import {
  typeDeProduit, typesPos, compterParType, marquesDisponibles, modelesDisponibles,
  filtrerProduits,
} from "../src/modules/new-pos/core/catalogue-cascade.ts";
import {
  statutDeVente, monnaieARendreCent, totalEncaisseCertainCent, validerReglements,
  reglementsVersBdd, MODE_BDD,
} from "../src/modules/new-pos/core/payment-engine.ts";
import {
  construirePayloadVente, ligneVersItem, empilerOffline, fileCharge, retirerOffline, payloadValide, nouvelleReference,
} from "../src/modules/new-pos/core/sales-engine.ts";
import {
  estRetourable, motifNormalise, quantiteReappro, planifierRetour, entreeAuditRetour,
  REFUS_DEJA_REMBOURSE, MOTIF_MAX,
} from "../src/modules/new-pos/core/return-engine.ts";

let ok = 0, ko = 0;
function test(nom, fn) {
  try { fn(); ok++; console.log(`  ✓ ${nom}`); }
  catch (e) { ko++; console.log(`  ✗ ${nom} — ${e.message}`); }
}
function egal(a, b, msg) { if (a !== b) throw new Error(`${msg} : attendu ${b}, obtenu ${a}`); }
function vrai(c, msg) { if (!c) throw new Error(msg); }

const ligne = (id, q, pu, opts = {}) => ({
  id, productId: null, serviceId: null, libelle: `L${id}`, quantite: q, prixUnitaireCent: pu,
  remisePourcent: opts.pct ?? 0, remiseCent: opts.fixe ?? 0, tauxTva: opts.tva ?? 20,
});

// ---------------------------------------------------------------- MONEY
console.log("MONEY");
test("versCentimes : nombre, chaîne, virgule,在后缀", () => {
  egal(versCentimes(129.9), 12990, "nombre décimal");
  egal(versCentimes("129,90"), 12990, "chaîne virgule");
  egal(versCentimes(" 129.90 "), 12990, "espaces");
  egal(versCentimes(129.905), 12991, "arrondi demi-cent");
  egal(versCentimes("abc"), 0, "chaîne invalide");
});
test("depuisCentimes / afMAD", () => {
  egal(depuisCentimes(12990), 129.9, "depuis");
  egal(afMAD(12990), "129,90 MAD", "affichage");
});
test("repartir : somme exacte, dernières parts compensées", () => {
  const p = repartir(100, [1, 1, 1]);
  egal(p[0] + p[1] + p[2], 100, "somme");
  egal(Math.abs(p[0] - p[1]) <= 0, true, "parts proches");
});

// ---------------------------------------------------------------- DISCOUNT
console.log("DISCOUNT ENGINE");
test("remise ligne 10 pct", () => {
  egal(remiseLigneCent(ligne("1", 2, 5000, { pct: 10 })), 1000, "10% de 10000 = 1000");
});
test("remise fixe 250 sur ligne quantité 2", () => {
  egal(remiseLigneCent(ligne("1", 2, 5000, { fixe: 250 })), 250, "fixe");
});
test("remise mixte pct+fixe plafonnée au brut", () => {
  egal(remiseLigneCent(ligne("1", 1, 10000, { pct: 10, fixe: 9500 })), 10000, "10% + fixe plafonné");
});
test("base ligne nette", () => {
  egal(baseLigneNetteCent(ligne("1", 2, 5000, { pct: 10 })), 9000, "brut − remise");
});
test("remise globale effective plafonnée au HT brut", () => {
  const lignes = [ligne("1", 1, 8000, { tva: 20 }), ligne("2", 1, 2000, { tva: 0 })];
  egal(remiseGlobaleEffectiveCent(lignes, { pourcent: 0, montantCent: 999999 }), 10000, "plafonnée");
});
test("répartition remise globale : somme exacte + jamais > base ligne", () => {
  const lignes = [ligne("1", 2, 5000, { tva: 20 }), ligne("2", 1, 3000, { tva: 10 }), ligne("3", 1, 2000, { tva: 14 })];
  const remise = { pourcent: 0, montantCent: 1237 };
  const parts = repartitionRemiseGlobale(lignes, remise);
  egal(parts.reduce((s, x) => s + x, 0), 1237, "répartition somme exacte");
  lignes.forEach((l, i) => vrai(parts[i] <= baseLigneNetteCent(l), `part ${i} <= base`));
});

// ---------------------------------------------------------------- TAX
console.log("TAX ENGINE");
test("TVA 20% sur 10000 cent", () => egal(tvaLigneCent(10000, 20), 2000, "20%"));
test("TVA 0% exonérée", () => egal(tvaLigneCent(15000, 0), 0, "0%"));
test("TVA 14% sur base nette", () => egal(tvaLigneCent(10050, 14), 1407, "14% arrondi"));
test("taux validité bornée", () => {
  vrai(tauxValide(0), "0 valide (exonéré)");
  vrai(tauxValide(20), "20 valide");
  vrai(tauxValide(7.5), "7.5 valide (taux configurable)");
  egal(tauxValide(-1), false, "négatif rejeté");
  egal(tauxValide(105), false, "> 100 rejeté");
  egal(tauxValide(NaN), false, "NaN rejeté");
});
test("groupesTva : 2 taux regroupés, tri croissant", () => {
  const gs = groupesTva([{ baseCent: 8000, tauxTva: 20 }, { baseCent: 2000, tauxTva: 0 }]);
  egal(gs.length, 2, "deux groupes");
  egal(gs[0].taux, 0, "premier = 0%");
  egal(gs[1].baseCent, 8000, "base 20%");
});
test("TVA 7% sur 10000 cent", () => egal(tvaLigneCent(10000, 7), 700, "7%"));
test("TVA 10% sur 10000 cent", () => egal(tvaLigneCent(10000, 10), 1000, "10%"));
test("TVA 7% sur montant décimal", () => egal(tvaLigneCent(10005, 7), 700, "7% arrondi"));
test("TVA 10% sur montant décimal", () => egal(tvaLigneCent(10005, 10), 1001, "10% arrondi 1000.5 vers 1001"));
test("TVA 3 taux dans un ticket", () => {
  const lignes = [
    ligne("1", 1, 10000, { tva: 20 }),
    ligne("2", 1, 5000, { tva: 14 }),
    ligne("3", 1, 3000, { tva: 7 }),
  ];
  const t = calculerTicket(lignes, { pourcent: 0, montantCent: 0 }, 0);
  egal(t.tvaTotalCent, 2000 + 700 + 210, "TVA 3 taux");
  egal(t.ttcCent, 10000 + 5000 + 3000 + 2000 + 700 + 210, "TTC 3 taux");
});
test("remise globale répartie sur plusieurs taux", () => {
  const lignes = [
    ligne("1", 1, 8000, { tva: 20 }),
    ligne("2", 1, 2000, { tva: 10 }),
    ligne("3", 1, 1000, { tva: 7 }),
  ];
  const t = calculerTicket(lignes, { pourcent: 0, montantCent: 1000 }, 0);
  egal(t.remiseTotalCent, 1000, "remise globale 1000");
  egal(t.baseHtNetCent + t.remiseTotalCent, t.brutCent, "base + remise = brut");
  vrai(Math.abs(t.ttcCent - (t.baseHtNetCent + t.tvaTotalCent)) <= 0, "TTC cohérent");
});

// ---------------------------------------------------------------- PRICING
console.log("PRICING ENGINE");
test("ticket simple : 2 lignes 2 taux, sans remise", () => {
  const t = calculerTicket([ligne("1", 1, 8000, { tva: 20 }), ligne("2", 1, 2000, { tva: 0 })]);
  egal(t.brutCent, 10000, "brut");
  egal(t.baseHtNetCent, 10000, "base HT");
  egal(t.tvaTotalCent, 1600, "TVA = 8000×20% + 2000×0%");
  egal(t.ttcCent, 11600, "TTC");
  egal(t.resteDuCent, 11600, "reste dû TTC");
});
test("ticket mixte 3 lignes 3 taux : reste dû exact", () => {
  const t = calculerTicket([ligne("1", 2, 5000, { tva: 20 }), ligne("2", 1, 3000, { tva: 10 }), ligne("3", 1, 2000, { tva: 14 })], { pourcent: 0, montantCent: 0 }, 5000);
  egal(t.brutCent, 15000, "brut");
  egal(t.tvaTotalCent, 2000 + 300 + 280, "TVA 3 groupes");
  egal(t.ttcCent, 15000 + t.tvaTotalCent, "TTC");
  egal(t.resteDuCent, t.ttcCent - 5000, "reste après acompte");
});
test("ticket avec remise ligne + remise globale ticket : cohérence totale parfaite", () => {
  const lignes = [ligne("1", 2, 5000, { tva: 20 }), ligne("2", 1, 3000, { tva: 10 }), ligne("3", 1, 2000, { tva: 14 })];
  const t = calculerTicket(lignes, { pourcent: 0, montantCent: 1237 }, 17000);
  egal(t.remiseTotalCent, 1237, "remise totale");
  egal(t.baseHtNetCent + t.remiseTotalCent, t.brutCent, "base + remise = brut");
  // TVA recalculée par ligne nette de remise :
  const t2 = calculerTicket(lignes, { pourcent: 10, montantCent: 0 });
  vrai(t2.remiseGlobaleCent > 0, "remise % globale > 0");
  vrai(Math.abs(t2.ttcCent - (t2.baseHtNetCent + t2.tvaTotalCent)) <= 0, "TTC = base + TVA");
});
test("monnaie exacte sur paiement supérieur", () => {
  const t = calculerTicket([ligne("1", 1, 8000, { tva: 20 })], { pourcent: 0, montantCent: 0 }, 10000);
  egal(t.ttcCent, 9600, "TTC");
  egal(t.monnaieRendueCent, 400, "monnaie 400");
  egal(t.resteDuCent, 0, "reste 0");
});

// ---------------------------------------------------------------- CART
console.log("CART ENGINE");
test("ajout produit", () => {
  const p = { id: "p1", nom: "Filtre", categorie: "filtre", familles: [], prixUnitaireCent: 5000, tauxTva: 20, stock: 10, source: "bdd" };
  let e = panierVide();
  e = ajouterProduit(e, p);
  egal(e.lignes.length, 1, "une ligne");
  e = ajouterProduit(e, p);
  egal(e.lignes.length, 1, "fusion");
  egal(e.lignes[0].quantite, 2, "q = 2");
});
test("refus ajout au-dessus du stock", () => {
  const p = { id: "p1", nom: "Filtre", categorie: "filtre", familles: [], prixUnitaireCent: 5000, tauxTva: 20, stock: 3, source: "bdd" };
  let e = panierVide();
  e = ajouterProduit(e, p, 5); // au-dessus du stock → refusé
  egal(e.lignes.length, 0, "refusé");
  e = ajouterProduit(e, p, 3);
  egal(e.lignes[0].quantite, 3, "accepté à la limite");
});
test("ajout prestation et libre (taux 0 par défaut pour libre)", () => {
  let e = panierVide();
  e = ajouterPrestation(e, { id: "s1", nom: "Vidange", prixUnitaireCent: 15000, tauxTva: 20, source: "bdd" });
  e = ajouterPrestationLibre(e, "Nettoyage jantes", 3000);
  egal(e.lignes.length, 2, "deux lignes");
  egal(e.lignes[1].tauxTva, 0, "libre = 0%");
  egal(e.lignes[1].prixUnitaireCent, 3000, "prix libre");
  egal(e.lignes[0].stocke, false, "prestation non stockée");
});
test("quantité 0 supprime la ligne", () => {
  let e = panierVide();
  e = ajouterPrestationLibre(e, "x", 1000);
  e = majQuantite(e, e.lignes[0].id, 0);
  egal(e.lignes.length, 0, "supprimée");
});
test("+1 sur quantité décimale", () => {
  let e = panierVide();
  e = ajouterPrestationLibre(e, "x", 1000);
  e = majQuantite(e, e.lignes[0].id, 1.5);
  e = incrementerQuantite(e, e.lignes[0].id);
  egal(e.lignes[0].quantite, 2.5, "2.5");
});
test("majRemiseLigne + majRemiseGlobale + suppression", () => {
  let e = panierVide();
  e = ajouterPrestationLibre(e, "a", 10000, 20);
  e = majRemiseLigne(e, e.lignes[0].id, { pourcent: 15 });
  egal(e.lignes[0].remisePourcent, 15, "15%");
  e = majRemiseGlobale(e, { pourcent: 5, montantCent: 0 });
  egal(e.remiseGlobale.pourcent, 5, "globale 5%");
  e = supprimerLigne(e, e.lignes[0].id);
  egal(e.lignes.length, 0, "supprimée");
});
test("majPrixUnitaire jamais négatif", () => {
  let e = panierVide();
  e = ajouterPrestationLibre(e, "x", 1000);
  e = majPrixUnitaire(e, e.lignes[0].id, -500);
  egal(e.lignes[0].prixUnitaireCent, 0, "0");
});
test("majClient → véhicule réinitialisé si incohérent", () => {
  let e = panierVide();
  e = majClient(e, { id: "c1", nomComplet: "A", soldeDuCent: 0 });
  e = { ...e, vehicule: { id: "v1", clientId: "c1", plaque: "1", marque: "m", modele: "x" } };
  e = majClient(e, { id: "c2", nomComplet: "B", soldeDuCent: 0 });
  egal(e.vehicule, null, "véhicule cancel");
});

// ---------------------------------------------------------------- PAYMENT
console.log("PAYMENT ENGINE");
test("statut vente : paid / partial / opened", () => {
  const ttccent = 12000;
  const base = { brutCent: 0, remiseLignesCent: 0, remiseGlobaleCent: 0, remiseTotalCent: 0, baseHtNetCent: 10000, tauxTva: [20], tvaParTaux: [], tvaTotalCent: 2000, ttcCent: ttccent, payeCent: ttccent, resteDuCent: 0, monnaieRendueCent: 0 };
  egal(statutDeVente({ ...base, payeCent: 12000, resteDuCent: 0 }, [{ mode: "especes", montantCent: 12000 }]), "paid", "paid");
  egal(statutDeVente({ ...base, payeCent: 8000, resteDuCent: 4000 }, [{ mode: "especes", montantCent: 8000 }]), "partial", "partial");
  egal(statutDeVente({ ...base, payeCent: 0, resteDuCent: ttccent }, []), "opened", "credit pur");
});
test("chèque NON encaissé n'est pas un encaissement certain", () => {
  egal(totalEncaisseCertainCent([{ mode: "cheque", montantCent: 5000, cheque: { numero: "1", banque: "BMCE", date: "2026-01-01", echeance: "2026-02-01", statut: "en_attente" } }]), 0, "attente = 0");
  egal(totalEncaisseCertainCent([{ mode: "cheque", montantCent: 5000, cheque: { numero: "1", banque: "BMCE", date: "2026-01-01", echeance: "2026-02-01", statut: "encaisse" } }]), 5000, "encaissé");
});
test("virement NON confirmé = pas certain", () => {
  egal(totalEncaisseCertainCent([{ mode: "virement", montantCent: 3000, virement: { reference: "x", confirme: false } }]), 0, "attente");
  egal(totalEncaisseCertainCent([{ mode: "virement", montantCent: 3000, virement: { reference: "x", confirme: true } }]), 3000, "confirmé");
});
test("monnaie à rendre : uniquement espèces", () => {
  egal(monnaieARendreCent(10000, [{ mode: "especes", montantCent: 10050 }]), 50, "espèces seule : monnaie 50");
  egal(monnaieARendreCent(10000, [
    { mode: "visa", montantCent: 3000 },
    { mode: "especes", montantCent: 10500 },
  ]), 3500, "visa 3000 couvre, cash 10500 → monnaie 3500");
  egal(monnaieARendreCent(10000, [{ mode: "visa", montantCent: 10000 }]), 0, "sans espèces → 0");
});
test("validerReglements : chèque sans banque, crédit sans client / sans droit", () => {
  const base = calculerTicket([ligne("1", 1, 10000, { tva: 20 })]);
  const err1 = validerReglements(base, [{ mode: "cheque", montantCent: 12000, cheque: { numero: "", banque: "", date: "", echeance: "", statut: "en_attente" } }], { clientPresente: false, autoriseCredit: false, soldeAvoirCent: 0 });
  vrai(err1.length >= 1, "cheque sans banque err");
  const base2 = calculerTicket([ligne("1", 1, 10000, { tva: 20 })]);
  const err2 = validerReglements(base2, [], { clientPresente: false, autoriseCredit: false, soldeAvoirCent: 0 });
  vrai(err2.length >= 2, "credit sans client + sans droit refusé");
});
test("validerReglements : avoir > solde refusé", () => {
  const base = calculerTicket([ligne("1", 1, 10000, { tva: 20 })]);
  const err = validerReglements(base, [{ mode: "avoir", montantCent: 5000 }], { clientPresente: true, autoriseCredit: false, soldeAvoirCent: 2000 });
  vrai(err.some((m) => m.includes("insuffisant")), "avoir insuffisant");
});
test("mapping BDD", () => {
  egal(MODE_BDD.especes, "cash", "cash");
  egal(MODE_BDD.mastercard, "card", "card");
  egal(MODE_BDD.virement, "transfer", "transfer");
  const bdd = reglementsVersBdd([{ mode: "especes", montantCent: 12345 }]);
  egal(bdd[0].amount, 123.45, "montant décimal");
});

// ---------------------------------------------------------------- SALES ENGINE
console.log("SALES ENGINE");
test("payload complet : cohérence server-like depuis lignes", () => {
  let e = panierVide();
  e = ajouterPrestationLibre(e, "Huile 5W40", 8500, 20);
  e = ajouterPrestationLibre(e, "Main d'œuvre", 5000, 20);
  e = majRemiseGlobale(e, { pourcent: 0, montantCent: 500 });
  e = majClient(e, { id: "c1", nomComplet: "Ahmad", soldeDuCent: 0 });
  const built = construirePayloadVente(e, [{ mode: "especes", montantCent: 15600 }], { payeCent: 15600, soldeAvoirCent: 0 });
  vrai("payload" in built, "payload construite");
  if ("payload" in built) {
    const p = built.payload;
    egal(p.items.length, 2, "2 items");
    egal(p.status, "paid", "statut paid");
    egal(p.payments.length, 1, "1 paiement");
    vrai(p.total > 0 && p.paid_total === p.total, "paid = total");
    vrai(payloadValide(p).length === 0, "payload valide");
  }
});
test("payload : référence unique (payload === retour, jamais deux appels)", () => {
  let e = panierVide();
  e = ajouterPrestationLibre(e, "Test", 1000, 20);
  e = majClient(e, { id: "c1", nomComplet: "A", soldeDuCent: 0 });
  const built = construirePayloadVente(e, [{ mode: "especes", montantCent: 1200 }], { payeCent: 1200, soldeAvoirCent: 0 });
  vrai("payload" in built, "payload construite");
  if ("payload" in built) {
    egal(built.payload.reference, built.reference, "référence payload === référence retournée");
    vrai(/^VNT-/.test(built.reference), "format");
  }
});
test("payloadValide : paid_total > total rejeté + règlements < paid rejeté", () => {
  const base = { reference: "VNT-X", client_id: null, vehicle_id: null, work_order_id: null, subtotal: 100, discount: 0, tax_total: 20, total: 120, paid_total: 130, status: "paid", items: [{ product_id: null, service_id: null, label: "x", quantity: 1, unit_price: 100, tax_rate: 0, discount: 0 }], payments: [{ method: "cash", amount: 130 }] };
  vrai(payloadValide(base).some((m) => m.includes("dépasse le total")), "paid > total rejeté");
  const base2 = { ...base, paid_total: 120, payments: [{ method: "cash", amount: 100 }] };
  vrai(payloadValide(base2).some((m) => m.includes("règlements < paid_total")), "règlements < paid rejeté");
});
test("payload crédit sans client → erreur", () => {
  let e = panierVide();
  e = ajouterPrestationLibre(e, "x", 1000, 20);
  const built = construirePayloadVente(e, [], { payeCent: 0, soldeAvoirCent: 0 });
  vrai("erreur" in built, "erreur crédit sans client");
});
test("payload crédit client : vente ouverte, paid_total 0, aucun règlement", () => {
  let e = panierVide();
  e = ajouterPrestationLibre(e, "Pneu 205/55", 5000, 20);
  e = majClient(e, { id: "c1", nomComplet: "Client Crédit", soldeDuCent: 0 });
  const built = construirePayloadVente(e, [], { payeCent: 0, soldeAvoirCent: 0 });
  vrai("payload" in built, "payload crédit construite");
  if ("payload" in built) {
    const p = built.payload;
    egal(p.status, "opened", "statut crédit ouvert");
    egal(p.paid_total, 0, "paid_total = 0");
    egal(p.payments.length, 0, "aucun règlement envoyé");
    egal(p.total, 60, "total TTC du produit");
    egal(p.items.length, 1, "ligne produit conservée");
    vrai(payloadValide(p).length === 0, "payload crédit valide");
  }
});
test("panier vide → erreur (jamais auto-declic)", () => {
  const built = construirePayloadVente(panierVide(), [], { payeCent: 0, soldeAvoirCent: 0 });
  vrai("erreur" in built, "erreur");
});
test("items : remise ligne purement montant", () => {
  const l = ligne("1", 2, 5000, { pct: 10, tva: 20 });
  const it = ligneVersItem(l);
  egal(it.discount, 10, "1000 cent = 10 MAD");
  egal(it.unit_price, 50, "unit_price MAD");
  egal(it.tax_rate, 20, "taux");
});
test("file offline : empiler / retirer / jamais doublon", () => {
  fileCharge().forEach((c) => retirerOffline(c.reference));
  empilerOffline({ reference: "VNT-1", items: [], payments: [], client_id: null, vehicle_id: null, work_order_id: null, subtotal: 0, discount: 0, tax_total: 0, total: 0, paid_total: 0, status: "opened" }, "VNT-1");
  const n = fileCharge().length;
  empilerOffline({ reference: "VNT-1", items: [], payments: [], client_id: null, vehicle_id: null, work_order_id: null, subtotal: 0, discount: 0, tax_total: 0, total: 0, paid_total: 0, status: "opened" }, "VNT-1");
  egal(fileCharge().length, n, "pas de doublon");
  const ref = nouvelleReference();
  vrai(/^VNT-\d{4}-\d{4}-\d{6}-/.test(ref), "format référence");
  retirerOffline("VNT-1");
  egal(fileCharge().length, n - 1, "retiré");
});

// ---------------------------------------------------------------- STOCK (P-01)
// Fonction pure extraite de la logique quantityFor du composant StockModule.
function stockQuantite(mouvements, productId) {
  return mouvements
    .filter((m) => m.product_id === productId)
    .reduce((sum, m) => {
      const qty = Number(m.quantity);
      if (!Number.isFinite(qty)) return sum; // quantité invalide : ignorée, jamais NaN
      if (m.direction === "in") return sum + qty;
      if (m.direction === "out") return sum - qty;
      return sum; // transfert et ajustement : pas de modification automatique du solde
    }, 0);
}

console.log("STOCK");
test("stock : entrée seule augmente le stock", () => {
  egal(stockQuantite([{ product_id: "p1", quantity: 10, direction: "in" }], "p1"), 10, "entrée = +10");
});
test("stock : sortie seule diminue le stock", () => {
  egal(stockQuantite([{ product_id: "p1", quantity: 3, direction: "out" }], "p1"), -3, "sortie = -3");
});
test("stock : entrée puis sortie", () => {
  egal(
    stockQuantite([
      { product_id: "p1", quantity: 10, direction: "in" },
      { product_id: "p1", quantity: 3, direction: "out" },
    ], "p1"),
    7,
    "10 - 3 = 7",
  );
});
test("stock : mouvements mixtes (entrée, sortie, entrée)", () => {
  egal(
    stockQuantite([
      { product_id: "p1", quantity: 10, direction: "in" },
      { product_id: "p1", quantity: 3, direction: "out" },
      { product_id: "p1", quantity: 5, direction: "in" },
    ], "p1"),
    12,
    "10 - 3 + 5 = 12",
  );
});
test("stock : produit sans mouvement", () => {
  egal(stockQuantite([], "p999"), 0, "aucun mouvement = 0");
});
test("stock : produit inexistant dans la liste", () => {
  egal(
    stockQuantite([{ product_id: "p1", quantity: 10, direction: "in" }], "p2"),
    0,
    "produit absent = 0",
  );
});
test("stock : transfert est ignoré (pas de modification automatique)", () => {
  egal(
    stockQuantite([
      { product_id: "p1", quantity: 10, direction: "in" },
      { product_id: "p1", quantity: 4, direction: "transfer" },
    ], "p1"),
    10,
    "transfert ignoré = 10",
  );
});
test("stock : ajustement est ignoré (pas de modification automatique)", () => {
  egal(
    stockQuantite([
      { product_id: "p1", quantity: 10, direction: "in" },
      { product_id: "p1", quantity: 5, direction: "adjustment" },
    ], "p1"),
    10,
    "ajustement ignoré = 10",
  );
});
test("stock : quantité invalide (NaN) traitée comme 0", () => {
  egal(
    stockQuantite([{ product_id: "p1", quantity: NaN, direction: "in" }], "p1"),
    0,
    "NaN = 0",
  );
});
test("stock : quantité nulle n'affecte pas le stock", () => {
  egal(
    stockQuantite([{ product_id: "p1", quantity: 0, direction: "in" }], "p1"),
    0,
    "quantité 0 = 0",
  );
});
test("stock : isolation par produit (mêmes IDs différents produits)", () => {
  egal(
    stockQuantite(
      [
        { product_id: "p1", quantity: 10, direction: "in" },
        { product_id: "p2", quantity: 5, direction: "in" },
      ],
      "p1",
    ),
    10,
    "seulement p1 comptabilisé",
  );
});

// ---------------------------------------------------------------- RETOUR (F-02)
console.log("RETOUR");
test("retour : une vente payée ou partielle est remboursable", () => {
  vrai(estRetourable("paid"), "paid remboursable");
  vrai(estRetourable("partial"), "partial remboursable");
  vrai(estRetourable("open"), "open remboursable");
});
test("retour : une vente remboursée ou annulée n'est PAS remboursable", () => {
  vrai(!estRetourable("refunded"), "refunded non remboursable");
  vrai(!estRetourable("cancelled"), "cancelled non remboursable");
  vrai(!estRetourable(""), "statut vide non remboursable");
  vrai(!estRetourable(null), "statut null non remboursable");
});
test("retour : double retour refusé avec un motif explicite", () => {
  const plan = planifierRetour({
    statut: "refunded", paidTotal: 100,
    items: [{ product_id: "p1", quantity: 1 }], motif: "erreur de caisse",
  });
  vrai(!plan.ok, "plan refusé");
  egal(plan.refus, REFUS_DEJA_REMBOURSE, "motif du refus");
  egal(plan.reappro.length, 0, "aucune réintégration");
});
test("retour : le motif est normalisé (trim, espaces, valeur par défaut)", () => {
  egal(motifNormalise("  erreur   de caisse  "), "erreur de caisse", "trim + espaces");
  egal(motifNormalise(""), "Non précisé", "motif vide");
  egal(motifNormalise(null), "Non précisé", "motif null");
  egal(motifNormalise("   "), "Non précisé", "motif blanc");
  vrai(motifNormalise("x".repeat(400)).length === MOTIF_MAX, "longueur bornée");
});
test("retour : la quantité réintégrée est exacte, sans unité fantôme", () => {
  egal(quantiteReappro(2.5), 2.5, "2.5 conservé");
  egal(quantiteReappro("2,50"), 2.5, "chaîne décimale");
  egal(quantiteReappro(0), 0, "0 → 0");
  egal(quantiteReappro(-3), 0, "négatif → 0");
  egal(quantiteReappro(NaN), 0, "NaN → 0");
  egal(quantiteReappro(undefined), 0, "undefined → 0");
});
test("retour : symétrie avec le décrément serveur (quantité exacte reprise)", () => {
  const plan = planifierRetour({
    statut: "paid", paidTotal: 250,
    items: [{ product_id: "p1", quantity: 2.5 }], motif: "produit défectueux",
  });
  vrai(plan.ok, "plan accepté");
  egal(plan.reappro[0].quantity, 2.5, "quantité exacte réintégrée");
  egal(plan.articles, 1, "1 article");
  egal(plan.quantites, 2.5, "quantité totale");
});
test("retour : les prestations ne touchent jamais au stock", () => {
  const plan = planifierRetour({
    statut: "paid", paidTotal: 100,
    items: [{ product_id: null, quantity: 3 }], motif: "prestation annulée",
  });
  vrai(plan.ok, "plan accepté");
  egal(plan.reappro.length, 0, "aucun produit réintégré");
  egal(plan.lignes, 1, "1 ligne examinée");
  egal(plan.articles, 0, "0 article");
});
test("retour : une ligne à quantité nulle ne réintègre aucune unité", () => {
  const plan = planifierRetour({
    statut: "paid", paidTotal: 100,
    items: [{ product_id: "p1", quantity: 0 }], motif: "ligne vide",
  });
  vrai(plan.ok, "plan accepté");
  egal(plan.reappro.length, 0, "aucune réintégration (pas d'unité fantôme)");
});
test("retour : on rembourse l'encaissé, jamais le total théorique", () => {
  const plan = planifierRetour({
    statut: "partial", paidTotal: 80,
    items: [{ product_id: "p1", quantity: 1 }], motif: "partial",
  });
  egal(plan.remboursementCent, 8000, "80 MAD → 8000 centimes");
});
test("retour : rien encaissé → aucun remboursement", () => {
  const plan = planifierRetour({
    statut: "open", paidTotal: 0,
    items: [{ product_id: "p1", quantity: 1 }], motif: "ticket non encaissé",
  });
  egal(plan.remboursementCent, 0, "aucun centime à rembourser");
});
test("retour : l'entrée d'audit porte le motif et les preuves", () => {
  const plan = planifierRetour({
    statut: "paid", paidTotal: 120,
    items: [{ product_id: "p1", quantity: 2 }, { product_id: "p2", quantity: 1 }],
    motif: "  erreur de caisse  ",
  });
  const audit = entreeAuditRetour({
    reference: "V-2026-001", motif: plan.motif, articles: plan.articles,
    lignes: plan.lignes, quantites: plan.quantites, remboursementCent: plan.remboursementCent,
  });
  egal(audit.motif, "erreur de caisse", "motif persisté");
  egal(audit.reference, "V-2026-001", "référence");
  egal(audit.articles, 2, "2 articles");
  egal(audit.remboursement, 120, "remboursement en MAD (120 MAD encaissés)");
  egal(audit.source, "new_pos", "source");
});

// ---------------------------------------------------------------- MAIN-D'ŒUVRE
console.log("MAIN-D'ŒUVRE (ligne distincte, jamais remisée)");
const produitCascade = (id, nom, categorie, marque = null, reference = null) => ({
  id, nom, marque, reference, referenceOem: null, codeBarres: null, categorie,
  familles: [categorie], prixUnitaireCent: 1000, tauxTva: 20, stock: 5, source: "bdd",
});

test("main-d'œuvre : une seule ligne, TVA 0, libellé distinct", () => {
  let p = panierVide();
  p = ajouterMainOeuvre(p, 25000);
  p = ajouterMainOeuvre(p, 30000); // remplace, jamais de doublon
  egal(p.lignes.length, 1, "une seule ligne");
  egal(p.lignes[0].mainOeuvre, true, "marquée mainOeuvre");
  egal(p.lignes[0].libelle, LIBELLE_MAIN_OEUVRE, "libellé dédié");
  egal(p.lignes[0].tauxTva, 0, "TVA 0");
  egal(p.lignes[0].prixUnitaireCent, 30000, "montant mis à jour");
});

test("main-d'œuvre : la remise globale ne la touche jamais", () => {
  let p = panierVide();
  p = ajouterProduit(p, { ...produitCascade("p1", "Huile", "lubrifiant"), prixUnitaireCent: 20000, tauxTva: 0 });
  p = ajouterMainOeuvre(p, 5000);
  const t = calculerTicket(p.lignes, { pourcent: 50, montantCent: 0 });
  egal(t.remiseGlobaleCent, 10000, "remise 50% uniquement sur les 200 MAD produits");
  egal(t.mainOeuvreCent, 5000, "main-d'œuvre intacte");
  egal(t.ttcCent, 20000 - 10000 + 5000, "TTC = produits − remise + main-d'œuvre");
  egal(t.remiseTotalCent, 10000, "la main-d'œuvre n'est pas une remise");
});

test("main-d'œuvre : répartition de remise = 0 sur la ligne, somme exacte", () => {
  let p = panierVide();
  p = ajouterProduit(p, { ...produitCascade("p1", "Huile", "lubrifiant"), prixUnitaireCent: 10000, tauxTva: 20 });
  p = ajouterMainOeuvre(p, 5000);
  const parts = repartitionRemiseGlobale(p.lignes, { pourcent: 10, montantCent: 0 });
  egal(parts.reduce((s, v) => s + v, 0), 1000, "somme = 10% des produits");
  egal(parts[p.lignes.findIndex((l) => l.mainOeuvre)], 0, "part main-d'œuvre = 0");
});

// ---------------------------------------------------------------- CASCADE
console.log("CASCADE TYPE → MARQUE → MODÈLE");
const produitsCascade = [
  produitCascade("p1", "Quartz 5W-40 5L", "lubrifiant", "Total", "QZ5W40"),
  produitCascade("p2", "Elf Evolution 5W-30 5L", "lubrifiant", "Elf", "ELF5W30"),
  produitCascade("p3", "Filtre à huile", "filtre", "Total", "FIL001"),
  produitCascade("p4", "Pneu 205/55 R16", "pneumatique", "Michelin", "PN205"),
  produitCascade("p5", "Balai essuie-glace", "accessoire"),
];

test("cascade : familles fixes + familles réelles supplémentaires", () => {
  const types = typesPos(produitsCascade, []);
  vrai(types.some((t) => t.cle === "lubrifiants"), "Lubrifiants présent");
  vrai(types.some((t) => t.cle === "pneus"), "Pneus présent");
  vrai(types.some((t) => t.cle === "cat:filtre"), "Filtres (famille réelle) présent");
  vrai(!types.some((t) => t.cle === "cat:lubrifiant"), "pas de doublon cat:lubrifiant");
  egal(types.filter((t) => t.cle === "lubrifiants").length, 1, "un seul type Lubrifiants");
});

test("cascade : comptage par type réel", () => {
  const compte = compterParType(produitsCascade);
  egal(compte.lubrifiants, 2, "2 lubrifiants");
  egal(compte["cat:filtre"], 1, "1 filtre");
  egal(compte.pneus, 1, "1 pneu");
});

test("cascade : marque dépend du type, puis modèle dépend de la marque", () => {
  egal(marquesDisponibles(produitsCascade, "lubrifiants").join(","), "Elf,Total", "marques triées");
  egal(modelesDisponibles(produitsCascade, "lubrifiants", "Total").join(","), "Quartz 5W-40 5L", "modèle Total");
  egal(modelesDisponibles(produitsCascade, "lubrifiants", "Elf").join(","), "Elf Evolution 5W-30 5L", "modèle Elf");
  vrai(marquesDisponibles(produitsCascade, "cat:filtre").includes("Total"), "marque du filtre");
});

test("cascade : filtrage final Type → Marque → Modèle → recherche", () => {
  const parType = filtrerProduits(produitsCascade, { type: "lubrifiants", marque: "", modele: "", recherche: "" });
  egal(parType.length, 2, "2 lubrifiants");
  const parMarque = filtrerProduits(produitsCascade, { type: "lubrifiants", marque: "Total", modele: "", recherche: "" });
  egal(parMarque.length, 1, "1 Total lubrifiant");
  const parModele = filtrerProduits(produitsCascade, { type: "lubrifiants", marque: "Total", modele: "Quartz 5W-40 5L", recherche: "" });
  egal(parModele.length, 1, "modèle exact");
  const parRecherche = filtrerProduits(produitsCascade, { type: "tout", marque: "", modele: "", recherche: "5w-30" });
  egal(parRecherche.length, 1, "recherche 5w-30");
  egal(parRecherche[0].id, "p2", "bon produit");
});

test("cascade : aucun produit inventé (marque absente = Sans marque)", () => {
  egal(marquesDisponibles(produitsCascade, "accessoires").join(","), "Sans marque", "sans marque réel");
  egal(typeDeProduit(produitsCascade[4]), "accessoires", "accessoire rattaché");
});


// ---------------------------------------------------------------- CATALOGUE RÉEL (champs NULL)
console.log("CATALOGUE RÉEL — champs NULL (brand / refs / barcode / image)");
const produitsNuls = [
  produitCascade("r1", "Filtre à huile", "filtre", null, null),
  produitCascade("r2", "Pneu 205/55 R16", "pneumatique", null, null),
  produitCascade("r3", "Balai essuie-glace", "accessoire", null, null),
].map((p) => ({ ...p, referenceOem: null, codeBarres: null, image: null }));

test("catalogue réel : un produit sans marque ni refs ni photo reste visible", () => {
  const visibles = filtrerProduits(produitsNuls, { type: "tout", marque: "", modele: "", recherche: "" });
  egal(visibles.length, 3, "aucun produit masqué par une valeur NULL");
  vrai(visibles.every((p) => p.image === null), "photos absentes conservées telles quelles");
});

test("catalogue réel : la désignation (nom) alimente le modèle même sans marque", () => {
  const marques = marquesDisponibles(produitsNuls, "cat:filtre");
  egal(marques.join(","), "Sans marque", "marque absente = sans marque, jamais inventée");
  const modeles = modelesDisponibles(produitsNuls, "cat:filtre", "Sans marque");
  egal(modeles.join(","), "Filtre à huile", "désignation réelle disponible");
});

test("catalogue réel : la recherche ne plante pas sur des champs NULL", () => {
  const trouves = filtrerProduits(produitsNuls, { type: "tout", marque: "", modele: "", recherche: "filtre" });
  egal(trouves.length, 1, "recherche sur le nom");
  egal(trouves[0].id, "r1", "bon produit");
  const parRef = filtrerProduits(produitsNuls, { type: "tout", marque: "", modele: "", recherche: "205" });
  egal(parRef.length, 1, "recherche sur la désignation");
});

console.log(`\nRÉSULTAT : ${ok} réussi(s), ${ko} échec(s)`);
if (ko > 0) process.exit(1);
