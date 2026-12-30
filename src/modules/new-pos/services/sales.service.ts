/**
 * NEW POS — Service ventes.
 * Validation via le RPC transactionnel serveur `create_pos_sale`
 * (migration 0021) puis `create_pos_sale_v2` (migration 0025, vérification
 * serveur des totaux) : vente + lignes + règlements + stock en UNE
 * transaction, anti-doublon par référence unique. AUCUN repli multi-INSERT :
 * sans RPC joignable, la vente part en file offline (jamais d'écriture partielle).
 *
 * CHÈQUES MÉGA PRO (0053) : dès qu'un règlement est au chèque, le chemin
 * ATOMIQUE `create_pos_sale_v2_avec_cheques` est privilégié — vente ET chèque
 * central dans une seule transaction serveur. Un échec du chèque central
 * annule la vente : jamais de paiement déclaré réussi sans chèque au registre
 * central (fin du « succès partiel » avec simple alerte). Repli transitoire
 * documenté sur le chemin legacy si la base n'a pas encore la migration 0053.
 *
 * Offline : file d'attente locale idempotente (référence unique en base) ;
 * une vente n'est marquée synchronisée QUE sur confirmation serveur.
 */

import { supabase } from "@/lib/supabase-browser";
import type { SalePayload } from "../core/sales-engine.ts";
import {
  fileCharge, retirerOffline, payloadValide, nouvelleReference, empilerOffline,
} from "../core/sales-engine.ts";
import { depuisCentimes } from "../core/money.ts";
import { creerChequesPourVente, type ChequeCree } from "./cheques-liaison.ts";
import {
  planifierRetour, entreeAuditRetour,
  type LigneRetour,
} from "../core/return-engine.ts";

export type ResultatVente = {
  ok: boolean;
  venteId?: string;
  reference: string;
  statut?: string;
  erreur?: string;
  /** Le ticket est parti hors ligne : consigné localement, PAS encore en base. */
  enAttenteSync?: boolean;
  /** Chèques centraux créés pour cette vente (règlement au chèque du POS). */
  cheques?: ChequeCree[];
  /** Échecs éventuels de création des chèques centraux (la vente reste enregistrée). */
  echecs?: string[];
};

/** Validation d'une vente dans le moteur transactionnel serveur. */
/** Ne jamais transmettre au RPC de vente des métadonnées de photo privée (ni File). */
function paiementsPourRpc(payments: SalePayload["payments"]): SalePayload["payments"] {
  return payments.map((pay) => {
    if (!pay.cheque) return { method: pay.method, amount: pay.amount };
    const c = pay.cheque;
    return {
      method: pay.method,
      amount: pay.amount,
      cheque: {
        numero: c.numero,
        banque: c.banque,
        date: c.date,
        echeance: c.echeance,
        statut: c.statut,
        ...(c.serie ? { serie: c.serie } : {}),
        ...(c.titulaire ? { titulaire: c.titulaire } : {}),
        ...(c.beneficiaire ? { beneficiaire: c.beneficiaire } : {}),
        ...(c.depotPrevu ? { depotPrevu: c.depotPrevu } : {}),
        ...(c.observations ? { observations: c.observations } : {}),
      },
    };
  });
}

/**
 * Paiements pour la RPC ATOMIQUE 0053 : détails du chèque COMPLETS,
 * métadonnées de photo privée incluses (bucket/chemin/capturedAt — jamais
 * de File ni de data URL). Le serveur recontrôle bucket, chemin établissement
 * et doublons dans la même transaction que la vente.
 */
