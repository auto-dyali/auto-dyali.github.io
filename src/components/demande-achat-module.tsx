"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState
} from "react";
import { supabase } from "@/lib/supabase-browser";
import { DemandeAchatFormulaire } from "@/components/demande-achat-formulaire";
import type { Produit } from "@/modules/new-pos/types";

/* ------------------------------------------------------------------ */
/* Types                                                              */
/* ------------------------------------------------------------------ */

type Demandeur = { id: string; full_name: string; email: string | null; role: string | null };

type DemandeAchat = {
  id: string;
  request_key: string;
  establishment_id: string;
  requester_id: string;
  requester?: Demandeur;
  supplier_id: string | null;
  supplier_name: string | null;
  status: string;
  subject: string;
  urgency: string;
  total_amount: number;
  notes: string | null;
  validated_by: string | null;
  validated_at: string | null;
  refusal_reason: string | null;
  converted_to_po_id: string | null;
  created_at: string;
  updated_at: string;
  /** Jointure PostgREST suppliers(name) — normalisée en supplier_name. */
  suppliers?: { name: string | null } | null;
};

type LigneDemande = {
  id: string;
  request_id: string;
  product_id: string | null;
  kind: "product" | "service";
  label: string;
  quantity: number;
  unit_price: number;
  discount_pct: number;
  tva_pct: number;
};

type EvenementDemande = {
  id: string;
  request_id: string;
  actor_id: string | null;
  actor_name: string | null;
  event_type: string;
  from_status: string | null;
  to_status: string | null;
  payload: unknown;
  created_at: string;
};

type StatutInfo = { label: string; classe: string };

/** Ligne brute telle que retournée par la table `products` (colonnes réelles). */
export type ProduitBrutDb = {
  id: string;
  name: string | null;
  brand: string | null;
  manufacturer_ref: string | null;
  sku: string | null;
  category: string | null;
  /** Prix d'achat réel (numeric 10,2 — column purchase_price). */
  purchase_price?: number | string | null;
  /** Taux de TVA réel (column tax_rate). */
  tax_rate?: number | string | null;
  /** Stock réel (column stock). */
  stock?: number | null;
  is_active?: boolean;
};

/**
 * Mapping produit STOCK (base) →Produit (type POS) pour la cascade Achats.
 *
 * Règles métier (mission ACHATS PRO) :
 *  - Le prix par défaut d'une DEMANDE D'ACHAT est le PRIX D'ACHAT RÉEL
 *    (`purchase_price`), jamais une initialisation artificielle à zéro
 *    lorsqu'un prix réel existe. Conversion en centimes (unité du type).
 *  - La TVA et le stock proviennent des colonnes réelles (`tax_rate`, `stock`).
 *  - La catégorie est normalisée en minuscules (contrainte base = 22 valeurs
 *    CATEGORIES_BDD).
 */
export function produitBrutVersCatalogue(p: ProduitBrutDb): Produit {
  const categorie = String(p.category ?? "autres").toLowerCase();
  const prix = Number(p.purchase_price ?? 0);
  return {
    id: String(p.id),
    nom: String(p.name ?? ""),
    marque: p.brand ?? null,
    modele: p.manufacturer_ref ?? null,
    reference: (p.sku ? String(p.sku) : null) ?? p.manufacturer_ref ?? null,
    categorie,
    familles: [categorie],
    prixUnitaireCent: Math.round((Number.isFinite(prix) ? prix : 0) * 100),
    tauxTva: Number(p.tax_rate ?? 0),
    stock: Number(p.stock ?? 0),
    source: "bdd"
  };
}

const STATUTS: Record<string, StatutInfo> = {
  brouillon:   { label: "Brouillon",            classe: "bg-[#344440]/15 text-[#DFE7E2]" },
  demandee:    { label: "Demandée",             classe: "bg-[#8FB59B]/15 text-[#DFE7E2]" },
  validee:     { label: "Validée",               classe: "bg-[#5D9E7F]/15 text-[#7FBF9E]" },
  refusee:     { label: "Refusée",               classe: "bg-[#C5716B]/15 text-[#C5716B]" },
  convertie:   { label: "Convertie en BC",       classe: "bg-[#8DA298]/15 text-[#DFE7E2]" },
  annulee:     { label: "Annulée",               classe: "bg-[#344440] text-[#A7B7A8]" }
};

const URGENCES: Record<string, { label: string; classe: string }> = {
  basse:   { label: "Basse",   classe: "text-[#A7B7A8]" },
  normale: { label: "Normale", classe: "text-[#A7B7A8]" },
  haute:   { label: "Haute",   classe: "text-[#F2D58A]" },
  critique:{ label: "Critique",classe: "text-[#C5716B]" }
};

const money = (v: unknown) =>
  `${Number(v ?? 0).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MAD`;

const dateFr = (v: string | null | undefined) =>
  v ? new Date(v + (v.length === 10 ? "T00:00:00" : "")).toLocaleDateString("fr-FR") : "—";

const migrationManquante = (m: string) =>
  m.includes("does not exist") || m.includes("relation");

function demandeurDe(id: string | null, demandeurs: Demandeur[]) {
  return demandeurs.find((d) => d.id === id) ?? { id: "", full_name: "Inconnu", email: null, role: null };
}

function fournisseurDe(id: string | null, fournisseurs: { id: string; name: string }[]) {
  return fournisseurs.find((f) => f.id === id) ?? { id: "", name: "—" };
}

function catalogueProduit(id: string | null, catalogue: Produit[]) {
  return catalogue.find((p) => p.id === id);
}

function evenementsDe(requestId: string, evenements: EvenementDemande[]) {
  return [...evenements].filter((e) => e.request_id === requestId).sort((a, b) =>
    a.created_at < b.created_at ? 1 : -1
  );
}

