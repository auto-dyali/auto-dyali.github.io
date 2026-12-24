import { describe, it, expect } from "vitest";
import {
  construireRapprochement,
  resumerRapprochement,
  type RapplCommande,
  type RapplItemCommande,
  type RapplReception,
  type RapplItemReception,
  type RapplFacture,
  type RapplItemFacture,
  type RapplRetour,
  type RapplItemRetour
} from "./achats-rapprochement";

/* ------------------------------------------------------------------ */
/* Fabricants de fixtures                                              */
/* ------------------------------------------------------------------ */

const PO = "po-1";
const PROD = "prod-1";

const cmd = (over: Partial<RapplCommande> = {}): RapplCommande => ({
  id: PO, reference: "BC-2026-00001", status: "sent", total_amount: 120, ...over
});
const itemCmd = (over: Partial<RapplItemCommande> = {}): RapplItemCommande => ({
  id: "poi-1", purchase_order_id: PO, product_id: PROD, label: "Filtre", quantity: 2, unit_price: 50, discount_pct: 0, tva_pct: 20, ...over
});
const rec = (over: Partial<RapplReception> = {}): RapplReception => ({
  id: "rec-1", status: "validee", purchase_order_id: PO, ...over
});
const itemRec = (over: Partial<RapplItemReception> = {}): RapplItemReception => ({
  reception_id: "rec-1", purchase_order_item_id: "poi-1", product_id: PROD, quantity_received: 2, ...over
});
const fac = (over: Partial<RapplFacture> = {}): RapplFacture => ({
  id: "fac-1", number: "FAC-1", status: "a_payer", total: 120, paid_amount: 0, purchase_order_id: PO, ...over
});
const itemFac = (over: Partial<RapplItemFacture> = {}): RapplItemFacture => ({
  invoice_id: "fac-1", product_id: PROD, label: "Filtre", quantity: 2, unit_price: 50, discount_pct: 0, tva_amount: 20, ttc_amount: 120, ...over
});
const ret = (over: Partial<RapplRetour> = {}): RapplRetour => ({
  id: "ret-1", status: "valide", purchase_order_id: PO, ...over
});
const itemRet = (over: Partial<RapplItemRetour> = {}): RapplItemRetour => ({
  return_id: "ret-1", product_id: PROD, quantity: 1, ...over
});

const run = (p: {
  commandes?: RapplCommande[]; itemsCommande?: RapplItemCommande[];
  receptions?: RapplReception[]; itemsReception?: RapplItemReception[];
  factures?: RapplFacture[]; itemsFacture?: RapplItemFacture[];
  retours?: RapplRetour[]; itemsRetour?: RapplItemRetour[];
  bls?: { id: string; purchase_order_id: string | null; status: string }[];
}) =>
  // Défauts implicites : si des LIGNES sont fournies sans leur pièce parents,
  // la parents valide par défaut existe (réception validee / facture a_payer /
  // retour valide) — sauf si le test passe explicitement un tableau (même vide).
  construireRapprochement({
    commandes: p.commandes ?? [cmd()],
    itemsCommande: p.itemsCommande ?? [itemCmd()],
    receptions: p.receptions ?? (p.itemsReception ? [rec()] : []),
    itemsReception: p.itemsReception ?? [],
    factures: p.factures ?? (p.itemsFacture ? [fac()] : []),
    itemsFacture: p.itemsFacture ?? [],
    retours: p.retours ?? (p.itemsRetour ? [ret()] : []),
    itemsRetour: p.itemsRetour ?? [],
    bls: p.bls ?? []
  });

/* ------------------------------------------------------------------ */