function paiementsPourRpcAtomique(payments: SalePayload["payments"]): SalePayload["payments"] {
  return payments.map((pay) => {
    if (!pay.cheque) return { method: pay.method, amount: pay.amount };
    const c = pay.cheque;
    return {
      method: pay.method,
      amount: pay.amount,
      cheque: {
        numero: c.numero,
        banque: c.banque,
        date: c.date,
        echeance: c.echeance,
        statut: c.statut,
        ...(c.serie ? { serie: c.serie } : {}),
        ...(c.titulaire ? { titulaire: c.titulaire } : {}),
        ...(c.beneficiaire ? { beneficiaire: c.beneficiaire } : {}),
        ...(c.depotPrevu ? { depotPrevu: c.depotPrevu } : {}),
        ...(c.observations ? { observations: c.observations } : {}),
        ...(c.photoStorageBucket ? { photoStorageBucket: c.photoStorageBucket } : {}),
        ...(c.photoStoragePath ? { photoStoragePath: c.photoStoragePath } : {}),
        ...(c.photoCapturedAt ? { photoCapturedAt: c.photoCapturedAt } : {}),
      },
    };
  });
}

/** Un règlement au chèque exploitable (numéro + banque renseignés) est-il présent ? */
function aReglementCheque(payments: SalePayload["payments"]): boolean {
  return payments.some(
    (pay) => pay.method === "cheque" && pay.cheque
      && pay.cheque.numero.trim() !== "" && pay.cheque.banque.trim() !== "",
  );
}

/** Erreur réseau (pas de code PostgREST) : la transaction serveur est incertaine. */
function estErreurReseau(message: string): boolean {
  return /fetch|network|Failed to fetch|Load failed/i.test(message);
}

