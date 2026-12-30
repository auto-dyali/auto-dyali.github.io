/**
 * Liaison POS ↔ module central Chèques (Phase B).
 *
 * Quand une vente POS comporte un règlement au chèque, le moteur commercial
 * transporte les détails du chèque (numero, banque, dates, statut) dans le
 * payload `payments`. Après la création transactionnelle de la vente, on
 * enregistre le chèque central (table `cheques`, colonnes existantes
 * establishment_id / client_id / sale_id) : une seule ligne par chèque,
 * rattachée à la vente POS et au client de la vente.
 *
 * Anti-doublon : aucun enregistrement si un chèque existe déjà pour la vente
 * (sale_id) ou pour le numéro (establishment_id + number).
 *
 * Le module Chèques expose ensuite la vente d'origine, le client et le
 * paiement d'origine, et distingue les chèques POS des chèques manuelles.
 */

import { supabase } from "@/lib/supabase-browser";
import { CHEQUE_DOCS_BUCKET, deleteChequePhoto, estDataUrl } from "@/lib/cheque-photo";

export type ChequeDetail = {
  numero: string;
  banque: string;
  date: string;
  echeance: string;
  statut: "en_attente" | "encaisse" | "recu" | "a_deposer";
  serie?: string;
  titulaire?: string;
  beneficiaire?: string;
  depotPrevu?: string;
  photoStorageBucket?: string;
  photoStoragePath?: string;
  photoCapturedAt?: string;
  observations?: string;
  sourceLecture?: "manuel" | "ocr" | "camera";
};
export type PaiementPayload = { method?: string; amount?: number; cheque?: ChequeDetail };

export type ChequeCree = { id: string; numero: string; banque: string };

export type ResultatCreations = {
  cheques: ChequeCree[];
  echecs: string[];
};

function detailValide(c: ChequeDetail): boolean {
  return typeof c.numero === "string" && c.numero.trim() !== "" && typeof c.banque === "string" && c.banque.trim() !== "";
}

/**
 * Crée le(s) chèque central(s) pour une vente POS récemment créée.
 * Ne lève jamais : les échecs sont rapportés dans `echecs`.
 */
