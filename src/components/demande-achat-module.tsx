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

type Demandeur = { id: string; full_name: string; email: string | null };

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

type ProduitBrut = {
  id: string;
  name: string | null;
  brand: string | null;
  manufacturer_ref: string | null;
  sku: string | null;
  category: string | null;
  is_active?: boolean;
};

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
  normale: { label: "Normale", classe: "text-[#DFE7E2]" },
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
  return demandeurs.find((d) => d.id === id) ?? { id: "", full_name: "Inconnu", email: null };
}

function fournisseurDe(id: string | null, fournisseurs: { id: string; name: string }[]) {
  return fournisseurs.find((f) => f.id === id) ?? { id: "", name: "—" };
}

function catalogueProduit(id: string | null, catalogue: Produit[]) {
  return catalogue.find((p) => p.id === id);
}

function lignesDeDemande(requestId: string, lignesDb: LigneDemande[]) {
  return lignesDb.filter((l) => l.request_id === requestId);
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
  onSelect: (d: DemandeAchat) => void;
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
  onSelect,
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
        d.requester?.full_name ?? ""
      ].join(" ").toLowerCase();
      return haystack.includes(q);
    });
  }, [demandes, filtreStatut, filtreRecherche, filtreUrgence]);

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
              return (
                <tr key={d.id} className="group hover:bg-[#344440]/10">
                  <td className="px-4 py-3 font-semibold text-[#DFE7E2]">{d.request_key}</td>
                  <td className="px-4 py-3 text-[#A7B7A8]">{demandeur.full_name}</td>
                  <td className="px-4 py-3 text-[#A7B7A8]">{four.name}</td>
                  <td className="px-4 py-3 truncate max-w-[200px] text-[#DFE7E2]">{d.subject}</td>
                  <td className="px-4 py-3 text-[#A7B7A8]"><span className={u.classe}>{u.label}</span></td>
                  <td className="px-4 py-3 text-right text-[#DFE7E2]">{money(d.total_amount)}</td>
                  <td className="px-4 py-3 text-center"><span className={`rounded-full px-2 py-0.5 text-[10px] ${s.classe}`}>{s.label}</span></td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex flex-wrap justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => onSelect(d)}
                        className="btn-sec px-2 py-1 text-xs disabled:opacity-40"
                      >
                        Voir
                      </button>
                      {d.status === "demandee" && (
                        <>
                          <button
                            type="button"
                            onClick={() => onValider(d)}
                            className="btn-or px-2 py-1 text-xs disabled:opacity-40"
                          >
                            Valider
                          </button>
                          <button
                            type="button"
                            onClick={() => onRefuser(d)}
                            className="btn-sec px-2 py-1 text-xs text-[#C5716B] disabled:opacity-40"
                          >
                            Refuser
                          </button>
                        </>
                      )}
                      {d.status === "validee" && (
                        <button
                          type="button"
                          onClick={() => onConvertir(d)}
                          className="btn-sec px-2 py-1 text-xs disabled:opacity-40"
                        >
                          Créer BC
                        </button>
                      )}
                      {(d.status === "brouillon" || d.status === "demandee") && (
                        <button
                          type="button"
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
  selected: DemandeAchat | null;
  lignes: LigneDemande[];
  evenements: EvenementDemande[];
  fournisseurs: { id: string; name: string }[];
  catalogue: Produit[];
  demandeurs: Demandeur[];
  onValider: (d: DemandeAchat) => void;
  onRefuser: (d: DemandeAchat) => void;
  onConvertir: (d: DemandeAchat) => void;
  onAnnuler: (d: DemandeAchat) => void;
  onFermer: () => void;
  motifValider: string;
  setMotifValider: (v: string) => void;
  motifRefuser: string;
  setMotifRefuser: (v: string) => void;
  showValider: boolean;
  setShowValider: (v: boolean) => void;
  showRefuser: boolean;
  setShowRefuser: (v: boolean) => void;
};

function DemandeAchatDetail({
  selected,
  lignes,
  evenements,
  fournisseurs,
  catalogue,
  demandeurs,
  onValider,
  onRefuser,
  onConvertir,
  onAnnuler,
  onFermer,
  motifValider,
  setMotifValider,
  motifRefuser,
  setMotifRefuser,
  showValider,
  setShowValider,
  showRefuser,
  setShowRefuser
}: DemandeAchatDetailProps) {
  const d = selected;
  if (!d) return null;

  const demandeur = demandeurDe(d.requester_id, demandeurs);
  const four = fournisseurDe(d.supplier_id, fournisseurs);
  const statutInfo = STATUTS[d.status] ?? STATUTS.brouillon;
  const urgenceInfo = URGENCES[d.urgency] ?? URGENCES.normale;
  const lignesDemande = lignes.filter((l) => l.request_id === d.id);
  const evenementsDemande = evenementsDe(d.id, evenements);
  const total = totalDemande(lignesDemande);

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
          <div className="text-right">
            <span className={`rounded-full px-2 py-0.5 text-[10px] ${statutInfo.classe}`}>{statutInfo.label}</span>
            <span className={`ml-2 rounded-full px-2 py-0.5 text-[10px] ${urgenceInfo.classe}`}>{urgenceInfo.label}</span>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-3 mb-6">
          <div className="carte p-4">
            <p className="text-xs text-[#A7B7A8]">Fournisseur</p>
            <p className="font-semibold text-[#DFE7E2]">{four.name}</p>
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
              <p className="text-xs text-[#A7B7A8]">Motif de refus</p>
              <p className="text-[#DFE7E2]">{d.refusal_reason}</p>
            </div>
          )}
        </div>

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
                  <th className="px-4 py-3 text-right">Total</th>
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
                      <td className="px-4 py-3 text-right text-[#DFE7E2]">{tva.toFixed(2)}</td>
                    </tr>
                  );
                })}
                {!lignesDemande.length && (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-[#A7B7A8]">Aucune ligne</td>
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

        {/* Actions Manager */}
        {d.status === "demandee" && (
          <div className="grid gap-2 sm:grid-cols-3">
            <button
              type="button"
              onClick={() => onValider(d)}
              className="btn-or flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-bold sm:text-sm"
            >
              <span aria-hidden="true">✓</span> Valider la demande
            </button>
            <button
              type="button"
              onClick={() => setShowRefuser(true)}
              className="btn-sec flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-semibold text-[#C5716B] sm:text-sm"
            >
              <span aria-hidden="true">✗</span> Refuser la demande
            </button>
          </div>
        )}
        {d.status === "validee" && !d.converted_to_po_id && (
          <div className="grid gap-2 sm:grid-cols-3">
            <button
              type="button"
              onClick={() => onConvertir(d)}
              className="btn-or flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-bold sm:text-sm"
            >
              <span aria-hidden="true">→</span> Créer un bon de commande
            </button>
          </div>
        )}

        {/* Modal validation */}
        {showValider && selected && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4" role="dialog" aria-modal="true" aria-label="Valider la demande">
            <div className="carte w-full max-w-md p-6">
              <h3 className="font-bold text-[#DFE7E2] mb-4">Valider la demande « {selected.subject} » ?</h3>
              <textarea
                className="champ min-h-[80px] w-full mb-4"
                rows={3}
                placeholder="Motif de validation (optionnel)"
                value={motifValider}
                onChange={(e) => setMotifValider(e.target.value)}
              />
              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowValider(false)}
                  className="btn-sec px-4 py-2 text-xs disabled:opacity-40"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  onClick={() => onValider(selected)}
                  className="btn-or px-4 py-2 text-xs disabled:opacity-40"
                >
                  Confirmer la validation
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Modal refus */}
        {showRefuser && selected && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4" role="dialog" aria-modal="true" aria-label="Refuser la demande">
            <div className="carte w-full max-w-md p-6">
              <h3 className="font-bold text-[#DFE7E2] mb-4">Refuser la demande « {selected.subject} » ?</h3>
              <p className="text-sm text-[#A7B7A8] mb-4">Un motif de refus est obligatoire.</p>
              <textarea
                className="champ min-h-[80px] w-full mb-4"
                rows={3}
                placeholder="Motif du refus…"
                value={motifRefuser}
                onChange={(e) => setMotifRefuser(e.target.value)}
              />
              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowRefuser(false)}
                  className="btn-sec px-4 py-2 text-xs disabled:opacity-40"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  onClick={() => onRefuser(selected)}
                  className="btn-sec px-4 py-2 text-xs text-[#C5716B] disabled:opacity-40"
                >
                  Confirmer le refus
                </button>
              </div>
            </div>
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

  /* États de formulaire */
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);

  /* Sélection / détail */
  const [selected, setSelected] = useState<DemandeAchat | null>(null);
  const [showValider, setShowValider] = useState(false);
  const [motifValider, setMotifValider] = useState("");
  const [showRefuser, setShowRefuser] = useState(false);
  const [motifRefuser, setMotifRefuser] = useState("");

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

    const [
      demRes,
      fourRes,
      catRes,
      userRes
    ] = await Promise.all([
      supabase
        .from("supplier_purchase_requests")
        .select("*, requester(full_name, email), suppliers(name)")
        .order("created_at", { ascending: false }),
      supabase.from("suppliers").select("id, name").order("name"),
      supabase
        .from("products")
        .select("id, name, sku, brand, manufacturer_ref, category")
        .eq("is_active", true)
        .order("name")
        .limit(1000),
      supabase.from("profiles").select("id, full_name, email").order("full_name")
    ]);

    if (demRes.error) {
      if (migrationManquante(demRes.error.message ?? "")) {
        setInfoMigration("Tables de demandes d’achat absentes : appliquez la migration 0092 dans le SQL Editor Supabase.");
      } else {
        setErreur(demRes.error.message);
      }
      setDemandes([]);
    } else {
      setDemandes((demRes.data ?? []) as DemandeAchat[]);
    }

    if (!fourRes.error) setFournisseurs((fourRes.data ?? []) as { id: string; name: string }[]);
    if (!catRes.error) {
      const cat: Produit[] = (catRes.data ?? []).map((p: ProduitBrut) => ({
        id: String(p.id),
        nom: String(p.name ?? ""),
        marque: p.brand ?? null,
        modele: p.manufacturer_ref ?? null,
        reference: String(p.sku ?? "") || (p.manufacturer_ref ?? null),
        categorie: String(p.category ?? "autres").toLowerCase(),
        familles: [String(p.category ?? "autres").toLowerCase()],
        prixUnitaireCent: 0,
        tauxTva: 20,
        stock: 0,
        source: "bdd"
      }));
      setCatalogue(cat);
    }
    if (!userRes.error) setDemandeurs((userRes.data ?? []) as Demandeur[]);

    setLoading(false);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line
    void charger();
  }, [charger]);

  /* ------------------------------------------------------------------ */
  /* Filtres                                                            */
  /* ------------------------------------------------------------------ */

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
        d.requester?.full_name ?? ""
      ].join(" ").toLowerCase();
      return haystack.includes(q);
    });
  }, [demandes, filtreStatut, filtreRecherche, filtreUrgence]);

  /* ------------------------------------------------------------------ */
  /* RPC : créer une demande (Employé / Manager)                        */
  /* ------------------------------------------------------------------ */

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
      const { data: profile } = await supabase.rpc("get_my_profile");
      const establishmentId = (profile as { establishment_id: string }[] | null)?.[0]
        ?.establishment_id;
      if (!establishmentId) throw new Error("Établissement introuvable.");

      const { data, error } = await supabase.rpc("creer_demande_achat", {
        p_supplier_id: payload.supplier_id,
        p_subject: payload.subject,
        p_urgency: payload.urgency,
        p_notes: payload.notes,
        p_lignes: payload.lignes
      });
      if (error) {
        const msg = error.message ?? "";
        if (rpcManquante(msg, "creer_demande_achat")) {
          throw new Error(
            "Création bloquée : RPC creer_demande_achat indisponible (migration 0092 non appliquée)."
          );
        }
        throw new Error(msg);
      }
      const res = data as { ok?: boolean; request_id?: string } | null;
      if (!res?.ok || !res.request_id) throw new Error("Demande non confirmée par le serveur.");
      setNotice(`Demande ${res.request_id} créée (brouillon).`);
      setShowForm(false);
      await charger();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Création impossible.");
    } finally {
      setSaving(false);
    }
  }

  /* ------------------------------------------------------------------ */
  /* Actions Manager                                                    */
  /* ------------------------------------------------------------------ */

  function rpcManquante(msg: string, fn: string): boolean {
    return (
      msg.includes(fn) &&
      (msg.includes("does not exist") || msg.includes("function") || msg.includes("schema cache"))
    );
  }

  async function validerDemande(d: DemandeAchat) {
    if (!supabase || saving) return;
    const motif = prompt(`Motif de validation de la demande "${d.subject}" ?`);
    if (motif === null) return;
    setSaving(true);
    setErreur(null);
    setNotice(null);
    try {
      const { error } = await supabase.rpc("valider_demande_achat", {
        p_request_id: d.id,
        p_motif: motif.trim() || "Validé sans motif"
      });
      if (error) {
        const msg = error.message ?? "";
        if (rpcManquante(msg, "valider_demande_achat")) {
          throw new Error(
            "Validation bloquée : RPC valider_demande_achat indisponible (migration 0092 non appliquée)."
          );
        }
        throw new Error(msg);
      }
      setNotice(`Demande ${d.request_key} validée.`);
      await charger();
      setSelected(null);
      setShowValider(false);
      setMotifValider("");
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Validation impossible.");
    } finally {
      setSaving(false);
    }
  }

  async function refuserDemande(d: DemandeAchat) {
    if (!supabase || saving) return;
    const motif = prompt(`Motif du refus de la demande "${d.subject}" ?`);
    if (motif === null || !motif.trim()) {
      setErreur("Un motif de refus est obligatoire.");
      return;
    }
    setSaving(true);
    setErreur(null);
    setNotice(null);
    try {
      const { error } = await supabase.rpc("refuser_demande_achat", {
        p_request_id: d.id,
        p_motif: motif.trim()
      });
      if (error) {
        const msg = error.message ?? "";
        if (rpcManquante(msg, "refuser_demande_achat")) {
          throw new Error(
            "Refus bloqué : RPC refuser_demande_achat indisponible (migration 0092 non appliquée)."
          );
        }
        throw new Error(msg);
      }
      setNotice(`Demande ${d.request_key} refusée.`);
      await charger();
      setSelected(null);
      setShowRefuser(false);
      setMotifRefuser("");
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Refus impossible.");
    } finally {
      setSaving(false);
    }
  }

  async function convertirEnCommande(d: DemandeAchat) {
    if (!supabase || saving) return;
    if (!confirm(`Convertir la demande "${d.request_key}" en bon de commande ?`)) return;
    setSaving(true);
    setErreur(null);
    setNotice(null);
    try {
      const { error } = await supabase.rpc("convertir_demande_en_commande", {
        p_request_id: d.id
      });
      if (error) {
        const msg = error.message ?? "";
        if (rpcManquante(msg, "convertir_demande_en_commande")) {
          throw new Error(
            "Conversion bloquée : RPC convertir_demande_en_commande indisponible (migration 0092 non appliquée)."
          );
        }
        throw new Error(msg);
      }
      setNotice("Bon de commande créé depuis la demande.");
      await charger();
      setSelected(null);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Conversion impossible.");
    } finally {
      setSaving(false);
    }
  }

  async function annulerDemande(d: DemandeAchat) {
    if (!supabase || saving) return;
    const motif = prompt(`Motif de l’annulation de "${d.subject}" ?`);
    if (motif === null) return;
    setSaving(true);
    setErreur(null);
    setNotice(null);
    try {
      const { error } = await supabase.rpc("annuler_demande_achat", {
        p_request_id: d.id,
        p_motif: motif.trim()
      });
      if (error) {
        const msg = error.message ?? "";
        if (rpcManquante(msg, "annuler_demande_achat")) {
          throw new Error(
            "Annulation bloquée : RPC annuler_demande_achat indisponible (migration 0092 non appliquée)."
          );
        }
        throw new Error(msg);
      }
      setNotice(`Demande ${d.request_key} annulée.`);
      await charger();
      setSelected(null);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Annulation impossible.");
    } finally {
      setSaving(false);
    }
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

      {/* Filtres */}
      <section className="carte p-5">
        <div className="grid gap-3 sm:grid-cols-4">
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
      </section>

      {/* Liste */}
      <DemandeAchatListe
        demandes={filtrees}
        filtreStatut={filtreStatut}
        filtreRecherche={filtreRecherche}
        filtreUrgence={filtreUrgence}
        fournisseurs={fournisseurs}
        demandeurs={demandeurs}
        onSelect={setSelected}
        onValider={validerDemande}
        onRefuser={refuserDemande}
        onConvertir={convertirEnCommande}
        onAnnuler={annulerDemande}
        saving={saving}
      />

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
              onSubmit={creerDemande}
              onAnnuler={() => setShowForm(false)}
              saving={saving}
            />
          </div>
        </div>
      )}

      {/* Détail de la demande */}
      {selected && (
        <DemandeAchatDetail
          selected={selected}
          lignes={lignesDb}
          evenements={evenements}
          fournisseurs={fournisseurs}
          catalogue={catalogue}
          demandeurs={demandeurs}
          onValider={validerDemande}
          onRefuser={refuserDemande}
          onConvertir={convertirEnCommande}
          onAnnuler={annulerDemande}
          onFermer={() => setSelected(null)}
          motifValider={motifValider}
          setMotifValider={setMotifValider}
          motifRefuser={motifRefuser}
          setMotifRefuser={setMotifRefuser}
          showValider={showValider}
          setShowValider={setShowValider}
          showRefuser={showRefuser}
          setShowRefuser={setShowRefuser}
        />
      )}
    </section>
  );
}