export async function validerVente(payload: SalePayload): Promise<ResultatVente> {
  const reference = payload.reference || nouvelleReference();
  const p = { ...payload, reference };
  const paiementsRpc = paiementsPourRpc(p.payments);
  const avecCheque = aReglementCheque(p.payments);

  // Garde-fou local avant tout envoi réseau.
  const erreurs = payloadValide(p);
  if (erreurs.length > 0) return { ok: false, reference, erreur: `Payload invalide : ${erreurs.join(" / ")}` };

  if (!supabase) {
    empiler(p);
    return { ok: false, reference, erreur: "Supabase non configuré — vente conservée hors ligne.", enAttenteSync: true };
  }

  // 1) Chemin ATOMIQUE (migration 0053) dès qu'un règlement est au chèque :
  //    vente + chèque central dans UNE SEULE transaction serveur. Un échec
  //    du chèque central annule la vente : jamais de paiement déclaré réussi
  //    sans chèque au registre central.
  if (avecCheque) {
    const reqAt = await supabase.rpc("create_pos_sale_v2_avec_cheques", {
      p_reference: p.reference,
      p_client_id: p.client_id,
      p_vehicle_id: p.vehicle_id,
      p_work_order_id: p.work_order_id,
      p_items: p.items as unknown as never,
      p_payments: paiementsPourRpcAtomique(p.payments) as unknown as never,
    });
    if (!reqAt.error && reqAt.data) {
      return { ok: true, venteId: String(reqAt.data), reference: p.reference, statut: p.status };
    }
    const msgAt = reqAt.error?.message ?? "";
    if (msgAt.includes("duplicate")) {
      // Rejeu idempotent : vente + chèque ont déjà été enregistrés ensemble.
      return { ok: true, reference: p.reference, statut: "deja_enregistree" };
    }
    if (rpcAbsente(reqAt.error)) {
      // 0053 pas encore déployée sur cette base : repli transitoire sur le
      // chemin legacy ci-dessous (chèque central créé côté client, échecs
      // rapportés explicitement — jamais de faux succès silencieux).
    } else if (!estErreurReseau(msgAt)) {
      // Échec métier serveur (numéro déjà utilisé, photo hors dossier…) :
      // la transaction entière est annulée côté serveur, RIEN n'est
      // enregistré. La photo privée est CONSERVÉE : l'utilisateur corrige la
      // saisie et revalide avec la même photo (pas de renvoi inutile).
      return { ok: false, reference, erreur: msgAt || "Enregistrement du chèque central refusé." };
    } else {
      // Erreur réseau : transaction incertaine. La référence unique garantit
      // qu'au rejeu il n'y aura jamais de doublon : on empile pour réessai.
      empiler(p);
      return {
        ok: false, reference,
        erreur: "Serveur injoignable — vente en attente de synchronisation (aucune écriture partielle).",
        enAttenteSync: true,
      };
    }
  }

  // 2) Chemin legacy : ventes sans chèque, ou base non migrée 0053 (repli
  //    transitoire documenté). RPC transactionnel v2 (vérification serveur
  //    des totaux — 0025), repli sur v1 (0021) si v2 pas encore déployé.
  try {
    const reqV2 = await supabase.rpc("create_pos_sale_v2", {
      p_reference: p.reference,
      p_client_id: p.client_id,
      p_vehicle_id: p.vehicle_id,
      p_work_order_id: p.work_order_id,
      p_items: p.items as unknown as never,
      p_payments: paiementsRpc as unknown as never,
    });
    if (!reqV2.error && reqV2.data) {
      const crees = await creerChequesPourVente(String(reqV2.data), p.payments as unknown as import("./cheques-liaison.ts").PaiementPayload[]);
      return { ok: true, venteId: String(reqV2.data), reference: p.reference, statut: p.status, cheques: crees.cheques, ...(crees.echecs.length > 0 ? { echecs: crees.echecs } : {}) };
    }
    if (reqV2.error?.message?.includes("duplicate")) {
      return { ok: true, reference: p.reference, statut: "deja_enregistree" };
    }
    const fctAbsent = /function .*create_pos_sale_v2.*not exist|Could not find the function/i.test(reqV2.error?.message ?? "");
    if (!fctAbsent) {
      // Perte réseau : empile offline et ne prétend RIEN.
      if (reqV2.error?.message && !/fetch|network|Failed to fetch/i.test(reqV2.error.message)) {
        return { ok: false, reference, erreur: reqV2.error.message };
      }
    } else {
      // v2 pas encore déployé → v1 (0021, déjà en production).
      const { data, error } = await supabase.rpc("create_pos_sale", {
        p_reference: p.reference,
        p_client_id: p.client_id,
        p_vehicle_id: p.vehicle_id,
        p_work_order_id: p.work_order_id,
        p_subtotal: p.subtotal,
        p_discount: p.discount,
        p_tax_total: p.tax_total,
        p_total: p.total,
        p_paid_total: p.paid_total,
        p_status: p.status,
        p_items: p.items as unknown as never,
        p_payments: paiementsRpc as unknown as never,
      });
      if (!error && data) {
        const crees = await creerChequesPourVente(String(data), p.payments as unknown as import("./cheques-liaison.ts").PaiementPayload[]);
        return { ok: true, venteId: String(data), reference: p.reference, statut: p.status, cheques: crees.cheques, ...(crees.echecs.length > 0 ? { echecs: crees.echecs } : {}) };
      }
      if (error?.message?.includes("duplicate")) {
        return { ok: true, reference: p.reference, statut: "deja_enregistree" };
      }
      if (error?.message && !/fetch|network|Failed to fetch/i.test(error.message)) {
        return { ok: false, reference, erreur: error.message };
      }
    }
  } catch {
    // réseau → passe à l'empilement
  }

  // Aucun repli multi-INSERT : la transaction atomique RPC est la seule
  // voie d'écriture. Sans RPC joignable, la vente part en file offline avec
  // les détails chèque COMPLETS (métadonnées photo privées incluses) : la
  // synchronisation réutilisera le chemin atomique 0053 dès qu'il sera
  // déployé sur la base.
  empiler(p);
  return {
    ok: false, reference,
    erreur: "Serveur injoignable — vente en attente de synchronisation (aucune écriture partielle).",
    enAttenteSync: true,
  };
}

function empiler(p: SalePayload): void {
  empilerOffline(p, p.reference);
}