export async function creerChequesPourVente(venteId: string, paiements: PaiementPayload[]): Promise<ResultatCreations> {
  if (!supabase) return { cheques: [], echecs: ["Supabase non configuré."] };
  // Candidats : règlement au chèque avec numéro ET banque renseignés.
  const candidats = paiements.filter((p) => p.method === "cheque" && p.cheque && detailValide(p.cheque));
  if (candidats.length === 0) return { cheques: [], echecs: [] };
  // Anti double enregistrement : la vente a déjà un chèque central ?
  const { data: exist, error: eExist } = await supabase.from("cheques").select("id").eq("sale_id", venteId).limit(1);
  if (eExist) return { cheques: [], echecs: [eExist.message ?? "Lecture des chèques impossible."] };
  if (exist && exist.length > 0) {
    // Chèque central déjà créé : nettoyer toute photo privée éventuellement envoyée.
    for (const p of candidats) {
      if (p.cheque?.photoStoragePath) await deleteChequePhoto(p.cheque.photoStoragePath, p.cheque.photoStorageBucket || CHEQUE_DOCS_BUCKET);
    }
    return { cheques: [], echecs: [] };
  }
  // Détail de la vente : établissement, client.
  const { data: vente, error: eVente } = await supabase
    .from("sales")
    .select("id, client_id, establishment_id")
    .eq("id", venteId)
    .single();
  if (eVente || !vente) {
    return { cheques: [], echecs: ["Vente introuvable pour rattacher le chèque."] };
  }
  const establishmentId = String(vente.establishment_id ?? "");
  if (!establishmentId) return { cheques: [], echecs: ["Établissement introuvable."] };
  // Acteur (created_by)
  let actorId: string | null = null;
  try {
    const { data: sessionData } = await supabase.auth.getSession();
    actorId = sessionData?.session?.user?.id ?? null;
  } catch { /* actor optionnel */ }
  const crees: ChequeCree[] = [];
  const echecs: string[] = [];
  for (const c of candidats) {
    // Anti doublon par numéro (une seule fois par chèque).
    const { data: dup, error: eDup } = await supabase
      .from("cheques")
      .select("id")
      .eq("establishment_id", establishmentId)
      .eq("number", c.cheque!.numero)
      .limit(1);
    if (eDup) { echecs.push(eDup.message ?? "Lecture des chèques impossible."); continue; }
    if (dup && dup.length > 0) {
      // Déjà enregistré (manuel ou autre vente) : ne pas laisser d'objet orphelin.
      if (c.cheque!.photoStoragePath) await deleteChequePhoto(c.cheque!.photoStoragePath, c.cheque!.photoStorageBucket || CHEQUE_DOCS_BUCKET);
      continue;
    }
    const amount = Number(c.amount ?? 0);
    if (!(amount > 0)) { echecs.push(`Chèque ${c.cheque!.numero} : montant invalide.`); continue; }
    const { data: cliData } = await supabase
      .from("clients")
      .select("full_name")
      .eq("id", vente.client_id)
      .single();
    const beneficiary = (cliData as { full_name?: string | null } | null)?.full_name ?? "";
    const detail = c.cheque!;
    if (estDataUrl(detail.photoStoragePath)) { echecs.push(`Chèque ${detail.numero} : photo data URL refusée.`); continue; }
    const statut = detail.statut === "encaisse" ? "encaisse" : (detail.statut === "recu" || detail.statut === "a_deposer" ? detail.statut : "en_attente");
    const basePayload = {
      establishment_id: establishmentId,
      client_id: (vente.client_id as string | null) ?? null,
      sale_id: venteId,
      bank: detail.banque,
      number: detail.numero,
      holder: detail.titulaire?.trim() || null,
      beneficiary: detail.beneficiaire?.trim() || beneficiary,
      amount,
      issue_date: detail.date || null,
      due_date: detail.echeance || null,
      deposit_planned_date: detail.depotPrevu || null,
      status: statut,
      image_url: null,
      notes: detail.observations?.trim() || null,
      created_by: actorId,
    };
    const extendedPayload = {
      ...basePayload,
      // Jamais de data URL persistée : uniquement le chemin privé du bucket cheque-docs.
      photo_storage_bucket: detail.photoStoragePath ? (detail.photoStorageBucket || CHEQUE_DOCS_BUCKET) : null,
      photo_storage_path: detail.photoStoragePath || null,
      photo_captured_at: detail.photoStoragePath ? (detail.photoCapturedAt || new Date().toISOString()) : null,
    };
    let { data: inserted, error: eIns } = await supabase
      .from("cheques")
      .insert(extendedPayload)
      .select("id, number, bank")
      .single();
    if (eIns && /column|schema cache|Could not find/i.test(eIns.message ?? "")) {
      // Migration 0052 non appliquée : on enregistre le chèque financier sans
      // métadonnées photo, et on supprime l'objet privé pour ne pas le laisser orphelin.
      if (detail.photoStoragePath) {
        await deleteChequePhoto(detail.photoStoragePath, detail.photoStorageBucket || CHEQUE_DOCS_BUCKET);
        echecs.push(`Chèque ${detail.numero} : photo privée non rattachée (migration 0052 manquante) — objet nettoyé.`);
      }
      const retry = await supabase.from("cheques").insert(basePayload).select("id, number, bank").single();
      inserted = retry.data;
      eIns = retry.error;
    }
    if (eIns || !inserted) {
      if (detail.photoStoragePath) await deleteChequePhoto(detail.photoStoragePath, detail.photoStorageBucket || CHEQUE_DOCS_BUCKET);
      echecs.push(eIns?.message ?? "Enregistrement du chèque refusé.");
      continue;
    }
    const row = inserted as unknown as Record<string, unknown>;
    crees.push({ id: String(row.id ?? ""), numero: String(row.number ?? detail.numero), banque: String(row.bank ?? detail.banque) });
  }
  return { cheques: crees, echecs };
}