function totalDemande(lignesL: LigneDemande[]) {
  return lignesL.reduce(
    (s, l) =>
      s +
      Number(l.quantity) *
        Number(l.unit_price) *
        (1 - Number(l.discount_pct) / 100) *
        (1 + Number(l.tva_pct) / 100),
    0
  );
}

function statutInfo(st: string): StatutInfo {
  return STATUTS[st] ?? STATUTS.brouillon;
}

function urgenceInfo(ur: string): { label: string; classe: string } {
  return URGENCES[ur] ?? URGENCES.normale;
}

/** Matrice d'autorisations UI (le serveur re-vérifie tout via les RPC). */
function actionsPour(d: DemandeAchat, uid: string | null, isManager: boolean) {
  const estRequesteur = uid !== null && d.requester_id === uid;
  const soumettable = d.status === "brouillon" && (estRequesteur || isManager);
  const annulable = estRequesteur && (d.status === "brouillon" || d.status === "demandee");
  const decisionManager = isManager && (d.status === "brouillon" || d.status === "demandee");
  const convertible =
    isManager && d.status === "validee" && !d.converted_to_po_id && Boolean(d.supplier_id);
  return { estRequesteur, soumettable, annulable, decisionManager, convertible };
}

/* ------------------------------------------------------------------ */
/* Composant : Liste des demandes                                     */
/* ------------------------------------------------------------------ */

type DemandeAchatListeProps = {
  demandes: DemandeAchat[];
  filtreStatut: string;
  filtreRecherche: string;
  filtreUrgence: string;
  fournisseurs: { id: string; name: string }[];
  demandeurs: Demandeur[];
  uid: string | null;
  isManager: boolean;
  onSelect: (d: DemandeAchat) => void;
  onSoumettre: (d: DemandeAchat) => void;
  onValider: (d: DemandeAchat) => void;
  onRefuser: (d: DemandeAchat) => void;
  onConvertir: (d: DemandeAchat) => void;
  onAnnuler: (d: DemandeAchat) => void;
  saving: boolean;
};