/** Synchronisation de la file offline : appelée au retour réseau / à l'ouverture. */
export async function synchroniserFile(): Promise<{ synchronisees: string[]; echecs: { reference: string; erreur: string }[]; restant: number }> {
  const synchronisees: string[] = [];
  const echecs: { reference: string; erreur: string }[] = [];
  if (!supabase) return { synchronisees, echecs, restant: fileCharge().length };
  for (const charge of [...fileCharge()]) {
    const res = await validerVente({ ...charge.payload, reference: charge.reference });
    if (res.ok) {
      retirerOffline(charge.reference);
      synchronisees.push(charge.reference);
    } else if (!res.enAttenteSync) {
      // erreur métier (stock, permission…) : la vente ne partira pas —
      // on la retire de la file pour signaler, on NE la fait PAS disparaître
      // : l'utilisateur voit l'erreur et le ticket reste marquant.
      echecs.push({ reference: charge.reference, erreur: res.erreur ?? "erreur" });
      retirerOffline(charge.reference);
    } else {
      echecs.push({ reference: charge.reference, erreur: "toujours hors ligne" });
    }
  }
  return { synchronisees, echecs, restant: fileCharge().length };
}

/** Historique court des dernières ventes (Mini-POS et POS complet). */
export async function dernieresVentes(limite = 15): Promise<{ ventes: { id: string; reference: string; total: number; status: string; clientNom: string | null; createdAt: string }[]; erreur: string | null }> {
  if (!supabase) return { ventes: [], erreur: "Supabase non configuré." };
  const { data, error } = await supabase
    .from("sales")
    .select("id, reference, total, status, created_at, clients(full_name)")
    .order("created_at", { ascending: false })
    .limit(limite);
  if (error) return { ventes: [], erreur: error.message };
  return {
    ventes: (data as Record<string, unknown>[]).map((s) => ({
      id: String(s.id), reference: String(s.reference), total: Number(s.total ?? 0),
      status: String(s.status ?? ""), clientNom: (s.clients as { full_name: string } | null)?.full_name ?? null,
      createdAt: String(s.created_at ?? ""),
    })),
    erreur: null,
  };
}

/**
 * Retour / annulation contrôlée : re-stock, règlement négatif, statut refunded.
 *
 * AUTO_D (11/12/2026) — B-02 : le contrôle de rôle est désormais **serveur**.
 *
 *   1. Chemin privilégié : la RPC `refund_pos_sale` (migration
 *      20261211090000_refund_pos_sale_role_guard.sql) — atomique (une seule
 *      transaction : aucun état partiel), refus explicite `42501` pour tout
 *      rôle autre que manager / saas_admin, motif persisté dans `audit_log`.
 *   2. Repli transitoire : si la RPC n'est pas encore déployée sur la base
 *      (erreur « fonction introuvable »), le même plan est appliqué via les
 *      tables — après un contrôle de rôle côté client (défense en profondeur)
 *      et avec les garde-fous RLS de la migration qui bloquent de toute façon
 *      l'écriture « façon remboursement » pour un non-manager.
 *
 * Le client ne décide plus : le moteur pur `planifierRetour` calcule, le
 * serveur applique. Corrections livrées :
 *   - F-02 : le motif est **persisté** dans `audit_log` (action
 *     `pos_sale_refund`) au lieu d'être perdu (`void motif`) ;
 *   - `establishment_id` / `actor_id` désormais fournis : les inserts
 *     `stock_movements` et `payments` échouaient sur contrainte NOT NULL ;
 *   - le remboursement porte sur l'**encaissé** (`paid_total`), plus sur le
 *     total théorique (risque de sur-remboursement) ;
 *   - plus d'unité fantôme (`Math.max(1, …)`) : la quantité exacte est
 *     réintégrée, comme lors du décrément serveur ;
 *   - `products.stock` est un INTEGER alors que le grand livre est numeric :
 *     l'écart d'arrondi est mesuré (`deriveStock`) et journalisé (B-03) ;
 *     si la colonne devient `numeric` (plan B-03), la réintégration est
 *     exacte et la dérive est nulle — mesurée, jamais supposée ;
 *   - chaque étape est vérifiée : à la première erreur, on s'arrête et on
 *     renvoie l'erreur (jamais de « faux succès »).
 */
