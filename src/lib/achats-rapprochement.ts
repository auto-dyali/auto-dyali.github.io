import { round2 } from "./achats-totaux";

/**
 * MOTEUR DE RAPPROCHEMENT À TROIS PIÈCES — BC → Réceptions → Factures
 * (mission ACHATS PRO V2, P1-A).
 *
 * Fonctions PURES (aucun accès réseau/base) : testées Vitest, consommées par
 * l'onglet « historique » de Fournisseurs & Achats. Utilise EXCLUSIVEMENT les
 * liens existants du schéma (purchase_order_id, purchase_order_item_id) —
 * aucune table/RPC doublon.
 *
 * Sources de vérité (cf. docs/sessions/achats-pro-p1/AUDIT_P1.md) :
 *  - reçu      = Σ quantity_received des réceptions `validee` UNIQUEMENT
 *                (les réceptions annulées sont contre-passées — 0081) ;
 *  - retourné  = Σ quantity des retours `valide` UNIQUEMENT ;
 *  - facturé   = Σ quantity des lignes de factures NON `annulee` (les factures
 *                `contestee` restent affichées mais ne comptent pas comme
 *                conformes — jamais de conformité automatique en cas de litige) ;
 *  - commande  = Σ quantity des lignes du BC.
 *
 * Règle métier absolue (mission) : UNE PIÈCE N'EST JAMAIS « conforme »
 * automatiquement en cas d'écart — le statut `ecart` prime sur tout, et un
 * rapprochement impossible à vérifier (BC sans lignes) reste `en_cours`.
 */

/* ------------------------------------------------------------------ */
/* Entrées (formes structurelles — compatibles avec les types du module) */
/* ------------------------------------------------------------------ */

export type RapplCommande = {
  id: string;
  reference: string;
  status: string;
  total_amount: number | string | null;
};

export type RapplItemCommande = {
  id: string;
  purchase_order_id: string;
  product_id: string | null;
  label: string;
  quantity: number | string | null;
  unit_price: number | string | null;
  discount_pct?: number | string | null;
  tva_pct?: number | string | null;
};

export type RapplReception = {
  id: string;
  status: string;
  purchase_order_id?: string | null;
  delivery_note_id?: string | null;
};

export type RapplItemReception = {
  reception_id: string;
  purchase_order_item_id?: string | null;
  product_id?: string | null;
  quantity_received: number | string | null;
};

export type RapplFacture = {
  id: string;
  number: string;
  status: string;
  total: number | string | null;
  paid_amount: number | string | null;
  purchase_order_id?: string | null;
};

export type RapplItemFacture = {
  invoice_id: string;
  product_id?: string | null;
  label: string;
  quantity: number | string | null;
  unit_price: number | string | null;
  discount_pct?: number | string | null;
  tva_amount?: number | string | null;
  ttc_amount?: number | string | null;
};

export type RapplRetour = {
  id: string;
  status: string;
  purchase_order_id?: string | null;
  linked_reception_id?: string | null;
};

export type RapplItemRetour = {
  return_id: string;
  product_id?: string | null;
  quantity: number | string | null;
};

export type RapplBL = {
  id: string;
  purchase_order_id: string | null;
  status: string;
};

/* ------------------------------------------------------------------ */
/* Sorties                                                             */
/* ------------------------------------------------------------------ */

export type TypeEcart =
  | "quantite_recue_sup"
  | "quantite_recu_inf"
  | "quantite_facturee_sup"
  | "quantite_facturee_inf"
  | "prix"
  | "remise"
  | "tva"
  | "retour_excessif"
  | "total_ttc";

export type OrigineEcart = "bc" | "reception" | "facture" | "retour";

export type EcartRapprochement = {
  type: TypeEcart;
  origine: OrigineEcart;
  ligne: string | null;
  detail: string;
  ecart: number | null;
};

export type StatutFacture = "a_payer" | "partiellement_payee" | "payee" | "contestee" | "annulee";

export type FactureLiee = {
  id: string;
  number: string;
  status: StatutFacture;
  total: number;
  paid: number;
  reste: number;
};

