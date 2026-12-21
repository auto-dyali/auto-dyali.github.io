/**
 * NEW POS — Service partagé de règlement des crédits clients.
 *
 * UN SEUL moteur de règlement, appelé aussi bien depuis la Gestion Clients que
 * depuis le POS (bouton « Crédits clients en attente »). La validation
 * transactionnelle et l'idempotence sont déléguées à la RPC serveur
 * `pos_regler_credits_client` (migration
 * 20261221150000_customer_credit_settlement.sql) :
 *   - verrouillage des ventes, vérification des soldes réels ;
 *   - insertions `payments` + mises à jour `sales.paid_total/status` ;
 *   - recalcul du solde client depuis les ventes non soldées ;
 *   - idempotence par clé (double validation impossible).
 *
 * Ce fichier ne fait que lire les données (crédits en attente) et transmettre
 * les allocations à la RPC. Aucun calcul commercial dupliqué.
 */

import { supabase } from "@/lib/supabase-browser";
import {
  repartirReglement,
  validerAllocations,
  totalAlloue,
  type Allocation,
  type VenteReglable,
} from "../core/credit-settlement-engine.ts";

export { repartirReglement, validerAllocations, totalAlloue };
export type { Allocation, VenteReglable };

/** Vente non soldée repérable pour le règlement. */
export type CreditVente = VenteReglable & {
  statut: string;
  interventionReference?: string | null;
};

/** Véhicule d'une flotte et son crédit. */
export type CreditVehicule = {
  id: string;
  plate: string;
  brand: string;
  model: string;
  ventes: CreditVente[];
  totalVentesCent: number;
  totalPayeCent: number;
  creditRestantCent: number;
  /** Échéance réelle (chèque en attente) si elle existe — jamais inventée. */
  echeance: string | null;
};

/** Crédits en attente d'un client (flotte + ventes sans véhicule). */
export type CreditsClient = {
  clientId: string;
  vehicules: CreditVehicule[];
  ventesSansVehicule: CreditVente[];
  totalCreditCent: number;
};

type LigneVenteBdd = {
  id: string;
  reference: string;
  status: string;
  total: number;
  paid_total: number;
  vehicle_id: string | null;
  created_at: string;
};

type LigneVehiculeBdd = { id: string; plate: string; brand: string; model: string };
type LigneInterventionBdd = { sale_id: string | null; reference_code: string };
type LigneChequeBdd = { sale_id: string | null; due_date: string | null; status: string };

/**
 * Charge les crédits en attente d'un client : véhicules, ventes ouvertes /
 * partiellement payées (rattachées à un véhicule ou non), interventions liées
 * (référence) et échéances réelles (chèques en attente).
 */