describe("rapprochement BC → réception → facture (P1-A)", () => {
  it("cas nominal : réception complète + facture conforme → CONFORME, 0 écart", () => {
    const [l] = run({
      itemsReception: [itemRec({ quantity_received: 2 })],
      factures: [fac()], itemsFacture: [itemFac()]
    });
    expect(l.statutRapprochement).toBe("conforme");
    expect(l.ecarts).toEqual([]);
    expect(l.quantites).toEqual({ commande: 2, recue: 2, retournee: 0, facturee: 2 });
    expect(l.montants).toEqual({ commandeTtc: 120, factureTtc: 120, ecartTtc: 0 });
    expect(l.factures[0]).toMatchObject({ number: "FAC-1", status: "a_payer", total: 120, paid: 0, reste: 120 });
  });

  it("commande partiellement reçue (BC sent) → EN_COURS, pas d'écart", () => {
    const [l] = run({ itemsReception: [itemRec({ quantity_received: 1 })] });
    expect(l.statutRapprochement).toBe("en_cours");
    expect(l.ecarts).toEqual([]);
    expect(l.quantites.recue).toBe(1);
  });

  it("réception SUPÉRIEURE à la commande → écart quantité (origine réception)", () => {
    const [l] = run({ itemsReception: [itemRec({ quantity_received: 5 })] });
    expect(l.statutRapprochement).toBe("ecart");
    expect(l.ecarts.some((e) => e.type === "quantite_recue_sup" && e.origine === "reception")).toBe(true);
    expect(l.quantites.recue).toBe(5);
  });

  it("réception INFÉRIEURE sur BC marqué « received » → écart quantité_recu_inf", () => {
    const [l] = run({ commandes: [cmd({ status: "received" })], itemsReception: [itemRec({ quantity_received: 1 })] });
    expect(l.statutRapprochement).toBe("ecart");
    expect(l.ecarts.some((e) => e.type === "quantite_recu_inf" && e.origine === "reception")).toBe(true);
  });

  it("facture partielle sur BC clos (received) → écart quantite_facturee_inf", () => {
    const [l] = run({
      commandes: [cmd({ status: "received" })],
      receptions: [rec()],
      itemsReception: [itemRec({ quantity_received: 2 })],
      factures: [fac({ total: 60 })],
      itemsFacture: [itemFac({ quantity: 1, tva_amount: 10, ttc_amount: 60 })]
    });
    expect(l.statutRapprochement).toBe("ecart");
    expect(l.ecarts.some((e) => e.type === "quantite_facturee_inf" && e.origine === "facture")).toBe(true);
  });

  it("facture partielle sur BC non clos → EN_COURS (pas encore d'écart)", () => {
    const [l] = run({ factures: [fac({ total: 60 })], itemsFacture: [itemFac({ quantity: 1, tva_amount: 10, ttc_amount: 60 })] });
    expect(l.statutRapprochement).toBe("en_cours");
    expect(l.ecarts).toEqual([]);
  });

  it("facture SUPÉRIEURE aux quantités reçues → écart quantite_facturee_sup", () => {
    const [l] = run({
      receptions: [rec()],
      itemsReception: [itemRec({ quantity_received: 2 })],
      factures: [fac({ total: 180 })],
      itemsFacture: [itemFac({ quantity: 3, tva_amount: 30, ttc_amount: 180 })]
    });
    expect(l.statutRapprochement).toBe("ecart");
    expect(l.ecarts.some((e) => e.type === "quantite_facturee_sup" && e.origine === "facture")).toBe(true);
  });

  it("écart de PRIX (PU net facturé ≠ commandé) → écart prix avec détail chiffré", () => {
    const [l] = run({
      factures: [fac({ total: 132 })],
      itemsFacture: [itemFac({ unit_price: 55, tva_amount: 22, ttc_amount: 132 })]
    });
    expect(l.statutRapprochement).toBe("ecart");
    const e = l.ecarts.find((x) => x.type === "prix");
    expect(e).toBeDefined();
    expect(e?.origine).toBe("facture");
    expect(e?.ecart).toBe(5);
    expect(e?.detail).toContain("55.00");
    expect(e?.detail).toContain("50.00");
  });

  it("écart de REMISE (nets égaux, remises différentes) → écart remise", () => {
    // BC : pu brut implicite 50 rem 0 → net 50. Facture : rem 10 sur pu 55.55… → on teste
    // le cas simple : même net unitaire stocké, discount_pct déclarés différents.
    const [l] = run({
      factures: [fac({ total: 120 })],
      itemsFacture: [itemFac({ unit_price: 50, discount_pct: 10, tva_amount: 20, ttc_amount: 120 })]
    });
    expect(l.statutRapprochement).toBe("ecart");
    expect(l.ecarts.some((e) => e.type === "remise")).toBe(true);
    // le prix net étant identique, PAS d'écart prix
    expect(l.ecarts.some((e) => e.type === "prix")).toBe(false);
  });

  it("écart de TVA (effective facturée ≠ commandée) → écart tva", () => {
    // BC tva 20 ; facture tva_amount 10 sur base 100 → effective 10 % ≠ 20 %
    const [l] = run({
      factures: [fac({ total: 110 })],
      itemsFacture: [itemFac({ tva_amount: 10, ttc_amount: 110 })]
    });
    expect(l.statutRapprochement).toBe("ecart");
    const e = l.ecarts.find((x) => x.type === "tva");
    expect(e).toBeDefined();
    expect(e?.detail).toContain("10");
    expect(e?.detail).toContain("20");
  });

  it("réception ANNULÉE exclue du reçu (contre-passation 0081) → EN_COURS", () => {
    const [l] = run({
      receptions: [rec({ status: "annulee" })],
      itemsReception: [itemRec({ quantity_received: 2 })]
    });
    expect(l.statutRapprochement).toBe("en_cours");
    expect(l.quantites.recue).toBe(0);
    expect(l.nbReceptionsValidees).toBe(0);
  });

  it("facture ANNULÉE exclue des totaux et quantités", () => {
    const [l] = run({
      receptions: [rec()], itemsReception: [itemRec()],
      factures: [fac({ status: "annulee" })], itemsFacture: [itemFac()]
    });
    expect(l.montants.factureTtc).toBe(0);
    expect(l.quantites.facturee).toBe(0);
    expect(l.factures).toEqual([]);
    expect(l.statutRapprochement).toBe("en_cours"); // reçu=2, facturé=0, BC pas clos
  });

  it("facture CONTESTÉE : affichée mais non comptée (jamais conforme automatiquement)", () => {
    const [l] = run({
      receptions: [rec()], itemsReception: [itemRec()],
      factures: [fac({ status: "contestee", total: 120 })], itemsFacture: [itemFac()]
    });
    expect(l.factures[0].status).toBe("contestee");
    expect(l.montants.factureTtc).toBe(0);
    expect(l.quantites.facturee).toBe(0);
    expect(l.statutRapprochement).not.toBe("conforme");
  });

  it("retour VALIDÉ compté ; retour annulé exclu", () => {
    const [l] = run({
      receptions: [rec()], itemsReception: [itemRec({ quantity_received: 2 })],
      retours: [ret({ status: "valide" }), ret({ id: "ret-2", status: "annule" })],
      itemsRetour: [itemRet({ return_id: "ret-1", quantity: 1 }), itemRet({ return_id: "ret-2", quantity: 5 })]
    });
    expect(l.quantites.retournee).toBe(1);
    // Pas de facture dans ce scénario : reçu 2, facturé 0, BC non clos → en_cours.
    // (le retour validé est tracé ; l'annulé est exclu)
    expect(l.statutRapprochement).toBe("en_cours");
  });

  it("retour EXCESSIF (retourné > reçu) → écart retour_excessif", () => {
    const [l] = run({
      receptions: [rec()], itemsReception: [itemRec({ quantity_received: 2 })],
      retours: [ret()], itemsRetour: [itemRet({ quantity: 3 })]
    });
    expect(l.statutRapprochement).toBe("ecart");
    expect(l.ecarts.some((e) => e.type === "retour_excessif" && e.origine === "retour")).toBe(true);
  });

  it("retour rattaché via linked_reception_id (sans purchase_order_id)", () => {
    const [l] = run({
      receptions: [rec({ purchase_order_id: null, delivery_note_id: "bl-1" })],
      itemsReception: [itemRec()],
      bls: [{ id: "bl-1", purchase_order_id: PO, status: "valide" }],
      retours: [ret({ purchase_order_id: null, linked_reception_id: "rec-1" })],
      itemsRetour: [itemRet({ quantity: 1 })]
    });
    expect(l.quantites.retournee).toBe(1);
  });

  it("BC ANNULÉ → statut annulee, aucun écart", () => {
    const [l] = run({
      commandes: [cmd({ status: "cancelled" })],
      itemsReception: [itemRec({ quantity_received: 5 })]
    });
    expect(l.statutRapprochement).toBe("annulee");
    expect(l.ecarts).toEqual([]);
  });

  it("BC SANS LIGNES → en_cours (jamais conforme par défaut)", () => {
    const [l] = run({ itemsCommande: [], receptions: [], itemsReception: [] });
    expect(l.statutRapprochement).toBe("en_cours");
    expect(l.quantites.commande).toBe(0);
  });

  it("entrées sous forme de ChaîNES (PostgREST numeric→string) gérées", () => {
    const [l] = run({
      commandes: [cmd({ total_amount: "120.00" })],
      itemsCommande: [itemCmd({ quantity: "2", unit_price: "50.00", discount_pct: "0", tva_pct: "20" })],
      itemsReception: [itemRec({ quantity_received: "2" })],
      factures: [fac({ total: "120.00", paid_amount: "0" })],
      itemsFacture: [itemFac({ quantity: "2", unit_price: "50.00", discount_pct: "0", tva_amount: "20", ttc_amount: "120" })]
    });
    expect(l.statutRapprochement).toBe("conforme");
    expect(l.montants.ecartTtc).toBe(0);
  });

  it("écart TTC GLOBAL non expliqué (totaux différents, lignes identiques) → total_ttc", () => {
    const [l] = run({
      receptions: [rec()],
      itemsReception: [itemRec({ quantity_received: 2 })],
      factures: [fac({ total: 150 })], // total en-tête incohérent avec ses propres lignes
      itemsFacture: [itemFac({ tva_amount: 20, ttc_amount: 120 })]
    });
    expect(l.statutRapprochement).toBe("ecart");
    expect(l.ecarts.some((e) => e.type === "total_ttc")).toBe(true);
  });

  it("plusieurs factures partielles réglées : reste dû agrégé, statuts exposés", () => {
    const [l] = run({
      commandes: [cmd({ total_amount: 240 })],
      itemsCommande: [itemCmd({ quantity: 4, unit_price: 50 })],
      receptions: [rec()],
      itemsReception: [itemRec({ quantity_received: 4 })],
      factures: [
        fac({ id: "f1", number: "FAC-1", total: 120, paid_amount: 120, status: "payee" }),
        fac({ id: "f2", number: "FAC-2", total: 120, paid_amount: 40, status: "partiellement_payee" })
      ],
      itemsFacture: [
        itemFac({ invoice_id: "f1", quantity: 2, unit_price: 50, tva_amount: 20, ttc_amount: 120 }),
        itemFac({ invoice_id: "f2", quantity: 2, unit_price: 50, tva_amount: 20, ttc_amount: 120 })
      ]
    });
    expect(l.statutRapprochement).toBe("conforme");
    expect(l.quantites.facturee).toBe(4);
    expect(l.factures.map((f) => f.status)).toEqual(["payee", "partiellement_payee"]);
    const r = resumerRapprochement([l]);
    expect(r.facturesPayees).toBe(1);
    expect(r.facturesPartielles).toBe(1);
    expect(r.resteAPayer).toBe(80);
  });

  it("réception via BL sans purchase_order_id direct (résolution BL)", () => {
    const [l] = run({
      receptions: [rec({ purchase_order_id: null, delivery_note_id: "bl-1" })],
      itemsReception: [itemRec()],
      bls: [{ id: "bl-1", purchase_order_id: PO, status: "valide" }]
    });
    expect(l.quantites.recue).toBe(2);
    expect(l.nbReceptionsValidees).toBe(1);
    expect(l.nbBlLies).toBe(1);
  });

  it("lignes SERVICE (product_id null) : quantités comptées, pas de comparison prix/TVA", () => {
    const [l] = run({
      commandes: [cmd({ total_amount: 24 })],
      itemsCommande: [itemCmd({ id: "poi-s", product_id: null, label: "Main d'œuvre", quantity: 1, unit_price: 20, discount_pct: 0, tva_pct: 20 })],
      receptions: [rec()],
      itemsReception: [itemRec({ purchase_order_item_id: "poi-s", product_id: null, quantity_received: 1 })],
      factures: [fac({ total: 24 })],
      itemsFacture: [itemFac({ product_id: null, label: "Main d'œuvre", quantity: 1, unit_price: 20, discount_pct: 0, tva_amount: 4, ttc_amount: 24 })]
    });
    expect(l.statutRapprochement).toBe("conforme");
    expect(l.ecarts).toEqual([]);
  });

  it("resumerRapprochement agrège statuts et écarts", () => {
    const lignes = run({
      commandes: [cmd(), cmd({ id: "po-2", reference: "BC-2", status: "received" })],
      itemsCommande: [itemCmd(), itemCmd({ id: "poi-2", purchase_order_id: "po-2" })],
      itemsReception: [itemRec({ quantity_received: 5 })]
    });
    const r = resumerRapprochement(lignes);
    expect(r.ecart).toBeGreaterThanOrEqual(1);
    expect(r.totalEcarts).toBe(lignes.reduce((s, l) => s + l.ecarts.length, 0));
  });
});