export async function retournerVente(
  venteId: string,
  reference: string,
  motif: string,
  client: typeof supabase = supabase,
): Promise<{
  ok: boolean;
  erreur?: string;
  /** Motif normalisé et effectivement journalisé. */
  motif?: string;
  /** Nombre d'articles réintégrés en stock. */
  articles?: number;
  /** Montant remboursé (MAD, positif). */
  remboursement?: number;
  /** Écart d'arrondi entre le grand livre (numeric) et `products.stock` (integer). */
  deriveStock?: number;
  /** Type réel de `products.stock` côté serveur (B-03) : `integer` ou `numeric…`. */
  typeStock?: string;
  /** Le remboursement a été appliqué par la RPC serveur (contrôle de rôle). */
  viaRpc?: boolean;
}> {
  if (!client) return { ok: false, erreur: "Supabase non configuré." };

  /* ---- 1) Chemin serveur : RPC atomique + contrôle de rôle ---- */
  const { data: rpcData, error: rpcError } = await client.rpc("refund_pos_sale", {
    p_sale_id: venteId,
    p_motif: motif,
  });
  if (!rpcError) {
    const r = (rpcData ?? {}) as {
      motif?: string; articles?: number; remboursement?: number; derive_stock?: number;
      type_stock?: string;
    };
    return {
      ok: true,
      motif: r.motif ?? motif,
      articles: Number(r.articles ?? 0),
      remboursement: Number(r.remboursement ?? 0),
      deriveStock: Number(r.derive_stock ?? 0),
      typeStock: r.type_stock,
      viaRpc: true,
    };
  }
  // Refus métier du serveur (rôle insuffisant, vente déjà remboursée, …) :
  // on le remonte tel quel, sans tentative de contournement.
  if (!rpcAbsente(rpcError)) {
    return { ok: false, erreur: rpcError.message ?? "Remboursement refusé par le serveur." };
  }

  /* ---- 2) Repli : la RPC n'est pas déployée sur cette base ---- */
  // Défense en profondeur : sans la RPC, on vérifie le rôle AVANT d'écrire.
  const { data: profilRows, error: eProfil } = await client.rpc("get_my_profile");
  if (eProfil) return { ok: false, erreur: `Contrôle de rôle impossible : ${eProfil.message}` };
  const role = (profilRows as { role?: string }[] | null)?.[0]?.role;
  if (role !== "manager" && role !== "saas_admin") {
    return {
      ok: false,
      erreur: `Remboursement réservé au rôle manager (rôle actuel : ${role ?? "inconnu"}).`,
    };
  }

  const { data: vente, error: e1 } = await client
    .from("sales")
    .select("id, reference, total, paid_total, status, establishment_id")
    .eq("id", venteId)
    .single();
  if (e1 || !vente) return { ok: false, erreur: e1?.message ?? "Vente introuvable." };

  const { data: items, error: e2 } = await client
    .from("sale_items")
    .select("product_id, quantity")
    .eq("sale_id", venteId);
  if (e2) return { ok: false, erreur: e2.message };

  // Le moteur pur décide (statut, quantités, montant) ; le service applique.
  const plan = planifierRetour({
    statut: vente.status,
    paidTotal: vente.paid_total,
    items: (items ?? []) as LigneRetour[],
    motif,
  });
  if (!plan.ok) return { ok: false, erreur: plan.refus ?? "Retour refusé." };

  const establishmentId = vente.establishment_id as string | null;
  if (!establishmentId) return { ok: false, erreur: "Établissement introuvable." };
  // `getSession()` peut renvoyer `data: null` (session absente / erreur
  // d'authentification) : on ne doit JAMAIS lever une TypeError ici —
  // l'appelant attend un résultat contrôlé, pas une exception.
  const { data: sessionData } = await client.auth.getSession();
  const actorId = sessionData?.session?.user?.id ?? null;

  // 1) Réintégration stock : mouvement d'abord (jamais de stock sans trace),
  //    puis mise à jour du stock réel (pas de RPC d'incrément disponible).
  let deriveStock = 0;
  for (const ligne of plan.reappro) {
    const { error: eMvt } = await client.from("stock_movements").insert({
      establishment_id: establishmentId,
      product_id: ligne.product_id,
      direction: "in",
      quantity: ligne.quantity,
      reference: `RET-${reference}`,
      actor_id: actorId,
    });
    if (eMvt) return { ok: false, erreur: `Mouvement de stock refusé : ${eMvt.message}` };

    const { data: prod, error: eProd } = await client
      .from("products")
      .select("stock")
      .eq("id", ligne.product_id)
      .single();
    if (eProd) return { ok: false, erreur: `Produit introuvable : ${eProd.message}` };
    // B-03 : on applique la quantité EXACTE ; c'est la base qui décide de
    // la représentation (compteur `numeric` → exact ; compteur `integer` →
    // arrondi à l'affectation). Le delta RÉELLEMENT appliqué est ensuite
    // mesuré par relecture : la dérive est donc rapportée juste, quel que
    // soit le type de colonne, et jamais déduite par approximation.
    //
    // ⚠ La relecture est une MESURE, pas une condition de succès : si elle
    // échoue, on poursuit (l'écriture est déjà faite) au lieu de renvoyer
    // un échec — sinon l'appelant proposerait un réessui qui doublerait la
    // réintégration du stock. On retombe alors sur l'estimation.
    const stockAvant = Number(prod.stock ?? 0);
    const { error: eStock } = await client
      .from("products")
      .update({ stock: stockAvant + ligne.quantity })
      .eq("id", ligne.product_id);
    if (eStock) return { ok: false, erreur: `Stock non réintégré : ${eStock.message}` };

    const { data: prodApres, error: eRelire } = await client
      .from("products")
      .select("stock")
      .eq("id", ligne.product_id)
      .single();
    if (eRelire) {
      // Mesure impossible : on estime l'écart (compteur entier probable).
      deriveStock += ligne.quantity - Math.round(ligne.quantity);
    } else {
      const deltaApplique = Number(prodApres.stock ?? 0) - stockAvant;
      deriveStock += ligne.quantity - deltaApplique;
    }
  }

  // 2) Remboursement tracé : règlement négatif du montant ENCAISSÉ.
  if (plan.remboursementCent > 0) {
    const { error: ePay } = await client.from("payments").insert({
      establishment_id: establishmentId,
      sale_id: venteId,
      method: "cash",
      amount: -depuisCentimes(plan.remboursementCent),
      received_by: actorId,
    });
    if (ePay) return { ok: false, erreur: `Remboursement non tracé : ${ePay.message}` };
  }

  // 3) Vente marquée remboursée (dernière étape : le statut n'est announce
  //    remboursé qu'une fois le stock et la caisse traités).
  const { error: e5 } = await client
    .from("sales")
    .update({ status: "refunded", paid_total: 0 })
    .eq("id", venteId);
  if (e5) return { ok: false, erreur: e5.message };

  // 4) Journalisation du motif (F-02) : la traçabilité du retour survivait
  //    à la vente et était lisible par l'établissement (audit_log).
  const { error: eAudit } = await client.from("audit_log").insert({
    establishment_id: establishmentId,
    actor_id: actorId,
    action: "pos_sale_refund",
    entity: "sale",
    entity_id: venteId,
    payload_json: {
      ...entreeAuditRetour({
        reference,
        motif: plan.motif,
        articles: plan.articles,
        lignes: plan.lignes,
        quantites: plan.quantites,
        remboursementCent: plan.remboursementCent,
      }),
      derive_stock: deriveStock,
      controle_role: "client_fallback",
    },
  });
  if (eAudit) return { ok: false, erreur: `Retour effectué mais motif non journalisé : ${eAudit.message}` };

  return {
    ok: true,
    motif: plan.motif,
    articles: plan.articles,
    remboursement: depuisCentimes(plan.remboursementCent),
    deriveStock,
    viaRpc: false,
  };
}

/**
 * La RPC `refund_pos_sale` est-elle absente de la base cible ?
 * (base non migrée : PostgREST renvoie PGRST202 / 42883).
 */
function rpcAbsente(error: { message?: string; code?: string } | null): boolean {
  const code = error?.code ?? "";
  if (code === "PGRST202" || code === "42883") return true;
  return /could not find the function|does not exist|function .*not found/i.test(error?.message ?? "");
}