export type LigneRapprochement = {
  commandeId: string;
  reference: string;
  statutPo: string;
  statutRapprochement: "conforme" | "ecart" | "en_cours" | "annulee";
  quantites: { commande: number; recue: number; retournee: number; facturee: number };
  montants: { commandeTtc: number; factureTtc: number; ecartTtc: number };
  factures: FactureLiee[];
  nbReceptionsValidees: number;
  nbBlLies: number;
  ecarts: EcartRapprochement[];
};

/* ------------------------------------------------------------------ */
/* Utilitaires                                                         */
/* ------------------------------------------------------------------ */

const num = (v: number | string | null | undefined): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

const cleLigne = (productId: string | null | undefined, label: string): string =>
  productId ? `p:${productId}` : `l:${String(label ?? "").trim().toLowerCase()}`;

/** Statuts de facture-comptés dans le rapprochement (« annulee » exclue). */
const STATUTS_FACTURE_COMPTEE = new Set(["a_payer", "partiellement_payee", "payee", "contestee"]);
/** Statuts de facture-comptés dans les TOTAUX facturés (contestation ≠ montant dû). */
const STATUTS_FACTURE_TTC = new Set(["a_payer", "partiellement_payee", "payee"]);

/* ------------------------------------------------------------------ */
/* Moteur                                                              */
/* ------------------------------------------------------------------ */