function DemandeAchatListe({
  demandes,
  filtreStatut,
  filtreRecherche,
  filtreUrgence,
  fournisseurs,
  demandeurs,
  uid,
  isManager,
  onSelect,
  onSoumettre,
  onValider,
  onRefuser,
  onConvertir,
  onAnnuler,
  saving
}: DemandeAchatListeProps) {
  const filtrees = useMemo(() => {
    const q = filtreRecherche.trim().toLowerCase();
    return demandes.filter((d) => {
      if (filtreStatut !== "tous" && d.status !== filtreStatut) return false;
      if (filtreUrgence !== "tous" && d.urgency !== filtreUrgence) return false;
      if (!q) return true;
      const haystack = [
        d.subject,
        d.request_key,
        d.supplier_name ?? "",
        demandeurDe(d.requester_id, demandeurs).full_name
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [demandes, filtreStatut, filtreRecherche, filtreUrgence, demandeurs]);

  return (
    <section className="carte overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[900px] text-left text-sm">
          <thead className="bg-[#344440]/50 text-xs uppercase text-[#A7B7A8]">
            <tr>
              <th className="px-4 py-3">Référence</th>
              <th className="px-4 py-3">Demandeur</th>
              <th className="px-4 py-3">Fournisseur</th>
              <th className="px-4 py-3">Sujet</th>
              <th className="px-4 py-3">Urgence</th>
              <th className="px-4 py-3 text-right">Total</th>
              <th className="px-4 py-3 text-center">Statut</th>
              <th className="px-4 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#8FB59B]/10">
            {filtrees.map((d) => {
              const s = statutInfo(d.status);
              const u = urgenceInfo(d.urgency);
              const demandeur = demandeurDe(d.requester_id, demandeurs);
              const four = fournisseurDe(d.supplier_id, fournisseurs);
              const a = actionsPour(d, uid, isManager);
              return (
                <tr key={d.id} className="group hover:bg-[#344440]/10">
                  <td className="px-4 py-3 font-semibold text-[#DFE7E2]">{d.request_key}</td>
                  <td className="px-4 py-3 text-[#A7B7A8]">{demandeur.full_name}</td>
                  <td className="px-4 py-3 text-[#A7B7A8]">
                    {d.supplier_id ? four.name : <span className="italic">Non affecté</span>}
                  </td>
                  <td className="px-4 py-3 truncate max-w-[200px] text-[#DFE7E2]">{d.subject}</td>
                  <td className="px-4 py-3 text-[#A7B7A8]"><span className={u.classe}>{u.label}</span></td>
                  <td className="px-4 py-3 text-right text-[#DFE7E2]">{money(d.total_amount)}</td>
                  <td className="px-4 py-3 text-center"><span className={`rounded-full px-2 py-0.5 text-[10px] ${s.classe}`}>{s.label}</span></td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex flex-wrap justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => onSelect(d)}
                        className="btn-sec px-2 py-1 text-xs"
                      >
                        Voir
                      </button>
                      {a.soumettable && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => onSoumettre(d)}
                          className="btn-sec px-2 py-1 text-xs disabled:opacity-40"
                        >
                          Soumettre
                        </button>
                      )}
                      {a.decisionManager && (
                        <>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => onValider(d)}
                            className="btn-or px-2 py-1 text-xs disabled:opacity-40"
                          >
                            Valider
                          </button>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => onRefuser(d)}
                            className="btn-sec px-2 py-1 text-xs text-[#C5716B] disabled:opacity-40"
                          >
                            Refuser
                          </button>
                        </>
                      )}
                      {a.convertible && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => onConvertir(d)}
                          className="btn-sec px-2 py-1 text-xs disabled:opacity-40"
                        >
                          Créer BC
                        </button>
                      )}
                      {a.annulable && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => onAnnuler(d)}
                          className="btn-sec px-2 py-1 text-xs text-[#C5716B] disabled:opacity-40"
                        >
                          Annuler
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
            {!filtrees.length && (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-[#A7B7A8]">
                  Aucune demande trouvée.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Composant : Détail de la demande                                   */
/* ------------------------------------------------------------------ */

type DemandeAchatDetailProps = {
  selected: DemandeAchat;
  lignes: LigneDemande[];
  evenements: EvenementDemande[];
  fournisseurs: { id: string; name: string }[];
  catalogue: Produit[];
  demandeurs: Demandeur[];
  uid: string | null;
  isManager: boolean;
  saving: boolean;
  onSoumettre: (d: DemandeAchat) => void;
  onValider: (d: DemandeAchat) => void;
  onRefuser: (d: DemandeAchat) => void;
  onConvertir: (d: DemandeAchat) => void;
  onAnnuler: (d: DemandeAchat) => void;
  onAffecter: (d: DemandeAchat, supplierId: string) => void;
  onFermer: () => void;
};

function DemandeAchatDetail({
  selected: d,
  lignes,
  evenements,
  fournisseurs,
  catalogue,
  demandeurs,
  uid,
  isManager,
  saving,
  onSoumettre,
  onValider,
  onRefuser,
  onConvertir,
  onAnnuler,
  onAffecter,
  onFermer
}: DemandeAchatDetailProps) {
  const [fournisseurAffecter, setFournisseurAffecter] = useState(d.supplier_id ?? "");

  const demandeur = demandeurDe(d.requester_id, demandeurs);
  const sInfo = statutInfo(d.status);
  const uInfo = urgenceInfo(d.urgency);
  const lignesDemande = lignes.filter((l) => l.request_id === d.id);
  const evenementsDemande = evenementsDe(d.id, evenements);
  const total = totalDemande(lignesDemande);
  const a = actionsPour(d, uid, isManager);
  const bcRef = evenementsDemande.find(
    (e) => e.event_type === "conversion" && e.payload && typeof e.payload === "object"
  )?.payload as { reference?: string } | undefined;
  const affectable = ["brouillon", "demandee", "validee"].includes(d.status);

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/70 p-5" role="dialog" aria-modal="true" aria-label="Détail de la demande">
      <div className="carte my-4 w-full max-w-3xl p-6">
        <div className="flex items-center justify-between gap-4 mb-6">
          <div className="flex min-w-0 items-start gap-4">
            <span
              aria-hidden="true"
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#D4A843]/15 text-lg font-extrabold text-[#F2D58A] ring-1 ring-[#D4A843]/30"
            >
              {d.subject.trim().charAt(0).toUpperCase()}
            </span>
            <div className="min-w-0">
              <p className="text-xs uppercase tracking-[0.15em] text-[#A7B7A8]">Demande d’achat</p>
              <h2 className="titre-or mt-1 text-xl font-extrabold">{d.subject}</h2>
              <p className="mt-1 text-sm text-[#A7B7A8]">
                Réf. {d.request_key} · {dateFr(d.created_at)} · {demandeur.full_name}
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <div className="text-right">
              <span className={`rounded-full px-2 py-0.5 text-[10px] ${sInfo.classe}`}>{sInfo.label}</span>
              <span className={`ml-2 rounded-full px-2 py-0.5 text-[10px] ${uInfo.classe}`}>{uInfo.label}</span>
            </div>
            <button
              type="button"
              onClick={onFermer}
              className="text-2xl leading-none text-[#A7B7A8]"
              aria-label="Fermer le détail"
            >
              ×
            </button>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-3 mb-6">
          <div className="carte p-4">
            <p className="text-xs text-[#A7B7A8]">Fournisseur</p>
            <p className="font-semibold text-[#DFE7E2]">
              {d.supplier_id ? fournisseurDe(d.supplier_id, fournisseurs).name : "Non affecté"}
            </p>
          </div>
          <div className="carte p-4">
            <p className="text-xs text-[#A7B7A8]">Total estimé</p>
            <p className="font-bold text-[#DFE7E2]">{money(total)}</p>
          </div>
          <div className="carte p-4">
            <p className="text-xs text-[#A7B7A8]">Demandeur</p>
            <p className="text-[#DFE7E2]">{demandeur.full_name}</p>
          </div>
          {d.validated_by && (
            <div className="carte p-4">
              <p className="text-xs text-[#A7B7A8]">Validé par</p>
              <p className="text-[#DFE7E2]">{demandeurDe(d.validated_by, demandeurs).full_name}</p>
            </div>
          )}
          {d.refusal_reason && (
            <div className="carte p-4">
              <p className="text-xs text-[#A7B7A8]">Motif de refus / annulation</p>
              <p className="text-[#DFE7E2]">{d.refusal_reason}</p>
            </div>
          )}
          {d.status === "convertie" && bcRef?.reference && (
            <div className="carte p-4">
              <p className="text-xs text-[#A7B7A8]">Bon de commande</p>
              <p className="font-semibold text-[#7FBF9E]">{bcRef.reference}</p>
            </div>
          )}
        </div>

        {/* Affectation fournisseur (débloque la conversion en BC) */}
        {affectable && (
          <div className="carte p-4 mb-6">
            <p className="text-xs text-[#A7B7A8] mb-2">
              Fournisseur{" "}
              {!d.supplier_id && (
                <span className="text-[#F2D58A]">— requis pour la conversion en bon de commande</span>
              )}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Fournisseur à affecter"
                className="champ min-h-11 flex-1"
                value={fournisseurAffecter}
                onChange={(e) => setFournisseurAffecter(e.target.value)}
              >
                <option value="">— Choisir un fournisseur —</option>
                {fournisseurs.map((f) => (
                  <option key={f.id} value={f.id}>{f.name}</option>
                ))}
              </select>
              <button
                type="button"
                disabled={!fournisseurAffecter || fournisseurAffecter === d.supplier_id || saving}
                onClick={() => onAffecter(d, fournisseurAffecter)}
                className="btn-sec px-3 py-2 text-xs disabled:opacity-40"
              >
                Affecter
              </button>
            </div>
          </div>
        )}

        {/* Lignes */}
        <div className="mb-6">
          <h3 className="text-xs uppercase tracking-[0.15em] text-[#A7B7A8] mb-2">Lignes de la demande</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#344440]/50 text-xs uppercase text-[#A7B7A8]">
                <tr>
                  <th className="px-4 py-3">Libellé</th>
                  <th className="px-4 py-3 text-center">Type</th>
                  <th className="px-4 py-3 text-center">Qté</th>
                  <th className="px-4 py-3 text-right">PU HT</th>
                  <th className="px-4 py-3 text-right">Remise</th>
                  <th className="px-4 py-3 text-right">TVA</th>
                  <th className="px-4 py-3 text-right">Total TTC</th>
                  {catalogue.length > 0 && <th className="px-4 py-3">Réf. catalogue</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#8FB59B]/10">
                {lignesDemande.map((l) => {
                  const p = catalogueProduit(l.product_id, catalogue);
                  const ht = Number(l.quantity) * Number(l.unit_price) * (1 - Number(l.discount_pct) / 100);
                  const tva = ht * (Number(l.tva_pct) / 100);
                  return (
                    <tr key={l.id} className="border-b border-[#8FB59B]/10">
                      <td className="px-4 py-3 text-[#DFE7E2]">{l.label}</td>
                      <td className="px-4 py-3 text-[#A7B7A8]">{l.kind === "product" ? "Produit" : "Service"}</td>
                      <td className="px-4 py-3 text-center text-[#A7B7A8]">{Number(l.quantity)}</td>
                      <td className="px-4 py-3 text-right text-[#A7B7A8]">{Number(l.unit_price).toFixed(2)}</td>
                      <td className="px-4 py-3 text-right text-[#A7B7A8]">{Number(l.discount_pct)}%</td>
                      <td className="px-4 py-3 text-right text-[#A7B7A8]">{Number(l.tva_pct)}%</td>
                      <td className="px-4 py-3 text-right text-[#DFE7E2]">{(ht + tva).toFixed(2)}</td>
                      {catalogue.length > 0 && (
                        <td className="px-4 py-3 text-[#A7B7A8]">
                          {p ? `${p.nom}${p.reference ? ` (${p.reference})` : ""}` : l.product_id ? "—" : "Service"}
                        </td>
                      )}
                    </tr>
                  );
                })}
                {!lignesDemande.length && (
                  <tr>
                    <td colSpan={catalogue.length > 0 ? 8 : 7} className="px-4 py-8 text-center text-[#A7B7A8]">Aucune ligne</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Événements / historique */}
        <div className="mb-6">
          <h3 className="text-xs uppercase tracking-[0.15em] text-[#A7B7A8] mb-2">Historique des décisions</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#344440]/50 text-xs uppercase text-[#A7B7A8]">
                <tr>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Acteur</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">De → À</th>
                  <th className="px-4 py-3">Motif / détail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#8FB59B]/10">
                {evenementsDemande.map((e) => (
                  <tr key={e.id} className="text-sm">
                    <td className="px-4 py-3 text-[#A7B7A8]">{dateFr(e.created_at)}</td>
                    <td className="px-4 py-3 text-[#DFE7E2]">{demandeurDe(e.actor_id, demandeurs).full_name}</td>
                    <td className="px-4 py-3 text-[#DFE7E2]">{e.event_type}</td>
                    <td className="px-4 py-3 text-[#A7B7A8]">{e.from_status ?? "—"} → {e.to_status}</td>
                    <td className="px-4 py-3 text-[#DFE7E2]">
                      {e.payload && typeof e.payload === "object" && (e.payload as { motif?: string }).motif
                        ? (e.payload as { motif: string }).motif
                        : e.payload && typeof e.payload === "object" && (e.payload as { reference?: string }).reference
                          ? `BC ${(e.payload as { reference: string }).reference}`
                          : "—"}
                    </td>
                  </tr>
                ))}
                {!evenementsDemande.length && (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-[#A7B7A8]">Aucun événement</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Actions selon statut et rôle (le serveur re-vérifie via les RPC) */}
        {(a.soumettable || a.decisionManager || a.annulable || a.convertible) && (
          <div className="grid gap-2 sm:grid-cols-3">
            {a.soumettable && (
              <button
                type="button"
                disabled={saving}
                onClick={() => onSoumettre(d)}
                className="btn-or flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-bold disabled:opacity-40 sm:text-sm"
              >
                <span aria-hidden="true">↑</span> Soumettre à validation
              </button>
            )}
            {a.decisionManager && (
              <>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => onValider(d)}
                  className="btn-or flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-bold disabled:opacity-40 sm:text-sm"
                >
                  <span aria-hidden="true">✓</span> Valider la demande
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => onRefuser(d)}
                  className="btn-sec flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-semibold text-[#C5716B] disabled:opacity-40 sm:text-sm"
                >
                  <span aria-hidden="true">✗</span> Refuser la demande
                </button>
              </>
            )}
            {a.annulable && (
              <button
                type="button"
                disabled={saving}
                onClick={() => onAnnuler(d)}
                className="btn-sec flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-semibold text-[#C5716B] disabled:opacity-40 sm:text-sm"
              >
                <span aria-hidden="true">⌀</span> Annuler la demande
              </button>
            )}
            {a.convertible && (
              <button
                type="button"
                disabled={saving}
                onClick={() => onConvertir(d)}
                className="btn-or flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-bold disabled:opacity-40 sm:text-sm"
              >
                <span aria-hidden="true">→</span> Créer un bon de commande
              </button>
            )}
            {d.status === "validee" && !d.converted_to_po_id && isManager && !d.supplier_id && (
              <p className="sm:col-span-3 text-xs text-[#F2D58A]" role="status">
                Un fournisseur est requis pour créer le bon de commande : utilisez « Affecter » ci-dessus.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Composant principal                                                */
/* ------------------------------------------------------------------ */

export function DemandeAchatModule() {
  const [demandes, setDemandes] = useState<DemandeAchat[]>([]);
  const [lignesDb, setLignesDb] = useState<LigneDemande[]>([]);
  const [evenements, setEvenements] = useState<EvenementDemande[]>([]);
  const [fournisseurs, setFournisseurs] = useState<{ id: string; name: string }[]>([]);
  const [catalogue, setCatalogue] = useState<Produit[]>([]);
  const [demandeurs, setDemandeurs] = useState<Demandeur[]>([]);
  const [loading, setLoading] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [infoMigration, setInfoMigration] = useState<string | null>(null);

  /* Utilisateur courant (uid + rôle) pour le gating UI */
  const [uid, setUid] = useState<string | null>(null);
  const [roleCourant, setRoleCourant] = useState<string | null>(null);
  const isManager = roleCourant === "manager" || roleCourant === "saas_admin";

  /* États de formulaire */
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);

  /* Sélection / détail : identifiant seul en état ; la demande affichée est
     DÉRIVÉE des données chargées (toujours à jour après un rechargement,
     sans effet de synchronisation ni setState en cascade). */
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = useMemo(
    () => (selectedId ? demandes.find((d) => d.id === selectedId) ?? null : null),
    [demandes, selectedId]
  );
  const [showValider, setShowValider] = useState(false);
  const [motifValider, setMotifValider] = useState("");
  const [showRefuser, setShowRefuser] = useState(false);
  const [motifRefuser, setMotifRefuser] = useState("");
  const [showAnnuler, setShowAnnuler] = useState(false);
  const [motifAnnuler, setMotifAnnuler] = useState("");
  const [showConvertir, setShowConvertir] = useState(false);

  /* Filtres */
  const [filtreStatut, setFiltreStatut] = useState("tous");
  const [filtreRecherche, setFiltreRecherche] = useState("");
  const [filtreUrgence, setFiltreUrgence] = useState("tous");

  /* ------------------------------------------------------------------ */
  /* Chargement                                                         */
  /* ------------------------------------------------------------------ */

  const charger = useCallback(async () => {
    if (!supabase) {
      setErreur("Supabase n’est pas configuré.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setErreur(null);

    // Établissement courant : indispensable pour isoler le catalogue STOCK.
    const { data: profile, error: profileErr } = await supabase.rpc("get_my_profile");
    const establishmentId = (profile as { establishment_id: string }[] | null)?.[0]
      ?.establishment_id;
    if (profileErr || !establishmentId) {
      setErreur("Établissement introuvable : catalogue et demandes indisponibles.");
      setLoading(false);
      return;
    }

    const [
      demRes,
      fourRes,
      catRes,
      userRes,
      lignesRes,
      eventsRes,
      authRes
    ] = await Promise.all([
      supabase
        .from("supplier_purchase_requests")
        .select("*, requester(full_name, email), suppliers(name)")
        .order("created_at", { ascending: false }),
      supabase.from("suppliers").select("id, name").order("name"),
      supabase
        .from("products")
        .select("id, name, sku, brand, manufacturer_ref, category, purchase_price, tax_rate, stock")
        .eq("is_active", true)
        .eq("establishment_id", establishmentId)
        .order("name")
        .limit(1000),
      supabase.from("profiles").select("id, full_name, email, role").order("full_name"),
      supabase.from("supplier_purchase_request_lines").select("*"),
      supabase.from("supplier_purchase_request_events").select("*").order("created_at"),
      supabase.auth.getUser().catch(() => ({ data: { user: null } }))
    ]);

    if (demRes.error) {
      if (migrationManquante(demRes.error.message ?? "")) {
        setInfoMigration("Tables de demandes d’achat absentes : appliquez les migrations 0092 et 0093 dans le SQL Editor Supabase.");
      } else {
        setErreur(demRes.error.message);
      }
      setDemandes([]);
    } else {
      const rows = (demRes.data ?? []) as DemandeAchat[];
      setDemandes(rows.map((r) => ({ ...r, supplier_name: r.suppliers?.name ?? null })));
    }

    if (!fourRes.error) setFournisseurs((fourRes.data ?? []) as { id: string; name: string }[]);
    if (!catRes.error) {
      setCatalogue(((catRes.data ?? []) as ProduitBrutDb[]).map(produitBrutVersCatalogue));
    }
    if (!userRes.error) {
      const profs = (userRes.data ?? []) as Demandeur[];
      setDemandeurs(profs);
      const authUid = (authRes.data?.user?.id as string | undefined) ?? null;
      setUid(authUid);
      setRoleCourant(profs.find((p) => p.id === authUid)?.role ?? null);
    }
    if (!lignesRes.error) setLignesDb((lignesRes.data ?? []) as LigneDemande[]);
    if (!eventsRes.error) setEvenements((eventsRes.data ?? []) as EvenementDemande[]);

    setLoading(false);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line
    void charger();
  }, [charger]);

  /* Échap : ferme la modale du dessus, puis le détail, puis le formulaire. */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (showValider) setShowValider(false);
      else if (showRefuser) setShowRefuser(false);
      else if (showAnnuler) setShowAnnuler(false);
      else if (showConvertir) setShowConvertir(false);
      else if (showForm) setShowForm(false);
      else if (selectedId) setSelectedId(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showValider, showRefuser, showAnnuler, showConvertir, showForm, selectedId]);

  /* Indicateurs (KPI) calculés sur les demandes de l'établissement. */
  const kpis = useMemo(() => {
    const by = (...sts: string[]) => demandes.filter((d) => sts.includes(d.status)).length;
    return [
      { label: "Total", value: demandes.length },
      { label: "En attente", value: by("brouillon", "demandee") },
      { label: "Validées", value: by("validee") },
      { label: "Converties", value: by("convertie") },
      { label: "Refusées / annulées", value: by("refusee", "annulee") }
    ];
  }, [demandes]);

  /* ------------------------------------------------------------------ */
  /* RPC : création (Employé / Manager)                                 */
  /* ------------------------------------------------------------------ */

  function rpcManquante(msg: string, fn: string): boolean {
    return (
      msg.includes(fn) &&
      (msg.includes("does not exist") || msg.includes("function") || msg.includes("schema cache"))
    );
  }

  /** Extrait un message lisible d'une Error ou d'un objet { message } (erreurs RPC PostgREST). */
  function messageError(e: unknown): string {
    if (e instanceof Error) return e.message;
    if (e && typeof e === "object" && typeof (e as { message?: unknown }).message === "string") {
      return (e as { message: string }).message;
    }
    return "";
  }

  function erreurRpc(e: unknown, libelle: string, fn?: string): string {
    const msg = messageError(e);
    if (fn && rpcManquante(msg, fn)) {
      return `${libelle} bloquée : RPC ${fn} indisponible (migrations 0092/0093 non appliquées).`;
    }
    return msg || `${libelle} impossible.`;
  }

  async function creerDemande(payload: {
    supplier_id: string | null;
    subject: string;
    urgency: string;
    notes: string | null;
    lignes: {
      label: string;
      kind: "product" | "service";
      product_id: string | null;
      quantity: number;
      unit_price: number;
      discount_pct: number;
      tva_pct: number;
    }[];
  }) {
    if (!supabase || saving) return;
    setSaving(true);
    setErreur(null);
    setNotice(null);
    try {
      const { data, error } = await supabase.rpc("creer_demande_achat", {
        p_supplier_id: payload.supplier_id,
        p_subject: payload.subject,
        p_urgency: payload.urgency,
        p_notes: payload.notes,
        p_lignes: payload.lignes
      });
      if (error) throw new Error(erreurRpc(error, "Création", "creer_demande_achat"));
      const res = data as { ok?: boolean; request_id?: string; request_key?: string; deduplicated?: boolean } | null;
      if (!res?.ok || !res.request_id) throw new Error("Demande non confirmée par le serveur.");
      if (res.deduplicated) {
        // Déduplication serveur (même demandeur + sujet, brouillon < 15 s) :
        // aucune nouvelle demande n'a été créée — on ouvre l'existante.
        setNotice("Cette demande existe déjà. La demande existante a été ouverte.");
        setShowForm(false);
        await charger();
        setSelectedId(res.request_id);
        return;
      }
      setNotice(`Demande ${res.request_key ?? res.request_id} créée (brouillon). Soumettez-la puis un Manager la validera.`);
      setShowForm(false);
      await charger();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Création impossible.");
    } finally {
      setSaving(false);
    }
  }

  /* ------------------------------------------------------------------ */
  /* Actions métier (modales — plus de prompt/confirm natifs)           */
  /* ------------------------------------------------------------------ */

  async function executerSoumission(d: DemandeAchat) {
    if (!supabase || saving) return;
    setSaving(true);
    setErreur(null);
    setNotice(null);
    try {
      const { error } = await supabase.rpc("soumettre_demande_achat", { p_request_id: d.id });
      if (error) throw new Error(erreurRpc(error, "Soumission", "soumettre_demande_achat"));
      setNotice(`Demande ${d.request_key} soumise à validation.`);
      await charger();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Soumission impossible.");
    } finally {
      setSaving(false);
    }
  }

  async function executerValidation(d: DemandeAchat) {
    if (!supabase || saving) return;
    setSaving(true);
    setErreur(null);
    setNotice(null);
    try {
      const { error } = await supabase.rpc("valider_demande_achat", {
        p_request_id: d.id,
        p_motif: motifValider.trim() || "Validé sans motif"
      });
      if (error) throw new Error(erreurRpc(error, "Validation", "valider_demande_achat"));
      setNotice(`Demande ${d.request_key} validée.`);
      setShowValider(false);
      setMotifValider("");
      await charger();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Validation impossible.");
    } finally {
      setSaving(false);
    }
  }

  async function executerRefus(d: DemandeAchat) {
    if (!supabase || saving) return;
    if (!motifRefuser.trim()) {
      setErreur("Un motif de refus est obligatoire.");
      return;
    }
    setSaving(true);
    setErreur(null);
    setNotice(null);
    try {
      const { error } = await supabase.rpc("refuser_demande_achat", {
        p_request_id: d.id,
        p_motif: motifRefuser.trim()
      });
      if (error) throw new Error(erreurRpc(error, "Refus", "refuser_demande_achat"));
      setNotice(`Demande ${d.request_key} refusée.`);
      setShowRefuser(false);
      setMotifRefuser("");
      await charger();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Refus impossible.");
    } finally {
      setSaving(false);
    }
  }

  async function executerAnnulation(d: DemandeAchat) {
    if (!supabase || saving) return;
    setSaving(true);
    setErreur(null);
    setNotice(null);
    try {
      const { error } = await supabase.rpc("annuler_demande_achat", {
        p_request_id: d.id,
        p_motif: motifAnnuler.trim()
      });
      if (error) throw new Error(erreurRpc(error, "Annulation", "annuler_demande_achat"));
      setNotice(`Demande ${d.request_key} annulée.`);
      setShowAnnuler(false);
      setMotifAnnuler("");
      await charger();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Annulation impossible.");
    } finally {
      setSaving(false);
    }
  }

  async function executerConversion(d: DemandeAchat) {
    if (!supabase || saving) return;
    setSaving(true);
    setErreur(null);
    setNotice(null);
    try {
      const { data, error } = await supabase.rpc("convertir_demande_en_commande", {
        p_request_id: d.id
      });
      if (error) throw new Error(erreurRpc(error, "Conversion", "convertir_demande_en_commande"));
      const res = data as { ok?: boolean; reference?: string } | null;
      setNotice(res?.reference ? `Bon de commande ${res.reference} créé depuis la demande.` : "Bon de commande créé depuis la demande.");
      setShowConvertir(false);
      await charger();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Conversion impossible.");
    } finally {
      setSaving(false);
    }
  }

  async function executerAffectation(d: DemandeAchat, supplierId: string) {
    if (!supabase || saving) return;
    setSaving(true);
    setErreur(null);
    setNotice(null);
    try {
      const { error } = await supabase.rpc("affecter_fournisseur_demande", {
        p_request_id: d.id,
        p_supplier_id: supplierId
      });
      if (error) throw new Error(erreurRpc(error, "Affectation fournisseur", "affecter_fournisseur_demande"));
      setNotice(`Fournisseur affecté à la demande ${d.request_key}.`);
      await charger();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Affectation impossible.");
    } finally {
      setSaving(false);
    }
  }

  /* Ouverture des modales d'action (depuis la liste ou le détail). */
  function ouvrirValidation(d: DemandeAchat) {
    setSelectedId(d.id);
    setMotifValider("");
    setShowValider(true);
  }
  function ouvrirRefus(d: DemandeAchat) {
    setSelectedId(d.id);
    setMotifRefuser("");
    setShowRefuser(true);
  }
  function ouvrirAnnulation(d: DemandeAchat) {
    setSelectedId(d.id);
    setMotifAnnuler("");
    setShowAnnuler(true);
  }
  function ouvrirConversion(d: DemandeAchat) {
    setSelectedId(d.id);
    setShowConvertir(true);
  }

  /* ------------------------------------------------------------------ */
  /* Rendu                                                              */
  /* ------------------------------------------------------------------ */

  return (
    <section className="space-y-6">
      {/* En-tête */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs uppercase tracking-[0.2em] text-[#A7B7A8]">Fournisseurs & Achats</p>
          <h1 className="titre-or mt-1 text-2xl font-extrabold">Demandes d’achat</h1>
          <p className="mt-1 text-sm text-[#A7B7A8]">
            Demandes d’achat fournisseur avec validation Manager
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowForm(true)}
          className="btn-or flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-bold sm:text-sm"
        >
          <span aria-hidden="true">＋</span> Nouvelle demande
        </button>
      </div>

      {notice && (
        <p
          role="status"
          className="rounded-lg bg-[#5D9E7F]/10 px-4 py-3 text-sm text-[#7FBF9E]"
        >
          {notice}
        </p>
      )}
      {erreur && (
        <p
          role="alert"
          className="rounded-lg bg-[#C5716B]/15 px-4 py-3 text-sm text-[#C5716B]"
        >
          {erreur}
        </p>
      )}
      {infoMigration && (
        <p
          role="status"
          className="rounded-lg bg-[#8FB59B]/15 px-4 py-3 text-sm text-[#DFE7E2]"
        >
          {infoMigration}
        </p>
      )}

      {/* Indicateurs */}
      {!loading && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5" aria-label="Indicateurs des demandes">
          {kpis.map((k) => (
            <div key={k.label} className="carte p-4">
              <p className="text-xs text-[#A7B7A8]">{k.label}</p>
              <p className="mt-1 text-xl font-extrabold text-[#DFE7E2]">{k.value}</p>
            </div>
          ))}
        </div>
      )}

      {/* Filtres */}
      <section className="carte p-5">
        <div className="grid gap-3 sm:grid-cols-3">
          <select
            value={filtreStatut}
            onChange={(e) => setFiltreStatut(e.target.value)}
            className="champ min-h-11"
            aria-label="Filtre par statut"
          >
            <option value="tous">Tous les statuts</option>
            <option value="brouillon">Brouillon</option>
            <option value="demandee">Demandée</option>
            <option value="validee">Validée</option>
            <option value="refusee">Refusée</option>
            <option value="convertie">Convertie</option>
            <option value="annulee">Annulée</option>
          </select>
          <select
            value={filtreUrgence}
            onChange={(e) => setFiltreUrgence(e.target.value)}
            className="champ min-h-11"
            aria-label="Filtre par urgence"
          >
            <option value="tous">Toutes urgences</option>
            <option value="basse">Basse</option>
            <option value="normale">Normale</option>
            <option value="haute">Haute</option>
            <option value="critique">Critique</option>
          </select>
          <div className="relative">
            <input
              type="search"
              value={filtreRecherche}
              onChange={(e) => setFiltreRecherche(e.target.value)}
              placeholder="Rechercher : sujet, clé, fournisseur, demandeur…"
              className="champ min-h-11 w-full pl-10"
              aria-label="Rechercher une demande"
            />
            <span aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[#A7B7A8]">
              ⌕
            </span>
          </div>
        </div>
      </section>

      {/* Liste / chargement */}
      {loading ? (
        <div className="carte p-8 text-center text-sm text-[#A7B7A8]" role="status">
          Chargement des demandes…
        </div>
      ) : (
        <DemandeAchatListe
          demandes={demandes}
          filtreStatut={filtreStatut}
          filtreRecherche={filtreRecherche}
          filtreUrgence={filtreUrgence}
          fournisseurs={fournisseurs}
          demandeurs={demandeurs}
          uid={uid}
          isManager={isManager}
          onSelect={(d) => setSelectedId(d.id)}
          onSoumettre={(d) => void executerSoumission(d)}
          onValider={ouvrirValidation}
          onRefuser={ouvrirRefus}
          onConvertir={ouvrirConversion}
          onAnnuler={ouvrirAnnulation}
          saving={saving}
        />
      )}

      {/* Formulaire de création */}
      {showForm && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/70 p-5"
          role="dialog"
          aria-modal="true"
          aria-label="Nouvelle demande d’achat"
        >
          <div className="carte my-4 w-full max-w-2xl p-6">
            <DemandeAchatFormulaire
              catalogue={catalogue}
              fournisseurs={fournisseurs}
              onSubmit={(p) => void creerDemande(p)}
              onAnnuler={() => setShowForm(false)}
              saving={saving}
            />
          </div>
        </div>
      )}

      {/* Détail de la demande */}
      {selected && (
        <DemandeAchatDetail
          key={selected.id}
          selected={selected}
          lignes={lignesDb}
          evenements={evenements}
          fournisseurs={fournisseurs}
          catalogue={catalogue}
          demandeurs={demandeurs}
          uid={uid}
          isManager={isManager}
          saving={saving}
          onSoumettre={(d) => void executerSoumission(d)}
          onValider={ouvrirValidation}
          onRefuser={ouvrirRefus}
          onConvertir={ouvrirConversion}
          onAnnuler={ouvrirAnnulation}
          onAffecter={(d, s) => void executerAffectation(d, s)}
          onFermer={() => setSelectedId(null)}
        />
      )}

      {/* Modale : validation (motif optionnel) */}
      {showValider && selected && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-4" role="dialog" aria-modal="true" aria-label="Valider la demande">
          <div className="carte w-full max-w-md p-6">
            <h3 className="font-bold text-[#DFE7E2] mb-4">Valider la demande « {selected.subject} » ?</h3>
            <label className="form-field mb-4">
              <span>Motif de validation (optionnel)</span>
              <textarea
                autoFocus
                className="champ min-h-[80px] w-full"
                rows={3}
                placeholder="Ex: Budget validé, conforme à la demande…"
                value={motifValider}
                onChange={(e) => setMotifValider(e.target.value)}
              />
            </label>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowValider(false)}
                className="btn-sec px-4 py-2 text-xs disabled:opacity-40"
                disabled={saving}
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={() => void executerValidation(selected)}
                className="btn-or px-4 py-2 text-xs disabled:opacity-40"
                disabled={saving}
              >
                {saving ? "Validation…" : "Confirmer la validation"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modale : refus (motif obligatoire) */}
      {showRefuser && selected && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-4" role="dialog" aria-modal="true" aria-label="Refuser la demande">
          <div className="carte w-full max-w-md p-6">
            <h3 className="font-bold text-[#DFE7E2] mb-4">Refuser la demande « {selected.subject} » ?</h3>
            <p className="text-sm text-[#A7B7A8] mb-4">Un motif de refus est obligatoire.</p>
            <label className="form-field mb-4">
              <span>Motif du refus *</span>
              <textarea
                autoFocus
                className="champ min-h-[80px] w-full"
                rows={3}
                placeholder="Ex: Budget non prévu ce trimestre…"
                value={motifRefuser}
                onChange={(e) => setMotifRefuser(e.target.value)}
              />
            </label>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowRefuser(false)}
                className="btn-sec px-4 py-2 text-xs disabled:opacity-40"
                disabled={saving}
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={() => void executerRefus(selected)}
                className="btn-sec px-4 py-2 text-xs text-[#C5716B] disabled:opacity-40"
                disabled={saving}
              >
                {saving ? "Refus…" : "Confirmer le refus"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modale : annulation (motif optionnel) */}
      {showAnnuler && selected && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-4" role="dialog" aria-modal="true" aria-label="Annuler la demande">
          <div className="carte w-full max-w-md p-6">
            <h3 className="font-bold text-[#DFE7E2] mb-4">Annuler la demande « {selected.subject} » ?</h3>
            <label className="form-field mb-4">
              <span>Motif de l’annulation (optionnel)</span>
              <textarea
                autoFocus
                className="champ min-h-[80px] w-full"
                rows={3}
                placeholder="Ex: Plus nécessaire…"
                value={motifAnnuler}
                onChange={(e) => setMotifAnnuler(e.target.value)}
              />
            </label>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAnnuler(false)}
                className="btn-sec px-4 py-2 text-xs disabled:opacity-40"
                disabled={saving}
              >
                Revenir
              </button>
              <button
                type="button"
                onClick={() => void executerAnnulation(selected)}
                className="btn-sec px-4 py-2 text-xs text-[#C5716B] disabled:opacity-40"
                disabled={saving}
              >
                {saving ? "Annulation…" : "Confirmer l’annulation"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modale : confirmation de conversion en BC */}
      {showConvertir && selected && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-4" role="dialog" aria-modal="true" aria-label="Convertir en bon de commande">
          <div className="carte w-full max-w-md p-6">
            <h3 className="font-bold text-[#DFE7E2] mb-4">
              Convertir la demande « {selected.request_key} » en bon de commande ?
            </h3>
            <p className="text-sm text-[#A7B7A8] mb-6">
              Un bon de commande fournisseur (brouillon) sera créé pour le montant de{" "}
              <strong className="text-[#DFE7E2]">{money(selected.total_amount)}</strong>.
              La réception et le stock resteront pilotés par le flux fournisseurs existant.
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowConvertir(false)}
                className="btn-sec px-4 py-2 text-xs disabled:opacity-40"
                disabled={saving}
              >
                Revenir
              </button>
              <button
                type="button"
                autoFocus
                onClick={() => void executerConversion(selected)}
                className="btn-or px-4 py-2 text-xs disabled:opacity-40"
                disabled={saving}
              >
                {saving ? "Conversion…" : "Confirmer la conversion"}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