export async function listerCreditsClient(
  clientId: string,
): Promise<{ credits: CreditsClient | null; erreur: string | null }> {
  if (!supabase) return { credits: null, erreur: "Supabase non configuré." };
  if (!clientId) return { credits: null, erreur: "Client introuvable." };

  // Une seule requête ventes : toutes les ventes du client (pour les totaux par
  // véhicule) ; les lignes de crédit en découlent (open/partial).
  const [vehReq, ventesReq] = await Promise.all([
    supabase
      .from("vehicles")
      .select("id, plate, brand, model")
      .eq("client_id", clientId)
      .order("plate"),
    supabase
      .from("sales")
      .select("id, reference, status, total, paid_total, vehicle_id, created_at")
      .eq("client_id", clientId)
      .order("created_at", { ascending: true }),
  ]);
  if (vehReq.error) return { credits: null, erreur: vehReq.error.message };
  if (ventesReq.error) return { credits: null, erreur: ventesReq.error.message };

  const vehicules = (vehReq.data ?? []) as LigneVehiculeBdd[];
  const toutesVentes = (ventesReq.data ?? []) as LigneVenteBdd[];
  // Ventes réellement non soldées = source du crédit.
  const ventes = toutesVentes.filter((v) => v.status === "open" || v.status === "partial");

  // Interventions liées aux ventes (référence d'origine de la facture).
  const saleIds = ventes.map((v) => v.id);
  const interParSale = new Map<string, string>();
  if (saleIds.length > 0) {
    const { data: interData } = await supabase
      .from("interventions")
      .select("sale_id, reference_code")
      .in("sale_id", saleIds);
    for (const it of (interData ?? []) as LigneInterventionBdd[]) {
      if (it.sale_id && !interParSale.has(it.sale_id)) interParSale.set(it.sale_id, it.reference_code);
    }
  }

  // Échéances réelles : chèques en attente liés aux ventes du client.
  const chequeParSale = new Map<string, string>();
  {
    const { data: chequeData } = await supabase
      .from("cheques")
      .select("sale_id, due_date, status")
      .eq("client_id", clientId)
      .eq("status", "en_attente");
    for (const ch of (chequeData ?? []) as LigneChequeBdd[]) {
      if (ch.sale_id && ch.due_date) {
        const prec = chequeParSale.get(ch.sale_id);
        if (!prec || ch.due_date < prec) chequeParSale.set(ch.sale_id, ch.due_date);
      }
    }
  }

  const versCredit = (v: LigneVenteBdd): CreditVente => ({
    saleId: v.id,
    reference: v.reference,
    vehicleId: v.vehicle_id,
    resteCent: Math.max(0, Math.round((Number(v.total) - Number(v.paid_total)) * 100)),
    totalCent: Math.round(Number(v.total) * 100),
    payeCent: Math.round(Number(v.paid_total) * 100),
    createdAt: v.created_at,
    statut: v.status,
    interventionReference: interParSale.get(v.id) ?? null,
  });

  const vehiculesCredit: CreditVehicule[] = vehicules.map((veh) => {
    // Totaux réels du véhicule : TOUTES ses ventes (pas seulement les ouvertes).
    const toutesDuVehicule = toutesVentes.filter((v) => v.vehicle_id === veh.id);
    const totalVentes = toutesDuVehicule.reduce((s, v) => s + Math.round(Number(v.total) * 100), 0);
    const totalPaye = toutesDuVehicule.reduce((s, v) => s + Math.round(Number(v.paid_total) * 100), 0);
    // Lignes de crédit : ventes non soldées de ce véhicule.
    const duVehicule = ventes.filter((v) => v.vehicle_id === veh.id).map(versCredit);
    // Échéance réelle du véhicule : le plus ancien chèque en attente de ses ventes.
    let echeance: string | null = null;
    for (const v of duVehicule) {
      const ech = chequeParSale.get(v.saleId);
      if (ech && (!echeance || ech < echeance)) echeance = ech;
    }
    return {
      id: veh.id,
      plate: veh.plate,
      brand: veh.brand,
      model: veh.model,
      ventes: duVehicule,
      totalVentesCent: totalVentes,
      totalPayeCent: totalPaye,
      creditRestantCent: duVehicule.reduce((s, v) => s + v.resteCent, 0),
      echeance,
    };
  });

  const ventesSansVehicule = ventes.filter((v) => !v.vehicle_id).map(versCredit);

  const totalCreditCent =
    vehiculesCredit.reduce((s, v) => s + v.creditRestantCent, 0) +
    ventesSansVehicule.reduce((s, v) => s + v.resteCent, 0);

  return {
    credits: { clientId, vehicules: vehiculesCredit, ventesSansVehicule, totalCreditCent },
    erreur: null,
  };
}

/** Mode de règlement supporté par la RPC serveur.
 *  « mobile » absent : l'enum payment_method de Production ne le contient pas
 *  (migration 0011 non appliquée). Seul ce que le système existant supporte. */
export type ModeReglement = "cash" | "card" | "transfer" | "cheque";

/** Détails du chèque pour un règlement différé (registre central `cheques`). */
export type ChequeReglementDetails = {
  numero: string;
  banque: string;
  titulaire?: string;
  montant?: number;   // MAD ; défaut = total réglé
  dateEmission?: string; // ISO (yyyy-mm-dd)
  echeance?: string;     // ISO (yyyy-mm-dd)
};

export type ParametresReglement = {
  clientId: string;
  /** Allocations explicites : un montant par vente. */
  allocations: Allocation[];
  methode: ModeReglement;
  /** Clé d'idempotence générée par l'appelant (une par tentative de règlement). */
  idempotenceKey: string;
  /** Obligatoire quand methode === "cheque" (sinon le serveur refuse). */
  cheque?: ChequeReglementDetails;
};

export type LigneResultatReglement = {
  sale_id: string;
  reference: string;
  vehicle_id: string | null;
  montant: number;
  statut_reglement: string;
  compte_comme_encaisse: boolean;
  paye_avant: number;
  paye_apres: number;
  total: number;
  reste_apres: number;
  nouveau_statut: string;
};