export function construireRapprochement(params: {
  commandes: RapplCommande[];
  itemsCommande: RapplItemCommande[];
  receptions: RapplReception[];
  itemsReception: RapplItemReception[];
  factures: RapplFacture[];
  itemsFacture: RapplItemFacture[];
  retours: RapplRetour[];
  itemsRetour: RapplItemRetour[];
  bls?: RapplBL[];
}): LigneRapprochement[] {
  const { commandes, itemsCommande, receptions, itemsReception, factures, itemsFacture, retours, itemsRetour } = params;
  const bls = params.bls ?? [];

  /* --- Résolution réception → BC (purchase_order_id direct, sinon via BL) --- */
  const blParId = new Map(bls.map((b) => [b.id, b.purchase_order_id]));
  const poDeReception = new Map<string, string | null>();
  for (const r of receptions) {
    let po = r.purchase_order_id ?? null;
    if (!po && r.delivery_note_id) po = blParId.get(r.delivery_note_id) ?? null;
    poDeReception.set(r.id, po);
  }
  const receptionsValidees = receptions.filter((r) => r.status === "validee");

  /* --- Résolution retour → BC (purchase_order_id direct, sinon via réception liée) --- */
  const poDeRetour = new Map<string, string | null>();
  for (const t of retours) {
    let po = t.purchase_order_id ?? null;
    if (!po && t.linked_reception_id) po = poDeReception.get(t.linked_reception_id) ?? null;
    poDeRetour.set(t.id, po);
  }
  const retoursValides = retours.filter((t) => t.status === "valide");

  /* --- Factures « comptées » (non annulées) groupées par BC --- */
  const facturesCompteesParPo = new Map<string, RapplFacture[]>();
  for (const f of factures) {
    if (!STATUTS_FACTURE_COMPTEE.has(f.status)) continue;
    if (!f.purchase_order_id) continue;
    const arr = facturesCompteesParPo.get(f.purchase_order_id) ?? [];
    arr.push(f);
    facturesCompteesParPo.set(f.purchase_order_id, arr);
  }

  /* --- Index des lignes --- */
  const itemsPoParCommande = new Map<string, RapplItemCommande[]>();
  for (const it of itemsCommande) {
    const arr = itemsPoParCommande.get(it.purchase_order_id) ?? [];
    arr.push(it);
    itemsPoParCommande.set(it.purchase_order_id, arr);
  }
  const itemsFactureParInvoice = new Map<string, RapplItemFacture[]>();
  for (const it of itemsFacture) {
    const arr = itemsFactureParInvoice.get(it.invoice_id) ?? [];
    arr.push(it);
    itemsFactureParInvoice.set(it.invoice_id, arr);
  }
  const itemsRetourParReturn = new Map<string, RapplItemRetour[]>();
  for (const it of itemsRetour) {
    const arr = itemsRetourParReturn.get(it.return_id) ?? [];
    arr.push(it);
    itemsRetourParReturn.set(it.return_id, arr);
  }

  /* --- Assemblage par commande --- */
  return commandes.map((c) => {
    const ecarts: EcartRapprochement[] = [];
    const itemsPo = itemsPoParCommande.get(c.id) ?? [];

    /* BC annulé : pièce hors circuit — pas de rapprochement, pas d'écarts. */
    if (c.status === "cancelled") {
      return {
        commandeId: c.id,
        reference: c.reference,
        statutPo: c.status,
        statutRapprochement: "annulee" as const,
        quantites: { commande: 0, recue: 0, retournee: 0, facturee: 0 },
        montants: { commandeTtc: 0, factureTtc: 0, ecartTtc: 0 },
        factures: [],
        nbReceptionsValidees: 0,
        nbBlLies: bls.filter((b) => b.purchase_order_id === c.id).length,
        ecarts: []
      };
    }

    const facturesLiees: FactureLiee[] = (facturesCompteesParPo.get(c.id) ?? [])
      .slice()
      .sort((a, b) => String(a.number).localeCompare(String(b.number)))
      .map((f): FactureLiee => {
        const total = round2(num(f.total));
        const paid = round2(num(f.paid_amount));
        return { id: f.id, number: f.number, status: f.status as StatutFacture, total, paid, reste: round2(Math.max(0, total - paid)) };
      });

    const commandeTtc = round2(num(c.total_amount));
    const factureTtc = round2(
      facturesLiees.filter((f) => STATUTS_FACTURE_TTC.has(f.status)).reduce((s, f) => s + f.total, 0)
    );
    const qteCommande = round2(itemsPo.reduce((s, it) => s + num(it.quantity), 0));
    const bcClos = c.status === "received";

    /* Reçu : par ligne BC (purchase_order_item_id) puis repli produit */
    const recuParPoItem = new Map<string, number>();
    const recuParCle = new Map<string, number>();
    for (const r of receptionsValidees) {
      if ((poDeReception.get(r.id) ?? null) !== c.id) continue;
      for (const it of itemsReception) {
        if (it.reception_id !== r.id) continue;
        const q = num(it.quantity_received);
        if (it.purchase_order_item_id) {
          recuParPoItem.set(it.purchase_order_item_id, (recuParPoItem.get(it.purchase_order_item_id) ?? 0) + q);
        }
        if (it.product_id != null) {
          const cle = `p:${it.product_id}`;
          recuParCle.set(cle, (recuParCle.get(cle) ?? 0) + q);
        }
      }
    }

    /* Retourné (retours validés rattachés au BC) */
    const retourneParCle = new Map<string, number>();
    let qteRetournee = 0;
    for (const t of retoursValides) {
      if (poDeRetour.get(t.id) !== c.id) continue;
      for (const it of itemsRetourParReturn.get(t.id) ?? []) {
        const q = num(it.quantity);
        const cle = it.product_id != null ? `p:${it.product_id}` : cleLigne(null, "");
        retourneParCle.set(cle, (retourneParCle.get(cle) ?? 0) + q);
        qteRetournee += q;
      }
    }
    qteRetournee = round2(qteRetournee);

    /* Facturé (factures comptées rattachées au BC, lignes du BC uniquement) */
    let qteFacturee = 0;
    for (const f of facturesLiees) {
      if (!STATUTS_FACTURE_TTC.has(f.status)) continue; // contestée : affichée, non comptée
      for (const fi of itemsFactureParInvoice.get(f.id) ?? []) {
        const cle = cleLigne(fi.product_id ?? null, fi.label);
        const dansBc = itemsPo.some((ip) => cleLigne(ip.product_id, ip.label) === cle);
        if (dansBc) qteFacturee += num(fi.quantity);
      }
    }
    qteFacturee = round2(qteFacturee);

    /* Reçu total : lignes BC (rattachement direct ou produit), + réceptions produit
       hors lignes (rare) pour ne jamais sous-compter un surplus */
    let qteRecue = 0;
    const recuLignesVues = new Set<string>();
    for (const it of itemsPo) {
      const cle = cleLigne(it.product_id, it.label);
      const r = recuParPoItem.get(it.id) ?? recuParCle.get(cle) ?? 0;
      qteRecue += r;
      if (it.product_id != null) recuLignesVues.add(`p:${it.product_id}`);
    }
    for (const [cle, q] of recuParCle) {
      if (!recuLignesVues.has(cle)) qteRecue += q; // réception produit absent des lignes BC → signalé en surplus
    }
    qteRecue = round2(qteRecue);

    /* --- Écarts de quantités --- */
    for (const it of itemsPo) {
      const cle = cleLigne(it.product_id, it.label);
      const qCmd = num(it.quantity);
      const qRec = recuParPoItem.get(it.id) ?? recuParCle.get(cle) ?? 0;
      if (qRec > qCmd + 0.0001) {
        ecarts.push({
          type: "quantite_recue_sup",
          origine: "reception",
          ligne: it.label,
          detail: `Reçu ${round2(qRec)} > commandé ${round2(qCmd)} (${it.label})`,
          ecart: round2(qRec - qCmd)
        });
      }
    }
    const surplusDejaSignale = ecarts.some((e) => e.type === "quantite_recue_sup");
    if (qteRecue > qteCommande + 0.0001 && !surplusDejaSignale) {
      ecarts.push({
        type: "quantite_recue_sup",
        origine: "reception",
        ligne: null,
        detail: `Total reçu ${qteRecue} > total commandé ${qteCommande}`,
        ecart: round2(qteRecue - qteCommande)
      });
    }
    if (qteCommande > qteRecue + 0.0001 && bcClos) {
      ecarts.push({
        type: "quantite_recu_inf",
        origine: "reception",
        ligne: null,
        detail: `BC marqué « reçu » mais reçu ${qteRecue} < commandé ${qteCommande}`,
        ecart: round2(qteCommande - qteRecue)
      });
    }
    if (qteRetournee > qteRecue + 0.0001) {
      ecarts.push({
        type: "retour_excessif",
        origine: "retour",
        ligne: null,
        detail: `Retourné ${qteRetournee} > reçu ${qteRecue} (retour hors quantités reçues)`,
        ecart: round2(qteRetournee - qteRecue)
      });
    }
    if (qteRecue > 0 && qteFacturee > qteRecue + 0.0001) {
      ecarts.push({
        type: "quantite_facturee_sup",
        origine: "facture",
        ligne: null,
        detail: `Facturé ${qteFacturee} > reçu ${qteRecue}`,
        ecart: round2(qteFacturee - qteRecue)
      });
    }
    if (bcClos && qteCommande > 0 && qteRecue >= qteCommande - 0.0001 && facturesLiees.length > 0 && qteFacturee < qteRecue - 0.0001) {
      ecarts.push({
        type: "quantite_facturee_inf",
        origine: "facture",
        ligne: null,
        detail: `BC réceptionné intégralement mais facturé ${qteFacturee} < reçu ${qteRecue} (facture partielle ou manquante)`,
        ecart: round2(qteRecue - qteFacturee)
      });
    }

    /* --- Écarts de prix / remise / TVA (produits, BC vs factures comptées) --- */
    for (const it of itemsPo) {
      if (it.product_id == null) continue; // services : pas de référence prix fiable côté facture
      const puBc = num(it.unit_price);
      const remBc = num(it.discount_pct);
      const tvaBc = num(it.tva_pct);
      for (const f of facturesLiees) {
        if (!STATUTS_FACTURE_TTC.has(f.status)) continue;
        for (const fi of itemsFactureParInvoice.get(f.id) ?? []) {
          if (fi.product_id !== it.product_id) continue;
          const puFac = num(fi.unit_price);
          if (Math.abs(puFac - puBc) >= 0.005) {
            ecarts.push({
              type: "prix",
              origine: "facture",
              ligne: it.label,
              detail: `PU net facturé ${puFac.toFixed(2)} ≠ commandé ${puBc.toFixed(2)} (${it.label})`,
              ecart: round2(puFac - puBc)
            });
          }
          const remFac = num(fi.discount_pct);
          if (Math.abs(remFac - remBc) >= 0.01) {
            ecarts.push({
              type: "remise",
              origine: "facture",
              ligne: it.label,
              detail: `Remise facturée ${remFac}% ≠ commandée ${remBc}% (${it.label})`,
              ecart: round2(remFac - remBc)
            });
          }
          const baseTva = num(fi.quantity) * puFac;
          if (baseTva > 0 && fi.tva_amount != null) {
            const tvaFacEffective = round2((num(fi.tva_amount) / baseTva) * 100);
            if (Math.abs(tvaFacEffective - tvaBc) >= 0.05) {
              ecarts.push({
                type: "tva",
                origine: "facture",
                ligne: it.label,
                detail: `TVA effective facturée ${tvaFacEffective}% ≠ commandée ${tvaBc}% (${it.label})`,
                ecart: round2(tvaFacEffective - tvaBc)
              });
            }
          }
        }
      }
    }

    /* --- Écart TTC global non expliqué (catch-all : montants différents sans
           écart de quantité/prix/TVA détecté ligne à ligne) --- */
    const ecartTtc = round2(factureTtc - commandeTtc);
    const qtesComplites = qteCommande === 0 || (qteRecue >= qteCommande - 0.0001 && qteFacturee >= qteRecue - 0.0001);
    if (facturesLiees.length > 0 && Math.abs(ecartTtc) >= 0.01 && ecarts.length === 0 && qtesComplites) {
      ecarts.push({
        type: "total_ttc",
        origine: "facture",
        ligne: null,
        detail: `Total facturé ${factureTtc.toFixed(2)} ≠ total commandé ${commandeTtc.toFixed(2)} — vérifier HT/TVA/remises`,
        ecart: ecartTtc
      });
    }

    /* --- Statut de rapprochement (jamais « conforme » en cas d'écart) --- */
    let statutRapprochement: LigneRapprochement["statutRapprochement"];
    if (c.status === "cancelled") {
      statutRapprochement = "annulee";
    } else if (ecarts.length > 0) {
      statutRapprochement = "ecart";
    } else if (itemsPo.length === 0) {
      statutRapprochement = "en_cours"; // données insuffisantes : pas de conformité par défaut
    } else if (qteRecue < qteCommande - 0.0001) {
      statutRapprochement = "en_cours"; // réception incomplète (BC pas encore clos)
    } else if (qteRecue > 0 && qteFacturee < qteRecue - 0.0001 && !bcClos) {
      statutRapprochement = "en_cours"; // facturation incomplète, BC pas clos
    } else {
      statutRapprochement = "conforme";
    }

    return {
      commandeId: c.id,
      reference: c.reference,
      statutPo: c.status,
      statutRapprochement,
      quantites: { commande: qteCommande, recue: qteRecue, retournee: qteRetournee, facturee: qteFacturee },
      montants: { commandeTtc, factureTtc, ecartTtc },
      factures: facturesLiees,
      nbReceptionsValidees: receptionsValidees.filter((r) => (poDeReception.get(r.id) ?? null) === c.id).length,
      nbBlLies: bls.filter((b) => b.purchase_order_id === c.id).length,
      ecarts
    };
  });
}