export type ResultatReglement = {
  ok: boolean;
  client_id: string;
  methode: string;
  total_regle: number;
  total_encaisse: number;
  solde_client: number;
  reglements: LigneResultatReglement[];
};

/**
 * Enregistre un règlement (partiel ou total) sur les ventes sélectionnées via
 * la RPC transactionnelle `pos_regler_credits_client`. Valide d'abord le jeu
 * d'allocations côté client (défense en profondeur), puis délègue au serveur.
 */
export async function reglerCredits(
  params: ParametresReglement,
  ventes?: VenteReglable[],
): Promise<{ ok: boolean; resultat?: ResultatReglement; erreur?: string }> {
  if (!supabase) return { ok: false, erreur: "Supabase non configuré." };
  if (!params.clientId) return { ok: false, erreur: "Client introuvable." };
  if (params.allocations.length === 0) return { ok: false, erreur: "Aucune vente sélectionnée à régler." };

  // Défense en profondeur : validation locale avant tout envoi réseau.
  if (ventes && ventes.length > 0) {
    const validation = validerAllocations(ventes, params.allocations);
    if (!validation.ok) return { ok: false, erreur: validation.erreurs.join(" / ") };
  }
  const total = totalAlloue(params.allocations);
  if (total <= 0) return { ok: false, erreur: "Montant de règlement invalide." };

  // Un règlement par chèque exige le détail du chèque (registre central `cheques`,
  // statut initial `en_attente` = différé, non encaissé). Défense en profondeur :
  // le serveur impose la même règle.
  let chequeParam: Record<string, unknown> | null = null;
  if (params.methode === "cheque") {
    const c = params.cheque;
    if (!c || !c.numero?.trim() || !c.banque?.trim()) {
      return { ok: false, erreur: "Règlement par chèque : numéro et banque obligatoires." };
    }
    chequeParam = {
      numero: c.numero.trim(),
      banque: c.banque.trim(),
      titulaire: c.titulaire?.trim() || null,
      montant: c.montant != null ? c.montant : null,
      date_emission: c.dateEmission || null,
      echeance: c.echeance || null,
    };
  }

  try {
    const { data, error } = await supabase.rpc("pos_regler_credits_client", {
      p_client_id: params.clientId,
      p_allocations: params.allocations.map((a) => ({
        sale_id: a.saleId,
        montant: Math.round(a.montantCent) / 100,
      })),
      p_methode: params.methode,
      p_idempotence_key: params.idempotenceKey,
      p_cheque: chequeParam,
    });
    if (error) return { ok: false, erreur: error.message };
    if (!data || typeof data !== "object") return { ok: false, erreur: "Réponse serveur inattendue." };
    const resultat = data as unknown as ResultatReglement;
    if (resultat.ok !== true) return { ok: false, erreur: "Règlement refusé par le serveur." };
    return { ok: true, resultat };
  } catch (e) {
    return { ok: false, erreur: e instanceof Error ? e.message : "Règlement impossible." };
  }
}

/**
 * Agrégats de ventes d'un client (toutes ventes confondues) pour la ligne
 * principale du tableau : total des ventes, total réellement payé, crédit restant.
 */
export async function agregatsVentesClient(
  clientId: string,
): Promise<{ totalVentesCent: number; totalPayeCent: number; creditRestantCent: number; erreur: string | null }> {
  if (!supabase) return { totalVentesCent: 0, totalPayeCent: 0, creditRestantCent: 0, erreur: "Supabase non configuré." };
  const { data, error } = await supabase
    .from("sales")
    .select("total, paid_total, status")
    .eq("client_id", clientId);
  if (error) return { totalVentesCent: 0, totalPayeCent: 0, creditRestantCent: 0, erreur: error.message };
  let totalVentes = 0;
  let totalPaye = 0;
  let credit = 0;
  for (const s of (data ?? []) as { total: number; paid_total: number; status: string }[]) {
    totalVentes += Math.round(Number(s.total) * 100);
    totalPaye += Math.round(Number(s.paid_total) * 100);
    if (s.status === "open" || s.status === "partial") {
      credit += Math.max(0, Math.round((Number(s.total) - Number(s.paid_total)) * 100));
    }
  }
  return { totalVentesCent: totalVentes, totalPayeCent: totalPaye, creditRestantCent: credit, erreur: null };
}