/* ------------------------------------------------------------------ */
/* Agrégats pour synthèse / KPI                                        */
/* ------------------------------------------------------------------ */

export type ResumeRapprochement = {
  conforme: number;
  ecart: number;
  enCours: number;
  annulee: number;
  totalEcarts: number;
  facturesApayer: number;
  facturesPartielles: number;
  facturesPayees: number;
  resteAPayer: number;
};

export function resumerRapprochement(lignes: LigneRapprochement[]): ResumeRapprochement {
  const r: ResumeRapprochement = {
    conforme: 0,
    ecart: 0,
    enCours: 0,
    annulee: 0,
    totalEcarts: 0,
    facturesApayer: 0,
    facturesPartielles: 0,
    facturesPayees: 0,
    resteAPayer: 0
  };
  for (const l of lignes) {
    if (l.statutRapprochement === "conforme") r.conforme++;
    else if (l.statutRapprochement === "ecart") r.ecart++;
    else if (l.statutRapprochement === "en_cours") r.enCours++;
    else r.annulee++;
    r.totalEcarts += l.ecarts.length;
    for (const f of l.factures) {
      if (f.status === "a_payer") r.facturesApayer++;
      else if (f.status === "partiellement_payee") r.facturesPartielles++;
      else if (f.status === "payee") r.facturesPayees++;
      r.resteAPayer += f.reste;
    }
  }
  r.resteAPayer = round2(r.resteAPayer);
  return r;
}
