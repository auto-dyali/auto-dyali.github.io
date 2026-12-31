/* eslint-disable @typescript-eslint/no-explicit-any, react/no-unescaped-entities, @next/next/no-img-element, react-hooks/exhaustive-deps, @typescript-eslint/no-unused-vars */
"use client";

import { Fragment, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { BANQUES_MAROC, banquePourSelect } from "@/lib/banques-maroc";
import { ChampDateFr } from "@/components/ui/champ-date-fr";
import { ChampVille } from "@/components/ui/champ-ville";
import { dateLocaleIso } from "@/lib/date-locale";
import { assertChequePhotoFile, deleteChequePhoto, uploadChequePhoto } from "@/lib/cheque-photo";
import { createPortal } from "react-dom";
import { supabase } from "@/lib/supabase-browser";
import { formatMad } from "@/lib/catalogue-test";
import { objetModifie, peutAbandonner } from "@/lib/form-annulation";
import {
  decoderNotes,
  encoderNotes,
  metaFournisseur,
  normaliserTelephone,
  validerFournisseur,
} from "@/lib/contact-form";
import { CATEGORIES_BDD, libelleCategorie } from "@/modules/new-pos/core/categories";
import { marqueDe } from "@/modules/new-pos/core/catalogue-cascade";
import type { Produit } from "@/modules/new-pos/types";
// P0-B (mission ACHATS PRO V2) : mutualisation — cascade STOCK partagée,
// mapping produits réel, règles financières canoniques (une seule source).
import { marquesPour, modelesPour, produitsPour } from "@/lib/cascade-stock";
import { produitBrutVersCatalogue } from "@/lib/produit-catalogue";
import { round2, totalHT, totalTTC, totalTTCFromPrixNet } from "@/lib/achats-totaux";
import { construireRapprochement, resumerRapprochement } from "@/lib/achats-rapprochement";
import { ModaleAction, ModaleMotif } from "@/components/achats/modales-achats";
import { usePagination, BarrePagination } from "@/components/achats/pagination-achats";

/**
 * Fournisseurs — §5 du cahier des charges.
 * - Liste réelle avec solde dû (balance_due).
 * - Fiche détaillée : commandes d'achat (purchase_orders), statuts, montants.
 * - Réception d’une commande qui incrémente réellement le stock.
 */

type Fournisseur = {
  id: string;
  name: string;
  contact_name: string | null;
  phone: string | null;
  email: string | null;
  notes: string | null;
  balance_due: number;
};

type Commande = {
  id: string;
  reference: string;
  status: string;
  ordered_at: string;
  expected_at: string | null;
  received_at: string | null;
  total_amount: number;
  paid_amount: number;
  order_kind?: string | null;
};

type FactureF = { id: string; number: string; invoice_date: string; due_date: string | null; total: number; paid_amount: number; status: string; purchase_order_id: string | null; delivery_note_id?: string | null; reception_id?: string | null };
type RetourF = { id: string; reference: string; reason: string; total_amount: number; status: string; created_at: string; purchase_order_id: string | null; linked_bl_id?: string | null; linked_reception_id?: string | null };
type BL = { id: string; internal_reference: string; supplier_reference: string | null; document_date: string | null; status: string; purchase_order_id: string | null };
type SupplierDoc = { id: string; document_type: string; related_id: string | null; file_name: string; storage_bucket: string; storage_path: string; mime_type: string | null; size_bytes: number | null; created_at: string; uploaded_by?: string | null; archive_le?: string | null; archive_par?: string | null; archive_motif?: string | null };
type Reception = { id: string; received_at: string; status: string; delivery_note_id: string | null; purchase_order_id: string | null; received_by: string | null; annulation_de_reception_id?: string | null; motif_annulation?: string | null };
type Avoir = { id: string; number: string; credit_date: string; amount_ht: number; vat_amount: number; amount_ttc: number; amount_used: number; amount_refunded?: number; status: string; supplier_return_id: string | null; supplier_invoice_id: string | null };
type BcItem = { id: string; label: string; quantity: number; received_quantity: number; unit_price: number; product_id: string | null; discount_pct?: number | string | null; tva_pct?: number | string | null };

type DoublonFournisseur = {
  id: string;
  name: string | null;
  contact_name: string | null;
  phone: string | null;
  email: string | null;
  balance_due: number | null;
};

type FormFournisseur = {
  name: string;
  contact: string;
  phone: string;
  email: string;
  category: string;
  ice: string;
  rc: string;
  address: string;
  city: string;
  conditions: string;
  delai: string;
  notes: string;
};

const FORM_FOURNISSEUR_VIDE: FormFournisseur = {
  name: "",
  contact: "",
  phone: "",
  email: "",
  category: "Pièces détachées",
  ice: "",
  rc: "",
  address: "",
  city: "",
  conditions: "",
  delai: "",
  notes: "",
};

const CATEGORIES_FOURNISSEUR = [
  "Pièces détachées",
  "Pneumatiques",
  "Lubrifiants",
  "Accessoires",
  "Carrosserie",
  "Main-d’œuvre / sous-traitance",
  "Consommables",
  "Autre",
];

function metaFournisseurDe(f: Fournisseur): Record<string, string> {
  return decoderNotes(f.notes).meta;
}

const STATUTS_PO: Record<string, { label: string; classe: string }> = {
  draft: { label: "Brouillon", classe: "bg-[#344440] text-[#DFE7E2]" },
  sent: { label: "Commandée", classe: "bg-[#8FB59B]/15 text-[#DFE7E2]" },
  ordered: { label: "Commandée", classe: "bg-[#8FB59B]/15 text-[#DFE7E2]" },
  partially_received: { label: "Réception partielle", classe: "bg-[#8FB59B]/20 text-[#DFE7E2]" },
  partial: { label: "Réception partielle", classe: "bg-[#8FB59B]/20 text-[#DFE7E2]" },
  received: { label: "Reçue", classe: "bg-[#5D9E7F]/15 text-[#7FBF9E]" },
  cancelled: { label: "Annulée", classe: "bg-[#C5716B]/15 text-[#C5716B]" },
};

/* --- P1-A : rapprochement à trois pièces (src/lib/achats-rapprochement) --- */
type RappelItemPo = { id: string; purchase_order_id: string; product_id: string | null; label: string; quantity: number; unit_price: number; discount_pct?: number | string | null; tva_pct?: number | string | null };
type RappelItemRec = { reception_id: string; purchase_order_item_id: string | null; product_id: string | null; quantity_received: number };
type RappelItemFac = { invoice_id: string; product_id: string | null; label: string; quantity: number; unit_price: number; discount_pct?: number | string | null; tva_amount?: number | string | null; ttc_amount?: number | string | null };
type RappelItemRet = { return_id: string; product_id: string | null; quantity: number };
type RappelData = { po: RappelItemPo[]; rec: RappelItemRec[]; fac: RappelItemFac[]; ret: RappelItemRet[] };

const RAPPROCHEMENT_STYLES: Record<string, { label: string; classe: string }> = {
  conforme: { label: "Conforme", classe: "bg-[#5D9E7F]/15 text-[#7FBF9E]" },
  ecart: { label: "Écart", classe: "bg-[#C5716B]/15 text-[#C5716B]" },
  en_cours: { label: "En cours", classe: "bg-[#8FB59B]/15 text-[#DFE7E2]" },
  annulee: { label: "Annulée", classe: "bg-[#344440] text-[#A7B7A8]" }
};
const RAPPROCHEMENT_RELEMENT: Record<string, string> = {
  a_payer: "À payer", partiellement_payee: "Partiellement réglée", payee: "Réglée", contestee: "Contestée", annulee: "Annulée"
};
const RAPPROCHEMENT_ECARTS: Record<string, string> = {
  quantite_recue_sup: "Quantité reçue > commandée",
  quantite_recu_inf: "Quantité reçue < commandée",
  quantite_facturee_sup: "Quantité facturée > reçue",
  quantite_facturee_inf: "Facture partielle / manquante",
  prix: "Prix unitaire",
  remise: "Remise",
  tva: "TVA",
  retour_excessif: "Retour excessif",
  total_ttc: "Total TTC inexpliqué"
};
const RAPPROCHEMENT_ORIGINES: Record<string, string> = { bc: "BC", reception: "Réception", facture: "Facture", retour: "Retour" };

/* P1-C : pagination serveur de la liste fournisseurs (volume non borné). */
const PAGE_TAILLE_FOURNISSEURS = 25;
type TriFournisseurs = "name_asc" | "name_desc" | "balance_desc" | "created_desc";

/* P1-D : KPI achats — agrégats RÉELS de l'établissement (RLS), aucun compteur
 * statique. Sources : purchase_orders (counts), supplier_invoices(+items TVA),
 * supplier_credit_notes, supplier_returns. Cohérence avec les listes détaillées
 * garantie par l'origine commune des données (mêmes tables, même RLS). */
type KpiAchats = {
  fournisseurs: number;
  commandesEnCours: number;
  receptionsEnRetard: number;
  facturesAtraiter: number;
  facturesEnRetard: number;
  ttcFacture: number;
  htFacture: number;
  paye: number;
  resteDu: number;
  avoirsDisponibles: number;
  retoursEnCours: number;
  ecartsTtc: number;
};


export function FournisseursModule() {
  const [fournisseurs, setFournisseurs] = useState<Fournisseur[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [recherche, setRecherche] = useState("");
  // P1-C : pagination/tri serveur de la liste fournisseurs.
  const [pageFournisseurs, setPageFournisseurs] = useState(1);
  const [totalFournisseurs, setTotalFournisseurs] = useState(0);
  const [triFournisseurs, setTriFournisseurs] = useState<TriFournisseurs>("name_asc");
  const premierChargementFournisseurs = useRef(true);
  const [ouvert, setOuvert] = useState(false);
  const [erreurs, setErreurs] = useState<string[]>([]);
  const [form, setForm] = useState<FormFournisseur>(FORM_FOURNISSEUR_VIDE);

  const [selection, setSelection] = useState<Fournisseur | null>(null);
  const [commandes, setCommandes] = useState<Commande[]>([]);
  const [facturesF, setFacturesF] = useState<FactureF[]>([]);
  const [retoursF, setRetoursF] = useState<RetourF[]>([]);
  const [avoirs, setAvoirs] = useState<Avoir[]>([]);
  const [bls, setBls] = useState<BL[]>([]);
  const [docs, setDocs] = useState<SupplierDoc[]>([]);
  // DOIT précéder pgDocs (plus bas) : le filtre docs.filter(d => voirArchives ? …)
  // est évalué immédiatement — une déclaration après provoquerait une erreur
  // TDZ (« Cannot access 'voirArchives' before initialization ») dès qu'un
  // fournisseur possède au moins un document (bug détecté par la validation
  // navigateur Playwright, revue finale P1).
  const [voirArchives, setVoirArchives] = useState(false);
  const [docPreview, setDocPreview] = useState<{name:string; url:string; mime:string} | null>(null);
  const [docBusy, setDocBusy] = useState<string | null>(null);

  const [docFile, setDocFile] = useState<File|null>(null);
  const [docType, setDocType] = useState<'bon_livraison'|'retour'|'avoir'|'facture'|'autre'>('autre');
  const [receptions, setReceptions] = useState<Reception[]>([]);
  const [ongletFiche, setOngletFiche] = useState<"informations"|"commandes"|"bl"|"receptions"|"factures"|"retours"|"historique"|"documents">("commandes");
  const [chargementFiche, setChargementFiche] = useState(false);
  const [traitement, setTraitement] = useState<string | null>(null);
  type BcLine = { label: string; quantity: string; unit_price: string; discount_pct: string; tva_pct: string; product_id: string | null; kind: 'product'|'service'; search: string; typeCat: string; marque: string; modele: string };
  const emptyBcLine = (): BcLine => ({ label: "", quantity: "1", unit_price: "0", discount_pct: "0", tva_pct: "20", product_id: null, kind: 'product', search: '', typeCat: '', marque: '', modele: '' });
  const [bcForm, setBcForm] = useState({ reference: "", ordered_at: "", expected_at: "", notes: "", total_amount: "" });
  const [cdForm, setCdForm] = useState({ reference: "", ordered_at: "", expected_at: "", source_channel: "telephone", ordered_by_name: "", notes: "", total_amount: "" });
  const [cdLines, setCdLines] = useState<BcLine[]>([emptyBcLine()]);
  const [showCdForm, setShowCdForm] = useState(false);
  const [bcLines, setBcLines] = useState<BcLine[]>([emptyBcLine()]);
  const [catalogProducts, setCatalogProducts] = useState<Produit[]>([]);
  // P1-D : KPI RÉELS de l'établissement (agrégats au chargement — voir charger()).
  const [kpi, setKpi] = useState<KpiAchats | null>(null);

  type BlLine = { label: string; quantity_delivered: string; quantity_accepted: string; quantity_refused: string; unit_price: string; tva_pct: string; anomaly: string; product_id?: string | null; purchase_order_item_id?: string | null; kind?: 'product'|'service'; typeCat?: string; marque?: string; modele?: string; search?: string };
  const emptyBlLine = (): BlLine => ({ label: "", quantity_delivered: "1", quantity_accepted: "1", quantity_refused: "0", unit_price: "0", tva_pct: "0", anomaly: "", product_id: null, purchase_order_item_id: null, kind: 'product', typeCat: '', marque: '', modele: '' });
  const [blForm, setBlForm] = useState({ supplier_reference: "", document_date: "", purchase_order_id: "", notes: "", barcode: "", document_name: "" });
  const [blLines, setBlLines] = useState<BlLine[]>([emptyBlLine()]);
  const [blFile, setBlFile] = useState<File | null>(null);
  const [showBlForm, setShowBlForm] = useState(false);
  const [showBcForm, setShowBcForm] = useState(false);
  // Sélecteur de fournisseur générique pour les 6 actions Manager depuis la page principale.
  const [actionPickFor, setActionPickFor] = useState<null | 'bc' | 'cd' | 'bl' | 'retour' | 'avoir'>(null);
  const [showAvoirForm, setShowAvoirForm] = useState(false);
  const [showRetourForm, setShowRetourForm] = useState(false);
  const [showFactureForm, setShowFactureForm] = useState(false);
  const [factureForm, setFactureForm] = useState({ number: "", invoice_date: dateLocaleIso(), due_date: "", total: "", paid_amount: "0", status: "a_payer", purchase_order_id: "", delivery_note_id: "", reception_id: "" });
  type FactureLine = { label: string; quantity: string; unit_price: string; discount_pct: string; tva_pct: string; product_id: string | null; kind: 'product'|'service'; typeCat: string; marque: string; modele: string; search: string };
  const emptyFactureLine = (): FactureLine => ({ label: "", quantity: "1", unit_price: "0", discount_pct: "0", tva_pct: "20", product_id: null, kind: 'product', typeCat: '', marque: '', modele: '', search: '' });
  const [factureLines, setFactureLines] = useState<FactureLine[]>([emptyFactureLine()]);
  const [factureReceptions, setFactureReceptions] = useState<string[]>([]);
  type RetourLine = { label: string; quantity: string; unit_price: string; discount_pct: string; tva_pct: string; product_id: string | null; kind: 'product'|'service'; typeCat: string; marque: string; modele: string; search: string };
  const emptyRetourLine = (): RetourLine => ({ label: "", quantity: "1", unit_price: "0", discount_pct: "0", tva_pct: "20", product_id: null, kind: 'product', typeCat: '', marque: '', modele: '', search: '' });
  const [retourLines, setRetourLines] = useState<RetourLine[]>([emptyRetourLine()]);
  const catalogue = catalogProducts;

  // Cascade STOCK MUTUALISÉE (P0-B) : marquesPour/modelesPour/produitsPour
  // proviennent de src/lib/cascade-stock.ts (source unique, testée). Les appels
  // passent désormais le catalogue en paramètre : marquesPour(cat, catalogue).

  /**
   * Cascade STOCK 4 niveaux : TYPE → MARQUE → MODÈLE/DÉSIGNATION → PRODUIT RÉEL.
   * Utilise EXCLUSIVEMENT le catalogue STOCK unique de l'établissement (aucun
   * catalogue parallèle, aucun produit fictif). Partagée par les formulaires
   * BC, commande directe et édition de lignes BC.
   */
  function ChampCascadeStock({ line, onPatch }: {
    line: { typeCat?: string; marque?: string; modele?: string; product_id?: string | null; label?: string };
    onPatch: (patch: { typeCat?: string; marque?: string; modele?: string; product_id?: string | null; label?: string; unit_price?: string; tva_pct?: string }) => void;
  }) {
    const typeCat = line.typeCat || '';
    const marque = line.marque || '';
    const modele = line.modele || '';
    return (
      <div className="space-y-1">
        <select aria-label="TYPE" className="champ" value={typeCat} onChange={e => onPatch({ typeCat: e.target.value, marque: '', modele: '', product_id: null })}>
          <option value="">TYPE (catégorie STOCK)</option>
          {CATEGORIES_BDD.map(c => <option key={c} value={c}>{libelleCategorie(c)}</option>)}
        </select>
        {typeCat && (
          <select aria-label="MARQUE" className="champ" value={marque} onChange={e => onPatch({ marque: e.target.value, modele: '', product_id: null })}>
            <option value="">MARQUE</option>
            {marquesPour(typeCat, catalogue).map(m => <option key={m} value={m}>{m}</option>)}
          </select>
        )}
        {marque && (
          <>
            <select aria-label="MODÈLE" className="champ" value={modele} onChange={e => {
              const m = e.target.value;
              const found = produitsPour(typeCat, marque, m, catalogue)[0] ?? null;
              // P0-B : pré-remplissage PRIX D'ACHAT RÉEL + TVA RÉELLE du produit
              // (colonnes purchase_price/tax_rate du catalogue STOCK — plus de
              // 0 ni de 20 artificiels quand une donnée réelle existe).
              onPatch({ modele: m, product_id: found?.id ?? null, label: found ? found.nom : line.label, ...(found ? { unit_price: String(found.prixUnitaireCent / 100), tva_pct: String(found.tauxTva) } : {}) });
            }}>
              <option value="">MODÈLE / DÉSIGNATION</option>
              {modelesPour(typeCat, marque, catalogue).map(m => <option key={m} value={m}>{m}</option>)}
            </select>
            <select aria-label="PRODUIT RÉEL" className="champ" value={line.product_id || ''} disabled={!modele} onChange={e => {
              const pid = e.target.value || null;
              const p = catalogue.find(x => x.id === pid);
              onPatch({ product_id: pid, label: p ? p.nom : line.label, ...(p ? { unit_price: String(p.prixUnitaireCent / 100), tva_pct: String(p.tauxTva) } : {}) });
            }}>
              <option value="">PRODUIT RÉEL</option>
              {produitsPour(typeCat, marque, modele, catalogue).map(p => (
                <option key={p.id} value={p.id}>{p.nom}{p.reference ? ` (${p.reference})` : ''}{p.codeBarres ? ` · ${p.codeBarres}` : ''}</option>
              ))}
            </select>
          </>
        )}
        {line.product_id
          ? <p className="text-[10px] text-[#7FBF9E]">Lié: {catalogue.find(p => p.id === line.product_id)?.nom}</p>
          : <p className="text-[10px] text-[#C5716B]">Produit catalogue réel obligatoire (stock).</p>}
      </div>
    );
  }
  const [avoirForm, setAvoirForm] = useState({ number: "", credit_date: "", amount_ht: "", vat_amount: "", amount_ttc: "", amount_used: "0", status: "en_attente", notes: "", supplier_return_id: "" });
  const [retourForm, setRetourForm] = useState({ reference: "", reason: "", total_amount: "", status: "en_attente", linked_document_type: "", linked_document_id: "" });
  const [bcDetail, setBcDetail] = useState<{ commande: Commande; items: BcItem[] } | null>(null);
  const [loadingBc, setLoadingBc] = useState(false);
  const [bcEditMode, setBcEditMode] = useState(false);
  const [bcEditLines, setBcEditLines] = useState<{ id?: string; label: string; quantity: string; unit_price: string; product_id?: string | null; discount_pct?: string; tva_pct?: string; typeCat?: string; marque?: string; modele?: string }[]>([]);
  const [recepLines, setRecepLines] = useState<{ purchase_order_item_id: string; delivery_note_item_id?: string | null; label: string; ordered: number; already: number; accepted: string; refused: string; damaged: string; comment: string }[]>([]);
  const [showRecepDetail, setShowRecepDetail] = useState(false);
  const [recepBl, setRecepBl] = useState<{ id: string; internal_reference: string } | null>(null);

  // --- Handlers de cascade TYPE → MARQUE → MODÈLE → PRODUIT pour factures ---
  function handleFactureKindChange(e: React.ChangeEvent<HTMLSelectElement>, idx: number) {
    const kind = e.target.value as 'product' | 'service';
    setFactureLines(factureLines.map((x, i) =>
      i === idx ? { ...x, kind, product_id: kind === 'service' ? null : x.product_id, typeCat: kind === 'service' ? '' : x.typeCat, marque: kind === 'service' ? '' : x.marque, modele: kind === 'service' ? '' : x.modele, search: '' } : x
    ));
  }
  function handleFactureTypeCatChange(e: React.ChangeEvent<HTMLSelectElement>, idx: number) {
    setFactureLines(factureLines.map((x, i) => i === idx ? { ...x, typeCat: e.target.value, marque: '', modele: '', product_id: null, label: '' } : x));
  }
  function handleFactureMarqueChange(e: React.ChangeEvent<HTMLSelectElement>, idx: number) {
    setFactureLines(factureLines.map((x, i) => i === idx ? { ...x, marque: e.target.value, modele: '', product_id: null, label: '' } : x));
  }
  function handleFactureModeleChange(e: React.ChangeEvent<HTMLSelectElement>, idx: number) {
    const modele = e.target.value;
    const line = factureLines[idx];
    const found = catalogue.find(p => (!line.typeCat || p.categorie === line.typeCat) && marqueDe({ marque: p.marque }) === line.marque && p.nom === modele);
    setFactureLines(factureLines.map((x, i) => i === idx ? { ...x, modele, product_id: found?.id ?? null, label: found?.nom ?? x.label, ...(found ? { unit_price: String(found.prixUnitaireCent / 100), tva_pct: String(found.tauxTva) } : {}), search: '' } : x));
  }
  function handleFactureProduitChange(e: React.ChangeEvent<HTMLSelectElement>, idx: number) {
    const pid = e.target.value || null;
    const found = pid ? catalogue.find(p => p.id === pid) : null;
    setFactureLines(factureLines.map((x, i) => i === idx ? { ...x, product_id: pid, label: found?.nom ?? x.label, ...(found ? { unit_price: String(found.prixUnitaireCent / 100), tva_pct: String(found.tauxTva) } : {}) } : x));
  }
  function handleFactureLabelChange(e: React.ChangeEvent<HTMLInputElement>, idx: number) {
    setFactureLines(factureLines.map((x, i) => i === idx ? { ...x, label: e.target.value } : x));
  }
  function handleFactureQuantityChange(e: React.ChangeEvent<HTMLInputElement>, idx: number) {
    setFactureLines(factureLines.map((x, i) => i === idx ? { ...x, quantity: e.target.value } : x));
  }
  function handleFactureUnitPriceChange(e: React.ChangeEvent<HTMLInputElement>, idx: number) {
    setFactureLines(factureLines.map((x, i) => i === idx ? { ...x, unit_price: e.target.value } : x));
  }
  function handleFactureDiscountChange(e: React.ChangeEvent<HTMLInputElement>, idx: number) {
    setFactureLines(factureLines.map((x, i) => i === idx ? { ...x, discount_pct: e.target.value } : x));
  }
  function handleFactureTVAChange(e: React.ChangeEvent<HTMLInputElement>, idx: number) {
    setFactureLines(factureLines.map((x, i) => i === idx ? { ...x, tva_pct: e.target.value } : x));
  }
  function handleFactureLineResetService(e: React.ChangeEvent<HTMLInputElement>, idx: number) {
    setFactureLines(factureLines.map((x, i) => i === idx ? { ...x, label: e.target.value, product_id: null, typeCat: '', marque: '', modele: '', search: '' } : x));
  }

  // --- Handlers de cascade TYPE → MARQUE → MODÈLE → PRODUIT pour retours ---
  function handleRetourKindChange(e: React.ChangeEvent<HTMLSelectElement>, idx: number) {
    const kind = e.target.value as 'product' | 'service';
    setRetourLines(retourLines.map((x, i) =>
      i === idx ? { ...x, kind, product_id: kind === 'service' ? null : x.product_id, typeCat: kind === 'service' ? '' : x.typeCat, marque: kind === 'service' ? '' : x.marque, modele: kind === 'service' ? '' : x.modele, search: '' } : x
    ));
  }
  function handleRetourTypeCatChange(e: React.ChangeEvent<HTMLSelectElement>, idx: number) {
    setRetourLines(retourLines.map((x, i) => i === idx ? { ...x, typeCat: e.target.value, marque: '', modele: '', product_id: null, label: '' } : x));
  }
  function handleRetourMarqueChange(e: React.ChangeEvent<HTMLSelectElement>, idx: number) {
    setRetourLines(retourLines.map((x, i) => i === idx ? { ...x, marque: e.target.value, modele: '', product_id: null, label: '' } : x));
  }
  function handleRetourModeleChange(e: React.ChangeEvent<HTMLSelectElement>, idx: number) {
    const modele = e.target.value;
    const line = retourLines[idx];
    const found = catalogue.find(p => (!line.typeCat || p.categorie === line.typeCat) && marqueDe({ marque: p.marque }) === line.marque && p.nom === modele);
    setRetourLines(retourLines.map((x, i) => i === idx ? { ...x, modele, product_id: found?.id ?? null, label: found?.nom ?? x.label, ...(found ? { unit_price: String(found.prixUnitaireCent / 100), tva_pct: String(found.tauxTva) } : {}), search: '' } : x));
  }
  function handleRetourProduitChange(e: React.ChangeEvent<HTMLSelectElement>, idx: number) {
    const pid = e.target.value || null;
    const found = pid ? catalogue.find(p => p.id === pid) : null;
    setRetourLines(retourLines.map((x, i) => i === idx ? { ...x, product_id: pid, label: found?.nom ?? x.label, ...(found ? { unit_price: String(found.prixUnitaireCent / 100), tva_pct: String(found.tauxTva) } : {}) } : x));
  }
  function handleRetourLabelChange(e: React.ChangeEvent<HTMLInputElement>, idx: number) {
    setRetourLines(retourLines.map((x, i) => i === idx ? { ...x, label: e.target.value } : x));
  }
  function handleRetourQuantityChange(e: React.ChangeEvent<HTMLInputElement>, idx: number) {
    setRetourLines(retourLines.map((x, i) => i === idx ? { ...x, quantity: e.target.value } : x));
  }
  function handleRetourUnitPriceChange(e: React.ChangeEvent<HTMLInputElement>, idx: number) {
    setRetourLines(retourLines.map((x, i) => i === idx ? { ...x, unit_price: e.target.value } : x));
  }
  function handleRetourDiscountChange(e: React.ChangeEvent<HTMLInputElement>, idx: number) {
    setRetourLines(retourLines.map((x, i) => i === idx ? { ...x, discount_pct: e.target.value } : x));
  }
  function handleRetourTVAChange(e: React.ChangeEvent<HTMLInputElement>, idx: number) {
    setRetourLines(retourLines.map((x, i) => i === idx ? { ...x, tva_pct: e.target.value } : x));
  }
  function handleRetourLineResetService(e: React.ChangeEvent<HTMLInputElement>, idx: number) {
    setRetourLines(retourLines.map((x, i) => i === idx ? { ...x, label: e.target.value, product_id: null, typeCat: '', marque: '', modele: '', search: '' } : x));
  }

  /** P1-C : liste fournisseurs — pagination CÔTÉ SERVEUR (range + count PostgREST,
   *  RLS établissement), tri serveur, recherche serveur ilike sur colonnes réelles
   *  (name/contact_name/phone/email + ice/city/category — colonnes dédiées 0044/0094).
   *  Assainissement : virgules/%/parenthèses retirés du terme (syntaxe or()/ilike).
   *  Repli automatique : si les colonnes dédiées sont absentes, recherche réduite à
   *  name/contact/téléphone/email (aucun échec de liste). */
  async function chargerFournisseurs(qBrut: string, page: number, tri: TriFournisseurs) {
    if (!supabase) return;
    const sb = supabase;
    const q = qBrut.replace(/[,()%]/g, "").trim();
    const from = (page - 1) * PAGE_TAILLE_FOURNISSEURS;
    const construire = (colsRecherche: string[] | null) => {
      let query = sb.from("suppliers").select("id, name, contact_name, phone, email, notes, balance_due", { count: "exact" });
      if (colsRecherche && q) query = query.or(colsRecherche.map((c) => `${c}.ilike.%${q}%`).join(","));
      if (tri === "name_desc") query = query.order("name", { ascending: false });
      else if (tri === "balance_desc") query = query.order("balance_due", { ascending: false });
      else if (tri === "created_desc") query = query.order("created_at", { ascending: false });
      else query = query.order("name", { ascending: true });
      return query.range(from, from + PAGE_TAILLE_FOURNISSEURS - 1);
    };
    let res = await construire(["name", "contact_name", "phone", "email", "ice", "city", "category"]);
    if (res.error && (res.error.message ?? "").includes("does not exist")) {
      res = await construire(["name", "contact_name", "phone", "email"]);
    }
    if (res.error) {
      if (!(res.error.message ?? "").includes("does not exist")) setError(res.error.message);
    } else {
      setFournisseurs((res.data ?? []) as Fournisseur[]);
      setTotalFournisseurs(res.count ?? (res.data ?? []).length);
      setPageFournisseurs(page);
    }
  }

  async function charger() {
    if (!supabase) {
      setError("Supabase n’est pas configuré.");
      setLoading(false);
      return;
    }
    const aujourdhui = dateLocaleIso();
    const [prodRes, cntEnCours, cntRetard, facRes, itemsFacRes, avoirsRes, cntRetours, cntFournisseurs, bcRes] = await Promise.all([
      // P0-B : colonnes RÉELLES du catalogue STOCK (prix d'achat, TVA, stock, unité).
      supabase.from("products").select("id, name, sku, brand, barcode, category, manufacturer_ref, purchase_price, tax_rate, stock, unit").eq("is_active", true).order("name").limit(1000),
      // P1-D KPI — en-têtes/comptages légers uniquement (RLS = établissement courant).
      supabase.from("purchase_orders").select("id", { count: "exact", head: true }).in("status", ["draft", "sent", "partially_received"]),
      supabase.from("purchase_orders").select("id", { count: "exact", head: true }).in("status", ["sent", "partially_received"]).lt("expected_at", aujourdhui),
      supabase.from("supplier_invoices").select("id, total, paid_amount, status, due_date, purchase_order_id").limit(1000),
      supabase.from("supplier_invoice_items").select("invoice_id, tva_amount").limit(5000),
      supabase.from("supplier_credit_notes").select("amount_ttc, amount_used, amount_refunded, status").limit(1000),
      supabase.from("supplier_returns").select("id", { count: "exact", head: true }).in("status", ["en_attente", "expedie"]),
      supabase.from("suppliers").select("id", { count: "exact", head: true }),
      supabase.from("purchase_orders").select("id, total_amount, status").limit(1000),
    ]);
    if (!prodRes.error) {
      // Mapping MUTUALISÉ (src/lib/produit-catalogue) : prix d'achat réel, TVA
      // réelle, stock réel, barcode/unité réels — aucune valeur artificielle.
      setCatalogProducts((prodRes.data ?? []).map((p: any): Produit => produitBrutVersCatalogue(p)));
    }

    /* P1-D KPI — données RÉELLES uniquement, cohérentes avec les listes détaillées.
     * TTC facturé = Σ totaux factures non annulées ; HT = TTC − Σ TVA lignes ;
     * réglé = Σ paid_amount ; reste dû = max(0, TTC − réglé). Écarts TTC BC→factures :
     * nb de BC dont Σ facturé (liés par purchase_order_id, hors annulées) diffère du
     * total BC de ≥ 0,01 (le détail ligne à ligne, avec origine, vit dans l'onglet
     * « Historique » de chaque fiche — moteur P1-A src/lib/achats-rapprochement). */
    const factures = facRes.error ? [] : ((facRes.data ?? []) as Array<{ id: string; total: number | null; paid_amount: number | null; status: string; due_date: string | null; purchase_order_id: string | null }>);
    const facturesOk = factures.filter((f) => f.status !== "annulee");
    const tvaParInvoice = new Map<string, number>();
    if (!itemsFacRes.error) {
      for (const it of (itemsFacRes.data ?? []) as Array<{ invoice_id: string; tva_amount: number | null }>) {
        tvaParInvoice.set(it.invoice_id, (tvaParInvoice.get(it.invoice_id) ?? 0) + Number(it.tva_amount ?? 0));
      }
    }
    const ttcFacture = round2(facturesOk.reduce((acc, f) => acc + Number(f.total ?? 0), 0));
    const tvaFacture = round2(facturesOk.reduce((acc, f) => acc + (tvaParInvoice.get(f.id) ?? 0), 0));
    const paye = round2(facturesOk.reduce((acc, f) => acc + Number(f.paid_amount ?? 0), 0));
    const atraiter = facturesOk.filter((f) => f.status === "a_payer" || f.status === "partiellement_payee");
    const enRetard = atraiter.filter((f) => !!f.due_date && f.due_date < aujourdhui);
    const facturesParBc = new Map<string, number>();
    for (const f of facturesOk) {
      if (!f.purchase_order_id) continue;
      facturesParBc.set(f.purchase_order_id, (facturesParBc.get(f.purchase_order_id) ?? 0) + Number(f.total ?? 0));
    }
    let ecartsTtc = 0;
    if (!bcRes.error) {
      for (const bc of (bcRes.data ?? []) as Array<{ id: string; total_amount: number | null; status: string }>) {
        const fac = facturesParBc.get(bc.id);
        if (fac === undefined) continue;
        if (Math.abs(round2(fac) - round2(Number(bc.total_amount ?? 0))) >= 0.01) ecartsTtc++;
      }
    }
    const avoirsDispo = avoirsRes.error ? 0 : round2(
      ((avoirsRes.data ?? []) as Array<{ amount_ttc: number | null; amount_used: number | null; amount_refunded: number | null; status: string }>)
        .filter((a) => a.status === "valide" || a.status === "utilise_partiellement")
        .reduce((acc, a) => acc + Math.max(0, Number(a.amount_ttc ?? 0) - Number(a.amount_used ?? 0) - Number(a.amount_refunded ?? 0)), 0)
    );
    setKpi({
      fournisseurs: cntFournisseurs.error ? 0 : cntFournisseurs.count ?? 0,
      commandesEnCours: cntEnCours.error ? 0 : cntEnCours.count ?? 0,
      receptionsEnRetard: cntRetard.error ? 0 : cntRetard.count ?? 0,
      facturesAtraiter: atraiter.length,
      facturesEnRetard: enRetard.length,
      ttcFacture,
      htFacture: round2(ttcFacture - tvaFacture),
      paye,
      resteDu: round2(Math.max(0, ttcFacture - paye)),
      avoirsDisponibles: avoirsDispo,
      retoursEnCours: cntRetours.error ? 0 : cntRetours.count ?? 0,
      ecartsTtc
    });
    await chargerFournisseurs(recherche, 1, triFournisseurs);
    setLoading(false);
  }

  useEffect(() => {
    const timer = window.setTimeout(() => void charger(), 0);
    return () => window.clearTimeout(timer);
    // Rechargement initial unique.
  }, []);

  useEffect(() => {
    if (premierChargementFournisseurs.current) {
      premierChargementFournisseurs.current = false;
      return;
    }
    const timer = window.setTimeout(() => {
      void chargerFournisseurs(recherche, 1, triFournisseurs);
    }, 300);
    return () => window.clearTimeout(timer);
    // P1-C : rechargement SERVEUR (debounce 300 ms) sur recherche/tri — page 1.
  }, [recherche, triFournisseurs]);




  async function ouvrirFiche(fournisseur: Fournisseur) {
    if (!supabase) return;
    setSelection(fournisseur);
    setChargementFiche(true);
    setCommandes([]); setFacturesF([]); setRetoursF([]); setAvoirs([]); setBls([]); setReceptions([]); setDocs([]); setBcDetail(null); setDocPreview(null); setRecepBl(null); setSoldeF(null); setSuiviProduits(null); setBlDetail(null); setRecepDetail(null); setPaiements(null); setVoirArchives(false); setFacDetail(null); setRetDetail(null); setRappelData(null); setRappelErreur(null); setRappelDetailOuvert({});
    const [cmdRes, facRes, retRes, avRes, blRes, recRes, docRes] = await Promise.all([
      // order_kind requis (migration 0065) pour distinguer BC officiel et commande directe.
      supabase.from("purchase_orders").select("id, reference, status, ordered_at, expected_at, received_at, total_amount, paid_amount, order_kind").eq("supplier_id", fournisseur.id).order("ordered_at", { ascending: false }).limit(50),
      supabase.from("supplier_invoices").select("id, number, invoice_date, due_date, total, paid_amount, status, purchase_order_id").eq("supplier_id", fournisseur.id).order("invoice_date", { ascending: false }).limit(50),
      supabase.from("supplier_returns").select("id, reference, reason, total_amount, status, created_at, purchase_order_id, linked_bl_id, linked_reception_id").eq("supplier_id", fournisseur.id).order("created_at", { ascending: false }).limit(50),
      supabase.from("supplier_credit_notes").select("id, number, credit_date, amount_ht, vat_amount, amount_ttc, amount_used, status, supplier_return_id, supplier_invoice_id").eq("supplier_id", fournisseur.id).order("credit_date", { ascending: false }).limit(50),
      supabase.from("supplier_delivery_notes").select("id, internal_reference, supplier_reference, document_date, status, purchase_order_id").eq("supplier_id", fournisseur.id).order("created_at", { ascending: false }).limit(50),
      supabase.from("supplier_receptions").select("id, received_at, status, delivery_note_id, purchase_order_id, received_by, annulation_de_reception_id, motif_annulation").eq("supplier_id", fournisseur.id).order("received_at", { ascending: false }).limit(50),
      supabase.from("supplier_documents").select("id, document_type, related_id, file_name, storage_bucket, storage_path, mime_type, size_bytes, created_at, uploaded_by, archive_le, archive_par, archive_motif").eq("supplier_id", fournisseur.id).order("created_at", { ascending: false }).limit(100),
    ]);
    if (!cmdRes.error) setCommandes((cmdRes.data ?? []) as Commande[]);
    if (!facRes.error) setFacturesF((facRes.data ?? []) as FactureF[]);
    if (!retRes.error) setRetoursF((retRes.data ?? []) as RetourF[]);
    if (!avRes.error) setAvoirs((avRes.data ?? []) as Avoir[]);
    if (!blRes.error) setBls((blRes.data ?? []) as BL[]);

    let docsData: unknown = docRes.error ? null : (docRes.data ?? []);
    if (docRes.error && (docRes.error.message ?? "").includes("archive")) {
      // Migration 0082 non appliquée : reprise sans les colonnes d'archivage.
      const retry = await supabase.from("supplier_documents")
        .select("id, document_type, related_id, file_name, storage_bucket, storage_path, mime_type, size_bytes, created_at, uploaded_by")
        .eq("supplier_id", fournisseur.id).order("created_at", { ascending: false }).limit(100);
      if (!retry.error) docsData = retry.data ?? [];
    }
    if (docsData) setDocs(docsData as SupplierDoc[]);
    let recData: unknown = recRes.error ? null : (recRes.data ?? []);
    if (recRes.error && (recRes.error.message ?? "").includes("annulation")) {
      // Migration 0081 non appliquée : reprise sans les colonnes d'annulation.
      const retry = await supabase.from("supplier_receptions")
        .select("id, received_at, status, delivery_note_id, purchase_order_id, received_by")
        .eq("supplier_id", fournisseur.id).order("received_at", { ascending: false }).limit(50);
      if (!retry.error) recData = retry.data ?? [];
    }
    if (recData) setReceptions(recData as Reception[]);
    setChargementFiche(false);
    void chargerSoldeFournisseur(fournisseur); // best effort (migration 0076)
    void chargerPaiements(fournisseur);        // best effort (migration 0076)
    void chargerNomsProfils();                 // traçabilité auteurs (best effort)
  }

  async function recevoirCommandeDetaillee(commande: Commande) {
    if (!supabase || !selection) return;
    if (saving || traitement) return;
    setTraitement(commande.id); setError(null); setNotice(null);
    try {
      const lines = recepLines.map(l => ({
        purchase_order_item_id: l.purchase_order_item_id,
        delivery_note_item_id: l.delivery_note_item_id ?? null,
        accepted: Number(l.accepted || 0),
        refused: Number(l.refused || 0),
        damaged: Number(l.damaged || 0),
        comment: l.comment || null,
      })).filter(l => (l.accepted + l.refused) > 0);
      if (lines.length === 0) throw new Error("Aucune ligne à réceptionner (quantités acceptées/refusées à 0).");
      // Réception liée à un BL : chaque ligne traitée doit porter sa ligne BL.
      if (recepBl) {
        const sansLigneBl = lines.filter(l => !l.delivery_note_item_id);
        if (sansLigneBl.length > 0) throw new Error(`Réception via BL ${recepBl.internal_reference} : ligne(s) sans correspondance BL. Rechargez la réception via le BL.`);
      }
      // Validation client (le serveur revalide)
      for (const l of recepLines) {
        const remaining = Math.max(0, l.ordered - l.already);
        const a = Number(l.accepted||0), r = Number(l.refused||0), d = Number(l.damaged||0);
        if (a < 0 || r < 0 || d < 0) throw new Error(`Ligne "${l.label}": quantités négatives interdites.`);
        if (a + r > remaining) throw new Error(`Ligne "${l.label}": accepté+refusé (${a+r}) > restant (${remaining}).`);
        if ((a + r) > 0) {
          const src = (bcDetail?.items || []).find(it => it.id === l.purchase_order_item_id);
          if (!src?.product_id) throw new Error(`Ligne "${l.label}": produit catalogue non lié. Liez un produit avant réception (stock).`);
        }
      }
      const { data, error: rpcError } = await supabase.rpc("receive_purchase_order_v2", {
        p_purchase_order_id: commande.id,
        p_delivery_note_id: recepBl?.id ?? null,
        p_notes: recepBl ? `Réception détaillée via BL ${recepBl.internal_reference}` : "Réception détaillée (accepté/refusé)",
        p_lines: lines,
      });
      if (rpcError) {
        const msg = rpcError.message ?? "Réception impossible.";
        if (msg.includes("does not exist") || (msg.toLowerCase().includes("function") && msg.includes("receive_purchase_order_v2"))) {
          throw new Error("Réception détaillée bloquée : RPC receive_purchase_order_v2 indisponible (migration 0059 non appliquée). Aucune entrée stock effectuée.");
        }
        throw new Error(msg);
      }
      const res = (Array.isArray(data) ? data[0] : data) as { ok?: boolean; lines_received?: number } | null;
      if (!res?.ok) throw new Error("Réception non confirmée par le serveur. Aucune entrée stock appliquée.");
      setNotice(`Réception détaillée validée (${Number(res?.lines_received ?? 0)} ligne(s)). Seules les quantités acceptées ont augmenté le stock.`);
      setShowRecepDetail(false);
      setRecepBl(null);
      await ouvrirFiche(selection);
    } catch (e) { setError(e instanceof Error ? e.message : "Réception impossible. Aucune entrée stock appliquée."); }
    finally { setTraitement(null); }
  }

  /**
   * Ouvrir la réception détaillée depuis un BL (flux Commande → BL → Réception).
   * Le stock n'est touché qu'à la validation (RPC receive_purchase_order_v2),
   * uniquement pour les quantités acceptées et les lignes produits.
   */
  async function ouvrirReceptionDepuisBL(bl: BL) {
    if (!supabase || !selection) return;
    setError(null); setNotice(null);
    if (!bl.purchase_order_id) {
      setError(`BL ${bl.internal_reference} non lié à une commande : liez un BC ou une commande directe avant réception (le stock exige une commande validée).`);
      return;
    }
    try {
      const commande = commandes.find(c => c.id === bl.purchase_order_id);
      if (!commande) { setError("Commande associée au BL introuvable. Rechargez la fiche fournisseur."); return; }
      const { data, error } = await supabase.from("purchase_order_items").select("id,label,quantity,received_quantity,unit_price,product_id,discount_pct,tva_pct").eq("purchase_order_id", commande.id).order("id", { ascending: true });
      if (error) throw new Error(error.message);
      const items = (data ?? []) as BcItem[];
      const { data: blItemsData, error: blErr } = await supabase.from("supplier_delivery_note_items").select("id, product_id, label").eq("delivery_note_id", bl.id);
      if (blErr) {
        const msg = blErr.message ?? "";
        if (msg.includes("does not exist") || msg.includes("schema cache")) throw new Error("Réception BL bloquée : lignes BL indisponibles (migration 0059 non appliquée). Aucun mouvement de stock.");
        throw new Error(msg);
      }
      const blItems = (blItemsData ?? []) as Array<{ id: string; product_id: string | null; label: string }>;
      const usedBl = new Set<string>();
      const missing: string[] = [];
      const newRecepLines = items.map(it => {
        const remaining = Math.max(0, Number(it.quantity || 0) - Number(it.received_quantity || 0));
        let dniId: string | null = null;
        if (remaining > 0) {
          const dni = blItems.find(d => !usedBl.has(d.id) && (it.product_id ? d.product_id === it.product_id : (d.product_id == null && d.label === it.label)));
          if (dni) { dniId = dni.id; usedBl.add(dni.id); }
          else missing.push(it.label);
        }
        return { purchase_order_item_id: it.id, delivery_note_item_id: dniId, label: it.label, ordered: Number(it.quantity || 0), already: Number(it.received_quantity || 0), accepted: String(remaining), refused: "0", damaged: "0", comment: "" };
      });
      if (missing.length > 0) {
        throw new Error(`Ligne(s) à réceptionner absente(s) du BL ${bl.internal_reference} : ${missing.join(", ")}. Ajoutez-les au BL avant réception (chaque ligne reçue doit figurer sur le BL).`);
      }
      setBcDetail({ commande, items });
      setBcEditLines(items.map(it => {
        const p = it.product_id ? catalogue.find(x => x.id === it.product_id) : null;
        return { id: it.id, label: it.label, quantity: String(it.quantity), unit_price: String(it.unit_price), product_id: it.product_id, discount_pct: String(it.discount_pct ?? 0), tva_pct: String(it.tva_pct ?? 0), typeCat: p?.categorie ?? '', marque: p ? (marqueDe({ marque: p.marque }) || '') : '', modele: p?.nom ?? '' };
      }));
      setRecepLines(newRecepLines);
      setRecepBl({ id: bl.id, internal_reference: bl.internal_reference });
      setShowRecepDetail(true);
      setOngletFiche("commandes");
      setNotice(`Réception via BL ${bl.internal_reference} : saisissez les quantités acceptées/refusées, puis validez (RPC transactionnelle — seul l'accepté entre en stock).`);
    } catch (e) { setError(e instanceof Error ? e.message : "Ouverture de la réception BL impossible."); }
  }

  async function recevoirCommande(commande: Commande) {
    if (!supabase || !selection) return;
    if (saving || traitement) return; // anti double-soumission
    setTraitement(commande.id);
    setError(null);
    setNotice(null);
    try {
      // Garde: ligne stockable sans produit catalogue lié => blocage
      const { data: itemsCheck, error: itemsErr } = await supabase
        .from("purchase_order_items")
        .select("id,label,product_id,quantity,received_quantity")
        .eq("purchase_order_id", commande.id);
      if (itemsErr) throw new Error(itemsErr.message);
      const items = (itemsCheck ?? []) as Array<{id:string;label:string;product_id:string|null;quantity:number;received_quantity:number}>;
      const missing = items.find((it) => !it.product_id && Number(it.quantity||0) > Number(it.received_quantity||0));
      if (missing) throw new Error(`Réception bloquée: la ligne "${missing.label}" n'est liée à aucun produit catalogue. Liez un produit avant réception (stock).`);
      const lines = items
        .map((it) => {
          const remaining = Math.max(0, Number(it.quantity||0) - Number(it.received_quantity||0));
          return { purchase_order_item_id: it.id, accepted: remaining, refused: 0, damaged: 0, comment: null as string|null };
        })
        .filter((l) => l.accepted > 0);
      if (lines.length === 0) {
        setNotice(`Commande ${commande.reference} déjà reçue (aucun article en attente). Aucune double réception appliquée.`);
        await ouvrirFiche(selection);
        return;
      }
      // Réception transactionnelle côté DB via RPC v2 détaillée (pas de fallback v1).
      const { data, error: rpcError } = await supabase.rpc("receive_purchase_order_v2", {
        p_purchase_order_id: commande.id,
        p_delivery_note_id: null,
        p_notes: "Réception totale restante (RPC v2)",
        p_lines: lines,
      });
      if (rpcError) {
        const msg = rpcError.message ?? "Réception impossible.";
        throw new Error(msg);
      }
      const res = (Array.isArray(data) ? data[0] : data) as { ok?: boolean; lines_received?: number; po_status?: string } | null;
      const lignes = Number(res?.lines_received ?? 0);
      if (!res?.ok) throw new Error("Réception non confirmée par le serveur. Aucune entrée stock n'a été appliquée.");
      setNotice(
        lignes > 0
          ? `Commande ${commande.reference} reçue — ${lignes} ligne(s) réceptionnée(s). Stock/mouvements/statut mis à jour en une transaction.`
          : `Commande ${commande.reference} déjà reçue (aucun article en attente). Aucune double réception appliquée.`,
      );
      await ouvrirFiche(selection);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Réception impossible. Aucune entrée stock n'a été appliquée.");
    } finally {
      setTraitement(null);
    }
  }

  /** P1-B : confirmation par modale professionnelle (plus de confirm() natif). */
  function annulerCommande(c: Commande) {
    if (!supabase || !selection || saving || traitement) return;
    demanderConfirmation({
      titre: "Annuler la commande",
      message: `Annuler la commande ${c.reference} ?\n\nAnnulation impossible si la commande a déjà été (partiellement) réceptionnée — contrôle serveur conservé.`,
      libelleConfirmer: "Annuler la commande",
      danger: true,
      action: () => executerAnnulationCommande(c)
    });
  }
  async function executerAnnulationCommande(c: Commande): Promise<boolean> {
    if (!supabase || !selection) return false;
    if (saving || traitement) { setError("Une opération est déjà en cours. Réessayez."); return false; }
    setTraitement(c.id); setError(null); setNotice(null);
    try {
      // Protection : pas d'annulation si déjà réceptionnée / partielle reçue
      const { data: items } = await supabase.from("purchase_order_items").select("received_quantity").eq("purchase_order_id", c.id);
      const receivedQty = ((items ?? []) as Array<{received_quantity?: number|null}>).reduce((s: number, it) => s + Number(it.received_quantity || 0), 0);
      if (receivedQty > 0) throw new Error("Annulation interdite : commande déjà partiellement/totalement réceptionnée.");
      if (c.status === "received") throw new Error("Commande déjà reçue : annulation interdite.");
      const { error } = await supabase.from("purchase_orders").update({ status: "cancelled" }).eq("id", c.id).in("status", ["draft", "ordered", "sent"]);
      if (error) throw new Error(error.message);
      setNotice(`Commande ${c.reference} annulée.`);
      setBcDetail(null);
      await ouvrirFiche(selection);
    } catch (e) { setError(e instanceof Error ? e.message : "Annulation impossible."); return false; }
    finally { setTraitement(null); }
    return true;
  }

  async function marquerCommande() {
    if (!supabase || !bcDetail || !selection) return;
    if (saving || traitement) return;
    setTraitement(bcDetail.commande.id); setError(null); setNotice(null);
    try {
      const { error } = await supabase.from("purchase_orders").update({ status: "sent" }).eq("id", bcDetail.commande.id).eq("status", "draft");
      if (error) throw new Error(error.message);
      setNotice("BC marqué comme commandé.");
      await ouvrirFiche(selection);
      const upd = { ...bcDetail.commande, status: "sent" as const };
      setBcDetail({ ...bcDetail, commande: upd });
    } catch (e) { setError(e instanceof Error ? e.message : "Marquage impossible."); }
    finally { setTraitement(null); }
  }

  async function sauvegarderLignesBc() {
    if (!supabase || !bcDetail || !selection) return;
    if (saving || traitement) return;
    setSaving(true); setError(null); setNotice(null);
    try {
      const { data: profileRows } = await supabase.rpc("get_my_profile");
      const establishmentId = (profileRows as { establishment_id: string }[] | null)?.[0]?.establishment_id;
      if (!establishmentId) throw new Error("Établissement introuvable.");
      // Protection: pas de modif si déjà réceptionnée
      const { data: existing } = await supabase.from("purchase_order_items").select("received_quantity").eq("purchase_order_id", bcDetail.commande.id);
      const receivedQty = ((existing ?? []) as Array<{received_quantity?: number|null}>).reduce((s: number, it) => s + Number(it.received_quantity || 0), 0);
      if (receivedQty > 0) throw new Error("Modification interdite : commande déjà partiellement/totalement réceptionnée.");
      // stratégie simple: supprimer lignes existantes puis réinsérer (draft non réceptionné uniquement)
      const { error: delErr } = await supabase.from("purchase_order_items").delete().eq("purchase_order_id", bcDetail.commande.id).eq("received_quantity", 0);
      if (delErr) throw new Error(delErr.message);
      const valid = bcEditLines.filter(l => l.label.trim() && Number(l.quantity) > 0);
      for (const l of valid) {
        if (l.product_id && !catalogue.some(p => p.id === l.product_id)) {
          throw new Error(`Ligne "${l.label.trim()}" : produit hors catalogue STOCK de l'établissement.`);
        }
      }
      if (valid.length > 0) {
        // product_id réellement lié (cascade STOCK) — null = ligne service/frais (pas de stock).
        const payload = valid.map(l => ({ establishment_id: establishmentId, purchase_order_id: bcDetail.commande.id, product_id: l.product_id ?? null, label: l.label.trim(), quantity: Number(l.quantity||0), received_quantity: 0, unit_price: Number(l.unit_price||0), discount_pct: Number(l.discount_pct||0), tva_pct: Number(l.tva_pct||0) }));
        const { error: insErr } = await supabase.from("purchase_order_items").insert(payload);
        if (insErr) throw new Error(insErr.message);
      }
      // Recalcul CANONIQUE du total TTC (src/lib/achats-totaux) : PU saisi = net
      // unitaire (remise déjà incorporée, convention BC), TVA de ligne incluse,
      // arrondi par ligne — identique au calcul serveur (creer_bon_commande).
      const newTotal = totalTTCFromPrixNet(valid.map(l => ({ quantity: Number(l.quantity||0), unit_price: Number(l.unit_price||0), tva_pct: Number(l.tva_pct||0) })));
      await supabase.from("purchase_orders").update({ total_amount: newTotal }).eq("id", bcDetail.commande.id);
      setNotice("Lignes BC mises à jour.");
      setBcEditMode(false);
      await ouvrirBcDetail({ ...bcDetail.commande, total_amount: newTotal });
      await ouvrirFiche(selection);
    } catch (e) { setError(e instanceof Error ? e.message : "Modification lignes impossible."); }
    finally { setSaving(false); }
  }

  async function ouvrirBcDetail(c: Commande) {
    if (!supabase) return;
    setLoadingBc(true); setError(null); setBcEditMode(false);
    try {
      const { data, error } = await supabase.from("purchase_order_items").select("id,label,quantity,received_quantity,unit_price,product_id,discount_pct,tva_pct").eq("purchase_order_id", c.id).order("id", { ascending: true });
      if (error) throw new Error(error.message);
      const items = (data ?? []) as BcItem[];
      setBcDetail({ commande: c, items });
      setRecepBl(null);
      setBcEditLines(items.map(it => {
        const p = it.product_id ? catalogue.find(x => x.id === it.product_id) : null;
        return { id: it.id, label: it.label, quantity: String(it.quantity), unit_price: String(it.unit_price), product_id: it.product_id, discount_pct: String(it.discount_pct ?? 0), tva_pct: String(it.tva_pct ?? 0), typeCat: p?.categorie ?? '', marque: p ? (marqueDe({ marque: p.marque }) || '') : '', modele: p?.nom ?? '' };
      }));
      setRecepLines(items.map(it => {
        const remaining = Math.max(0, Number(it.quantity||0) - Number(it.received_quantity||0));
        return { purchase_order_item_id: it.id, label: it.label, ordered: Number(it.quantity||0), already: Number(it.received_quantity||0), accepted: String(remaining), refused: "0", damaged: "0", comment: "" };
      }));
      setShowRecepDetail(false);
    } catch (e) { setError(e instanceof Error ? e.message : "Chargement BC impossible."); }
    finally { setLoadingBc(false); }
  }

  function imprimerBc(detail: { commande: Commande; items: BcItem[] }) {
    const rows = detail.items.map(it => {
      const q=Number(it.quantity||0), r=Number(it.received_quantity||0), pu=Number(it.unit_price||0);
      const ht=q*pu; return `<tr><td>${it.label}</td><td style="text-align:right">${q}</td><td style="text-align:right">${pu.toFixed(2)}</td><td style="text-align:right">${ht.toFixed(2)}</td><td style="text-align:right">${r}</td><td style="text-align:right">${Math.max(0,q-r)}</td></tr>`;
    }).join("");
    const total = detail.items.reduce((s,it)=>s+Number(it.quantity||0)*Number(it.unit_price||0),0);
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>BC ${detail.commande.reference}</title>
      <style>body{font-family:Arial,sans-serif;padding:24px;color:#111}h1{margin:0 0 8px}table{width:100%;border-collapse:collapse;margin-top:16px}th,td{border:1px solid #ccc;padding:6px;font-size:12px}th{background:#f5f5f5;text-align:left}.meta{margin:4px 0;font-size:13px}</style></head>
      <body><h1>Bon de commande ${detail.commande.reference}</h1>
      <p class="meta">Fournisseur: ${selection?.name ?? "-"}</p>
      <p class="meta">Date: ${new Date(detail.commande.ordered_at).toLocaleDateString("fr-FR")}</p>
      <p class="meta">Statut: ${(STATUTS_PO[detail.commande.status]??STATUTS_PO.draft).label}</p>
      <table><thead><tr><th>Désignation</th><th>Qté</th><th>PU HT</th><th>Total HT</th><th>Reçu</th><th>Reste</th></tr></thead><tbody>${rows || '<tr><td colspan="6">Aucune ligne</td></tr>'}</tbody></table>
      <p style="margin-top:16px;font-weight:bold">Total HT: ${total.toFixed(2)} MAD</p>
      <script>window.onload=()=>{window.print();}</script></body></html>`;
    const w = window.open("", "_blank"); if (!w) return; w.document.write(html); w.document.close();
  }

  function calcBcTotals(lines: { quantity: string; unit_price: string; discount_pct: string; tva_pct: string }[]) {
    // Convention CANONIQUE (src/lib/achats-totaux, alignée sur creer_bon_commande
    // et compute_request_total) : arrondi PAR LIGNE, quantité/remise/TVA incluses.
    const mapped = lines.map(l => ({
      quantity: Number(l.quantity || 0), unit_price: Number(l.unit_price || 0),
      discount_pct: Number(l.discount_pct || 0), tva_pct: Number(l.tva_pct || 0)
    }));
    const ht = totalHT(mapped);
    const ttc = totalTTC(mapped);
    return { ht, tva: round2(ttc - ht), ttc };
  }

  /** True si l'erreur vient d'une RPC absente (migration non appliquée). */
  function rpcManquante(msg: string, fn: string): boolean {
    return msg.includes(fn) && (msg.includes("does not exist") || msg.includes("function") || msg.includes("schema cache"));
  }

  /** Vérifie que l'utilisateur connecté est Manager ou Super Admin. */
  async function requireManager(): Promise<boolean> {
    if (!supabase) return false;
    const { data: profileRows } = await supabase.rpc("get_my_profile");
    const role = (profileRows as { role?: string }[] | null)?.[0]?.role;
    if (role !== "manager" && role !== "saas_admin") {
      setError("Réservé au Manager. Vous n'avez pas les droits pour cette action.");
      return false;
    }
    return true;
  }

  async function creerBonCommande() {
    if (!supabase || !selection) return;
    if (saving || traitement) return;
    if (!(await requireManager())) return;
    setSaving(true); setError(null); setNotice(null);
    try {
      const validLines = bcLines.filter(l => l.label.trim() && Number(l.quantity) > 0);
      for (const l of validLines) {
        if (l.kind === 'product' && !l.product_id) {
          throw new Error(`Ligne produit "${l.label.trim()}" : sélectionnez un produit du catalogue (obligatoire pour mise à jour stock).`);
        }
        if (l.kind === 'service' && l.product_id) {
          throw new Error(`Ligne service/frais "${l.label.trim()}" : ne doit pas être liée à un produit stockable.`);
        }
      }
      const totals = calcBcTotals(validLines);
      // RPC transactionnelle (migration 0079) : entête + lignes réussissent
      // entièrement ou sont annulées entièrement — aucun document orphelin.
      const { data, error } = await supabase.rpc("creer_bon_commande", {
        p_supplier_id: selection.id,
        p_payload: {
          reference: bcForm.reference.trim(),
          ordered_at: bcForm.ordered_at || null,
          expected_at: bcForm.expected_at || null,
          notes: bcForm.notes || null,
          total_amount: bcForm.total_amount ? Number(bcForm.total_amount) : null,
          lines: validLines.map(l => ({
            label: l.label.trim(),
            kind: l.kind,
            product_id: l.kind === 'product' ? l.product_id : null,
            quantity: Number(l.quantity || 0),
            unit_price: Number(l.unit_price || 0),
            discount_pct: Number(l.discount_pct || 0),
            tva_pct: Number(l.tva_pct || 0),
          })),
        },
      });
      if (error) {
        const msg = error.message ?? "";
        if (msg.includes("creer_bon_commande") && (msg.includes("does not exist") || msg.includes("function"))) {
          throw new Error("Création BC bloquée : RPC creer_bon_commande indisponible (migration 0079 non appliquée). Aucun document créé.");
        }
        throw new Error(msg);
      }
      const res = data as { ok?: boolean; reference?: string; lines?: number; total?: number } | null;
      if (!res?.ok) throw new Error("Création BC non confirmée par le serveur. Aucun document créé.");
      setNotice(`Bon de commande ${res.reference} créé (${res.lines ?? 0} ligne(s), TTC ${Number(res.total ?? totals.ttc).toFixed(2)}).`);
      setBcForm({ reference: "", ordered_at: "", expected_at: "", notes: "", total_amount: "" });
      setBcLines([emptyBcLine()]);
      setShowBcForm(false);
      await ouvrirFiche(selection);
    } catch (e) { setError(e instanceof Error ? e.message : "Création BC impossible."); }
    finally { setSaving(false); }
  }

  async function creerCommandeDirecte() {
    if (!supabase || !selection) return;
    if (saving || traitement) return;
    if (!(await requireManager())) return;
    setSaving(true); setError(null); setNotice(null);
    try {
      const validLines = cdLines.filter(l => l.label.trim() && Number(l.quantity) > 0);
      for (const l of validLines) {
        if (l.kind === 'product' && !l.product_id) {
          throw new Error(`Ligne produit "${l.label.trim()}" : sélectionnez un produit du catalogue (obligatoire pour mise à jour stock).`);
        }
        if (l.kind === 'service' && l.product_id) {
          throw new Error(`Ligne service/frais "${l.label.trim()}" : ne doit pas être liée à un produit stockable.`);
        }
      }
      const totals = calcBcTotals(validLines);
      // RPC transactionnelle (migration 0079) — atomique, traçabilité créée_by.
      const { data, error } = await supabase.rpc("creer_commande_directe", {
        p_supplier_id: selection.id,
        p_payload: {
          reference: cdForm.reference.trim(),
          source_channel: cdForm.source_channel || "telephone",
          ordered_by_name: cdForm.ordered_by_name.trim(),
          ordered_at: cdForm.ordered_at || null,
          expected_at: cdForm.expected_at || null,
          notes: cdForm.notes || null,
          total_amount: cdForm.total_amount ? Number(cdForm.total_amount) : null,
          lines: validLines.map(l => ({
            label: l.label.trim(),
            kind: l.kind,
            product_id: l.kind === 'product' ? l.product_id : null,
            quantity: Number(l.quantity || 0),
            unit_price: Number(l.unit_price || 0),
            discount_pct: Number(l.discount_pct || 0),
            tva_pct: Number(l.tva_pct || 0),
          })),
        },
      });
      if (error) {
        const msg = error.message ?? "";
        if (rpcManquante(msg, "creer_commande_directe")) {
          throw new Error("Création bloquée : RPC creer_commande_directe indisponible (migration 0079 non appliquée). Aucun document créé.");
        }
        throw new Error(msg);
      }
      const res = data as { ok?: boolean; reference?: string; lines?: number; total?: number } | null;
      if (!res?.ok) throw new Error("Création non confirmée par le serveur. Aucun document créé.");
      setNotice(`Commande directe ${res.reference} créée (${res.lines ?? 0} ligne(s), TTC ${Number(res.total ?? totals.ttc).toFixed(2)}).`);
      setCdForm({ reference: "", ordered_at: "", expected_at: "", source_channel: "telephone", ordered_by_name: "", notes: "", total_amount: "" });
      setCdLines([emptyBcLine()]);
      setShowCdForm(false);
      await ouvrirFiche(selection);
    } catch (e) { setError(e instanceof Error ? e.message : "Création commande directe impossible."); }
    finally { setSaving(false); }
  }

  async function ajouterDocument() {
    if (!supabase || !selection || !docFile) return;
    if (saving || traitement) return;
    setSaving(true); setError(null); setNotice(null);
    try {
      const { data: profileRows } = await supabase.rpc("get_my_profile");
      const establishmentId = (profileRows as { establishment_id: string }[] | null)?.[0]?.establishment_id;
      if (!establishmentId) throw new Error("Établissement introuvable.");
      const safeName = docFile.name.replace(/[^a-zA-Z0-9._-]/g, "_");
      const path = `${establishmentId}/docs/${selection.id}/${Date.now()}-${safeName}`;
      const { error: upErr } = await supabase.storage.from("supplier-docs").upload(path, docFile, { upsert: false, contentType: docFile.type || undefined });
      if (upErr) throw new Error(`Téléversement refusé: ${upErr.message}`);
      const { data: userData } = await supabase.auth.getUser();
      const { error: insErr } = await supabase.from("supplier_documents").insert({ establishment_id: establishmentId, supplier_id: selection.id, document_type: docType, related_id: null, file_name: docFile.name, storage_bucket: "supplier-docs", storage_path: path, mime_type: docFile.type || null, size_bytes: docFile.size || null, uploaded_by: userData.user?.id ?? null });
      if (insErr) throw new Error(insErr.message);
      setNotice("Document ajouté (stockage privé).");
      setDocFile(null);
      await ouvrirFiche(selection);
    } catch (e) { setError(e instanceof Error ? e.message : "Ajout document impossible."); }
    finally { setSaving(false); }
  }

  async function ouvrirDocument(doc: SupplierDoc, mode: "ouvrir" | "telecharger" | "apercu") {
    if (!supabase) return;
    setDocBusy(doc.id + mode); setError(null);
    try {
      const { data, error } = await supabase.storage.from(doc.storage_bucket || "supplier-docs").createSignedUrl(doc.storage_path, 120);
      if (error || !data?.signedUrl) throw new Error(error?.message || "URL signée indisponible (fichier absent ou accès refusé).");
      if (mode === "apercu") {
        setDocPreview({ name: doc.file_name, url: data.signedUrl, mime: doc.mime_type || "" });
        return;
      }
      if (mode === "telecharger") {
        const a = document.createElement("a");
        a.href = data.signedUrl;
        a.download = doc.file_name || "document";
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        document.body.appendChild(a); a.click(); a.remove();
        return;
      }
      window.open(data.signedUrl, "_blank", "noopener,noreferrer");
    } catch (e) {
      setError(e instanceof Error ? `Document inaccessible: ${e.message}` : "Document inaccessible (URL expirée, fichier absent ou accès refusé).");
    } finally { setDocBusy(null); }
  }

  async function creerBonLivraison() {
    if (!supabase || !selection) return;
    if (saving || traitement) return;
    if (!(await requireManager())) return;
    setSaving(true); setError(null); setNotice(null);
    try {
      const valid = blLines.filter(l => l.label.trim());
      for (const l of valid) {
        if (l.kind === 'product' && !l.product_id) throw new Error(`Ligne BL "${l.label.trim()}" : sélectionnez un produit du catalogue STOCK.`);
        if (l.kind === 'service' && l.product_id) throw new Error(`Ligne BL "${l.label.trim()}" : un service/frais ne doit pas être lié à un produit stockable.`);
      }
      const noteParts = [blForm.notes || "", blForm.barcode ? `Code-barres/QR: ${blForm.barcode}` : "", blForm.document_name ? `Document: ${blForm.document_name}` : ""].filter(Boolean).join(" | ");
      // RPC transactionnelle (migration 0079) : entête + lignes + liaisons
      // commande (reliquat 0071) en une seule transaction — BL orphelin impossible.
      const { data, error } = await supabase.rpc("creer_bon_livraison", {
        p_supplier_id: selection.id,
        p_payload: {
          supplier_reference: blForm.supplier_reference,
          document_date: blForm.document_date || null,
          purchase_order_id: blForm.purchase_order_id || null,
          notes: noteParts || null,
          barcode: blForm.barcode || null,
          lines: valid.map(l => ({
            label: l.label.trim(),
            kind: l.kind ?? 'product',
            product_id: l.kind === 'service' ? null : (l.product_id ?? null),
            quantity_delivered: Number(l.quantity_delivered || 0),
            quantity_accepted: Number(l.quantity_accepted || 0),
            quantity_refused: Number(l.quantity_refused || 0),
            unit_price: Number(l.unit_price || 0),
            tva_pct: Number(l.tva_pct || 0),
            anomaly: l.anomaly || null,
          })),
        },
      });
      if (error) {
        const msg = error.message ?? "";
        if (rpcManquante(msg, "creer_bon_livraison")) {
          throw new Error("Création BL bloquée : RPC creer_bon_livraison indisponible (migrations 0059/0074/0079 non appliquées). Aucun document créé.");
        }
        throw new Error(msg);
      }
      const res = data as { ok?: boolean; id?: string; internal_reference?: string; lines?: number } | null;
      if (!res?.ok || !res.id) throw new Error("Création BL non confirmée par le serveur. Aucun document créé.");
      // Téléversement du document fournisseur (stockage privé, traçabilité
      // uploaded_by) — best effort : l'échec n'annule pas le BL créé.
      let docMsg = "";
      if (blFile) {
        const { data: profileRows } = await supabase.rpc("get_my_profile");
        const establishmentId = (profileRows as { establishment_id: string }[] | null)?.[0]?.establishment_id;
        const { data: userData } = await supabase.auth.getUser();
        if (establishmentId) {
          const safeName = blFile.name.replace(/[^a-zA-Z0-9._-]/g, "_");
          const path = `${establishmentId}/bl/${res.id}/${Date.now()}-${safeName}`;
          const { error: upErr } = await supabase.storage.from("supplier-docs").upload(path, blFile, { upsert: false, contentType: blFile.type || undefined });
          if (upErr) {
            docMsg = ` Document NON téléversé (bucket/policy Storage non prêt ou migration 0060 non appliquée): ${upErr.message}`;
          } else {
            await supabase.from("supplier_delivery_notes").update({ source_document_url: path }).eq("id", res.id);
            await supabase.from("supplier_documents").insert({ establishment_id: establishmentId, supplier_id: selection.id, document_type: "bon_livraison", related_id: res.id, file_name: blFile.name, storage_bucket: "supplier-docs", storage_path: path, mime_type: blFile.type || null, size_bytes: blFile.size || null, uploaded_by: userData.user?.id ?? null });
            docMsg = " Document téléversé (Storage).";
          }
        }
      }
      setNotice(`Bon de livraison ${res.internal_reference} enregistré (${res.lines ?? valid.length} ligne(s)).${docMsg}`);
      setBlForm({ supplier_reference: "", document_date: "", purchase_order_id: "", notes: "", barcode: "", document_name: "" });
      setBlLines([emptyBlLine()]);
      setBlFile(null);
      setShowBlForm(false);
      await ouvrirFiche(selection);
    } catch (e) { setError(e instanceof Error ? e.message : "Création BL impossible."); }
    finally { setSaving(false); }
  }

  async function creerRetourFournisseur() {
    if (!supabase || !selection) return;
    if (saving || traitement) return;
    if (!(await requireManager())) return;
    setSaving(true); setError(null); setNotice(null);
    try {
      const { data: profileRows } = await supabase.rpc("get_my_profile");
      const establishmentId = (profileRows as { establishment_id: string }[] | null)?.[0]?.establishment_id;
      if (!establishmentId) throw new Error("Établissement introuvable.");
      const valid = retourLines.filter(l => l.label.trim() && Number(l.quantity) > 0);
      for (const l of valid) {
        if (l.kind === 'product' && !l.product_id) throw new Error(`Ligne retour "${l.label.trim()}" : sélectionnez un produit du catalogue STOCK.`);
        if (l.kind === 'service' && l.product_id) throw new Error(`Ligne retour "${l.label.trim()}" : un service/frais ne doit pas être lié à un produit stockable.`);
      }
      // Contrôle serveur des quantités retournables : reçu - déjà retourné (validé)
      for (const l of valid) {
        if (l.kind === 'product' && l.product_id) {
          const { data: receivedRows } = await supabase.from("supplier_reception_items").select("quantity_received").eq("establishment_id", establishmentId).eq("product_id", l.product_id);
          const received = ((receivedRows ?? []) as Array<{quantity_received?: number|null}>).reduce((s, it) => s + Number(it.quantity_received || 0), 0);
          const { data: returnedRows } = await supabase.from("supplier_return_items").select("return_id, quantity").eq("establishment_id", establishmentId).eq("product_id", l.product_id);
          const { data: returnsStatus } = await supabase.from("supplier_returns").select("id, status").eq("establishment_id", establishmentId).eq("supplier_id", selection.id);
          const validReturnIds = new Set(((returnsStatus ?? []) as Array<{id:string;status:string}>).filter(r => r.status === 'valide').map(r => r.id));
          const alreadyReturned = ((returnedRows ?? []) as Array<{return_id:string;quantity:number}>).filter(r => validReturnIds.has(r.return_id)).reduce((s, it) => s + Number(it.quantity || 0), 0);
          const returnable = Math.max(0, received - alreadyReturned);
          if (Number(l.quantity || 0) > returnable) {
            throw new Error(`Ligne retour "${l.label.trim()}" : quantité demandée (${l.quantity}) dépasse le retournable (${returnable}) pour ce produit (reçu=${received}, déjà retourné=${alreadyReturned}).`);
          }
        }
      }
      const linkedBlId = retourForm.linked_document_type === 'bon_livraison' ? retourForm.linked_document_id || null : null;
      const linkedReceptionId = retourForm.linked_document_type === 'reception' ? retourForm.linked_document_id || null : null;
      // RPC transactionnelle (migration 0079) : entête + lignes + total TTC
      // calculé depuis les lignes — retour orphelin impossible, traçabilité
      // created_by. Le contrôle retournable reste revalidé serveur (0073).
      const { data, error } = await supabase.rpc("creer_retour_fournisseur", {
        p_supplier_id: selection.id,
        p_payload: {
          reference: retourForm.reference.trim(),
          reason: retourForm.reason || "",
          purchase_order_id: null,
          linked_bl_id: linkedBlId,
          linked_reception_id: linkedReceptionId,
          lines: valid.map(l => ({
            label: l.label.trim(),
            kind: l.kind ?? 'product',
            product_id: l.kind === 'service' ? null : (l.product_id ?? null),
            quantity: Number(l.quantity || 0),
            unit_price: Number(l.unit_price || 0),
            discount_pct: Number(l.discount_pct || 0),
            tva_pct: Number(l.tva_pct || 0),
          })),
        },
      });
      if (error) {
        const msg = error.message ?? "";
        if (rpcManquante(msg, "creer_retour_fournisseur")) {
          throw new Error("Création retour bloquée : RPC creer_retour_fournisseur indisponible (migrations 0020/0073/0079 non appliquées). Aucun document créé.");
        }
        throw new Error(msg);
      }
      const res = data as { ok?: boolean; reference?: string; lines?: number; total?: number } | null;
      if (!res?.ok) throw new Error("Création retour non confirmée par le serveur. Aucun document créé.");
      setNotice(`Retour ${res.reference} enregistré (${res.lines ?? valid.length} ligne(s), TTC ${Number(res.total ?? 0).toFixed(2)} calculé depuis les lignes). Aucune sortie stock automatique ; validation via RPC serveur uniquement.`);
      setRetourForm({ reference: "", reason: "", total_amount: "", status: "en_attente", linked_document_type: "", linked_document_id: "" }); setRetourLines([emptyRetourLine()]); setShowRetourForm(false);
      await ouvrirFiche(selection);
    } catch (e) { setError(e instanceof Error ? e.message : "Création retour impossible."); }
    finally { setSaving(false); }
  }

  function validerRetour(retourId: string, reference: string) {
    if (!supabase || !selection || saving || traitement) return;
    demanderConfirmation({
      titre: "Valider le retour",
      message: `Valider le retour ${reference} ?\n\nLa sortie stock sera appliquée côté serveur (transactionnelle, RPC validate_supplier_return) uniquement si la RPC est disponible.`,
      libelleConfirmer: "Valider le retour",
      action: () => executerValidationRetour(retourId, reference)
    });
  }
  async function executerValidationRetour(retourId: string, reference: string): Promise<boolean> {
    if (!supabase || !selection) return false;
    if (saving || traitement) { setError("Une opération est déjà en cours. Réessayez."); return false; }
    setTraitement(retourId); setError(null); setNotice(null);
    try {
      const { data, error } = await supabase.rpc("validate_supplier_return", { p_return_id: retourId });
      if (error) {
        const msg = error.message ?? "";
        if (msg.includes("does not exist") || msg.includes("schema cache")) {
          throw new Error("Validation retour bloquée : RPC validate_supplier_return indisponible (migration 0059/0060 non appliquée). Aucune sortie stock effectuée.");
        }
        throw new Error(msg);
      }
      const res = (Array.isArray(data) ? data[0] : data) as { ok?: boolean; moved_lines?: number; already_validated?: boolean } | null;
      if (!res?.ok) throw new Error("Validation retour non confirmée. Aucune sortie stock appliquée.");
      setNotice(res?.already_validated ? `Retour ${reference} déjà validé (aucun doublon).` : `Retour ${reference} validé. Sortie stock tracée (${Number(res?.moved_lines ?? 0)} ligne(s)).`);
      await ouvrirFiche(selection);
    } catch (e) { setError(e instanceof Error ? e.message : "Validation retour impossible."); return false; }
    finally { setTraitement(null); }
    return true;
  }

  /** P1-B : modale dédiée (montant + type d'opération) — remplace prompt() et
   *  l'anti-pattern confirm()-comme-sélecteur. Validation locale : 0 < montant ≤ solde. */
  function utiliserAvoir(a: Avoir) {
    if (!supabase || !selection || saving || traitement) return;
    setAvoirUsage({ avoir: a, montant: "", type: "utilisation", erreur: null });
  }
  async function executerUsageAvoir(avoirId: string, numero: string, montant: number, type: "utilisation" | "remboursement"): Promise<boolean> {
    if (!supabase || !selection) return false;
    if (saving || traitement) { setError("Une opération est déjà en cours. Réessayez."); return false; }
    setTraitement(avoirId); setError(null); setNotice(null);
    try {
      const { data, error } = await supabase.rpc("apply_supplier_credit_note_usage", { p_credit_note_id: avoirId, p_amount: montant, p_usage_type: type, p_supplier_invoice_id: null, p_note: null });
      if (error) {
        const msg = error.message ?? "";
        if (msg.includes("does not exist") || msg.includes("schema cache")) throw new Error("Usage avoir bloqué : RPC indisponible (migration 0060 non appliquée).");
        throw new Error(msg);
      }
      const res = (Array.isArray(data) ? data[0] : data) as { ok?: boolean; remaining?: number } | null;
      if (!res?.ok) throw new Error("Opération avoir non confirmée.");
      setNotice(`${type === "utilisation" ? "Utilisation" : "Remboursement"} enregistré sur ${numero}. Solde restant: ${Number(res?.remaining ?? 0).toFixed(2)} MAD.`);
      await ouvrirFiche(selection);
    } catch (e) { setError(e instanceof Error ? e.message : "Opération avoir impossible."); return false; }
    finally { setTraitement(null); }
    return true;
  }

  function validerAvoir(avoirId: string, numero: string) {
    if (!supabase || !selection || saving || traitement) return;
    demanderConfirmation({
      titre: "Valider l'avoir",
      message: `Valider l'avoir ${numero} ? Il deviendra utilisable pour paiement/remboursement.`,
      libelleConfirmer: "Valider l'avoir",
      action: () => executerValidationAvoir(avoirId, numero)
    });
  }
  async function executerValidationAvoir(avoirId: string, numero: string): Promise<boolean> {
    if (!supabase || !selection) return false;
    if (saving || traitement) { setError("Une opération est déjà en cours. Réessayez."); return false; }
    setTraitement(avoirId); setError(null); setNotice(null);
    try {
      const { data: profileRows } = await supabase.rpc("get_my_profile");
      const establishmentId = (profileRows as { establishment_id: string }[] | null)?.[0]?.establishment_id;
      if (!establishmentId) throw new Error("Établissement introuvable.");
      const { error } = await supabase.from("supplier_credit_notes").update({ status: "valide" }).eq("id", avoirId).eq("establishment_id", establishmentId).in("status", ["en_attente","recu"]);
      if (error) throw new Error(error.message);
      setNotice(`Avoir ${numero} validé.`);
      await ouvrirFiche(selection);
    } catch (e) { setError(e instanceof Error ? e.message : "Validation avoir impossible."); return false; }
    finally { setTraitement(null); }
    return true;
  }

  // ===========================================================================
  // Transitions de statut, paiements, rapprochement BL, détails et suivi
  // (décisions métier 1.1, 1.3, 1.8 et corrections §2)
  // ===========================================================================

  function changerStatutBL(bl: BL, statut: "controle" | "valide" | "refuse" | "annule") {
    if (!supabase || !selection || saving || traitement) return;
    const autorises = bl.status === "enregistre" ? ["controle", "valide", "refuse", "annule"]
      : bl.status === "controle" ? ["valide", "refuse", "annule"] : [];
    if (!autorises.includes(statut)) { setError(`Transition BL interdite : ${bl.status} → ${statut}.`); return; }
    demanderConfirmation({
      titre: "Changer le statut du BL",
      message: `Passer le BL ${bl.internal_reference} en statut « ${statut} » ?`,
      libelleConfirmer: `Passer en « ${statut} »`,
      danger: statut === "annule" || statut === "refuse",
      action: () => executerChangementStatutBL(bl, statut)
    });
  }
  async function executerChangementStatutBL(bl: BL, statut: "controle" | "valide" | "refuse" | "annule"): Promise<boolean> {
    if (!supabase || !selection) return false;
    if (saving || traitement) { setError("Une opération est déjà en cours. Réessayez."); return false; }
    setTraitement(bl.id); setError(null); setNotice(null);
    try {
      const { data: profileRows } = await supabase.rpc("get_my_profile");
      const establishmentId = (profileRows as { establishment_id: string }[] | null)?.[0]?.establishment_id;
      if (!establishmentId) throw new Error("Établissement introuvable.");
      const depuis = bl.status === "enregistre" ? ["enregistre"] : ["enregistre", "controle"];
      const { error } = await supabase.from("supplier_delivery_notes").update({ status: statut })
        .eq("id", bl.id).eq("establishment_id", establishmentId).in("status", depuis);
      if (error) throw new Error(error.message);
      setNotice(`BL ${bl.internal_reference} : statut « ${statut} ».`);
      await ouvrirFiche(selection);
    } catch (e) { setError(e instanceof Error ? e.message : "Transition BL impossible."); return false; }
    finally { setTraitement(null); }
    return true;
  }

  /**
   * Décision 1.1 : créer une COMMANDE DIRECTE de rapprochement depuis un BL
   * autonome (achat téléphonique). Aucun faux BC : la RPC 0079 crée une
   * véritable commande directe (order_kind 'commande_directe', canal
   * 'telephone', statut 'sent' — l'énumération po_status ne contient pas
   * 'ordered'), avec les produits STOCK réels du BL, puis relie le BL et ses
   * lignes. Le stock ne bouge que via la validation de réception (RPC v2,
   * Manager uniquement — décision 1.2).
   */
  function creerCommandeDirecteDepuisBL(bl: BL) {
    if (!supabase || !selection || saving || traitement) return;
    demanderConfirmation({
      titre: "Créer une commande directe de rapprochement",
      message: `Créer une COMMANDE DIRECTE de rapprochement depuis le BL ${bl.internal_reference} ?\n\nAucun faux BC ne sera créé : une véritable commande directe (achat téléphonique) sera enregistrée avec les produits STOCK réels du BL, puis reliée au BL. Le stock ne bouge qu'à la validation de la réception physique.`,
      libelleConfirmer: "Créer la commande directe",
      action: () => executerCreationCD(bl)
    });
  }
  async function executerCreationCD(bl: BL): Promise<boolean> {
    if (!supabase || !selection) return false;
    if (saving || traitement) { setError("Une opération est déjà en cours. Réessayez."); return false; }
    setTraitement(bl.id); setError(null); setNotice(null);
    try {
      const { data, error } = await supabase.rpc("creer_commande_directe_depuis_bl", { p_delivery_note_id: bl.id });
      if (error) {
        const msg = error.message ?? "";
        if (rpcManquante(msg, "creer_commande_directe_depuis_bl")) throw new Error("RPC creer_commande_directe_depuis_bl indisponible (migration 0079 non appliquée).");
        throw new Error(msg);
      }
      const res = data as { ok?: boolean; reference?: string; lines?: number } | null;
      if (!res?.ok) throw new Error("Création non confirmée par le serveur.");
      setNotice(`Commande directe ${res.reference} créée depuis le BL ${bl.internal_reference} (${res.lines ?? 0} ligne(s), statut « Commandée »). Utilisez ensuite « Réceptionner via BL ».`);
      await ouvrirFiche(selection);
    } catch (e) { setError(e instanceof Error ? e.message : "Création CD de rapprochement impossible."); return false; }
    finally { setTraitement(null); }
    return true;
  }

  /** Décision 1.3 : enregistrer un paiement (partiel ou total) sur une facture. */
  /** P1-B : modale dédiée (montant + mode SELECT aux valeurs CHECK de la base + référence). */
  function enregistrerPaiement(f: FactureF) {
    if (!supabase || !selection || saving || traitement) return;
    const reste = Math.max(0, Number(f.total || 0) - Number(f.paid_amount || 0));
    setPaiement({ facture: f, reste, montant: reste > 0 ? reste.toFixed(2) : "", mode: "virement", reference: "", erreur: null });
    setChequeFournisseur((prev) => {
      if (prev.photoPreviewUrl) URL.revokeObjectURL(prev.photoPreviewUrl);
      return {
        banque: "", numero: "", serie: "", titulaire: "", beneficiaire: selection.name ?? "",
        dateEmission: dateLocaleIso(), echeance: "", dateRemise: "", dateDebit: "",
        statut: "en_attente", photoFile: null, photoPreviewUrl: null, observations: "", analyseInfo: null, photoErreur: null,
      };
    });
    setChequeFournisseurModal(false);
  }
  async function executerPaiement(
    f: FactureF,
    montant: number,
    mode: string,
    refPaiement: string | null,
    chequeDetails?: typeof chequeFournisseur | null,
  ): Promise<boolean> {
    if (!supabase || !selection) return false;
    if (saving || traitement) { setError("Une opération est déjà en cours. Réessayez."); return false; }
    setTraitement(f.id); setError(null); setNotice(null);
    try {
      let res: { ok?: boolean; solde_restant?: number; already_recorded?: boolean } | null = null;

      if (mode === "cheque" && chequeDetails) {
        // Voie atomique prioritaire (RPC 0053) : paiement + chèque en une transaction.
        // La photo est d'abord envoyée dans le bucket PRIVÉ cheque-docs ; la base ne
        // reçoit que bucket/chemin/horodatage (jamais de data URL).
        // Aucun fallback silencieux : si upload ou RPC échoue, aucun succès n'est affiché.
        if (!chequeDetails.banque.trim() || !chequeDetails.numero.trim()) {
          throw new Error("Chèque fournisseur : banque et numéro sont obligatoires.");
        }
        if (chequeDetails.photoFile) assertChequePhotoFile(chequeDetails.photoFile);
        const { data: profileRows } = await supabase.rpc("get_my_profile");
        const establishmentId = (profileRows as { establishment_id?: string }[] | null)?.[0]?.establishment_id;
        if (!establishmentId) throw new Error("Établissement introuvable pour le stockage de la photo du chèque.");
        let uploaded: Awaited<ReturnType<typeof uploadChequePhoto>> | null = null;
        try {
          if (chequeDetails.photoFile) {
            uploaded = await uploadChequePhoto(chequeDetails.photoFile, establishmentId);
          }
          const { data, error } = await supabase.rpc("registrer_paiement_facture_avec_cheque", {
            p_invoice_id: f.id,
            p_amount: montant,
            p_payment_date: dateLocaleIso(),
            p_reference: refPaiement?.trim() || (chequeDetails.numero ? `CHQ ${chequeDetails.numero.trim()}` : null),
            p_cheque_bank: chequeDetails.banque.trim(),
            p_cheque_number: chequeDetails.numero.trim(),
            p_cheque_series: chequeDetails.serie.trim() || null,
            p_cheque_holder: chequeDetails.titulaire.trim() || null,
            p_cheque_beneficiary: chequeDetails.beneficiaire.trim() || selection.name || null,
            p_cheque_issue_date: chequeDetails.dateEmission || null,
            p_cheque_due_date: chequeDetails.echeance || null,
            p_cheque_status: chequeDetails.statut || "en_attente",
            p_cheque_photo_bucket: uploaded?.bucket ?? null,
            p_cheque_photo_path: uploaded?.storagePath ?? null,
            p_cheque_photo_captured_at: uploaded?.capturedAt ?? null,
            p_cheque_deposit_planned_date: chequeDetails.dateRemise || null,
            p_cheque_deposit_actual_date: chequeDetails.dateDebit || null,
            p_cheque_notes: chequeDetails.observations.trim() || null,
          });
          if (error) {
            const msg = error.message ?? "";
            if (rpcManquante(msg, "registrer_paiement_facture_avec_cheque") || /Could not find function|function .* does not exist|schema cache/i.test(msg)) {
              throw new Error("Paiement par chèque indisponible : RPC atomique 0053 non déployé. Appliquez `supabase/migrations/0053_supplier_payment_cheque_atomic_PREPARED_NOT_APPLIED.sql` (STAGING) puis réessayez. Aucun paiement enregistré.");
            }
            throw new Error(msg);
          }
          res = data as { ok?: boolean; solde_restant?: number; already_recorded?: boolean } | null;
          if (!res?.ok) throw new Error("Paiement non confirmé par le serveur.");
        } catch (e) {
          // Nettoyage orphelin : si la transaction a échoué après upload, on retire l'objet.
          if (uploaded) await deleteChequePhoto(uploaded.storagePath, uploaded.bucket);
          throw e;
        }
        const msgAlready = res.already_recorded ? " (idempotent : chèque déjà enregistré)" : "";
        setNotice(`Paiement de ${montant.toFixed(2)} MAD enregistré sur ${f.number}. Solde restant : ${Number(res.solde_restant ?? 0).toFixed(2)} MAD.${msgAlready}`);
        // Succès transactionnel : l'aperçu local n'est plus utile.
        setChequeFournisseur((prev) => {
          if (prev.photoPreviewUrl) URL.revokeObjectURL(prev.photoPreviewUrl);
          return { ...prev, photoFile: null, photoPreviewUrl: null };
        });
      } else {
        const { data, error } = await supabase.rpc("enregistrer_paiement_facture", {
          p_invoice_id: f.id,
          p_amount: montant,
          p_mode: mode,
          p_payment_date: dateLocaleIso(),
          p_reference: refPaiement,
          p_notes: null,
        });
        if (error) {
          const msg = error.message ?? "";
          if (rpcManquante(msg, "enregistrer_paiement_facture")) throw new Error("RPC de paiement indisponible (migration 0076 non appliquée). Aucun paiement enregistré.");
          throw new Error(msg);
        }
        res = data as { ok?: boolean; solde_restant?: number } | null;
        if (!res?.ok) throw new Error("Paiement non confirmé par le serveur.");
        setNotice(`Paiement de ${montant.toFixed(2)} MAD enregistré sur ${f.number}. Solde restant : ${Number(res.solde_restant ?? 0).toFixed(2)} MAD.`);
      }

      await ouvrirFiche(selection);
    } catch (e) { setError(e instanceof Error ? e.message : "Enregistrement du paiement impossible."); return false; }
    finally { setTraitement(null); }
    return true;
  }

  /** Décision 1.8 : gérer les statuts de facture (sans contourner la comptabilité). */
  function changerStatutFacture(f: FactureF, statut: string) {
    if (!supabase || !selection || saving || traitement) return;
    if (statut === "annulee" && Number(f.paid_amount || 0) > 0) {
      setError("Facture avec paiements enregistrés : annulation refusée (historique comptable conservé). Utilisez un avoir.");
      return;
    }
    demanderConfirmation({
      titre: "Changer le statut de la facture",
      message: `Passer la facture ${f.number} en statut « ${statut} » ?`,
      libelleConfirmer: `Passer en « ${statut} »`,
      danger: statut === "annulee" || statut === "contestee",
      action: () => executerChangementStatutFacture(f, statut)
    });
  }
  async function executerChangementStatutFacture(f: FactureF, statut: string): Promise<boolean> {
    if (!supabase || !selection) return false;
    if (saving || traitement) { setError("Une opération est déjà en cours. Réessayez."); return false; }
    setTraitement(f.id); setError(null); setNotice(null);
    try {
      const { data: profileRows } = await supabase.rpc("get_my_profile");
      const establishmentId = (profileRows as { establishment_id: string }[] | null)?.[0]?.establishment_id;
      if (!establishmentId) throw new Error("Établissement introuvable.");
      if (statut === "resolue") {
        // résolu via demanderMotif -> executerMotif (motif passé séparément)
        throw new Error("Flux résolution invalide.");
      } else {
        const { error } = await supabase.from("supplier_invoices").update({ status: statut, updated_at: new Date().toISOString() })
          .eq("id", f.id).eq("establishment_id", establishmentId).neq("status", "annulee");
        if (error) throw new Error(error.message);
        setNotice(`Facture ${f.number} : statut « ${statut} ».`);
      }
      await ouvrirFiche(selection);
    } catch (e) { setError(e instanceof Error ? e.message : "Transition facture impossible."); return false; }
    finally { setTraitement(null); }
    return true;
  }

  async function executerResolutionContestee(f: FactureF, motif: string): Promise<boolean> {
    if (!supabase || !selection) return false;
    if (saving || traitement) { setError("Une opération est déjà en cours. Réessayez."); return false; }
    setTraitement(f.id); setError(null); setNotice(null);
    try {
      const { data, error } = await supabase.rpc("resoudre_contestation_facture", {
        p_invoice_id: f.id,
        p_motif: motif,
      });
      if (error) throw new Error(error.message);
      const res = data as { new_status?: string } | null;
      setNotice(`Facture ${f.number} : contestation résolue → « ${res?.new_status ?? "résolue"} » (audit tracé).`);
      await ouvrirFiche(selection);
    } catch (e) { setError(e instanceof Error ? e.message : "Résolution contestation impossible."); return false; }
    finally { setTraitement(null); }
    return true;
  }

  /** Décision 1.8 : annuler un retour — uniquement si aucune opération incompatible. */
  function annulerRetour(r: RetourF) {
    if (!supabase || !selection || saving || traitement) return;
    if (r.status === "valide" || r.status === "annule") {
      setError(r.status === "valide" ? "Retour validé : sortie stock déjà effectuée — annulation impossible (contre-passation à étudier, décision 1.4)." : "Retour déjà annulé.");
      return;
    }
    demanderConfirmation({
      titre: "Annuler le retour",
      message: `Annuler le retour ${r.reference} ? (aucun mouvement de stock n'a été effectué tant qu'il n'est pas validé)`,
      libelleConfirmer: "Annuler le retour",
      danger: true,
      action: () => executerAnnulationRetour(r)
    });
  }
  async function executerAnnulationRetour(r: RetourF): Promise<boolean> {
    if (!supabase || !selection) return false;
    if (saving || traitement) { setError("Une opération est déjà en cours. Réessayez."); return false; }
    setTraitement(r.id); setError(null); setNotice(null);
    try {
      const { data: profileRows } = await supabase.rpc("get_my_profile");
      const establishmentId = (profileRows as { establishment_id: string }[] | null)?.[0]?.establishment_id;
      if (!establishmentId) throw new Error("Établissement introuvable.");
      // Garde : aucun avoir actif lié à ce retour.
      const { data: avoirsLie } = await supabase.from("supplier_credit_notes")
        .select("id, status").eq("supplier_return_id", r.id).eq("establishment_id", establishmentId)
        .not("status", "in", "(annule)");
      const actifs = ((avoirsLie ?? []) as Array<{ id: string; status: string }>).filter(a => a.status !== "annule");
      if (actifs.length > 0) throw new Error("Annulation refusée : un avoir non annulé est lié à ce retour.");
      const { error } = await supabase.from("supplier_returns").update({ status: "annule", updated_at: new Date().toISOString() })
        .eq("id", r.id).eq("establishment_id", establishmentId).in("status", ["en_attente", "expedie"]);
      if (error) throw new Error(error.message);
      setNotice(`Retour ${r.reference} annulé (historique conservé).`);
      await ouvrirFiche(selection);
    } catch (e) { setError(e instanceof Error ? e.message : "Annulation du retour impossible."); return false; }
    finally { setTraitement(null); }
    return true;
  }

  /** Décision 1.8 : annuler/contester un avoir selon son état et son utilisation. */
  async function changerStatutAvoir(a: Avoir, statut: "conteste" | "annule") {
    if (!supabase || !selection) return;
    if (saving || traitement) return;
    if (statut === "annule") {
      const { data: usages } = await supabase.from("supplier_credit_note_usages")
        .select("id").eq("credit_note_id", a.id);
      const nbUsages = ((usages ?? []) as Array<{ id: string }>).length;
      if (nbUsages > 0) {
        setError(`Avoir ${a.number} : ${nbUsages} opération(s) d'usage enregistrée(s) — annulation impossible. Utilisez « Contester » (historique comptable conservé).`);
        return;
      }
    }
    demanderConfirmation({
      titre: "Changer le statut de l'avoir",
      message: `Passer l'avoir ${a.number} en statut « ${statut} » ?`,
      libelleConfirmer: `Passer en « ${statut} »`,
      danger: statut === "annule",
      action: () => executerChangementStatutAvoir(a, statut)
    });
  }
  async function executerChangementStatutAvoir(a: Avoir, statut: "conteste" | "annule"): Promise<boolean> {
    if (!supabase || !selection) return false;
    if (saving || traitement) { setError("Une opération est déjà en cours. Réessayez."); return false; }
    setTraitement(a.id); setError(null); setNotice(null);
    try {
      const { data: profileRows } = await supabase.rpc("get_my_profile");
      const establishmentId = (profileRows as { establishment_id: string }[] | null)?.[0]?.establishment_id;
      if (!establishmentId) throw new Error("Établissement introuvable.");
      const depuis = statut === "annule" ? ["en_attente", "recu", "valide", "utilise_partiellement"] : ["en_attente", "recu", "valide", "utilise_partiellement", "utilise_totalement"];
      const { error } = await supabase.from("supplier_credit_notes").update({ status: statut })
        .eq("id", a.id).eq("establishment_id", establishmentId).in("status", depuis);
      if (error) throw new Error(error.message);
      setNotice(`Avoir ${a.number} : statut « ${statut} ».`);
      await ouvrirFiche(selection);
    } catch (e) { setError(e instanceof Error ? e.message : "Transition avoir impossible."); return false; }
    finally { setTraitement(null); }
    return true;
  }

  /** Décision 1.D / section 3 : ARCHIVAGE LOGIQUE — aucune suppression physique.
   *  Le document est masqué des actifs, fichier + ligne + auteur + date + motif
   *  conservés (migration 0082). Restauration possible. */
  function archiverDocument(doc: SupplierDoc) {
    if (!supabase || !selection) return;
    demanderMotif({
      titre: "Archiver le document",
      message: `Archiver le document « ${doc.file_name} » ?\n\nIl sera masqué des documents actifs mais CONSERVÉ (fichier, ligne, auteur, date, motif).`,
      libelleConfirmer: "Archiver",
      motifLabel: "Motif d'archivage",
      motifObligatoire: false,
      action: (motif) => executerArchivage(doc, motif)
    });
  }
  async function executerArchivage(doc: SupplierDoc, motif: string): Promise<boolean> {
    if (!supabase || !selection) return false;
    setDocBusy(doc.id + "arch"); setError(null); setNotice(null);
    try {
      const { data: userData } = await supabase.auth.getUser();
      const { error } = await supabase.from("supplier_documents").update({
        archive_le: new Date().toISOString(),
        archive_par: userData.user?.id ?? null,
        archive_motif: motif.trim() || "Archivage sans motif",
      }).eq("id", doc.id);
      if (error) {
        const msg = error.message ?? "";
        if (msg.includes("archive_le")) throw new Error("Archivage indisponible : colonnes manquantes (migration 0082 non appliquée).");
        throw new Error(msg);
      }
      setNotice(`Document « ${doc.file_name} » archivé (conservé — consultable via « Voir archivés »).`);
      await ouvrirFiche(selection);
    } catch (e) { setError(e instanceof Error ? e.message : "Archivage du document impossible."); return false; }
    finally { setDocBusy(null); }
    return true;
  }

  async function restaurerDocument(doc: SupplierDoc) {
    if (!supabase || !selection) return;
    setDocBusy(doc.id + "restaure"); setError(null); setNotice(null);
    try {
      const { error } = await supabase.from("supplier_documents").update({
        archive_le: null, archive_par: null, archive_motif: null,
      }).eq("id", doc.id);
      if (error) throw new Error(error.message);
      setNotice(`Document « ${doc.file_name} » restauré dans les documents actifs.`);
      await ouvrirFiche(selection);
    } catch (e) { setError(e instanceof Error ? e.message : "Restauration impossible."); }
    finally { setDocBusy(null); }
  }

  /**
   * Annulation d'une réception avec contre-passation contrôlée (RPC 0081) :
   * mouvements inverses traçables (jamais de suppression), quantité NETTE
   * (retours validés attribués déjà déduits — pas de double retrait),
   * autres réceptions de la commande intactes, motif + auteur conservés.
   */
  function annulerReception(r: Reception) {
    if (!supabase || !selection || saving || traitement) return;
    demanderMotif({
      titre: "Annuler la réception",
      message: `Annuler la réception ${r.id.slice(0, 8)} du ${new Date(r.received_at).toLocaleDateString("fr-FR")} ?\n\nUne contre-passation contrôlée sera créée : mouvements de stock inverses traçables (originaux conservés), stock restant vérifié, retours déjà validés NON retirés une seconde fois, autres réceptions de la commande intactes.`,
      libelleConfirmer: "Annuler la réception",
      danger: true,
      motifLabel: "Motif d'annulation",
      motifObligatoire: true,
      action: (motif) => executerAnnulationReception(r, motif)
    });
  }
  async function executerAnnulationReception(r: Reception, motif: string): Promise<boolean> {
    if (!supabase || !selection) return false;
    if (saving || traitement) { setError("Une opération est déjà en cours. Réessayez."); return false; }
    setTraitement(r.id); setError(null); setNotice(null);
    try {
      const { data, error } = await supabase.rpc("annuler_reception", { p_reception_id: r.id, p_motif: motif.trim() });
      if (error) {
        const msg = error.message ?? "";
        if (rpcManquante(msg, "annuler_reception")) throw new Error("Annulation bloquée : RPC annuler_reception indisponible (migration 0081 non appliquée). Aucun mouvement de stock effectué.");
        throw new Error(msg);
      }
      const res = data as { ok?: boolean; mouvements_inverse?: number; quantite_restituee?: number } | null;
      if (!res?.ok) throw new Error("Annulation non confirmée par le serveur. Aucun mouvement de stock effectué.");
      setNotice(`Réception annulée — contre-passation : ${res.mouvements_inverse ?? 0} mouvement(s) inverse(s), ${Number(res.quantite_restituee ?? 0)} unité(s) retracées (mouvements originaux et historique conservés).`);
      await ouvrirFiche(selection);
    } catch (e) { setError(e instanceof Error ? e.message : "Annulation de réception impossible."); return false; }
    finally { setTraitement(null); }
    return true;
  }

  // --- Détails dépliables : lignes de réception et lignes BL ------------------
  type RecepLineDetail = { label: string; recue: number; refusee: number; endommagee: number; anomalie: string | null };
  const [recepDetail, setRecepDetail] = useState<{ id: string; lignes: RecepLineDetail[] } | null>(null);
  async function toggleReceptionDetail(r: Reception) {
    if (!supabase || !selection) return;
    if (recepDetail?.id === r.id) { setRecepDetail(null); return; }
    setError(null);
    try {
      const { data, error } = await supabase.from("supplier_reception_items")
        .select("product_id, quantity_received, quantity_refused, quantity_damaged, anomaly_comment")
        .eq("reception_id", r.id);
      if (error) {
        const msg = error.message ?? "";
        if (msg.includes("does not exist") || msg.includes("schema cache")) {
          setNotice("Détail des lignes de réception indisponible (migration 0059 non appliquée).");
          return;
        }
        throw new Error(msg);
      }
      const lignes = ((data ?? []) as Array<{ product_id: string | null; quantity_received: number; quantity_refused: number; quantity_damaged: number; anomaly_comment: string | null }>)
        .map(it => ({
          label: it.product_id ? (catalogue.find(p => p.id === it.product_id)?.nom ?? "Produit") : "Service / frais",
          recue: Number(it.quantity_received || 0),
          refusee: Number(it.quantity_refused || 0),
          endommagee: Number(it.quantity_damaged || 0),
          anomalie: it.anomaly_comment ?? null,
        }));
      setRecepDetail({ id: r.id, lignes });
    } catch (e) { setError(e instanceof Error ? e.message : "Détail réception impossible."); }
  }

  type BlLineDetail = { label: string; livree: number; acceptee: number; refusee: number; ecart: string; tva: number; produit: string | null };
  const [blDetail, setBlDetail] = useState<{ id: string; lignes: BlLineDetail[] } | null>(null);
  async function toggleBlDetail(b: BL) {
    if (!supabase || !selection) return;
    if (blDetail?.id === b.id) { setBlDetail(null); return; }
    setError(null);
    try {
      const { data, error } = await supabase.from("supplier_delivery_note_items")
        .select("product_id, label, quantity_delivered, quantity_accepted, quantity_rejected, discrepancy_status, tva_pct")
        .eq("delivery_note_id", b.id);
      if (error) {
        const msg = error.message ?? "";
        if (msg.includes("does not exist") || msg.includes("schema cache")) {
          setNotice("Détail des lignes BL indisponible (migration 0059 non appliquée).");
          return;
        }
        throw new Error(msg);
      }
      const lignes = ((data ?? []) as Array<{ product_id: string | null; label: string; quantity_delivered: number; quantity_accepted: number; quantity_rejected: number; discrepancy_status: string; tva_pct?: number }>)
        .map(it => ({
          label: it.label,
          livree: Number(it.quantity_delivered || 0),
          acceptee: Number(it.quantity_accepted || 0),
          refusee: Number(it.quantity_rejected || 0),
          ecart: it.discrepancy_status ?? "a_controler",
          tva: Number(it.tva_pct || 0),
          produit: it.product_id ? (catalogue.find(p => p.id === it.product_id)?.nom ?? null) : null,
        }));
      setBlDetail({ id: b.id, lignes });
    } catch (e) { setError(e instanceof Error ? e.message : "Détail BL impossible."); }
  }

  // --- Suivi produits par commande/livré/accepté/réceptionné/facturé/retourné --
  type SuiviProduit = {
    product_id: string; nom: string;
    commande: number; livree: number; acceptee: number; receptionnee: number; facturee: number; retournee: number;
    pu: number; tva_pct: number; ht: number; tva_montant: number; ttc: number; refs: string[];
  };
  const [suiviProduits, setSuiviProduits] = useState<SuiviProduit[] | null>(null);
  const [suiviChargement, setSuiviChargement] = useState(false);

  /* --- P1-A : rapprochement à trois pièces — lignes chargées paresseusement
         à l'ouverture de l'onglet « historique » (pas de surcharge au chargement
         de la fiche ; les en-têtes sont déjà sélectionnés). --- */
  const [rappelData, setRappelData] = useState<RappelData | null>(null);
  const [rappelChargement, setRappelChargement] = useState(false);
  const [rappelErreur, setRappelErreur] = useState<string | null>(null);
  const [rappelDetailOuvert, setRappelDetailOuvert] = useState<Record<string, boolean>>({});

  /* --- P1-B : modales professionnelles (remplacent prompt()/confirm()/alert()) --- */
  type DemandeConfirmation = {
    titre: string;
    message: string;
    libelleConfirmer?: string;
    danger?: boolean;
    action: () => Promise<boolean>;
  };
  const [confirmation, setConfirmation] = useState<DemandeConfirmation | null>(null);
  const [confirmationBusy, setConfirmationBusy] = useState(false);

  type DemandeMotif = {
    titre: string;
    message: string;
    libelleConfirmer?: string;
    danger?: boolean;
    motifLabel: string;
    motifPlaceholder?: string;
    motifObligatoire?: boolean;
    action: (motif: string) => Promise<boolean>;
  };
  const [demandeMotif, setDemandeMotif] = useState<(DemandeMotif & { motif: string }) | null>(null);
  const [motifBusy, setMotifBusy] = useState(false);

  const [avoirUsage, setAvoirUsage] = useState<{ avoir: Avoir; montant: string; type: "utilisation" | "remboursement"; erreur: string | null } | null>(null);
  const [avoirUsageBusy, setAvoirUsageBusy] = useState(false);
  const [paiement, setPaiement] = useState<{ facture: FactureF; reste: number; montant: string; mode: string; reference: string; erreur: string | null } | null>(null);
  const [paiementBusy, setPaiementBusy] = useState(false);
  const [chequeFournisseur, setChequeFournisseur] = useState<{
    banque: string; numero: string; serie: string; titulaire: string; beneficiaire: string;
    dateEmission: string; echeance: string; dateRemise: string; dateDebit: string;
    statut: "en_attente" | "a_deposer" | "remis_fournisseur" | "depose" | "encaisse" | "rejete" | "annule";
    photoFile: File | null; photoPreviewUrl: string | null;
    observations: string; analyseInfo: string | null; photoErreur: string | null;
  }>({
    banque: "", numero: "", serie: "", titulaire: "", beneficiaire: "",
    dateEmission: "", echeance: "", dateRemise: "", dateDebit: "",
    statut: "en_attente", photoFile: null, photoPreviewUrl: null,
    observations: "", analyseInfo: null, photoErreur: null,
  });
  const [chequeFournisseurModal, setChequeFournisseurModal] = useState(false);

  function demanderConfirmation(d: DemandeConfirmation) {
    setError(null);
    setConfirmation(d);
  }
  function demanderMotif(d: Omit<DemandeMotif, "motif">) {
    setError(null);
    setDemandeMotif({ ...d, motif: "" });
  }
  function avoirRestant(a: Avoir): number {
    return Math.max(0, Number(a.amount_ttc || 0) - Number(a.amount_used || 0) - Number((a as any).amount_refunded || 0));
  }

  async function executerConfirmation() {
    if (!confirmation || confirmationBusy) return;
    setConfirmationBusy(true);
    try {
      const ok = await confirmation.action();
      if (ok) setConfirmation(null);
    } finally {
      setConfirmationBusy(false);
    }
  }
  async function executerMotif() {
    if (!demandeMotif || motifBusy) return;
    if (demandeMotif.motifObligatoire && !demandeMotif.motif.trim()) return;
    setMotifBusy(true);
    try {
      const ok = await demandeMotif.action(demandeMotif.motif);
      if (ok) setDemandeMotif(null);
    } finally {
      setMotifBusy(false);
    }
  }
  async function executerUsageAvoirModale() {
    if (!avoirUsage || avoirUsageBusy) return;
    const restant = avoirRestant(avoirUsage.avoir);
    const montant = Number(avoirUsage.montant);
    if (!montant || montant <= 0) { setAvoirUsage((p) => (p ? { ...p, erreur: "Montant invalide (> 0 attendu)." } : p)); return; }
    if (montant > restant + 0.0001) { setAvoirUsage((p) => (p ? { ...p, erreur: "Montant supérieur au solde restant (" + restant.toFixed(2) + " MAD)." } : p)); return; }
    setAvoirUsageBusy(true);
    try {
      const ok = await executerUsageAvoir(avoirUsage.avoir.id, avoirUsage.avoir.number, montant, avoirUsage.type);
      if (ok) setAvoirUsage(null);
    } finally {
      setAvoirUsageBusy(false);
    }
  }
  async function executerPaiementModale() {
    if (!paiement || paiementBusy) return;
    const montant = Number(paiement.montant);
    if (!montant || montant <= 0) { setPaiement((p) => (p ? { ...p, erreur: "Montant de paiement invalide (> 0 attendu)." } : p)); return; }
    if (montant > paiement.reste + 0.0001) { setPaiement((p) => (p ? { ...p, erreur: "Montant supérieur au solde dû (" + paiement.reste.toFixed(2) + " MAD)." } : p)); return; }
    if (paiement.mode === "cheque") {
      if (!chequeFournisseur.banque.trim() || !chequeFournisseur.numero.trim()) {
        setPaiement((p) => (p ? { ...p, erreur: "Chèque fournisseur : banque et numéro sont obligatoires." } : p));
        setChequeFournisseurModal(true);
        return;
      }
    }
    setPaiementBusy(true);
    try {
      const ok = await executerPaiement(paiement.facture, montant, paiement.mode, paiement.reference.trim() || null, paiement.mode === "cheque" ? chequeFournisseur : null);
      if (ok) setPaiement(null);
    } finally {
      setPaiementBusy(false);
    }
  }

  const lignesRapprochement = useMemo(() => {
    if (!rappelData) return [];
    return construireRapprochement({
      commandes,
      itemsCommande: rappelData.po,
      receptions,
      itemsReception: rappelData.rec,
      factures: facturesF,
      itemsFacture: rappelData.fac,
      retours: retoursF,
      itemsRetour: rappelData.ret,
      bls
    });
  }, [commandes, receptions, facturesF, retoursF, bls, rappelData]);
  const resumeRapprochement = useMemo(() => resumerRapprochement(lignesRapprochement), [lignesRapprochement]);

  /* P1-C : pagination CLIENT sur les listes de fiche (bornées par les limites
   *  SQL 50/100) — tri + filtre statut pour BC et factures ; barre unique
   *  partagée (src/components/achats/pagination-achats). Reset au changement
   *  de fiche (resetKey = selection). */
  const [triCommandes, setTriCommandes] = useState<"date_desc" | "date_asc" | "reference_asc" | "montant_desc">("date_desc");
  const [filtreStatutCommandes, setFiltreStatutCommandes] = useState("tous");
  const [filtreStatutFactures, setFiltreStatutFactures] = useState("tous");
  const commandesTriees = useMemo(() => {
    let rows = [...commandes];
    if (filtreStatutCommandes !== "tous") rows = rows.filter((c) => c.status === filtreStatutCommandes);
    if (triCommandes === "date_asc") rows.sort((a, b) => String(a.ordered_at).localeCompare(String(b.ordered_at)));
    else if (triCommandes === "reference_asc") rows.sort((a, b) => String(a.reference).localeCompare(String(b.reference)));
    else if (triCommandes === "montant_desc") rows.sort((a, b) => Number(b.total_amount || 0) - Number(a.total_amount || 0));
    else rows.sort((a, b) => String(b.ordered_at).localeCompare(String(a.ordered_at)));
    return rows;
  }, [commandes, triCommandes, filtreStatutCommandes]);
  const facturesFiltrees = useMemo(
    () => (filtreStatutFactures === "tous" ? facturesF : facturesF.filter((f) => f.status === filtreStatutFactures)),
    [facturesF, filtreStatutFactures]
  );
  const pgCommandes = usePagination(commandesTriees, 25, selection?.id);
  const pgFactures = usePagination(facturesFiltrees, 25, selection?.id);
  const pgBls = usePagination(bls, 25, selection?.id);
  const pgReceptions = usePagination(receptions, 25, selection?.id);
  const pgRetours = usePagination(retoursF, 25, selection?.id);
  const pgAvoirs = usePagination(avoirs, 25, selection?.id);
  const pgDocs = usePagination(docs.filter((d) => (voirArchives ? true : !d.archive_le)), 25, selection?.id);

  async function chargerRappels() {
    if (!supabase || !selection || rappelChargement) return;
    setRappelChargement(true);
    setRappelErreur(null);
    try {
      const poIds = commandes.map((c) => c.id);
      const recIds = receptions.map((r) => r.id);
      const facIds = facturesF.map((f) => f.id);
      const retIds = retoursF.map((r) => r.id);
      if (!poIds.length && !recIds.length && !facIds.length && !retIds.length) {
        setRappelData({ po: [], rec: [], fac: [], ret: [] });
        return;
      }
      // Lignes BC — discount_pct/tva_pct (0096) ; reprise sans elles si migration absente.
      let poData: RappelItemPo[] = [];
      if (poIds.length) {
        const { data, error } = await supabase.from("purchase_order_items")
          .select("id, purchase_order_id, product_id, label, quantity, unit_price, discount_pct, tva_pct")
          .in("purchase_order_id", poIds).limit(2000);
        if (error && (error.message ?? "").includes("does not exist")) {
          const retry = await supabase.from("purchase_order_items")
            .select("id, purchase_order_id, product_id, label, quantity, unit_price")
            .in("purchase_order_id", poIds).limit(2000);
          if (retry.error) throw new Error(retry.error.message);
          poData = (retry.data ?? []) as RappelItemPo[];
        } else if (error) {
          throw new Error(error.message);
        } else {
          poData = (data ?? []) as RappelItemPo[];
        }
      }
      const [recRes, facRes, retRes] = await Promise.all([
        recIds.length
          ? supabase.from("supplier_reception_items").select("reception_id, purchase_order_item_id, product_id, quantity_received").in("reception_id", recIds).limit(4000)
          : Promise.resolve({ data: [] as unknown[], error: null }),
        facIds.length
          ? supabase.from("supplier_invoice_items").select("invoice_id, product_id, label, quantity, unit_price, discount_pct, tva_amount, ttc_amount").in("invoice_id", facIds).limit(4000)
          : Promise.resolve({ data: [] as unknown[], error: null }),
        retIds.length
          ? supabase.from("supplier_return_items").select("return_id, product_id, quantity").in("return_id", retIds).limit(2000)
          : Promise.resolve({ data: [] as unknown[], error: null })
      ]);
      if (recRes.error) throw new Error(recRes.error.message);
      if (facRes.error) throw new Error(facRes.error.message);
      if (retRes.error) throw new Error(retRes.error.message);
      setRappelData({
        po: poData,
        rec: (recRes.data ?? []) as RappelItemRec[],
        fac: (facRes.data ?? []) as RappelItemFac[],
        ret: (retRes.data ?? []) as RappelItemRet[]
      });
    } catch (e) {
      setRappelErreur(e instanceof Error ? e.message : "Chargement du rapprochement impossible.");
    } finally {
      setRappelChargement(false);
    }
  }

  useEffect(() => {
    if (ongletFiche === "historique" && selection && supabase && !rappelData && !rappelChargement && !rappelErreur) {
      // Convention du fichier (cf. effet charger() initial) : déclenchement différé.
      // eslint-disable-next-line
      void chargerRappels();
    }
  }, [ongletFiche, selection, rappelData, rappelChargement, rappelErreur]);

  async function chargerSuiviProduits() {
    if (!supabase || !selection) return;
    setSuiviChargement(true); setError(null);
    try {
      const cmdIds = commandes.map(c => c.id);
      const blIds = bls.map(b => b.id);
      const recIds = receptions.map(r => r.id);
      const facIds = facturesF.map(f => f.id);
      const retIds = retoursF.map(r => r.id);

      const poRes = cmdIds.length
        ? await supabase.from("purchase_order_items").select("product_id, quantity, unit_price, purchase_order_id").in("purchase_order_id", cmdIds)
        : { data: [] as Array<{ product_id: string | null; quantity: number; unit_price: number; purchase_order_id: string }>, error: null };
      if (poRes.error) throw new Error(poRes.error.message);

      const blRes2 = blIds.length
        ? await supabase.from("supplier_delivery_note_items").select("product_id, quantity_delivered, quantity_accepted, unit_price, tva_pct, delivery_note_id").in("delivery_note_id", blIds)
        : { data: [] as Array<{ product_id: string | null; quantity_delivered: number; quantity_accepted: number; unit_price: number; tva_pct: number | null; delivery_note_id: string }>, error: null };
      if (blRes2.error) {
        const msg = blRes2.error.message ?? "";
        if (!msg.includes("does not exist") && !msg.includes("schema cache")) throw new Error(msg);
      }

      const recRes = recIds.length
        ? await supabase.from("supplier_reception_items").select("product_id, quantity_received, reception_id").in("reception_id", recIds)
        : { data: [] as Array<{ product_id: string | null; quantity_received: number; reception_id: string }>, error: null };
      if (recRes.error) {
        const msg = recRes.error.message ?? "";
        if (!msg.includes("does not exist") && !msg.includes("schema cache")) throw new Error(msg);
      }

      const facRes = facIds.length
        ? await supabase.from("supplier_invoice_items").select("product_id, quantity, unit_price, discount_pct, tva_amount, ttc_amount, invoice_id").in("invoice_id", facIds)
        : { data: [] as Array<{ product_id: string | null; quantity: number; unit_price: number; discount_pct: number; tva_amount: number; ttc_amount: number; invoice_id: string }>, error: null };
      if (facRes.error) {
        const msg = facRes.error.message ?? "";
        if (msg.includes("does not exist") || msg.includes("schema cache")) {
          setNotice("Suivi produits partiel : table supplier_invoice_items manquante (migration 0072 non appliquée).");
        } else throw new Error(msg);
      }

      const retRes = retIds.length
        ? await supabase.from("supplier_return_items").select("product_id, quantity, unit_price, discount_pct, tva_pct, return_id").in("return_id", retIds)
        : { data: [] as Array<{ product_id: string | null; quantity: number; unit_price: number; discount_pct: number; tva_pct: number | null; return_id: string }>, error: null };
      if (retRes.error) {
        const msg = retRes.error.message ?? "";
        if (!msg.includes("does not exist") && !msg.includes("schema cache")) throw new Error(msg);
      }

      const map = new Map<string, SuiviProduit>();
      const assurer = (pid: string): SuiviProduit => {
        let e = map.get(pid);
        if (!e) {
          const p = catalogue.find(x => x.id === pid);
          e = { product_id: pid, nom: p?.nom ?? pid.slice(0, 8), commande: 0, livree: 0, acceptee: 0, receptionnee: 0, facturee: 0, retournee: 0, pu: 0, tva_pct: 0, ht: 0, tva_montant: 0, ttc: 0, refs: [] };
          map.set(pid, e);
        }
        return e;
      };
      const ajouterRef = (e: SuiviProduit, ref: string | null | undefined) => {
        if (ref && !e.refs.includes(ref)) e.refs.push(ref);
      };

      for (const it of (poRes.data ?? []) as Array<{ product_id: string | null; quantity: number; unit_price: number; purchase_order_id: string }>) {
        if (!it.product_id) continue;
        const e = assurer(it.product_id);
        e.commande += Number(it.quantity || 0);
        e.pu = Number(it.unit_price || 0);
        ajouterRef(e, commandes.find(c => c.id === it.purchase_order_id)?.reference);
      }
      for (const it of ((blRes2.data ?? []) ?? []) as Array<{ product_id: string | null; quantity_delivered: number; quantity_accepted: number; unit_price: number; tva_pct: number | null; delivery_note_id: string }>) {
        if (!it.product_id) continue;
        const e = assurer(it.product_id);
        e.livree += Number(it.quantity_delivered || 0);
        e.acceptee += Number(it.quantity_accepted || 0);
        e.tva_pct = Number(it.tva_pct || 0);
        ajouterRef(e, bls.find(b => b.id === it.delivery_note_id)?.internal_reference);
      }
      for (const it of ((recRes.data ?? []) ?? []) as Array<{ product_id: string | null; quantity_received: number; reception_id: string }>) {
        if (!it.product_id) continue;
        const e = assurer(it.product_id);
        e.receptionnee += Number(it.quantity_received || 0);
        ajouterRef(e, `RCP ${receptions.find(r => r.id === it.reception_id)?.received_at?.slice(0, 10) ?? it.reception_id.slice(0, 8)}`);
      }
      for (const it of ((facRes.data ?? []) ?? []) as Array<{ product_id: string | null; quantity: number; unit_price: number; discount_pct: number; tva_amount: number; ttc_amount: number; invoice_id: string }>) {
        if (!it.product_id) continue;
        const e = assurer(it.product_id);
        e.facturee += Number(it.quantity || 0);
        e.ht += Number(it.quantity || 0) * Number(it.unit_price || 0);
        e.tva_montant += Number(it.tva_amount || 0);
        e.ttc += Number(it.ttc_amount || 0);
        ajouterRef(e, facturesF.find(f => f.id === it.invoice_id)?.number);
      }
      for (const it of ((retRes.data ?? []) ?? []) as Array<{ product_id: string | null; quantity: number; unit_price: number; discount_pct: number; tva_pct: number | null; return_id: string }>) {
        if (!it.product_id) continue;
        const e = assurer(it.product_id);
        e.retournee += Number(it.quantity || 0);
        ajouterRef(e, retoursF.find(r => r.id === it.return_id)?.reference);
      }

      const resultat = Array.from(map.values()).sort((a, b) => a.nom.localeCompare(b.nom));
      setSuiviProduits(resultat);
      if (!resultat.length) setNotice("Suivi produits : aucune ligne produit exploitable pour ce fournisseur.");
    } catch (e) { setError(e instanceof Error ? e.message : "Chargement du suivi produits impossible."); }
    finally { setSuiviChargement(false); }
  }

  // --- Solde fournisseur (décision 1.3, RPC 0076) ------------------------------
  type SoldeF = { total_facture: number; total_paye: number; avoirs_valides: number; avoirs_utilises: number; solde_du: number; solde_fournisseur: number };
  const [soldeF, setSoldeF] = useState<SoldeF | null>(null);

  // --- Historique des paiements (décision 1.C) --------------------------------
  type PaiementRec = { id: string; invoice_id: string | null; payment_date: string; amount: number; mode: string; reference: string | null; notes: string | null; contre_ecrit_de: string | null; motif: string | null; created_by: string | null; created_at: string };
  const [paiements, setPaiements] = useState<PaiementRec[] | null>(null);
  const [nomsProfils, setNomsProfils] = useState<Record<string, string>>({});
  type FacLineDetail = { label: string; qte: number; pu: number; remise: number; tva: number; ttc: number };
  const [facDetail, setFacDetail] = useState<{ id: string; lignes: FacLineDetail[] } | null>(null);
  type RetLineDetail = { label: string; qte: number; pu: number; remise: number; tva: number };
  const [retDetail, setRetDetail] = useState<{ id: string; lignes: RetLineDetail[] } | null>(null);

  async function chargerPaiements(cibleFournisseur?: Fournisseur) {
    const cible = cibleFournisseur ?? selection;
    if (!supabase || !cible) return;
    const { data, error } = await supabase.from("supplier_payments")
      .select("id, invoice_id, payment_date, amount, mode, reference, notes, contre_ecrit_de, motif, created_by, created_at")
      .eq("supplier_id", cible.id)
      .order("payment_date", { ascending: true })
      .order("created_at", { ascending: true })
      .limit(300);
    if (error) { setPaiements(null); return; } // migration 0076 non appliquée
    setPaiements((data ?? []) as PaiementRec[]);
  }

  async function chargerNomsProfils() {
    if (!supabase) return;
    const { data } = await supabase.from("profiles").select("id, full_name").limit(500);
    const map: Record<string, string> = {};
    ((data ?? []) as Array<{ id: string; full_name: string }>).forEach(p => { map[p.id] = p.full_name; });
    setNomsProfils(map);
  }

  /** Décision 1.C : contre-écriture tracée (correction sans suppression). */
  function contreEcrirePaiement(p: PaiementRec) {
    if (!supabase || !selection || saving || traitement) return;
    demanderMotif({
      titre: "Contre-écriture du paiement",
      message: `Contre-écriture du paiement du ${new Date(p.payment_date).toLocaleDateString("fr-FR")} (${Number(p.amount).toFixed(2)} MAD, ${p.mode}) ?\nLe paiement ORIGINAL est conservé ; une écriture inverse tracée sera créée.`,
      libelleConfirmer: "Contre-écriture",
      danger: true,
      motifLabel: "Motif de contre-écriture",
      motifObligatoire: true,
      action: (motif) => executerContreEcriture(p, motif)
    });
  }
  async function executerContreEcriture(p: PaiementRec, motif: string): Promise<boolean> {
    if (!supabase || !selection) return false;
    if (saving || traitement) { setError("Une opération est déjà en cours. Réessayez."); return false; }
    setTraitement(p.id); setError(null); setNotice(null);
    try {
      const { data, error } = await supabase.rpc("contre_ecrir_paiement", { p_payment_id: p.id, p_motif: motif.trim() });
      if (error) {
        const msg = error.message ?? "";
        if (rpcManquante(msg, "contre_ecrir_paiement")) throw new Error("RPC de contre-écriture indisponible (migration 0076 non appliquée).");
        throw new Error(msg);
      }
      const res = data as { ok?: boolean } | null;
      if (!res?.ok) throw new Error("Contre-écriture non confirmée par le serveur.");
      setNotice("Contre-écriture enregistrée (paiement original conservé, historique tracé).");
      await ouvrirFiche(selection);
    } catch (e) { setError(e instanceof Error ? e.message : "Contre-écriture impossible."); return false; }
    finally { setTraitement(null); }
    return true;
  }

  async function toggleFacDetail(f: FactureF) {
    if (!supabase || !selection) return;
    if (facDetail?.id === f.id) { setFacDetail(null); return; }
    setError(null);
    try {
      const { data, error } = await supabase.from("supplier_invoice_items")
        .select("label, quantity, unit_price, discount_pct, tva_amount, ttc_amount")
        .eq("invoice_id", f.id);
      if (error) {
        const msg = error.message ?? "";
        if (msg.includes("does not exist") || msg.includes("schema cache")) {
          setNotice("Lignes de facture indisponibles (migration 0072 non appliquée).");
          return;
        }
        throw new Error(msg);
      }
      const lignes = ((data ?? []) as Array<{ label: string; quantity: number; unit_price: number; discount_pct: number; tva_amount: number; ttc_amount: number }>)
        .map(it => ({ label: it.label, qte: Number(it.quantity || 0), pu: Number(it.unit_price || 0), remise: Number(it.discount_pct || 0), tva: Number(it.tva_amount || 0), ttc: Number(it.ttc_amount || 0) }));
      setFacDetail({ id: f.id, lignes });
    } catch (e) { setError(e instanceof Error ? e.message : "Détail facture impossible."); }
  }

  async function toggleRetDetail(r: RetourF) {
    if (!supabase || !selection) return;
    if (retDetail?.id === r.id) { setRetDetail(null); return; }
    setError(null);
    try {
      const { data, error } = await supabase.from("supplier_return_items")
        .select("label, quantity, unit_price, discount_pct, tva_pct")
        .eq("return_id", r.id);
      if (error) {
        const msg = error.message ?? "";
        if (msg.includes("does not exist") || msg.includes("schema cache")) {
          setNotice("Lignes de retour indisponibles (migration 0020 incomplète).");
          return;
        }
        throw new Error(msg);
      }
      const lignes = ((data ?? []) as Array<{ label: string; quantity: number; unit_price: number; discount_pct?: number; tva_pct?: number }>)
        .map(it => ({ label: it.label, qte: Number(it.quantity || 0), pu: Number(it.unit_price || 0), remise: Number(it.discount_pct || 0), tva: Number(it.tva_pct || 0) }));
      setRetDetail({ id: r.id, lignes });
    } catch (e) { setError(e instanceof Error ? e.message : "Détail retour impossible."); }
  }

  async function chargerSoldeFournisseur(cibleFournisseur?: Fournisseur) {
    const cible = cibleFournisseur ?? selection;
    if (!supabase || !cible) return;
    const { data, error } = await supabase.rpc("get_supplier_balance", { p_supplier_id: cible.id });
    if (error) { setSoldeF(null); return; } // silencieux : migration 0076 non appliquée
    const res = (Array.isArray(data) ? data[0] : data) as (SoldeF & { ok?: boolean }) | null;
    setSoldeF(res?.ok ? res : null);
  }

  async function creerFactureFournisseur() {
    if (!supabase || !selection) return;
    if (saving || traitement) return;
    setSaving(true); setError(null); setNotice(null);
    try {
      if (!factureForm.number.trim()) throw new Error("Numéro de facture requis.");
      const validLines = factureLines.filter(l => l.label.trim() && Number(l.quantity) > 0);
      for (const l of validLines) {
        if (l.kind === 'product' && !l.product_id) throw new Error(`Ligne facture "${l.label.trim()}" : sélectionnez un produit du catalogue STOCK.`);
        if (l.kind === 'service' && l.product_id) throw new Error(`Ligne facture "${l.label.trim()}" : un service/frais ne doit pas être lié à un produit stockable.`);
      }
      const totals = calcBcTotals(validLines);
      // RPC transactionnelle (migration 0079) : entête + lignes + liens
      // BL/réceptions multiples (0077) — facture orpheline impossible.
      const { data, error } = await supabase.rpc("creer_facture_fournisseur", {
        p_supplier_id: selection.id,
        p_payload: {
          number: factureForm.number.trim(),
          invoice_date: factureForm.invoice_date || null,
          due_date: factureForm.due_date || null,
          total: factureForm.total.trim() ? Number(factureForm.total) : null,
          paid_amount: Number(factureForm.paid_amount || 0),
          status: factureForm.status || "a_payer",
          purchase_order_id: factureForm.purchase_order_id || null,
          delivery_note_id: factureForm.delivery_note_id || null,
          reception_ids: factureReceptions,
          lines: validLines.map(l => ({
            label: l.label.trim(),
            kind: l.kind ?? 'product',
            product_id: l.kind === 'service' ? null : (l.product_id ?? null),
            quantity: Number(l.quantity || 0),
            unit_price: Number(l.unit_price || 0),
            discount_pct: Number(l.discount_pct || 0),
            tva_pct: Number(l.tva_pct || 0),
          })),
        },
      });
      if (error) {
        const msg = error.message ?? "";
        if (rpcManquante(msg, "creer_facture_fournisseur")) {
          throw new Error("Création facture bloquée : RPC creer_facture_fournisseur indisponible (migrations 0020/0072/0075/0077/0079 non appliquées). Aucun document créé.");
        }
        throw new Error(msg);
      }
      const res = data as { ok?: boolean; number?: string; lines?: number; receptions?: number; total?: number } | null;
      if (!res?.ok) throw new Error("Création facture non confirmée par le serveur. Aucun document créé.");
      setFactureForm({ number: "", invoice_date: dateLocaleIso(), due_date: "", total: "", paid_amount: "0", status: "a_payer", purchase_order_id: "", delivery_note_id: "", reception_id: "" });
      setFactureReceptions([]);
      setFactureLines([emptyFactureLine()]);
      setShowFactureForm(false);
      setNotice(`Facture ${res.number} créée (${res.lines ?? validLines.length} ligne(s), ${res.receptions ?? 0} réception(s) liée(s), TTC ${Number(res.total ?? totals.ttc).toFixed(2)}).`);
      await ouvrirFiche(selection);
    } catch (e) { setError(e instanceof Error ? e.message : "Création facture impossible."); }
    finally { setSaving(false); }
  }

  async function creerAvoirFournisseur() {
    if (!supabase || !selection) return;
    if (saving || traitement) return;
    if (!(await requireManager())) return;
    setSaving(true); setError(null); setNotice(null);
    try {
      const { data: profileRows } = await supabase.rpc("get_my_profile");
      const establishmentId = (profileRows as { establishment_id: string }[] | null)?.[0]?.establishment_id;
      if (!establishmentId) throw new Error("Établissement introuvable.");
      if (!avoirForm.number.trim()) throw new Error("Numéro d'avoir requis.");
      const ht = Number(avoirForm.amount_ht || 0); const tva = Number(avoirForm.vat_amount || 0);
      const ttc = avoirForm.amount_ttc ? Number(avoirForm.amount_ttc) : ht + tva;
      const { data: userData } = await supabase.auth.getUser();
      const { error } = await supabase.from("supplier_credit_notes").insert({
        establishment_id: establishmentId,
        supplier_id: selection.id,
        number: avoirForm.number.trim(),
        credit_date: avoirForm.credit_date || dateLocaleIso(),
        amount_ht: ht, vat_amount: tva, amount_ttc: ttc,
        // amount_used reste à 0 : les utilisations/remboursements passent
        // exclusivement par la RPC apply_supplier_credit_note_usage (source de
        // vérité = supplier_credit_note_usages). Aucun contourne possible.
        amount_used: 0,
        status: avoirForm.status || "en_attente",
        supplier_return_id: avoirForm.supplier_return_id || null,
        created_by: userData.user?.id ?? null,
      });
      if (error) {
        const msg = error.message ?? "";
        if (msg.includes("does not exist")) throw new Error("Avoirs indisponibles : migration 0059 non appliquée sur cet environnement.");
        if (msg.toLowerCase().includes("duplicate") || msg.includes("unique")) throw new Error("Doublon avoir : ce numéro existe déjà.");
        throw new Error(msg);
      }
      setNotice(`Avoir ${avoirForm.number} enregistré (statut ${avoirForm.status}). Avoir non considéré reçu avant confirmation.`);
      setAvoirForm({ number: "", credit_date: "", amount_ht: "", vat_amount: "", amount_ttc: "", amount_used: "0", status: "en_attente", notes: "", supplier_return_id: "" }); setShowAvoirForm(false);
      await ouvrirFiche(selection);
    } catch (e) { setError(e instanceof Error ? e.message : "Création avoir impossible."); }
    finally { setSaving(false); }
  }

  async function verifierDoublonsFournisseur(name: string, phone: string | null, email: string | null) {
    if (!supabase) return { doublons: [] as DoublonFournisseur[], erreur: null as string | null };
    const nom = name.trim().replace(/[,%()]/g, " ").trim();
    const tel = normaliserTelephone(phone);
    const mail = (email ?? "").trim().toLowerCase();
    const filtres: string[] = [];
    if (nom) filtres.push(`name.ilike.%${nom}%`);
    if (tel) filtres.push(`phone.eq.${tel}`);
    if (mail) filtres.push(`email.eq.${mail}`);
    if (!filtres.length) return { doublons: [] as DoublonFournisseur[], erreur: null as string | null };

    const { data, error } = await supabase
      .from("suppliers")
      .select("id, name, contact_name, phone, email, balance_due")
      .or(filtres.join(","))
      .limit(20);
    if (error) return { doublons: [] as DoublonFournisseur[], erreur: error.message };
    return { doublons: (data ?? []) as DoublonFournisseur[], erreur: null as string | null };
  }

  async function ouvrirFormulaire() {
    if (!(await requireManager())) return;
    setForm(FORM_FOURNISSEUR_VIDE);
    setErreurs([]);
    setError(null);
    setNotice(null);
    setOuvert(true);
  }

  /** Libellé d'action pour le sélecteur de fournisseur générique. */
  const ACTION_PICK_LABEL: Record<'bc' | 'cd' | 'bl' | 'retour' | 'avoir', string> = {
    bc: "Nouveau bon de commande",
    cd: "Nouvelle commande directe",
    bl: "Nouveau bon de livraison",
    retour: "Nouveau retour fournisseur",
    avoir: "Nouvel avoir fournisseur",
  };

  /** Après choix du fournisseur dans le sélecteur, ouvre sa fiche avec le formulaire adapté. */
  async function choisirFournisseurPourAction(f: Fournisseur) {
    const action = actionPickFor;
    setActionPickFor(null);
    if (!action) return;
    await ouvrirFiche(f);
    if (action === 'bc') { setOngletFiche('commandes'); setShowCdForm(false); setShowBcForm(true); }
    else if (action === 'cd') { setOngletFiche('commandes'); setShowBcForm(false); setShowCdForm(true); }
    else if (action === 'bl') { setOngletFiche('bl'); setShowBlForm(true); }
    else if (action === 'retour') { setOngletFiche('retours'); setShowRetourForm(true); }
    else if (action === 'avoir') { setOngletFiche('retours'); setShowAvoirForm(true); }
  }

  async function creerFournisseur(event: FormEvent) {
    event.preventDefault();
    if (saving) return; // anti double-soumission (Entrée)
    if (!supabase) return;

    const validation = validerFournisseur(form);
    setErreurs(validation);
    if (validation.length > 0) return;

    setSaving(true);
    setError(null);
    try {
      const { data: profileRows } = await supabase.rpc("get_my_profile");
      const establishmentId = profileRows?.[0]?.establishment_id;
      if (!establishmentId) throw new Error("Établissement introuvable.");

      const { doublons, erreur } = await verifierDoublonsFournisseur(form.name, form.phone, form.email);
      if (erreur) throw new Error(erreur);
      if (doublons.length > 0) {
        setNotice(`⚠ ${doublons.length} fournisseur(s) similaire(s). Ouvrez la fiche existante pour éviter un doublon.`);
        setOuvert(false);
        await ouvrirFiche({
          id: doublons[0].id,
          name: doublons[0].name ?? "",
          contact_name: doublons[0].contact_name,
          phone: doublons[0].phone,
          email: doublons[0].email,
          notes: null,
          balance_due: Number(doublons[0].balance_due ?? 0),
        });
        setSaving(false);
        return;
      }

      const { error: insertError } = await supabase.from("suppliers").insert({
        establishment_id: establishmentId,
        name: form.name.trim(),
        contact_name: form.contact.trim() || null,
        phone: normaliserTelephone(form.phone) || null,
        email: form.email.trim().toLowerCase() || null,
        notes: encoderNotes(metaFournisseur(form), form.notes),
      });
      if (insertError) throw new Error(insertError.message);

      setNotice(`Fournisseur « ${form.name.trim()} » créé.`);
      setOuvert(false);
      setForm(FORM_FOURNISSEUR_VIDE);
      setErreurs([]);
      await charger();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Création impossible.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="space-y-6">
      {/* P1-D : KPI RÉELS — agrégats établissement (RLS), cohérents avec les listes détaillées. */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <article className="carte p-5">
          <p className="text-xs text-[#A7B7A8]">Fournisseurs</p>
          <p className="titre-or mt-1 text-2xl font-extrabold">{loading ? "…" : kpi?.fournisseurs ?? 0}</p>
        </article>
        <article className="carte p-5">
          <p className="text-xs text-[#A7B7A8]">Commandes en cours</p>
          <p className="titre-or mt-1 text-2xl font-extrabold">{loading ? "…" : kpi?.commandesEnCours ?? 0}</p>
          <p className="mt-1 text-[10px] text-[#A7B7A8]">Brouillons + commandées + partiellement reçues</p>
        </article>
        <article className="carte p-5">
          <p className="text-xs text-[#A7B7A8]">Réceptions en retard</p>
          <p className="titre-or mt-1 text-2xl font-extrabold">{loading ? "…" : kpi?.receptionsEnRetard ?? 0}</p>
          <p className="mt-1 text-[10px] text-[#A7B7A8]">Commandées / partielles avec échéance passée</p>
        </article>
        <article className="carte p-5">
          <p className="text-xs text-[#A7B7A8]">Factures à traiter</p>
          <p className="titre-or mt-1 text-2xl font-extrabold">{loading ? "…" : kpi?.facturesAtraiter ?? 0}</p>
          <p className="mt-1 text-[10px] text-[#C5716B]">dont {kpi?.facturesEnRetard ?? 0} en retard de règlement</p>
        </article>
        <article className="carte p-5">
          <p className="text-xs text-[#A7B7A8]">TTC facturé</p>
          <p className="titre-or mt-1 text-2xl font-extrabold">{loading ? "…" : formatMad(kpi?.ttcFacture ?? 0)}</p>
          <p className="mt-1 text-[10px] text-[#A7B7A8]">HT : {formatMad(kpi?.htFacture ?? 0)} — hors factures annulées</p>
        </article>
        <article className="carte p-5">
          <p className="text-xs text-[#A7B7A8]">Réglé</p>
          <p className="titre-or mt-1 text-2xl font-extrabold">{loading ? "…" : formatMad(kpi?.paye ?? 0)}</p>
        </article>
        <article className="carte p-5">
          <p className="text-xs text-[#A7B7A8]">Reste dû</p>
          <p className="titre-or mt-1 text-2xl font-extrabold">{loading ? "…" : formatMad(kpi?.resteDu ?? 0)}</p>
        </article>
        <article className="carte p-5">
          <p className="text-xs text-[#A7B7A8]">Avoirs disponibles</p>
          <p className="titre-or mt-1 text-2xl font-extrabold">{loading ? "…" : formatMad(kpi?.avoirsDisponibles ?? 0)}</p>
          <p className="mt-1 text-[10px] text-[#A7B7A8]">{kpi?.retoursEnCours ?? 0} retour(s) en cours</p>
        </article>
        <article className="carte p-5">
          <p className="text-xs text-[#A7B7A8]">Écarts TTC BC → factures</p>
          <p className="titre-or mt-1 text-2xl font-extrabold">{loading ? "…" : kpi?.ecartsTtc ?? 0}</p>
          <p className="mt-1 text-[10px] text-[#A7B7A8]">Détail ligne à ligne : onglet Historique de chaque fiche</p>
        </article>
      </div>

      {notice && <p role="status" className="rounded-lg bg-[#5D9E7F]/10 px-4 py-3 text-sm text-[#7FBF9E]">{notice}</p>}
      {error && <p role="alert" className="rounded-lg bg-[#C5716B]/15 px-4 py-3 text-sm text-[#C5716B]">{error}</p>}

      {/* Sélecteur de fournisseur générique — partagé par les 5 actions dépendantes d'un fournisseur */}
      {actionPickFor && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center bg-black/75 p-4" role="dialog" aria-modal="true" aria-label={ACTION_PICK_LABEL[actionPickFor]} onClick={(e)=>{ if(e.target===e.currentTarget) setActionPickFor(null); }}>
          <div className="carte w-full max-w-xl p-5">
            <div className="mb-4 flex items-center justify-between gap-3">
              <div><p className="text-xs uppercase tracking-[0.15em] text-[#A7B7A8]">Fournisseurs & Achats</p><h2 className="titre-or mt-1 text-xl font-extrabold">{ACTION_PICK_LABEL[actionPickFor]}</h2><p className="mt-1 text-xs text-[#A7B7A8]">Sélectionnez le fournisseur pour ouvrir le formulaire correspondant.</p></div>
              <button type="button" className="text-2xl text-[#A7B7A8]" onClick={()=>setActionPickFor(null)} aria-label="Fermer">×</button>
            </div>
            <div className="max-h-[50vh] space-y-2 overflow-auto">
              {fournisseurs.map((f) => (
                <button key={f.id} type="button" className="flex w-full items-center justify-between rounded-lg border border-[#8FB59B]/15 bg-[#344440]/40 px-3 py-2.5 text-left transition-colors hover:border-[#D4A843]/40 hover:bg-[#344440]/70" onClick={()=>void choisirFournisseurPourAction(f)}>
                  <span className="font-semibold text-[#DFE7E2]">{f.name}</span>
                  <span className="text-xs text-[#A7B7A8]">{f.phone || f.contact_name || ""}</span>
                </button>
              ))}
              {!fournisseurs.length && <p className="text-sm text-[#A7B7A8]">Aucun fournisseur. Créez d'abord un fournisseur.</p>}
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs uppercase tracking-[0.2em] text-[#A7B7A8]">Achats Supabase</p>
          <h1 className="titre-or mt-1 text-2xl font-extrabold">Fournisseurs & Achats</h1>
          <p className="mt-1 text-sm text-[#A7B7A8]">Fournisseurs, bons de commande, bons de livraison, réceptions, factures, retours & avoirs.</p>
        </div>
      </div>

      {/* Barre d'actions Manager — 6 boutons obligatoires, visibles et opérationnels */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6" role="toolbar" aria-label="Actions Manager">
        <button type="button" onClick={ouvrirFormulaire} className="btn-or flex min-h-[3rem] items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-bold sm:text-sm">
          <span aria-hidden="true">＋</span> Nouveau fournisseur
        </button>
        <button type="button" onClick={()=>setActionPickFor('cd')} className="btn-sec flex min-h-[3rem] items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-semibold sm:text-sm">
          <span aria-hidden="true">＋</span> Nouvelle commande directe
        </button>
        <button type="button" onClick={()=>setActionPickFor('bc')} className="btn-sec flex min-h-[3rem] items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-semibold sm:text-sm">
          <span aria-hidden="true">＋</span> Nouveau bon de commande
        </button>
        <button type="button" onClick={()=>setActionPickFor('bl')} className="btn-sec flex min-h-[3rem] items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-semibold sm:text-sm">
          <span aria-hidden="true">＋</span> Nouveau bon de livraison
        </button>
        <button type="button" onClick={()=>setActionPickFor('retour')} className="btn-sec flex min-h-[3rem] items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-semibold sm:text-sm">
          <span aria-hidden="true">＋</span> Nouveau retour fournisseur
        </button>
        <button type="button" onClick={()=>setActionPickFor('avoir')} className="btn-sec flex min-h-[3rem] items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-semibold sm:text-sm">
          <span aria-hidden="true">＋</span> Nouvel avoir fournisseur
        </button>
      </div>

      <section className="carte overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-[#8FB59B]/10 p-4 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <input
              type="search"
              value={recherche}
              onChange={(e) => setRecherche(e.target.value)}
              placeholder="Rechercher : nom, contact, téléphone, ville, ICE…"
              className="champ min-h-11 w-full pl-10"
              aria-label="Rechercher un fournisseur"
            />
            <span aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[#A7B7A8]">⌕</span>
          </div>
          <label className="shrink-0 text-xs text-[#A7B7A8]">
            Tri{" "}
            <select
              value={triFournisseurs}
              onChange={(e) => setTriFournisseurs(e.target.value as TriFournisseurs)}
              className="champ min-h-9 py-1 text-xs"
              aria-label="Trier les fournisseurs"
            >
              <option value="name_asc">Nom A → Z</option>
              <option value="name_desc">Nom Z → A</option>
              <option value="balance_desc">Solde dû décroissant</option>
              <option value="created_desc">Plus récents</option>
            </select>
          </label>
          <p className="shrink-0 text-xs text-[#A7B7A8]" role="status">
            {loading ? "Chargement…" : `${totalFournisseurs} fournisseur${totalFournisseurs > 1 ? "s" : ""}`}
          </p>
        </div>

        {loading ? (
          <p className="p-8 text-center text-sm text-[#A7B7A8]">Chargement…</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="bg-[#344440]/50 text-xs uppercase text-[#A7B7A8]">
                <tr>
                  <th className="px-5 py-3">Fournisseur</th>
                  <th className="px-5 py-3">Contact</th>
                  <th className="px-5 py-3">Téléphone</th>
                  <th className="px-5 py-3 text-right">Solde dû</th>
                  <th className="px-5 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#8FB59B]/10">
                {fournisseurs.map((f) => {
                  const solde = Number(f.balance_due ?? 0);
                  const meta = metaFournisseurDe(f);
                  const initiale = (f.name || "?").trim().charAt(0).toUpperCase();
                  return (
                    <tr key={f.id} className="group">
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-3">
                          <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#D4A843]/15 text-sm font-extrabold text-[#F2D58A] ring-1 ring-[#D4A843]/30">{initiale}</span>
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-[#E8ECE8]">{f.name}</p>
                            <p className="mt-1 flex flex-wrap items-center gap-1.5">
                              {meta.categorie && <span className="badge-pro">{meta.categorie}</span>}
                              {meta.ice && <span className="text-[10px] text-[#8FB59B]">ICE {meta.ice}</span>}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-4 text-[#A7B7A8]">{f.contact_name ?? "—"}</td>
                      <td className="px-5 py-4 text-[#A7B7A8]">
                        {f.phone ?? "—"}
                        {(meta.ville || meta.adresse) && (
                          <span className="block text-[11px] text-[#8FB59B]">
                            {[meta.adresse, meta.ville].filter(Boolean).join(", ")}
                          </span>
                        )}
                      </td>
                      <td className={`px-5 py-4 text-right font-bold ${solde > 0.001 ? "text-[#8FB59B]" : "text-[#5D9E7F]"}`}>
                        {formatMad(solde)}
                      </td>
                      <td className="px-5 py-4 text-right">
                        <button type="button" onClick={() => void ouvrirFiche(f)} className="btn-sec px-4 py-2 text-xs font-semibold">
                          Ouvrir la fiche
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!totalFournisseurs && (
              <p className="p-8 text-center text-sm text-[#A7B7A8]">
                {recherche.trim() ? "Aucun résultat pour cette recherche." : "Aucun fournisseur — créez le premier avec « + Nouveau fournisseur »."}
              </p>
            )}
          </div>
        )}
        {!loading && totalFournisseurs > 0 && (
          <div className="border-t border-[#8FB59B]/10 p-4">
            <BarrePagination
              page={pageFournisseurs}
              pages={Math.max(1, Math.ceil(totalFournisseurs / PAGE_TAILLE_FOURNISSEURS))}
              total={totalFournisseurs}
              unit="fournisseur(s)"
              canPrev={pageFournisseurs > 1}
              canNext={pageFournisseurs < Math.max(1, Math.ceil(totalFournisseurs / PAGE_TAILLE_FOURNISSEURS))}
              onPrev={() => void chargerFournisseurs(recherche, pageFournisseurs - 1, triFournisseurs)}
              onNext={() => void chargerFournisseurs(recherche, pageFournisseurs + 1, triFournisseurs)}
            />
          </div>
        )}
      </section>

      {/* Fiche fournisseur */}
      {selection && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/70 p-5" role="dialog" aria-modal="true" aria-label="Fiche fournisseur">
          <div className="carte my-4 w-full max-w-3xl p-6">
            <div className="flex items-start justify-between gap-4">
              <div className="flex min-w-0 items-start gap-4">
                <span aria-hidden="true" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#D4A843]/15 text-lg font-extrabold text-[#F2D58A] ring-1 ring-[#D4A843]/30">{(selection.name || "?").trim().charAt(0).toUpperCase()}</span>
                <div className="min-w-0">
                <p className="text-xs uppercase tracking-[0.2em] text-[#A7B7A8]">Fiche fournisseur</p>
                <h2 className="titre-or mt-1 truncate text-xl font-extrabold">{selection.name}</h2>
                <p className="mt-1 text-sm text-[#A7B7A8]">
                  {selection.contact_name ?? "Contact —"} · {selection.phone ?? "tél. —"} {selection.email ? `· ${selection.email}` : ""}
                </p>
                <p className="mt-2 flex flex-wrap items-center gap-2">
                  {metaFournisseurDe(selection).categorie && <span className="badge-pro">{metaFournisseurDe(selection).categorie}</span>}
                  {metaFournisseurDe(selection).ice && <span className="badge-pro badge-pro--vert">ICE {metaFournisseurDe(selection).ice}</span>}
                  {metaFournisseurDe(selection).rc && <span className="badge-pro">RC {metaFournisseurDe(selection).rc}</span>}
                </p>
                {(metaFournisseurDe(selection).adresse || metaFournisseurDe(selection).ville || metaFournisseurDe(selection).conditions || metaFournisseurDe(selection).delai) && (
                  <dl className="mt-3 grid gap-x-6 gap-y-1 text-[11px] text-[#A7B7A8] sm:grid-cols-2">
                    {metaFournisseurDe(selection).adresse && (
                      <div className="flex justify-between gap-3"><dt>Adresse</dt><dd className="text-right text-[#DFE7E2]">{metaFournisseurDe(selection).adresse}{metaFournisseurDe(selection).ville ? `, ${metaFournisseurDe(selection).ville}` : ""}</dd></div>
                    )}
                    {metaFournisseurDe(selection).conditions && (
                      <div className="flex justify-between gap-3"><dt>Paiement</dt><dd className="text-right text-[#DFE7E2]">{metaFournisseurDe(selection).conditions}</dd></div>
                    )}
                    {metaFournisseurDe(selection).delai && (
                      <div className="flex justify-between gap-3"><dt>Délai</dt><dd className="text-right text-[#DFE7E2]">{metaFournisseurDe(selection).delai}</dd></div>
                    )}
                  </dl>
                )}
                {decoderNotes(selection.notes).texte && <p className="mt-2 text-xs text-[#A7B7A8]">Notes : {decoderNotes(selection.notes).texte}</p>}
                </div>
              </div>
              <button type="button" onClick={() => setSelection(null)} className="text-2xl text-[#A7B7A8]" aria-label="Fermer">×</button>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#8FB59B]/20 bg-[#344440]/40 p-4">
              <div>
                <p className="text-[10px] uppercase tracking-[0.15em] text-[#A7B7A8]">Solde dû</p>
                <p className={`titre-or mt-1 text-2xl font-extrabold ${Number(selection.balance_due) > 0.001 ? "text-[#8FB59B]" : "text-[#5D9E7F]"}`}>
                  {formatMad(Number(selection.balance_due ?? 0))}
                </p>
              </div>
              <p className="text-xs text-[#A7B7A8]">
                {commandes.length} commande(s) au total
              </p>
            </div>

            <div className="mt-5 flex flex-wrap gap-2">
              {([["informations","Informations"],["commandes","Bons de commande"],["bl","Bons de livraison"],["receptions","Réceptions"],["factures","Factures"],["retours","Retours & avoirs"],["historique","Historique"],["documents","Documents"]] as const).map(([k,l]) => (
                <button key={k} type="button" onClick={() => setOngletFiche(k)} className={`rounded-full px-3 py-1.5 text-xs font-semibold ${ongletFiche===k?"bg-[#D4A843]/20 text-[#F2D58A]":"bg-[#344440] text-[#A7B7A8] hover:text-[#DFE7E2]"}`}>{l}</button>
              ))}
            </div>
            {chargementFiche ? (<p className="py-6 text-center text-sm text-[#A7B7A8]">Chargement…</p>) : (
              <div className="mt-3 space-y-3">
                {ongletFiche === "informations" && (
                  <div className="grid gap-3 rounded-xl border border-[#8FB59B]/10 bg-[#344440]/30 p-4 text-sm text-[#DFE7E2] sm:grid-cols-2">
                    <p><span className="text-[#A7B7A8]">Fournisseur :</span> {selection.name}</p>
                    <p><span className="text-[#A7B7A8]">Contact :</span> {selection.contact_name || "—"}</p>
                    <p><span className="text-[#A7B7A8]">Téléphone :</span> {selection.phone || "—"}</p>
                    <p><span className="text-[#A7B7A8]">Email :</span> {selection.email || "—"}</p>
                    <p><span className="text-[#A7B7A8]">Solde dû :</span> <span className="font-bold text-[#F2D58A]">{formatMad(Number(selection.balance_due ?? 0))}</span></p>
                    {soldeF && (<>
                      <p><span className="text-[#A7B7A8]">Total facturé (annulations exclues) :</span> {formatMad(Number(soldeF.total_facture))}</p>
                      <p><span className="text-[#A7B7A8]">Total payé (paiements enregistrés) :</span> {formatMad(Number(soldeF.total_paye))}</p>
                      <p><span className="text-[#A7B7A8]">Avoirs valides / utilisés :</span> {formatMad(Number(soldeF.avoirs_valides))} / {formatMad(Number(soldeF.avoirs_utilises))}</p>
                      <p><span className="text-[#A7B7A8]">Solde fournisseur (dû − avoirs utilisés) :</span> <span className="font-bold text-[#F2D58A]">{formatMad(Number(soldeF.solde_fournisseur))}</span></p>
                    </>)}
                  </div>
                )}

                {ongletFiche === "commandes" && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-[#A7B7A8]">Réception via RPC transactionnelle uniquement (0059). Aucune écriture stock client-side. Livraisons partielles/multiples supportées.</p><button type="button" onClick={()=>setShowBcForm(v=>!v)} className="btn-sec px-3 py-1.5 text-xs">{showBcForm?"Fermer":"+ Nouveau bon de commande"}</button><button type="button" onClick={()=>setShowCdForm(v=>!v)} className="btn-sec px-3 py-1.5 text-xs">{showCdForm?"Fermer":"+ Nouvelle commande directe"}</button></div>
                    {showBcForm && (
                      <div className="space-y-3 rounded-xl border border-[#8FB59B]/10 bg-[#344440]/30 p-4">
                        <div className="grid gap-2 sm:grid-cols-2">
                          <input className="champ" placeholder="Réf. BC (auto si vide)" value={bcForm.reference} onChange={e=>setBcForm({...bcForm,reference:e.target.value})} />
                          <ChampDateFr label="Date de commande" value={bcForm.ordered_at} onChange={(iso)=>setBcForm({...bcForm,ordered_at:iso})} />
                          <ChampDateFr label="Livraison prévue" value={bcForm.expected_at} onChange={(iso)=>setBcForm({...bcForm,expected_at:iso})} />
                          <input className="champ" placeholder="Notes" value={bcForm.notes} onChange={e=>setBcForm({...bcForm,notes:e.target.value})} />
                        </div>
                        <div className="overflow-x-auto">
                          <table data-testid="bc-lines-table" className="w-full min-w-[1100px] text-left text-xs">
                            <thead className="text-[#A7B7A8]"><tr><th className="py-1 pr-2">Type</th><th className="py-1 pr-2">Produit catalogue / désignation</th><th className="py-1 pr-2">Qté</th><th className="py-1 pr-2">PU HT</th><th className="py-1 pr-2">Remise %</th><th className="py-1 pr-2">TVA %</th><th className="py-1">Total HT</th></tr></thead>
                            <tbody>
                              {bcLines.map((l,idx)=>{ const q=Number(l.quantity||0), pu=Number(l.unit_price||0), rem=Number(l.discount_pct||0); const lineHt=q*pu*(1-rem/100);
                                return (
                                <tr key={idx} className="align-top">
                                  <td className="py-1 pr-2">
                                    <select className="champ" value={l.kind} onChange={e=>{ const kind=e.target.value as 'product'|'service'; setBcLines(bcLines.map((x,i)=>i===idx?{...x,kind, product_id: kind==='service'?null:x.product_id}:x)); }}>
                                      <option value="product">Produit (stock)</option>
                                      <option value="service">Service / frais</option>
                                    </select>
                                  </td>
                                  <td className="py-1 pr-2">
                                    {l.kind==='product' ? (
                                      <div className="space-y-1">
                                        <ChampCascadeStock line={l} onPatch={patch=>setBcLines(bcLines.map((x,i)=>i===idx?{...x,...patch}:x))} />
                                        <input className="champ" placeholder="Désignation ligne" value={l.label} onChange={e=>setBcLines(bcLines.map((x,i)=>i===idx?{...x,label:e.target.value}:x))} />
                                      </div>
                                    ) : (
                                      <input className="champ" placeholder="Libellé service / frais" value={l.label} onChange={e=>setBcLines(bcLines.map((x,i)=>i===idx?{...x,label:e.target.value, product_id:null}:x))} />
                                    )}
                                  </td>
                                  <td className="py-1 pr-2"><input aria-label="Quantité" className="champ" value={l.quantity} onChange={e=>setBcLines(bcLines.map((x,i)=>i===idx?{...x,quantity:e.target.value}:x))} /></td>
                                  <td className="py-1 pr-2"><input aria-label="PU HT" className="champ" value={l.unit_price} onChange={e=>setBcLines(bcLines.map((x,i)=>i===idx?{...x,unit_price:e.target.value}:x))} /></td>
                                  <td className="py-1 pr-2"><input aria-label="Remise %" className="champ" value={l.discount_pct} onChange={e=>setBcLines(bcLines.map((x,i)=>i===idx?{...x,discount_pct:e.target.value}:x))} /></td>
                                  <td className="py-1 pr-2"><input aria-label="TVA %" className="champ" value={l.tva_pct} onChange={e=>setBcLines(bcLines.map((x,i)=>i===idx?{...x,tva_pct:e.target.value}:x))} /></td>
                                  <td className="py-1 text-[#DFE7E2]">{lineHt.toFixed(2)}</td>
                                </tr>
                              );})}
                            </tbody>
                          </table>
                        </div>
                        <div className="flex flex-wrap items-center gap-3">
                          <button type="button" className="btn-sec px-3 py-1.5 text-xs" onClick={()=>setBcLines([...bcLines, emptyBcLine()])}>+ Ligne</button>
                          {(() => { const t=calcBcTotals(bcLines); return <p className="text-xs text-[#DFE7E2]">HT {t.ht.toFixed(2)} · TVA {t.tva.toFixed(2)} · <span className="font-bold text-[#F2D58A]">TTC {t.ttc.toFixed(2)} MAD</span></p>; })()}
                        </div>
                        <div><button type="button" disabled={saving} onClick={()=>void creerBonCommande()} className="btn-or px-4 py-2 text-xs disabled:opacity-40">{saving?"Création…":"Créer le bon de commande"}</button></div>
                      </div>
                    )}
                    {showCdForm && (
                      <div className="space-y-3 rounded-xl border border-[#8FB59B]/10 bg-[#344440]/30 p-4">
                        <div className="grid gap-2 sm:grid-cols-2">
                          <input className="champ" placeholder="Réf. CD (auto si vide)" value={cdForm.reference} onChange={e=>setCdForm({...cdForm,reference:e.target.value})} />
                          <ChampDateFr label="Date de commande" value={cdForm.ordered_at} onChange={(iso)=>setCdForm({...cdForm,ordered_at:iso})} />
                          <select className="champ" value={cdForm.source_channel} onChange={e=>setCdForm({...cdForm,source_channel:e.target.value})}><option value="telephone">Téléphone</option><option value="email">Email</option><option value="comptoir">Comptoir</option><option value="autre">Autre</option></select>
                          <input className="champ" placeholder="Responsable (nom)" value={cdForm.ordered_by_name} onChange={e=>setCdForm({...cdForm,ordered_by_name:e.target.value})} />
                          <ChampDateFr label="Livraison prévue" value={cdForm.expected_at || ""} onChange={(iso)=>setCdForm({...cdForm,expected_at:iso})} />
                          <input className="champ" placeholder="Notes / commentaire" value={cdForm.notes} onChange={e=>setCdForm({...cdForm,notes:e.target.value})} />
                        </div>
                        <div className="overflow-x-auto">
                          <table data-testid="cd-lines-table" className="w-full min-w-[1100px] text-left text-xs">
                            <thead className="text-[#A7B7A8]"><tr><th className="py-1 pr-2">Type</th><th className="py-1 pr-2">Produit catalogue / désignation</th><th className="py-1 pr-2">Qté</th><th className="py-1 pr-2">PU HT</th><th className="py-1 pr-2">Remise %</th><th className="py-1 pr-2">TVA %</th><th className="py-1">Total HT</th></tr></thead>
                            <tbody>
                              {cdLines.map((l,idx)=>{ const q=Number(l.quantity||0), pu=Number(l.unit_price||0), rem=Number(l.discount_pct||0); const lineHt=q*pu*(1-rem/100);
                                return (
                                <tr key={idx} className="align-top">
                                  <td className="py-1 pr-2">
                                    <select className="champ" value={l.kind} onChange={e=>{ const kind=e.target.value as 'product'|'service'; setCdLines(cdLines.map((x,i)=>i===idx?{...x,kind, product_id: kind==='service'?null:x.product_id}:x)); }}>
                                      <option value="product">Produit (stock)</option>
                                      <option value="service">Service / frais</option>
                                    </select>
                                    {l.kind==='product' ? (
                                      <div className="space-y-1">
                                        <ChampCascadeStock line={l} onPatch={patch=>setCdLines(cdLines.map((x,i)=>i===idx?{...x,...patch}:x))} />
                                        <input className="champ" placeholder="Désignation ligne" value={l.label} onChange={e=>setCdLines(cdLines.map((x,i)=>i===idx?{...x,label:e.target.value}:x))} />
                                      </div>
                                    ) : (
                                      <input className="champ" placeholder="Libellé service / frais" value={l.label} onChange={e=>setCdLines(cdLines.map((x,i)=>i===idx?{...x,label:e.target.value, product_id:null}:x))} />
                                    )}
                                  </td>
                                  <td className="py-1 pr-2"><input aria-label="Quantité" className="champ" value={l.quantity} onChange={e=>setCdLines(cdLines.map((x,i)=>i===idx?{...x,quantity:e.target.value}:x))} /></td>
                                  <td className="py-1 pr-2"><input aria-label="PU HT" className="champ" value={l.unit_price} onChange={e=>setCdLines(cdLines.map((x,i)=>i===idx?{...x,unit_price:e.target.value}:x))} /></td>
                                  <td className="py-1 pr-2"><input aria-label="Remise %" className="champ" value={l.discount_pct} onChange={e=>setCdLines(cdLines.map((x,i)=>i===idx?{...x,discount_pct:e.target.value}:x))} /></td>
                                  <td className="py-1 pr-2"><input aria-label="TVA %" className="champ" value={l.tva_pct} onChange={e=>setCdLines(cdLines.map((x,i)=>i===idx?{...x,tva_pct:e.target.value}:x))} /></td>
                                  <td className="py-1 pr-2 text-right font-semibold text-[#DFE7E2]">{lineHt.toFixed(2)}</td>
                                  <td className="py-1"><button type="button" className="btn-sec px-2 py-1 text-xs text-[#C5716B]" onClick={()=>setCdLines(cdLines.filter((_,i)=>i!==idx))}>X</button></td>
                                </tr>
                                );})}
                              {!cdLines.length && <tr><td className="px-3 py-2 text-center text-[#A7B7A8]">Aucune ligne.</td></tr>}
                            </tbody>
                          </table>
                        </div>
                        <div className="flex flex-wrap items-center gap-3">
                          <button type="button" className="btn-sec px-3 py-1.5 text-xs" onClick={()=>setCdLines([...cdLines, emptyBcLine()])}>+ Ligne</button>
                          {(() => { const t=calcBcTotals(cdLines); return <p className="text-xs text-[#DFE7E2]">HT {t.ht.toFixed(2)} · TVA {t.tva.toFixed(2)} · <span className="font-bold text-[#F2D58A]">TTC {t.ttc.toFixed(2)} MAD</span></p>; })()}
                        </div>
                        <div><button type="button" disabled={saving} onClick={()=>void creerCommandeDirecte()} className="btn-or px-4 py-2 text-xs disabled:opacity-40">{saving?"Création…":"Créer la commande directe"}</button></div>
                      </div>
                    )}
                    <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-[#A7B7A8]">
                      <label>
                        Statut{" "}
                        <select value={filtreStatutCommandes} onChange={(e) => setFiltreStatutCommandes(e.target.value)} className="champ min-h-8 py-0.5 text-xs" aria-label="Filtrer les commandes par statut">
                          <option value="tous">Tous</option>
                          <option value="draft">Brouillon</option>
                          <option value="sent">Commandée</option>
                          <option value="partially_received">Réception partielle</option>
                          <option value="received">Reçue</option>
                          <option value="cancelled">Annulée</option>
                        </select>
                      </label>
                      <label>
                        Tri{" "}
                        <select value={triCommandes} onChange={(e) => setTriCommandes(e.target.value as "date_desc" | "date_asc" | "reference_asc" | "montant_desc")} className="champ min-h-8 py-0.5 text-xs" aria-label="Trier les commandes">
                          <option value="date_desc">Plus récentes</option>
                          <option value="date_asc">Plus anciennes</option>
                          <option value="reference_asc">Référence A → Z</option>
                          <option value="montant_desc">Montant décroissant</option>
                        </select>
                      </label>
                      <span role="status">{pgCommandes.total} commande(s)</span>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[920px] text-left text-sm">
                        <thead className="bg-[#344440]/50 text-xs uppercase text-[#A7B7A8]"><tr><th className="px-4 py-3">N° BC</th><th className="px-4 py-3">Fournisseur</th><th className="px-4 py-3">Date</th><th className="px-4 py-3">Statut</th><th className="px-4 py-3 text-right">Montant</th><th className="px-4 py-3 text-right">Payé</th><th className="px-4 py-3 text-right">Action</th></tr></thead>
                        <tbody className="divide-y divide-[#8FB59B]/10">
                          {pgCommandes.slice.map((c)=>{ const info=STATUTS_PO[c.status]??STATUTS_PO.draft; return (<tr key={c.id}><td className="px-4 py-3 font-semibold text-[#DFE7E2]">{c.reference}</td><td className="px-4 py-3 text-[#A7B7A8]">{selection.name}</td><td className="px-4 py-3 text-[#A7B7A8]">{new Date(c.ordered_at).toLocaleDateString("fr-FR")}</td><td className="px-4 py-3"><span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${info.classe}`}>{info.label}</span></td><td className="px-4 py-3 text-right font-bold text-[#E8ECE8]">{formatMad(Number(c.total_amount))}</td><td className="px-4 py-3 text-right text-[#A7B7A8]">{formatMad(Number(c.paid_amount))}</td><td className="px-4 py-3 text-right"><div className="flex justify-end gap-2"><button type="button" onClick={()=>void ouvrirBcDetail(c)} className="btn-sec px-2 py-1 text-xs">Voir/Impr.</button> {(c.status==="ordered"||c.status==="partial"||c.status==="sent"||c.status==="partially_received") && (<button type="button" disabled={traitement===c.id} onClick={()=>void recevoirCommande(c)} className="btn-or px-2.5 py-1.5 text-xs disabled:opacity-40">{traitement===c.id?"Réception…":"Réceptionner"}</button>)}</div></td></tr>); })}
                        </tbody>
                      </table>
                      {!commandesTriees.length && <p className="p-6 text-center text-sm text-[#A7B7A8]">Aucune commande{filtreStatutCommandes !== "tous" ? " pour ce filtre" : ""}.</p>}
                    </div>
                    <div className="p-4 pt-2">
                      <BarrePagination page={pgCommandes.page} pages={pgCommandes.pages} total={pgCommandes.total} unit="commande(s)" canPrev={pgCommandes.canPrev} canNext={pgCommandes.canNext} onPrev={pgCommandes.prev} onNext={pgCommandes.next} />
                    </div>

                    {bcDetail && (
                      <div className="rounded-xl border border-[#D4A843]/20 bg-[#344440]/30 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-sm font-semibold text-[#DFE7E2]">Rapprochement BC {bcDetail.commande.reference}</p>
                          <div className="flex gap-2">
                            <button type="button" className="btn-sec px-3 py-1.5 text-xs" onClick={()=>imprimerBc(bcDetail)}>Imprimer BC</button>
                            {bcDetail.commande.status === "draft" && (
                              <button type="button" disabled={traitement===bcDetail.commande.id} className="btn-sec px-3 py-1.5 text-xs" onClick={marquerCommande} data-testid="mark-ordered-btn">Marquer commandée</button>
                            )}
                            {(bcDetail.commande.status === "draft" || bcDetail.commande.status === "ordered" || bcDetail.commande.status === "sent") && (
                              <button type="button" disabled={traitement===bcDetail.commande.id} className="btn-sec px-3 py-1.5 text-xs text-[#C5716B]" onClick={()=>void annulerCommande(bcDetail.commande)}>Annuler BC</button>
                            )}
                            <button type="button" className="btn-sec px-3 py-1.5 text-xs" onClick={()=>setBcDetail(null)}>Fermer</button>
                          </div>
                        </div>
                        <div className="mt-3 overflow-x-auto">
                          <table className="w-full min-w-[760px] text-left text-xs">
                            <thead className="bg-[#344440]/50 uppercase text-[#A7B7A8]"><tr><th className="px-3 py-2">Désignation</th><th className="px-3 py-2">Produit catalogue</th><th className="px-3 py-2 text-right">Commandé</th><th className="px-3 py-2 text-right">Déjà reçu</th><th className="px-3 py-2 text-right">Restant</th><th className="px-3 py-2 text-right">PU HT</th><th className="px-3 py-2 text-right">Total HT</th></tr></thead>
                            <tbody className="divide-y divide-[#8FB59B]/10">
                              {bcDetail.items.map(it=>{ const q=Number(it.quantity||0), r=Number(it.received_quantity||0), rest=Math.max(0,q-r); const pu=Number(it.unit_price||0); const prod = it.product_id ? catalogProducts.find(p=>p.id===it.product_id) : null; return (<tr key={it.id} className={rest>0?"":"opacity-70"}><td className="px-3 py-2 text-[#DFE7E2]">{it.label}</td><td className="px-3 py-2 text-xs">{prod ? <span className="text-[#7FBF9E]">{prod.nom}{prod.reference?` (${prod.reference})`:''}</span> : <span className="text-[#C5716B]">Non lié</span>}</td><td className="px-3 py-2 text-right text-[#A7B7A8]">{q}</td><td className="px-3 py-2 text-right text-[#A7B7A8]">{r}</td><td className={`px-3 py-2 text-right font-semibold ${rest>0?"text-[#F2D58A]":"text-[#7FBF9E]"}`}>{rest}</td><td className="px-3 py-2 text-right text-[#A7B7A8]">{pu.toFixed(2)}</td><td className="px-3 py-2 text-right text-[#DFE7E2]">{(q*pu).toFixed(2)}</td></tr>); })}
                            </tbody>
                          </table>
                          {!bcDetail.items.length && <p className="p-3 text-sm text-[#A7B7A8]">Aucune ligne détaillée.</p>}
                           {(bcDetail.commande.status === "ordered" || bcDetail.commande.status === "partial" || bcDetail.commande.status === "sent" || bcDetail.commande.status === "partially_received") && (
                            <div className="mt-3">
                              <button type="button" className="btn-or px-3 py-1.5 text-xs" onClick={()=>setShowRecepDetail(v=>!v)}>{showRecepDetail?"Fermer réception détaillée":"Réception détaillée (accepté/refusé)"}</button>
                            </div>
                          )}
                          {showRecepDetail && (
                            <div className="mt-3 space-y-2 rounded-lg border border-[#D4A843]/20 p-3">
                              <p className="text-xs text-[#A7B7A8]">Saisissez les quantités acceptées/refusées. Seules les quantités acceptées entreront en stock (validation serveur RPC v2). Refus/endommagés ne bougent pas le stock.</p>
                              {recepBl && <p className="text-xs font-semibold text-[#F2D58A]">Réception liée au BL {recepBl.internal_reference} — chaque ligne traitée sera rattachée à sa ligne BL (traçabilité BL → réception).</p>}
                              <div className="overflow-x-auto">
                                <table data-testid="reception-table" className="w-full min-w-[860px] text-left text-xs">
                                  <thead className="text-[#A7B7A8]"><tr><th className="py-1 pr-2">Produit</th><th className="py-1 pr-2">Commandé</th><th className="py-1 pr-2">Déjà reçu</th><th className="py-1 pr-2">Restant</th><th className="py-1 pr-2">Accepté</th><th className="py-1 pr-2">Refusé</th><th className="py-1 pr-2">Endommagé</th><th className="py-1 pr-2">Commentaire</th></tr></thead>
                                  <tbody>
                                    {recepLines.map((l,idx)=>{ const remaining=Math.max(0,l.ordered-l.already); return (
                                      <tr key={l.purchase_order_item_id}>
                                        <td className="py-1 pr-2 text-[#DFE7E2]">{l.label}</td>
                                        <td className="py-1 pr-2 text-[#A7B7A8]">{l.ordered}</td>
                                        <td className="py-1 pr-2 text-[#A7B7A8]">{l.already}</td>
                                        <td className="py-1 pr-2 text-[#F2D58A]">{remaining}</td>
                                        <td className="py-1 pr-2"><input className="champ" value={l.accepted} onChange={e=>setRecepLines(recepLines.map((x,i)=>i===idx?{...x,accepted:e.target.value}:x))} /></td>
                                        <td className="py-1 pr-2"><input className="champ" value={l.refused} onChange={e=>setRecepLines(recepLines.map((x,i)=>i===idx?{...x,refused:e.target.value}:x))} /></td>
                                        <td className="py-1 pr-2"><input className="champ" value={l.damaged} onChange={e=>setRecepLines(recepLines.map((x,i)=>i===idx?{...x,damaged:e.target.value}:x))} /></td>
                                        <td className="py-1 pr-2"><input className="champ" value={l.comment} onChange={e=>setRecepLines(recepLines.map((x,i)=>i===idx?{...x,comment:e.target.value}:x))} /></td>
                                      </tr>
                                    );})}
                                  </tbody>
                                </table>
                              </div>
                              <button type="button" disabled={saving || traitement===bcDetail.commande.id} className="btn-or px-4 py-2 text-xs disabled:opacity-40" onClick={()=>void recevoirCommandeDetaillee(bcDetail.commande)} data-testid="validate-reception-btn">{traitement===bcDetail.commande.id?"Validation…":"Valider la réception (RPC v2, transactionnelle)"}</button>
                            </div>
                          )}
                          {(() => { const receivedQty = bcDetail.items.reduce((s,it)=>s+Number(it.received_quantity||0),0); const canEdit = receivedQty===0 && (bcDetail.commande.status==="draft"||bcDetail.commande.status==="ordered"||bcDetail.commande.status==="sent"); return canEdit ? (
                            <div className="mt-3">
                              <button type="button" className="btn-sec px-3 py-1.5 text-xs" onClick={()=>setBcEditMode(v=>!v)}>{bcEditMode?"Fermer édition":"Modifier lignes"}</button>
                            </div>
                          ) : <p className="mt-2 text-xs text-[#A7B7A8]">Lignes verrouillées (commande partiellement/totalement réceptionnée ou statut non modifiable).</p>; })()}
                          {bcEditMode && (
                            <div className="mt-3 space-y-2 rounded-lg border border-[#8FB59B]/10 p-3">
                              {bcEditLines.map((l,idx)=>(
                                <div key={idx} className="grid gap-2 sm:grid-cols-2">
                                  <div className="space-y-2">
                                    <input className="champ" placeholder="Désignation" value={l.label} onChange={e=>setBcEditLines(bcEditLines.map((x,i)=>i===idx?{...x,label:e.target.value}:x))} />
                                    <ChampCascadeStock line={l} onPatch={patch=>setBcEditLines(bcEditLines.map((x,i)=>i===idx?{...x,...patch}:x))} />
                                    <p className="text-[10px] text-[#A7B7A8]">Sans produit lié = ligne service/frais (aucun mouvement de stock à la réception).</p>
                                  </div>
                                  <div className="grid gap-2">
                                    <input className="champ" placeholder="Qté" value={l.quantity} onChange={e=>setBcEditLines(bcEditLines.map((x,i)=>i===idx?{...x,quantity:e.target.value}:x))} />
                                    <input className="champ" placeholder="PU HT (net)" value={l.unit_price} onChange={e=>setBcEditLines(bcEditLines.map((x,i)=>i===idx?{...x,unit_price:e.target.value}:x))} />
                                    <input aria-label="TVA %" className="champ" placeholder="TVA %" value={l.tva_pct ?? ""} onChange={e=>setBcEditLines(bcEditLines.map((x,i)=>i===idx?{...x,tva_pct:e.target.value}:x))} />
                                    <button type="button" className="btn-sec px-2 py-1 text-xs text-[#C5716B]" onClick={()=>setBcEditLines(bcEditLines.filter((_,i)=>i!==idx))}>Supprimer</button>
                                  </div>
                                </div>
                              ))}
                              <div className="flex gap-2"><button type="button" className="btn-sec px-3 py-1.5 text-xs" onClick={()=>setBcEditLines([...bcEditLines,{label:"",quantity:"1",unit_price:"0",product_id:null,discount_pct:"0",tva_pct:"0",typeCat:'',marque:'',modele:''}])}>+ Ligne</button><button type="button" disabled={saving} className="btn-or px-3 py-1.5 text-xs disabled:opacity-40" onClick={()=>void sauvegarderLignesBc()}>{saving?"Enregistrement…":"Enregistrer les lignes"}</button></div>
                            </div>
                          )}
                          <p className="mt-2 text-xs text-[#A7B7A8]">Rapprochement BC/BL : livré/accepté/refusé/anomalies détaillés disponibles après migration 0059 (lignes BL). Réception restante validée uniquement via RPC transactionnelle (anti-doublon, livraisons partielles/multiples).</p>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {ongletFiche === "bl" && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-[#A7B7A8]">Saisie manuelle BL. Import PDF/photo (référence). Code-barres/QR manuel. OCR = préparation non opérationnelle. Doublon réf. fournisseur bloqué DB.</p><button type="button" onClick={()=>setShowBlForm(v=>!v)} className="btn-sec px-3 py-1.5 text-xs">{showBlForm?"Fermer":"Nouveau BL"}</button></div>
                    {showBlForm && (
                      <div className="space-y-3 rounded-xl border border-[#8FB59B]/10 bg-[#344440]/30 p-4">
                        <div className="grid gap-2 sm:grid-cols-2">
                          <input className="champ" placeholder="Réf. BL fournisseur" value={blForm.supplier_reference} onChange={e=>setBlForm({...blForm,supplier_reference:e.target.value})} />
                          <ChampDateFr label="Date du BL" value={blForm.document_date} onChange={(iso)=>setBlForm({...blForm,document_date:iso})} />
                          <select className="champ" value={blForm.purchase_order_id} onChange={e=>setBlForm({...blForm,purchase_order_id:e.target.value})}><option value="">Associer à une commande (optionnel — BL sans BC possible)</option>{commandes.map(c=>(<option key={c.id} value={c.id}>{c.reference}{c.order_kind === 'commande_directe' ? ' · commande directe' : ''}</option>))}</select>
                          <div className="flex gap-2">
                            <input className="champ flex-1" placeholder="Code-barres / QR" value={blForm.barcode} onChange={e=>setBlForm({...blForm,barcode:e.target.value})} />
                            <button type="button" className="btn-sec px-2 py-1 text-xs" onClick={async()=>{ try { const BD=(window as any).BarcodeDetector; if(!BD){ setError("Scan caméra non disponible sur cet appareil/navigateur. Saisie manuelle requise."); return;} const det=new BD({formats:["qr_code","ean_13","code_128","code_39","ean_8","upc_a"]}); const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:"environment"}}); const video=document.createElement("video"); video.srcObject=stream; await video.play(); await new Promise(r=>setTimeout(r,800)); const canvas=document.createElement("canvas"); canvas.width=video.videoWidth||640; canvas.height=video.videoHeight||480; canvas.getContext("2d")?.drawImage(video,0,0); stream.getTracks().forEach(t=>t.stop()); const codes=await det.detect(canvas); if(codes?.[0]?.rawValue) setBlForm(f=>({...f, barcode: codes[0].rawValue})); else setError("Aucun code détecté. Réessayez ou saisissez manuellement."); } catch { setError("Scan caméra indisponible. Saisie manuelle requise."); } }}>Scan</button>
                          </div>
                          <label className="text-xs text-[#A7B7A8] sm:col-span-2">Import PDF/photo (référence document ; OCR préparation, non opérationnel)
                            <input className="champ mt-1" type="file" accept="application/pdf,image/*" onChange={e=>{ const f=e.target.files?.[0] ?? null; setBlFile(f); setBlForm({...blForm, document_name: f?f.name:""}); }} />
                            {blForm.document_name && <span className="mt-1 block text-[11px] text-[#DFE7E2]">Document sélectionné : {blForm.document_name} (sera téléversé dans le stockage privé à l'enregistrement).</span>}
                          </label>
                          <input className="champ sm:col-span-2" placeholder="Notes / anomalies" value={blForm.notes} onChange={e=>setBlForm({...blForm,notes:e.target.value})} />
                        </div>
                        <div className="overflow-x-auto">
                          <p className="mb-2 text-xs font-semibold text-[#DFE7E2]">Lignes BL (détail)</p>
                                                                                  <table data-testid="bl-lines-table" className="w-full min-w-[860px] text-left text-xs">
                            <thead className="text-[#A7B7A8]"><tr><th className="py-1 pr-2">Produit / réf</th><th className="py-1 pr-2">Qté livrée</th><th className="py-1 pr-2">Qté acceptée</th><th className="py-1 pr-2">Qté refusée</th><th className="py-1 pr-2">PU</th><th className="py-1 pr-2">TVA %</th><th className="py-1 pr-2">Anomalie</th><th></th></tr></thead>
                            <tbody>
                              {blLines.map((l, idx) => (
                                <tr key={idx}>
                                  <td className="py-1 pr-2">
                                    <select className="champ" value={l.kind || "product"} onChange={e => {
                                      const kind = e.target.value as 'product' | 'service';
                                      setBlLines(blLines.map((x, i) => i === idx ? { ...x, kind,
                                        product_id: kind === 'service' ? null : x.product_id,
                                        typeCat: kind === 'service' ? '' : l.typeCat,
                                        marque: kind === 'service' ? '' : l.marque,
                                        modele: kind === 'service' ? '' : l.modele } : x));
                                    }}>
                                      <option value="product">Produit (stock)</option>
                                      <option value="service">Service / frais</option>
                                    </select>
                                    {l.kind === 'product' ? (
                                      <div className="space-y-1">
                                        {l.product_id ? (
                                          <p className="text-[10px] text-[#7FBF9E]">Lié: {catalogProducts.find(p => p.id === l.product_id)?.nom}</p>
                                        ) : (
                                          <div className="grid gap-1">
                                            <select aria-label="TYPE" className="champ" value={l.typeCat || ''} onChange={e => setBlLines(blLines.map((x, i) => i === idx ? { ...x, typeCat: e.target.value, marque: '', modele: '', product_id: null } : x))}>
                                              <option value="">TYPE (catégorie STOCK)</option>
                                              {CATEGORIES_BDD.map(c => <option key={c} value={c}>{libelleCategorie(c)}</option>)}
                                            </select>
                                            {l.typeCat ? (
                                              <>
                                                <select aria-label="MARQUE" className="champ" value={l.marque || ''} disabled={!l.typeCat} onChange={e => setBlLines(blLines.map((x, i) => i === idx ? { ...x, marque: e.target.value, modele: '', product_id: null } : x))}>
                                                  <option value="">MARQUE</option>
                                                  {l.typeCat ? marquesPour(l.typeCat, catalogue).map(m => <option key={m} value={m}>{m}</option>) : null}
                                                </select>
                                                <select aria-label="MODÈLE" className="champ" value={l.modele || ''} disabled={!l.marque} onChange={e => {
                                                  const modele = e.target.value;
                                                  const found = catalogue.find(p => (!l.typeCat || p.categorie === l.typeCat) && marqueDe({ marque: p.marque }) === l.marque && p.nom === modele);
                                                  setBlLines(blLines.map((x, i) => i === idx ? { ...x, modele, product_id: found?.id ?? null, label: found?.nom ?? x.label, ...(found ? { unit_price: String(found.prixUnitaireCent / 100), tva_pct: String(found.tauxTva) } : {}) } : x));
                                                }}>
                                                  <option value="">MODÈLE / DÉSIGNATION</option>
                                                  {l.typeCat && l.marque ? modelesPour(l.typeCat, l.marque, catalogue).map(m => <option key={m} value={m}>{m}</option>) : null}
                                                </select>
                                                <select aria-label="PRODUIT RÉEL" className="champ" value={l.product_id || ''} disabled={!l.modele} onChange={e => {
                                                  const pid = e.target.value || null;
                                                  const p = catalogue.find(x => x.id === pid);
                                                  setBlLines(blLines.map((x, i) => i === idx ? { ...x, product_id: pid, label: p ? p.nom : x.label, ...(p ? { unit_price: String(p.prixUnitaireCent / 100), tva_pct: String(p.tauxTva) } : {}) } : x));
                                                }}>
                                                  <option value="">PRODUIT RÉEL</option>
                                                  {catalogue.filter(p => (!l.typeCat || p.categorie === l.typeCat) && marqueDe({ marque: p.marque }) === l.marque && p.nom === l.modele).map(p => (
                                                    <option key={p.id} value={p.id}>{p.nom}{p.reference ? ` (${p.reference})` : ''}{p.codeBarres ? ` · ${p.codeBarres}` : ''}</option>
                                                  ))}
                                                </select>
                                              </>
                                            ) : null}
                                          </div>
                                        )}
                                        <input className="champ" placeholder="Désignation ligne" value={l.label} onChange={e => setBlLines(blLines.map((x, i) => i === idx ? { ...x, label: e.target.value } : x))} />
                                      </div>
                                    ) : (
                                      <input className="champ" placeholder="Libellé service / frais" value={l.label} onChange={e => setBlLines(blLines.map((x, i) => i === idx ? { ...x, label: e.target.value, product_id: null } : x))} />
                                    )}
                                  </td>
                                  <td className="py-1 pr-2"><input aria-label="Qté livrée" className="champ" value={l.quantity_delivered} onChange={e => setBlLines(blLines.map((x, i) => i === idx ? { ...x, quantity_delivered: e.target.value } : x))} /></td>
                                  <td className="py-1 pr-2"><input aria-label="Qté acceptée" className="champ" value={l.quantity_accepted} onChange={e => setBlLines(blLines.map((x, i) => i === idx ? { ...x, quantity_accepted: e.target.value } : x))} /></td>
                                  <td className="py-1 pr-2"><input aria-label="Qté refusée" className="champ" value={l.quantity_refused} onChange={e => setBlLines(blLines.map((x, i) => i === idx ? { ...x, quantity_refused: e.target.value } : x))} /></td>
                                  <td className="py-1 pr-2"><input aria-label="PU HT" className="champ" value={l.unit_price} onChange={e => setBlLines(blLines.map((x, i) => i === idx ? { ...x, unit_price: e.target.value } : x))} /></td>
                                  <td className="py-1 pr-2"><input aria-label="TVA %" className="champ" value={l.tva_pct} onChange={e => setBlLines(blLines.map((x, i) => i === idx ? { ...x, tva_pct: e.target.value } : x))} /></td>
                                  <td className="py-1 pr-2"><input className="champ" placeholder="endommagé/incorrect..." value={l.anomaly} onChange={e => setBlLines(blLines.map((x, i) => i === idx ? { ...x, anomaly: e.target.value } : x))} /></td>
                                  <td className="py-1"><button type="button" className="text-xs text-[#C5716B]" onClick={() => setBlLines(blLines.filter((_, i) => i !== idx))}>X</button></td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                          <button type="button" className="btn-sec mt-2 px-3 py-1.5 text-xs" onClick={()=>setBlLines([...blLines, emptyBlLine()])}>+ Ligne BL</button>
                        </div>
                        <div><button type="button" disabled={saving} onClick={()=>void creerBonLivraison()} className="btn-or px-4 py-2 text-xs disabled:opacity-40">{saving?"Enregistrement…":"Enregistrer le BL"}</button></div>
                      </div>
                    )}
                    <div className="overflow-x-auto"><table className="w-full min-w-[980px] text-left text-sm"><thead className="bg-[#344440]/50 text-xs uppercase text-[#A7B7A8]"><tr><th className="px-4 py-3">N° BL interne</th><th className="px-4 py-3">Réf. fournisseur</th><th className="px-4 py-3">Date</th><th className="px-4 py-3">BC associé</th><th className="px-4 py-3">Statut</th><th className="px-4 py-3">Document</th><th className="px-4 py-3">Action</th></tr></thead><tbody className="divide-y divide-[#8FB59B]/10">{pgBls.slice.map((b)=>{ const d = docs.find(x=>x.related_id===b.id && x.document_type==="bon_livraison"); const cmdLiee = b.purchase_order_id ? commandes.find(c=>c.id===b.purchase_order_id) : null; const detail = blDetail?.id===b.id ? blDetail : null; return (<Fragment key={b.id}><tr><td className="px-4 py-3 font-semibold text-[#DFE7E2]">{b.internal_reference}</td><td className="px-4 py-3 text-[#A7B7A8]">{b.supplier_reference||"—"}</td><td className="px-4 py-3 text-[#A7B7A8]">{b.document_date?new Date(b.document_date).toLocaleDateString("fr-FR"):"—"}</td><td className="px-4 py-3 text-[#A7B7A8]">{cmdLiee ? <>{cmdLiee.reference}{cmdLiee.order_kind === 'commande_directe' ? ' · CD' : ''}</> : "—"}</td><td className="px-4 py-3 text-[#DFE7E2]">{b.status}</td><td className="px-4 py-3">{d ? <button type="button" className="text-xs font-semibold text-[#F2D58A] underline decoration-[#D4A843]/40" onClick={()=>void ouvrirDocument(d,"apercu")}>{d.file_name}</button> : <span className="text-[#A7B7A8]">—</span>}</td><td className="px-4 py-3"><div className="flex flex-wrap gap-1"><button type="button" className="btn-sec px-2 py-1 text-xs" onClick={()=>void toggleBlDetail(b)}>{detail?"Masquer lignes":"Lignes / écarts"}</button>{b.purchase_order_id ? <button type="button" disabled={!!traitement} className="btn-or px-2 py-1 text-xs disabled:opacity-40" onClick={()=>void ouvrirReceptionDepuisBL(b)}>Réceptionner via BL</button> : <button type="button" disabled={!!traitement} className="btn-or px-2 py-1 text-xs disabled:opacity-40" title="Aucun faux BC : véritable commande directe de rapprochement (décision 1.1). Le stock ne bouge qu'à la validation de réception." onClick={()=>void creerCommandeDirecteDepuisBL(b)}>Créer CD de rapprochement</button>}{(b.status==="enregistre"||b.status==="controle") && <><button type="button" disabled={!!traitement} className="btn-sec px-2 py-1 text-xs disabled:opacity-40" onClick={()=>void changerStatutBL(b,"controle")}>Contrôler</button><button type="button" disabled={!!traitement} className="btn-sec px-2 py-1 text-xs disabled:opacity-40" onClick={()=>void changerStatutBL(b,"valide")}>Valider</button><button type="button" disabled={!!traitement} className="btn-sec px-2 py-1 text-xs disabled:opacity-40" onClick={()=>void changerStatutBL(b,"refuse")}>Refuser</button><button type="button" disabled={!!traitement} className="btn-sec px-2 py-1 text-xs text-[#C5716B] disabled:opacity-40" onClick={()=>void changerStatutBL(b,"annule")}>Annuler</button></>}</div></td></tr>{detail && (<tr><td colSpan={7} className="bg-[#2D3A38]/60 px-4 py-2"><p className="mb-1 text-[11px] font-semibold text-[#DFE7E2]">Lignes BL — quantités annoncées / acceptées / refusées et écarts :</p><table className="w-full text-left text-[11px]"><thead className="text-[#A7B7A8]"><tr><th className="py-0.5 pr-2">Produit / ligne</th><th className="py-0.5 pr-2">Livrée</th><th className="py-0.5 pr-2">Acceptée</th><th className="py-0.5 pr-2">Refusée</th><th className="py-0.5 pr-2">TVA %</th><th className="py-0.5">Écart</th></tr></thead><tbody>{detail.lignes.map((l,i)=>(<tr key={i} className="border-t border-[#8FB59B]/10"><td className="py-0.5 pr-2 text-[#DFE7E2]">{l.label}{l.produit ? ` (${l.produit})` : " · service"}</td><td className="py-0.5 pr-2 text-[#A7B7A8]">{l.livree}</td><td className="py-0.5 pr-2 text-[#A7B7A8]">{l.acceptee}</td><td className="py-0.5 pr-2 text-[#C5716B]">{l.refusee}</td><td className="py-0.5 pr-2 text-[#A7B7A8]">{l.tva}</td><td className="py-0.5 text-[#F2D58A]">{l.ecart}</td></tr>))}{!detail.lignes.length && <tr><td colSpan={6} className="py-1 text-[#A7B7A8]">Aucune ligne (BL sans détail).</td></tr>}</tbody></table></td></tr>)}</Fragment>); })}</tbody></table>{!bls.length && <p className="p-6 text-center text-sm text-[#A7B7A8]">Aucun BL.</p>}
</div>
<div className="p-4 pt-2">
  <BarrePagination page={pgBls.page} pages={pgBls.pages} total={pgBls.total} unit="BL" canPrev={pgBls.canPrev} canNext={pgBls.canNext} onPrev={pgBls.prev} onNext={pgBls.next} />
</div>
                  </div>
                )}

                {ongletFiche === "receptions" && (
                  <div className="space-y-3">
                    <p className="text-xs text-[#A7B7A8]">Rapprochement/validation : quantités commandées/livrées/acceptées/refusées et anomalies gérés par schéma 0059 + RPC. Validation = RPC uniquement, pas d'écriture stock client-side. Livraisons partielles/multiples : supportées.</p>
                    <div className="overflow-x-auto"><table className="w-full min-w-[860px] text-left text-sm"><thead className="bg-[#344440]/50 text-xs uppercase text-[#A7B7A8]"><tr><th className="px-4 py-3">Réception</th><th className="px-4 py-3">Date</th><th className="px-4 py-3">BL</th><th className="px-4 py-3">Statut</th><th className="px-4 py-3">Action</th></tr></thead><tbody className="divide-y divide-[#8FB59B]/10">{pgReceptions.slice.map((r)=>{ const detail = recepDetail?.id===r.id ? recepDetail : null; return (<Fragment key={r.id}><tr><td className="px-4 py-3 font-semibold text-[#DFE7E2]">{r.id.slice(0,8)}</td><td className="px-4 py-3 text-[#A7B7A8]">{new Date(r.received_at).toLocaleDateString("fr-FR")}</td><td className="px-4 py-3 text-[#A7B7A8]">{r.delivery_note_id?(bls.find(b=>b.id===r.delivery_note_id)?.internal_reference ?? r.delivery_note_id.slice(0,8)):"—"}</td><td className="px-4 py-3 text-[#DFE7E2]">{r.status==="annulee" ? <span className="rounded-full bg-[#C5716B]/15 px-2 py-0.5 text-[11px] font-semibold text-[#C5716B]">Annulée (contre-passée)</span> : r.status}{r.status==="annulee" && <p className="mt-0.5 text-[10px] text-[#A7B7A8]">{r.annulation_de_reception_id ? `Annulation de la réception ${receptions.find(x=>x.id===r.annulation_de_reception_id) ? receptions.find(x=>x.id===r.annulation_de_reception_id)!.id.slice(0,8) : r.annulation_de_reception_id.slice(0,8)}` : "Réception annulée"}{r.motif_annulation ? ` — motif : ${r.motif_annulation}` : ""}</p>}</td><td className="px-4 py-3"><div className="flex flex-wrap gap-1"><button type="button" className="btn-sec px-2 py-1 text-xs" onClick={()=>void toggleReceptionDetail(r)}>{detail?"Masquer lignes":"Détail lignes"}</button>{r.status==="validee" && <button type="button" disabled={!!traitement} className="btn-sec px-2 py-1 text-xs text-[#C5716B] disabled:opacity-40" title="Contre-passation contrôlée (RPC 0081) : mouvements inverses traçables, autres réceptions intactes." onClick={()=>void annulerReception(r)}>{traitement===r.id?"Annulation…":"Annuler la réception"}</button>}</div></td></tr>{detail && (<tr><td colSpan={5} className="bg-[#2D3A38]/60 px-4 py-2"><p className="mb-1 text-[11px] font-semibold text-[#DFE7E2]">Lignes de réception (seules les quantités reçues sont entrées en stock) :</p><table className="w-full text-left text-[11px]"><thead className="text-[#A7B7A8]"><tr><th className="py-0.5 pr-2">Produit / ligne</th><th className="py-0.5 pr-2">Reçue (stock)</th><th className="py-0.5 pr-2">Refusée</th><th className="py-0.5 pr-2">Endommagée</th><th className="py-0.5">Anomalie</th></tr></thead><tbody>{detail.lignes.map((l,i)=>(<tr key={i} className="border-t border-[#8FB59B]/10"><td className="py-0.5 pr-2 text-[#DFE7E2]">{l.label}</td><td className="py-0.5 pr-2 text-[#7FBF9E]">{l.recue}</td><td className="py-0.5 pr-2 text-[#C5716B]">{l.refusee}</td><td className="py-0.5 pr-2 text-[#F2D58A]">{l.endommagee}</td><td className="py-0.5 text-[#A7B7A8]">{l.anomalie ?? "—"}</td></tr>))}{!detail.lignes.length && <tr><td colSpan={5} className="py-1 text-[#A7B7A8]">Aucune ligne de réception.</td></tr>}</tbody></table></td></tr>)}</Fragment>); })}</tbody></table>{!receptions.length && <p className="p-6 text-center text-sm text-[#A7B7A8]">Aucune réception (migration 0059 requise).</p>}
</div>
<div className="p-4 pt-2">
  <BarrePagination page={pgReceptions.page} pages={pgReceptions.pages} total={pgReceptions.total} unit="réception(s)" canPrev={pgReceptions.canPrev} canNext={pgReceptions.canNext} onPrev={pgReceptions.prev} onNext={pgReceptions.next} />
</div>
                  </div>
                )}

                {ongletFiche === "factures" && (
                  <div className="space-y-3">
                    <div className="rounded-xl border border-[#8FB59B]/10 bg-[#344440]/30 p-4 text-xs text-[#A7B7A8]"><p className="font-semibold text-[#DFE7E2]">Rapprochement commande / livraison / réception / facture</p><p className="mt-1">Contrôle quantités facturées vs reçues, prix/remises/TVA, écarts. Liens BC/BL/réception tracés (migration 0059). Factures: supplier_invoices (0020).</p></div>
                    <div className="flex flex-wrap gap-2"><button type="button" onClick={()=>setShowFactureForm(v=>!v)} className="btn-sec px-3 py-1.5 text-xs">{showFactureForm?"Fermer":"Nouvelle facture"}</button></div>
                    {showFactureForm && (<div className="space-y-3 rounded-xl border border-[#8FB59B]/10 bg-[#344440]/30 p-4">
                      <div className="grid gap-2 sm:grid-cols-2">
                        <input className="champ" placeholder="N° facture fournisseur *" value={factureForm.number} onChange={e=>setFactureForm({...factureForm,number:e.target.value})} />
                        <ChampDateFr label="Date de facture" value={factureForm.invoice_date} onChange={(iso)=>setFactureForm({...factureForm,invoice_date:iso})} />
                        {/* Cohérence : une facture ne peut être échue avant sa date. */}
                        <ChampDateFr label="Échéance de facture" value={factureForm.due_date} onChange={(iso)=>setFactureForm({...factureForm,due_date:iso})} min={factureForm.invoice_date || undefined} />
                        <input className="champ" placeholder="Total TTC" value={factureForm.total} onChange={e=>setFactureForm({...factureForm,total:e.target.value})} />
                        <input className="champ" placeholder="Montant payé" value={factureForm.paid_amount} onChange={e=>setFactureForm({...factureForm,paid_amount:e.target.value})} />
                        <select className="champ" value={factureForm.status} onChange={e=>setFactureForm({...factureForm,status:e.target.value})}><option value="a_payer">À payer</option><option value="partiellement_payee">Partiellement payée</option><option value="payee">Payée</option><option value="contestee">Contestée</option><option value="annulee">Annulée</option></select>
                        <select className="champ sm:col-span-2" value={factureForm.purchase_order_id} onChange={e=>setFactureForm({...factureForm,purchase_order_id:e.target.value})}><option value="">Associer à une commande (optionnel)</option>{commandes.map(c=>(<option key={c.id} value={c.id}>{c.reference}{c.order_kind === 'commande_directe' ? ' · commande directe' : ''}</option>))}</select>
                        <select className="champ" value={factureForm.delivery_note_id} onChange={e=>setFactureForm({...factureForm,delivery_note_id:e.target.value})}><option value="">BL lié (optionnel)</option>{bls.map(b=>(<option key={b.id} value={b.id}>{b.internal_reference}</option>))}</select>
                        <div className="champ sm:col-span-2">
                          <p className="text-xs text-[#A7B7A8]">Réceptions couvertes par cette facture (multiple — décision 1.6) :</p>
                          {receptions.length === 0 && <p className="mt-1 text-[11px] text-[#A7B7A8]">Aucune réception enregistrée.</p>}
                          <div className="mt-1 flex flex-wrap gap-2">
                            {receptions.map(r=>(
                              <label key={r.id} className="flex items-center gap-1 rounded border border-[#8FB59B]/20 px-2 py-1 text-[11px] text-[#DFE7E2]">
                                <input type="checkbox" checked={factureReceptions.includes(r.id)} onChange={e=>setFactureReceptions(prev=>e.target.checked ? [...prev, r.id] : prev.filter(x=>x!==r.id))} />
                                Réception {new Date(r.received_at).toLocaleDateString("fr-FR")}{r.delivery_note_id ? ` · BL ${bls.find(b=>b.id===r.delivery_note_id)?.internal_reference ?? r.delivery_note_id.slice(0,8)}` : ""}
                              </label>
                            ))}
                          </div>
                        </div>
                      </div>
                      <div className="overflow-x-auto mt-3">
                        <p className="mb-2 text-xs font-semibold text-[#DFE7E2]">Lignes facture (produits catalogue STOCK)</p>
                        <table data-testid="facture-lines-table" className="w-full min-w-[1100px] text-left text-xs">
                          <thead className="text-[#A7B7A8]"><tr><th className="py-1 pr-2">Type</th><th className="py-1 pr-2">TYPE</th><th className="py-1 pr-2">MARQUE</th><th className="py-1 pr-2">MODÈLE / DÉSIGNATION</th><th className="py-1 pr-2">Produit</th><th className="py-1 pr-2">Qté</th><th className="py-1 pr-2">PU HT</th><th className="py-1 pr-2">Remise %</th><th className="py-1 pr-2">TVA %</th><th className="py-1 pr-2">Total HT</th><th className="py-1">Action</th></tr></thead>
                          <tbody>
                            {factureLines.map((l,idx)=>(
                              <tr key={idx} className="align-top">
                                <td className="py-1 pr-2">
                                  <select className="champ" value={l.kind} onChange={e=>handleFactureKindChange(e,idx)}>
                                    <option value="product">Produit (stock)</option>
                                    <option value="service">Service / frais</option>
                                  </select>
                                </td>
                                {l.kind==='product' ? (
                                  <>
                                    <td className="py-1 pr-2">
                                      <select aria-label="TYPE" className="champ" value={l.typeCat||''} onChange={e=>handleFactureTypeCatChange(e,idx)}><option value="">TYPE (catégorie STOCK)</option>{CATEGORIES_BDD.map(c=><option key={c} value={c}>{libelleCategorie(c)}</option>)}</select>
                                    </td>
                                    <td className="py-1 pr-2">
                                      <select aria-label="MARQUE" className="champ" value={l.marque||''} disabled={!l.typeCat} onChange={e=>handleFactureMarqueChange(e,idx)}><option value="">MARQUE</option>{l.typeCat ? marquesPour(l.typeCat, catalogue).map(m=><option key={m} value={m}>{m}</option>) : null}</select>
                                    </td>
                                    <td className="py-1 pr-2">
                                      <select aria-label="MODÈLE" className="champ" value={l.modele||''} disabled={!l.marque} onChange={e=>handleFactureModeleChange(e,idx)}><option value="">MODÈLE / DÉSIGNATION</option>{l.typeCat && l.marque ? modelesPour(l.typeCat, l.marque, catalogue).map(m=><option key={m} value={m}>{m}</option>) : null}</select>
                                    </td>
                                    <td className="py-1 pr-2">
                                      <select aria-label="PRODUIT RÉEL" className="champ" value={l.product_id||''} disabled={!l.modele} onChange={e=>handleFactureProduitChange(e,idx)}><option value="">PRODUIT RÉEL</option>{catalogue.filter(p=>(!l.typeCat || p.categorie===l.typeCat)&&marqueDe({marque:p.marque})===l.marque&&p.nom===l.modele).map(p=><option key={p.id} value={p.id}>{p.nom}{p.reference?` (${p.reference})`:''}{p.codeBarres?` · ${p.codeBarres}`:''}</option>)}</select>
                                    </td>
                                    <td className="py-1 pr-2">
                                      <input className="champ" placeholder="Désignation ligne" value={l.label} onChange={e=>handleFactureLabelChange(e,idx)} />
                                    </td>
                                  </>
                                ) : (
                                  <td className="py-1 pr-2" colSpan={5}><input className="champ" placeholder="Libellé service / frais" value={l.label} onChange={e=>handleFactureLineResetService(e,idx)} /></td>
                                )}
                                <td className="py-1 pr-2"><input aria-label="Quantité" className="champ" value={l.quantity} onChange={e=>handleFactureQuantityChange(e,idx)} /></td>
                                <td className="py-1 pr-2"><input aria-label="PU HT" className="champ" value={l.unit_price} onChange={e=>handleFactureUnitPriceChange(e,idx)} /></td>
                                <td className="py-1 pr-2"><input aria-label="Remise %" className="champ" value={l.discount_pct} onChange={e=>handleFactureDiscountChange(e,idx)} /></td>
                                <td className="py-1 pr-2"><input aria-label="TVA %" className="champ" value={l.tva_pct} onChange={e=>handleFactureTVAChange(e,idx)} /></td>
                                <td className="py-1 pr-2 text-right font-semibold text-[#DFE7E2]">{(Number(l.quantity||0)*Number(l.unit_price||0)*(1-Number(l.discount_pct||0)/100)).toFixed(2)}</td>
                                <td className="py-1"><button type="button" className="btn-sec px-2 py-1 text-xs text-[#C5716B]" onClick={()=>setFactureLines(factureLines.filter((_,i)=>i!==idx))}>X</button></td>
                              </tr>
                            ))}
                            {!factureLines.length && <tr><td className="px-3 py-2 text-center text-[#A7B7A8]">Aucune ligne.</td></tr>}
                          </tbody>
                        </table>
                        <div className="flex flex-wrap items-center gap-3">
                          <button type="button" className="btn-sec px-3 py-1.5 text-xs" onClick={()=>setFactureLines([...factureLines,emptyFactureLine()])}>+ Ligne</button>
                        </div>
                      </div>
                      <div className="sm:col-span-2"><button type="button" disabled={saving} onClick={()=>void creerFactureFournisseur()} className="btn-or px-4 py-2 text-xs disabled:opacity-40">{saving?"Enregistrement…":"Enregistrer la facture"}</button></div>
                    </div>)}
                    <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-[#A7B7A8]">
                      <label>
                        Statut{" "}
                        <select value={filtreStatutFactures} onChange={(e) => setFiltreStatutFactures(e.target.value)} className="champ min-h-8 py-0.5 text-xs" aria-label="Filtrer les factures par statut">
                          <option value="tous">Tous</option>
                          <option value="a_payer">À payer</option>
                          <option value="partiellement_payee">Partiellement réglée</option>
                          <option value="payee">Réglée</option>
                          <option value="contestee">Contestée</option>
                          <option value="annulee">Annulée</option>
                        </select>
                      </label>
                      <span role="status">{pgFactures.total} facture(s)</span>
                    </div>
                    <div className="overflow-x-auto"><table className="w-full min-w-[980px] text-left text-sm"><thead className="bg-[#344440]/50 text-xs uppercase text-[#A7B7A8]"><tr><th className="px-4 py-3">N° facture</th><th className="px-4 py-3">Date</th><th className="px-4 py-3">Commande</th><th className="px-4 py-3 text-right">Montant TTC</th><th className="px-4 py-3 text-right">Payé</th><th className="px-4 py-3 text-right">Reste</th><th className="px-4 py-3">Statut</th><th className="px-4 py-3">Action</th></tr></thead><tbody className="divide-y divide-[#8FB59B]/10">{pgFactures.slice.map((f)=>{ const reste=Math.max(0,Number(f.total||0)-Number(f.paid_amount||0)); const annulable = f.status!=="annulee"; const detail = facDetail?.id===f.id ? facDetail : null; const paiementsFac = (paiements ?? []).filter(p=>p.invoice_id===f.id); let cumulFac = 0; return (<Fragment key={f.id}><tr><td className="px-4 py-3 font-semibold text-[#DFE7E2]">{f.number}</td><td className="px-4 py-3 text-[#A7B7A8]">{new Date(f.invoice_date).toLocaleDateString("fr-FR")}</td><td className="px-4 py-3 text-[#A7B7A8]">{f.purchase_order_id?(commandes.find(c=>c.id===f.purchase_order_id)?.reference ?? f.purchase_order_id.slice(0,8)):"—"}</td><td className="px-4 py-3 text-right text-[#DFE7E2]">{formatMad(Number(f.total))}</td><td className="px-4 py-3 text-right text-[#A7B7A8]">{formatMad(Number(f.paid_amount))}</td><td className="px-4 py-3 text-right font-semibold text-[#F2D58A]">{formatMad(reste)}</td><td className="px-4 py-3 text-[#DFE7E2]">{f.status}</td><td className="px-4 py-3"><div className="flex flex-wrap gap-1"><button type="button" className="btn-sec px-2 py-1 text-xs" onClick={()=>void toggleFacDetail(f)}>{detail?"Masquer":"Détail"}</button>{reste>0 && annulable && <button type="button" disabled={!!traitement} className="btn-or px-2 py-1 text-xs disabled:opacity-40" onClick={()=>void enregistrerPaiement(f)}>Paiement</button>}{annulable && f.status !== "contestee" && <button type="button" disabled={!!traitement} className="btn-sec px-2 py-1 text-xs disabled:opacity-40" onClick={()=>void changerStatutFacture(f,"contestee")}>Contester</button>}{f.status === "contestee" && <button type="button" disabled={!!traitement} className="btn-sec px-2 py-1 text-xs text-[#8FB59B] disabled:opacity-40" onClick={()=>{ setNotice(null); setError(null); demanderMotif({ titre: "Résoudre la contestation", message: `Facture ${f.number} — la résolution recalcule le statut financier réel (paiements/avoirs). Le motif est obligatoire (audit).`, libelleConfirmer: "Résoudre la contestation", danger: false, motifLabel: "Motif de résolution", motifPlaceholder: "Ex. litige fournisseur clos, avoir accepté…", motifObligatoire: true, action: (motif) => executerResolutionContestee(f, motif) }); }}>Résoudre</button>}{annulable && f.status !== "contestee" && Number(f.paid_amount||0)===0 && <button type="button" disabled={!!traitement} className="btn-sec px-2 py-1 text-xs text-[#C5716B] disabled:opacity-40" onClick={()=>void changerStatutFacture(f,"annulee")}>Annuler</button>}</div></td></tr>{detail && (<tr><td colSpan={8} className="bg-[#2D3A38]/60 px-4 py-2"><p className="mb-1 text-[11px] font-semibold text-[#DFE7E2]">Lignes facturées (prix commandé/facturé par produit) :</p><table className="w-full text-left text-[11px]"><thead className="text-[#A7B7A8]"><tr><th className="py-0.5 pr-2">Désignation</th><th className="py-0.5 pr-2 text-right">Qté</th><th className="py-0.5 pr-2 text-right">PU HT net</th><th className="py-0.5 pr-2 text-right">Remise %</th><th className="py-0.5 pr-2 text-right">TVA</th><th className="py-0.5 text-right">TTC</th></tr></thead><tbody>{detail.lignes.map((l,i)=>(<tr key={i} className="border-t border-[#8FB59B]/10"><td className="py-0.5 pr-2 text-[#DFE7E2]">{l.label}</td><td className="py-0.5 pr-2 text-right text-[#A7B7A8]">{l.qte}</td><td className="py-0.5 pr-2 text-right text-[#A7B7A8]">{l.pu.toFixed(2)}</td><td className="py-0.5 pr-2 text-right text-[#A7B7A8]">{l.remise}</td><td className="py-0.5 pr-2 text-right text-[#A7B7A8]">{l.tva.toFixed(2)}</td><td className="py-0.5 text-right text-[#F2D58A]">{l.ttc.toFixed(2)}</td></tr>))}{!detail.lignes.length && <tr><td colSpan={6} className="py-1 text-[#A7B7A8]">Aucune ligne (migration 0072 requise pour les lignes produits).</td></tr>}</tbody></table><p className="mt-2 mb-1 text-[11px] font-semibold text-[#DFE7E2]">Paiements de cette facture :</p>{paiements===null ? <p className="text-[11px] text-[#A7B7A8]">Historique indisponible (migration 0076 non appliquée).</p> : !paiementsFac.length ? <p className="text-[11px] text-[#A7B7A8]">Aucun paiement enregistré.</p> : <table className="w-full text-left text-[11px]"><thead className="text-[#A7B7A8]"><tr><th className="py-0.5 pr-2">Date</th><th className="py-0.5 pr-2 text-right">Montant</th><th className="py-0.5 pr-2">Mode</th><th className="py-0.5 pr-2">Référence</th><th className="py-0.5 pr-2">Auteur</th><th className="py-0.5 text-right">Solde après</th></tr></thead><tbody>{paiementsFac.map(p=>{ cumulFac += Number(p.amount||0); return (<tr key={p.id} className="border-t border-[#8FB59B]/10"><td className="py-0.5 pr-2 text-[#A7B7A8]">{new Date(p.payment_date).toLocaleDateString("fr-FR")}</td><td className={`py-0.5 pr-2 text-right font-semibold ${Number(p.amount)<0?"text-[#C5716B]":"text-[#7FBF9E]"}`}>{Number(p.amount)<0?"Contre-écriture ":""}{formatMad(Number(p.amount))}</td><td className="py-0.5 pr-2 text-[#A7B7A8]">{p.mode}</td><td className="py-0.5 pr-2 text-[#A7B7A8]">{p.reference ?? "—"}</td><td className="py-0.5 pr-2 text-[#A7B7A8]">{p.created_by ? (nomsProfils[p.created_by] ?? p.created_by.slice(0,8)) : "—"}</td><td className="py-0.5 text-right text-[#F2D58A]">{formatMad(cumulFac)}</td></tr>); })}</tbody></table>}</td></tr>)}</Fragment>); })}</tbody></table>{!facturesFiltrees.length && <p className="p-6 text-center text-sm text-[#A7B7A8]">Aucune facture{filtreStatutFactures !== "tous" ? " pour ce filtre" : " (migration 0020 si absente)"}.</p>}
</div>
<div className="p-4 pt-2">
  <BarrePagination page={pgFactures.page} pages={pgFactures.pages} total={pgFactures.total} unit="facture(s)" canPrev={pgFactures.canPrev} canNext={pgFactures.canNext} onPrev={pgFactures.prev} onNext={pgFactures.next} />
</div>
                    <div className="rounded-xl border border-[#8FB59B]/10 bg-[#344440]/30 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-semibold text-[#DFE7E2]">Historique des paiements fournisseurs (partiels et totaux, corrections en contre-écriture tracée)</p>
                        <button type="button" className="btn-sec px-3 py-1.5 text-xs" onClick={()=>void chargerPaiements()}>Actualiser</button>
                      </div>
                      {paiements===null ? (
                        <p className="mt-2 text-xs text-[#A7B7A8]">Historique indisponible : table supplier_payments absente (migration 0076 non appliquée).</p>
                      ) : !paiements.length ? (
                        <p className="mt-2 text-xs text-[#A7B7A8]">Aucun paiement enregistré pour ce fournisseur.</p>
                      ) : (
                        <div className="mt-3 overflow-x-auto">
                          <table className="w-full min-w-[1080px] text-left text-xs">
                            <thead className="bg-[#344440]/50 uppercase text-[#A7B7A8]"><tr><th className="px-3 py-2">Date</th><th className="px-3 py-2">Facture</th><th className="px-3 py-2 text-right">Montant</th><th className="px-3 py-2">Mode</th><th className="px-3 py-2">Référence</th><th className="px-3 py-2">Auteur</th><th className="px-3 py-2 text-right">Solde avant</th><th className="px-3 py-2 text-right">Solde après</th><th className="px-3 py-2">Motif</th><th className="px-3 py-2">Action</th></tr></thead>
                            <tbody className="divide-y divide-[#8FB59B]/10">
                              {(() => { let cumul = 0; const dejaContreEcrits = new Set(paiements.filter(p=>p.contre_ecrit_de).map(p=>String(p.contre_ecrit_de))); return paiements.map(p=>{ const avant = cumul; cumul += Number(p.amount||0); const apres = cumul; const estContreEcriture = Number(p.amount)<0; return (
                                <tr key={p.id}>
                                  <td className="px-3 py-2 text-[#A7B7A8]">{new Date(p.payment_date).toLocaleDateString("fr-FR")}</td>
                                  <td className="px-3 py-2 text-[#DFE7E2]">{p.invoice_id ? (facturesF.find(f=>f.id===p.invoice_id)?.number ?? p.invoice_id.slice(0,8)) : "—"}</td>
                                  <td className={`px-3 py-2 text-right font-semibold ${estContreEcriture?"text-[#C5716B]":"text-[#7FBF9E]"}`}>{estContreEcriture?"Contre-écriture ":""}{formatMad(Number(p.amount))}</td>
                                  <td className="px-3 py-2 text-[#A7B7A8]">{p.mode}</td>
                                  <td className="px-3 py-2 text-[#A7B7A8]">{p.reference ?? "—"}</td>
                                  <td className="px-3 py-2 text-[#A7B7A8]">{p.created_by ? (nomsProfils[p.created_by] ?? p.created_by.slice(0,8)) : "—"}</td>
                                  <td className="px-3 py-2 text-right text-[#A7B7A8]">{formatMad(avant)}</td>
                                  <td className="px-3 py-2 text-right font-semibold text-[#F2D58A]">{formatMad(apres)}</td>
                                  <td className="px-3 py-2 text-[11px] text-[#A7B7A8]">{p.motif ?? "—"}</td>
                                  <td className="px-3 py-2">{!estContreEcriture && !dejaContreEcrits.has(p.id) ? <button type="button" disabled={!!traitement} className="btn-sec px-2 py-1 text-xs disabled:opacity-40" title="Créer une écriture inverse tracée (paiement original conservé)." onClick={()=>void contreEcrirePaiement(p)}>Contre-écriture</button> : <span className="text-[11px] text-[#A7B7A8]">—</span>}</td>
                                </tr> ); }); })()}
                            </tbody>
                          </table>
                        </div>
                      )}
                      <p className="mt-2 text-[11px] text-[#A7B7A8]">Correction d'un paiement : contre-écriture tracée uniquement (motif + auteur + date) — aucun paiement n'est jamais supprimé (décision 1.C).</p>
                    </div>
                  </div>
                )}

                {ongletFiche === "retours" && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap gap-2"><button type="button" onClick={()=>setShowRetourForm(v=>!v)} className="btn-sec px-3 py-1.5 text-xs">{showRetourForm?"Fermer":"Nouveau retour"}</button><button type="button" onClick={()=>setShowAvoirForm(v=>!v)} className="btn-sec px-3 py-1.5 text-xs">{showAvoirForm?"Fermer":"Nouvel avoir"}</button></div>
                    {showRetourForm && (<div className="space-y-3 rounded-xl border border-[#8FB59B]/10 bg-[#344440]/30 p-4">
                      <div className="grid gap-2 sm:grid-cols-2">
                        <input className="champ" placeholder="Réf. retour (auto si vide)" value={retourForm.reference} onChange={e=>setRetourForm({...retourForm,reference:e.target.value})} />
                        <input className="champ sm:col-span-2" placeholder="Motif (produit incorrect/endommagé, qty, réf BL/réception/facture)" value={retourForm.reason} onChange={e=>setRetourForm({...retourForm,reason:e.target.value})} />
                        <p className="text-[11px] text-[#A7B7A8] sm:col-span-2">Montant total calculé automatiquement depuis les lignes (HT − remise + TVA × qté).</p>
                      </div>
                      <div className="overflow-x-auto mt-3">
                        <p className="mb-2 text-xs font-semibold text-[#DFE7E2]">Lignes retour (produits catalogue STOCK)</p>
                        <table data-testid="retour-lines-table" className="w-full min-w-[1100px] text-left text-xs">
                          <thead className="text-[#A7B7A8]"><tr><th className="py-1 pr-2">Type</th><th className="py-1 pr-2">TYPE</th><th className="py-1 pr-2">MARQUE</th><th className="py-1 pr-2">MODÈLE / DÉSIGNATION</th><th className="py-1 pr-2">Produit</th><th className="py-1 pr-2">Qté</th><th className="py-1 pr-2">PU HT</th><th className="py-1 pr-2">Remise %</th><th className="py-1 pr-2">TVA %</th><th className="py-1 pr-2">Total HT</th><th className="py-1">Action</th></tr></thead>
                          <tbody>
                            {retourLines.map((l,idx)=>(
                              <tr key={idx} className="align-top">
                                <td className="py-1 pr-2">
                                  <select className="champ" value={l.kind} onChange={e=>handleRetourKindChange(e,idx)}>
                                    <option value="product">Produit (stock)</option>
                                    <option value="service">Service / frais</option>
                                  </select>
                                </td>
                                {l.kind==='product' ? (
                                  <>
                                    <td className="py-1 pr-2">
                                      <select aria-label="TYPE" className="champ" value={l.typeCat||''} onChange={e=>handleRetourTypeCatChange(e,idx)}><option value="">TYPE (catégorie STOCK)</option>{CATEGORIES_BDD.map(c=><option key={c} value={c}>{libelleCategorie(c)}</option>)}</select>
                                    </td>
                                    <td className="py-1 pr-2">
                                      <select aria-label="MARQUE" className="champ" value={l.marque||''} disabled={!l.typeCat} onChange={e=>handleRetourMarqueChange(e,idx)}><option value="">MARQUE</option>{l.typeCat ? marquesPour(l.typeCat, catalogue).map(m=><option key={m} value={m}>{m}</option>) : null}</select>
                                    </td>
                                    <td className="py-1 pr-2">
                                      <select aria-label="MODÈLE" className="champ" value={l.modele||''} disabled={!l.marque} onChange={e=>handleRetourModeleChange(e,idx)}><option value="">MODÈLE / DÉSIGNATION</option>{l.typeCat && l.marque ? modelesPour(l.typeCat, l.marque, catalogue).map(m=><option key={m} value={m}>{m}</option>) : null}</select>
                                    </td>
                                    <td className="py-1 pr-2">
                                      <select aria-label="PRODUIT RÉEL" className="champ" value={l.product_id||''} disabled={!l.modele} onChange={e=>handleRetourProduitChange(e,idx)}><option value="">PRODUIT RÉEL</option>{catalogue.filter(p=>(!l.typeCat || p.categorie===l.typeCat)&&marqueDe({marque:p.marque})===l.marque&&p.nom===l.modele).map(p=><option key={p.id} value={p.id}>{p.nom}{p.reference?` (${p.reference})`:''}{p.codeBarres?` · ${p.codeBarres}`:''}</option>)}</select>
                                    </td>
                                    <td className="py-1 pr-2">
                                      <input className="champ" placeholder="Désignation ligne" value={l.label} onChange={e=>handleRetourLabelChange(e,idx)} />
                                    </td>
                                  </>
                                ) : (
                                  <td className="py-1 pr-2" colSpan={5}><input className="champ" placeholder="Libellé service / frais" value={l.label} onChange={e=>handleRetourLineResetService(e,idx)} /></td>
                                )}
                                <td className="py-1 pr-2"><input aria-label="Quantité" className="champ" value={l.quantity} onChange={e=>handleRetourQuantityChange(e,idx)} /></td>
                                <td className="py-1 pr-2"><input aria-label="PU HT" className="champ" value={l.unit_price} onChange={e=>handleRetourUnitPriceChange(e,idx)} /></td>
                                <td className="py-1 pr-2"><input aria-label="Remise %" className="champ" value={l.discount_pct} onChange={e=>handleRetourDiscountChange(e,idx)} /></td>
                                <td className="py-1 pr-2"><input aria-label="TVA %" className="champ" value={l.tva_pct} onChange={e=>handleRetourTVAChange(e,idx)} /></td>
                                <td className="py-1 pr-2 text-right font-semibold text-[#DFE7E2]">{(Number(l.quantity||0)*Number(l.unit_price||0)*(1-Number(l.discount_pct||0)/100)).toFixed(2)}</td>
                                <td className="py-1"><button type="button" className="btn-sec px-2 py-1 text-xs text-[#C5716B]" onClick={()=>setRetourLines(retourLines.filter((_,i)=>i!==idx))}>X</button></td>
                              </tr>
                            ))}
                            {!retourLines.length && <tr><td className="px-3 py-2 text-center text-[#A7B7A8]">Aucune ligne.</td></tr>}
                          </tbody>
                        </table>
                        <div className="flex flex-wrap items-center gap-3">
                          <button type="button" className="btn-sec px-3 py-1.5 text-xs" onClick={()=>setRetourLines([...retourLines,emptyRetourLine()])}>+ Ligne</button>
                        </div>
                      </div>
                      <div className="sm:col-span-2"><button type="button" disabled={saving} onClick={()=>void creerRetourFournisseur()} className="btn-or px-4 py-2 text-xs disabled:opacity-40">{saving?"Enregistrement…":"Enregistrer le retour"}</button><p className="mt-2 text-xs text-[#A7B7A8]">Sortie stock uniquement après validation du retour (flux tracé). Aucune sortie stock automatique ici.</p></div>
                    </div>)}
                    {showAvoirForm && (<div className="grid gap-2 rounded-xl border border-[#8FB59B]/10 bg-[#344440]/30 p-4 sm:grid-cols-2"><input className="champ" placeholder="N° avoir fournisseur *" value={avoirForm.number} onChange={e=>setAvoirForm({...avoirForm,number:e.target.value})} /><ChampDateFr label="Date de l'avoir" value={avoirForm.credit_date} onChange={(iso)=>setAvoirForm({...avoirForm,credit_date:iso})} /><input className="champ" placeholder="Montant HT" value={avoirForm.amount_ht} onChange={e=>setAvoirForm({...avoirForm,amount_ht:e.target.value})} /><input className="champ" placeholder="TVA" value={avoirForm.vat_amount} onChange={e=>setAvoirForm({...avoirForm,vat_amount:e.target.value})} /><input className="champ" placeholder="Montant TTC (auto HT+TVA si vide)" value={avoirForm.amount_ttc} onChange={e=>setAvoirForm({...avoirForm,amount_ttc:e.target.value})} /><select className="champ" value={avoirForm.status} onChange={e=>setAvoirForm({...avoirForm,status:e.target.value})}><option value="en_attente">En attente</option><option value="recu">Reçu</option><option value="valide">Validé</option><option value="conteste">Contesté</option><option value="annule">Annulé</option></select><div className="sm:col-span-2"><button type="button" disabled={saving} onClick={()=>void creerAvoirFournisseur()} className="btn-or px-4 py-2 text-xs disabled:opacity-40">{saving?"Enregistrement…":"Enregistrer l'avoir"}</button><p className="mt-2 text-xs text-[#A7B7A8]">Avoir jamais considéré reçu avant confirmation. Solde restant = TTC - utilisé. Anti-doublon numéro (DB).</p></div></div>)}
                    <div className="overflow-x-auto"><p className="mb-2 text-xs font-semibold text-[#DFE7E2]">Retours</p><table className="w-full min-w-[860px] text-left text-sm"><thead className="bg-[#344440]/50 text-xs uppercase text-[#A7B7A8]"><tr><th className="px-4 py-3">Référence</th><th className="px-4 py-3">Date</th><th className="px-4 py-3">Motif / liens (BL/Réception/Facture)</th><th className="px-4 py-3">Montant</th><th className="px-4 py-3">Statut</th><th className="px-4 py-3 text-right">Action</th></tr></thead><tbody className="divide-y divide-[#8FB59B]/10">{pgRetours.slice.map((r)=>{ const detail = retDetail?.id===r.id ? retDetail : null; return (<Fragment key={r.id}><tr><td className="px-4 py-3 font-semibold text-[#DFE7E2]">{r.reference}</td><td className="px-4 py-3 text-[#A7B7A8]">{new Date(r.created_at).toLocaleDateString("fr-FR")}</td><td className="px-4 py-3 text-[#A7B7A8]">{r.reason||"—"}</td><td className="px-4 py-3 text-[#DFE7E2]">{formatMad(Number(r.total_amount))}</td><td className="px-4 py-3 text-[#DFE7E2]">{r.status}</td><td className="px-4 py-3 text-right"><div className="flex flex-wrap justify-end gap-1"><button type="button" className="btn-sec px-2 py-1 text-xs" onClick={()=>void toggleRetDetail(r)}>{detail?"Masquer":"Détail"}</button>{(r.status!=="valide" && r.status!=="annule") && <button type="button" disabled={traitement===r.id} className="btn-or px-2 py-1 text-xs disabled:opacity-40" onClick={()=>void validerRetour(r.id, r.reference)}>{traitement===r.id?"Validation…":"Valider retour"}</button>}{(r.status==="en_attente"||r.status==="expedie") && <button type="button" disabled={traitement===r.id} className="btn-sec px-2 py-1 text-xs text-[#C5716B] disabled:opacity-40" onClick={()=>void annulerRetour(r)}>Annuler</button>}{(r.status==="valide"||r.status==="annule") && <span className="text-xs text-[#A7B7A8]">—</span>}</div></td></tr>{detail && (<tr><td colSpan={6} className="bg-[#2D3A38]/60 px-4 py-2"><p className="mb-1 text-[11px] font-semibold text-[#DFE7E2]">Lignes du retour (sortie stock uniquement après validation — RPC 0073) :</p><table className="w-full text-left text-[11px]"><thead className="text-[#A7B7A8]"><tr><th className="py-0.5 pr-2">Désignation</th><th className="py-0.5 pr-2 text-right">Qté</th><th className="py-0.5 pr-2 text-right">PU HT</th><th className="py-0.5 pr-2 text-right">Remise %</th><th className="py-0.5 text-right">TVA %</th></tr></thead><tbody>{detail.lignes.map((l,i)=>(<tr key={i} className="border-t border-[#8FB59B]/10"><td className="py-0.5 pr-2 text-[#DFE7E2]">{l.label}</td><td className="py-0.5 pr-2 text-right text-[#A7B7A8]">{l.qte}</td><td className="py-0.5 pr-2 text-right text-[#A7B7A8]">{l.pu.toFixed(2)}</td><td className="py-0.5 pr-2 text-right text-[#A7B7A8]">{l.remise}</td><td className="py-0.5 text-right text-[#A7B7A8]">{l.tva}</td></tr>))}{!detail.lignes.length && <tr><td colSpan={5} className="py-1 text-[#A7B7A8]">Aucune ligne.</td></tr>}</tbody></table></td></tr>)}</Fragment>); })}</tbody></table>{!retoursF.length && <p className="p-4 text-sm text-[#A7B7A8]">Aucun retour.</p>}<p className="mt-2 text-xs text-[#A7B7A8]">Validation retour = RPC serveur <code>validate_supplier_return</code> (transactionnelle, sortie stock uniquement après validation, anti-doublon).</p>
</div>
<div className="p-4 pt-2">
  <BarrePagination page={pgRetours.page} pages={pgRetours.pages} total={pgRetours.total} unit="retour(s)" canPrev={pgRetours.canPrev} canNext={pgRetours.canNext} onPrev={pgRetours.prev} onNext={pgRetours.next} />
</div>
                    <div className="overflow-x-auto"><p className="mb-2 text-xs font-semibold text-[#DFE7E2]">Avoirs</p><table className="w-full min-w-[1120px] text-left text-sm"><thead className="bg-[#344440]/50 text-xs uppercase text-[#A7B7A8]"><tr><th className="px-4 py-3">N° avoir</th><th className="px-4 py-3">Date</th><th className="px-4 py-3">HT</th><th className="px-4 py-3">TVA</th><th className="px-4 py-3">TTC</th><th className="px-4 py-3">Utilisé</th><th className="px-4 py-3">Remboursé</th><th className="px-4 py-3">Solde restant</th><th className="px-4 py-3">Statut</th><th className="px-4 py-3 text-right">Action</th></tr></thead><tbody className="divide-y divide-[#8FB59B]/10">{pgAvoirs.slice.map((a)=>{ const used = Number(a.amount_used||0); const refunded = Number((a as any).amount_refunded||0); const restant = Math.max(0, Number(a.amount_ttc||0) - used - refunded); return (<tr key={a.id}><td className="px-4 py-3 font-semibold text-[#DFE7E2]">{a.number}</td><td className="px-4 py-3 text-[#A7B7A8]">{new Date(a.credit_date).toLocaleDateString("fr-FR")}</td><td className="px-4 py-3 text-[#A7B7A8]">{formatMad(Number(a.amount_ht))}</td><td className="px-4 py-3 text-[#A7B7A8]">{formatMad(Number(a.vat_amount))}</td><td className="px-4 py-3 text-[#DFE7E2]">{formatMad(Number(a.amount_ttc))}</td><td className="px-4 py-3 text-[#A7B7A8]">{formatMad(used)}</td><td className="px-4 py-3 text-[#A7B7A8]">{formatMad(refunded)}</td><td className="px-4 py-3 font-semibold text-[#F2D58A]">{formatMad(restant)}</td><td className="px-4 py-3 text-[#DFE7E2]">{a.status}</td><td className="px-4 py-3 text-right"><div className="flex flex-wrap justify-end gap-1">{(restant>0 && !["conteste","annule","en_attente","recu"].includes(a.status)) && <button type="button" disabled={traitement===a.id} className="btn-sec px-2 py-1 text-xs disabled:opacity-40" onClick={()=>void utiliserAvoir(a)}>{traitement===a.id?"...":"Utiliser / Rembourser"}</button>}{!["conteste","annule"].includes(a.status) && <button type="button" disabled={traitement===a.id} className="btn-sec px-2 py-1 text-xs disabled:opacity-40" onClick={()=>void changerStatutAvoir(a,"conteste")}>Contester</button>}{!["annule","conteste"].includes(a.status) && <button type="button" disabled={traitement===a.id} className="btn-sec px-2 py-1 text-xs text-[#C5716B] disabled:opacity-40" onClick={()=>void changerStatutAvoir(a,"annule")}>Annuler</button>}</div></td></tr>); })}</tbody></table>{!avoirs.length && <p className="p-4 text-sm text-[#A7B7A8]">Aucun avoir.</p>}<p className="mt-2 text-xs text-[#A7B7A8]">Usage/remboursement via RPC <code>apply_supplier_credit_note_usage</code> (transactionnel, anti-dépassement, historique). Solde = TTC - utilisé - remboursé.</p>
</div>
<div className="p-4 pt-2">
  <BarrePagination page={pgAvoirs.page} pages={pgAvoirs.pages} total={pgAvoirs.total} unit="avoir(s)" canPrev={pgAvoirs.canPrev} canNext={pgAvoirs.canNext} onPrev={pgAvoirs.prev} onNext={pgAvoirs.next} />
</div>
                  </div>
                )}

                {ongletFiche === "historique" && (
                  <div className="space-y-4">
                    <div className="rounded-xl border border-[#8FB59B]/10 bg-[#344440]/30 p-4 text-sm text-[#A7B7A8]">
                      <p className="font-semibold text-[#DFE7E2]">Rapprochement à trois pièces — BC → Réceptions → Factures</p>
                      {rappelChargement && <p className="mt-2 text-xs" role="status">Chargement des lignes du rapprochement…</p>}
                      {rappelErreur && <p className="mt-2 text-xs text-[#C5716B]" role="alert">{rappelErreur}</p>}
                      <div className="mt-3 overflow-x-auto">
                        <table className="w-full min-w-[1240px] text-left text-xs">
                          <thead className="bg-[#344440]/50 uppercase text-[#A7B7A8]">
                            <tr>
                              <th className="px-3 py-2">BC</th>
                              <th className="px-3 py-2">Statut BC</th>
                              <th className="px-3 py-2">Rapprochement</th>
                              <th className="px-3 py-2 text-right">Cmdé</th>
                              <th className="px-3 py-2 text-right">Reçu</th>
                              <th className="px-3 py-2 text-right">Retourné</th>
                              <th className="px-3 py-2 text-right">Facturé</th>
                              <th className="px-3 py-2">BL / Réceptions</th>
                              <th className="px-3 py-2">Factures (règlement)</th>
                              <th className="px-3 py-2 text-right">TTC commandé</th>
                              <th className="px-3 py-2 text-right">TTC facturé</th>
                              <th className="px-3 py-2 text-right">Écart TTC</th>
                              <th className="px-3 py-2">Écarts</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#8FB59B]/10">
                            {lignesRapprochement.map((l) => {
                              const ouverts = !!rappelDetailOuvert[l.commandeId];
                              const style = RAPPROCHEMENT_STYLES[l.statutRapprochement] ?? RAPPROCHEMENT_STYLES.en_cours;
                              return (
                              <Fragment key={l.commandeId}>
                                <tr>
                                  <td className="px-3 py-2 font-semibold text-[#DFE7E2]">{l.reference}</td>
                                  <td className="px-3 py-2">{(STATUTS_PO[l.statutPo] ?? STATUTS_PO.draft).label}</td>
                                  <td className="px-3 py-2"><span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${style.classe}`}>{style.label}</span></td>
                                  <td className="px-3 py-2 text-right">{l.quantites.commande}</td>
                                  <td className="px-3 py-2 text-right">{l.quantites.recue}</td>
                                  <td className="px-3 py-2 text-right">{l.quantites.retournee}</td>
                                  <td className="px-3 py-2 text-right">{l.quantites.facturee}</td>
                                  <td className="px-3 py-2">{l.nbBlLies} BL · {l.nbReceptionsValidees} réception(s) validée(s)</td>
                                  <td className="px-3 py-2">{l.factures.length ? l.factures.map((f) => `${f.number} — ${(RAPPROCHEMENT_RELEMENT[f.status] ?? f.status)}${f.reste > 0 ? ` · reste ${formatMad(f.reste)}` : ""}`).join(" ; ") : "—"}</td>
                                  <td className="px-3 py-2 text-right text-[#DFE7E2]">{formatMad(l.montants.commandeTtc)}</td>
                                  <td className="px-3 py-2 text-right text-[#A7B7A8]">{l.montants.factureTtc ? formatMad(l.montants.factureTtc) : "—"}</td>
                                  <td className={`px-3 py-2 text-right font-semibold ${l.montants.factureTtc ? (Math.abs(l.montants.ecartTtc) < 0.01 ? "text-[#7FBF9E]" : "text-[#F2D58A]") : "text-[#A7B7A8]"}`}>{l.montants.factureTtc ? formatMad(l.montants.ecartTtc) : "—"}</td>
                                  <td className="px-3 py-2">
                                    {l.ecarts.length === 0 ? <span className="text-[#7FBF9E]">aucun</span> : (
                                      <button type="button" className="text-xs font-semibold text-[#F2D58A] underline decoration-[#D4A843]/40" onClick={() => setRappelDetailOuvert((m) => ({ ...m, [l.commandeId]: !m[l.commandeId] }))}>
                                        {ouverts ? "Masquer" : `${l.ecarts.length} écart(s)`}
                                      </button>
                                    )}
                                  </td>
                                </tr>
                                {ouverts && l.ecarts.length > 0 && (
                                  <tr><td colSpan={13} className="bg-[#2D3A38]/60 px-3 py-2">
                                    <ul className="list-disc space-y-1 pl-5">
                                      {l.ecarts.map((e, i) => (
                                        <li key={i}><span className="font-semibold text-[#F2D58A]">[{RAPPROCHEMENT_ECARTS[e.type] ?? e.type} · origine {(RAPPROCHEMENT_ORIGINES[e.origine] ?? e.origine)}]</span> {e.detail}</li>
                                      ))}
                                    </ul>
                                  </td></tr>
                                )}
                              </Fragment>
                              );
                            })}
                          </tbody>
                        </table>
                        {!lignesRapprochement.length && <p className="p-3 text-sm">Aucune commande.</p>}
                      </div>
                      <p className="mt-3 text-xs">Sources de vérité : « Reçu » = réceptions VALIDÉES uniquement (les réceptions annulées sont contre-passées — 0081) ; « Retourné » = retours validés uniquement ; « Facturé » = factures hors annulées (les factures contestées restent affichées mais ne comptent pas — une pièce n'est jamais conforme automatiquement en cas d'écart). Rapprochement via les liens existants (purchase_order_item_id, purchase_order_id) — aucun document doublon.</p>
                    </div>
                    <div className="rounded-xl border border-[#8FB59B]/10 bg-[#344440]/30 p-4 text-sm text-[#A7B7A8]">
                      <p className="font-semibold text-[#DFE7E2]">Synthèse</p>
                      <ul className="mt-2 list-disc space-y-1 pl-5">
                        <li>Rapprochement : <span className="text-[#7FBF9E]">{resumeRapprochement.conforme} conforme(s)</span>, <span className="text-[#C5716B]">{resumeRapprochement.ecart} avec écart(s) ({resumeRapprochement.totalEcarts} anomalie(s) au total)</span>, {resumeRapprochement.enCours} en cours, {resumeRapprochement.annulee} annulée(s).</li>
                        <li>Commandes (BC) : {commandes.length} — total {formatMad(commandes.reduce((s,c)=>s+Number(c.total_amount||0),0))}</li>
                        <li>Bons de livraison (BL) : {bls.length}</li>
                        <li>Réceptions validées : {receptions.filter((r) => r.status === "validee").length} (traçabilité RPC 0059)</li>
                        <li>Factures : {facturesF.length} — {resumeRapprochement.facturesApayer} à payer, {resumeRapprochement.facturesPartielles} partiellement réglée(s), {resumeRapprochement.facturesPayees} réglée(s) — reste dû total {formatMad(resumeRapprochement.resteAPayer)}</li>
                        <li>Retours : {retoursF.length} — Avoirs : {avoirs.length} (solde restant {formatMad(avoirs.reduce((s,a)=>s+Math.max(0,Number(a.amount_ttc||0)-Number(a.amount_used||0)-Number((a as any).amount_refunded||0)),0))})</li>
                      </ul>
                    </div>
                    <div className="rounded-xl border border-[#8FB59B]/10 bg-[#344440]/30 p-4 text-sm text-[#A7B7A8]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-semibold text-[#DFE7E2]">Suivi produits — par produit réel (commandé → livré → accepté → réceptionné → facturé → retourné)</p>
                        <button type="button" disabled={suiviChargement} className="btn-sec px-3 py-1.5 text-xs disabled:opacity-40" onClick={()=>void chargerSuiviProduits()}>{suiviChargement?"Chargement…":(suiviProduits?"Actualiser":"Charger le suivi produits")}</button>
                      </div>
                      <p className="mt-1 text-xs">Sources : lignes commande (BC/CD), lignes BL, lignes de réception, lignes facture (0072), lignes retour. Catalogue STOCK unique de l'établissement — vrais <code>product_id</code>, aucun produit fictif.</p>
                      {suiviProduits && (suiviProduits.length ? (
                        <div className="mt-3 overflow-x-auto">
                          <table className="w-full min-w-[1080px] text-left text-xs">
                            <thead className="bg-[#344440]/50 uppercase text-[#A7B7A8]"><tr><th className="px-3 py-2">Produit</th><th className="px-3 py-2 text-right">Commandé</th><th className="px-3 py-2 text-right">Livré</th><th className="px-3 py-2 text-right">Accepté</th><th className="px-3 py-2 text-right">Réceptionné</th><th className="px-3 py-2 text-right">Facturé</th><th className="px-3 py-2 text-right">Retourné</th><th className="px-3 py-2 text-right">PU HT</th><th className="px-3 py-2 text-right">TVA %</th><th className="px-3 py-2 text-right">HT facturé</th><th className="px-3 py-2 text-right">TVA</th><th className="px-3 py-2 text-right">TTC facturé</th><th className="px-3 py-2">Références</th></tr></thead>
                            <tbody className="divide-y divide-[#8FB59B]/10">
                              {suiviProduits.map(p=>(
                                <tr key={p.product_id}>
                                  <td className="px-3 py-2 font-semibold text-[#DFE7E2]">{p.nom}</td>
                                  <td className="px-3 py-2 text-right text-[#DFE7E2]">{p.commande}</td>
                                  <td className="px-3 py-2 text-right text-[#A7B7A8]">{p.livree}</td>
                                  <td className="px-3 py-2 text-right text-[#A7B7A8]">{p.acceptee}</td>
                                  <td className="px-3 py-2 text-right text-[#7FBF9E]">{p.receptionnee}</td>
                                  <td className="px-3 py-2 text-right text-[#F2D58A]">{p.facturee}</td>
                                  <td className="px-3 py-2 text-right text-[#C5716B]">{p.retournee}</td>
                                  <td className="px-3 py-2 text-right text-[#A7B7A8]">{p.pu.toFixed(2)}</td>
                                  <td className="px-3 py-2 text-right text-[#A7B7A8]">{p.tva_pct}</td>
                                  <td className="px-3 py-2 text-right text-[#DFE7E2]">{p.ht.toFixed(2)}</td>
                                  <td className="px-3 py-2 text-right text-[#A7B7A8]">{p.tva_montant.toFixed(2)}</td>
                                  <td className="px-3 py-2 text-right font-semibold text-[#F2D58A]">{p.ttc.toFixed(2)}</td>
                                  <td className="px-3 py-2 text-[11px] text-[#A7B7A8]">{p.refs.length ? p.refs.join(", ") : "—"}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ) : (
                        <p className="mt-3 text-xs">Aucun produit exploitable (pas de lignes produit pour ce fournisseur).</p>
                      ))}
                    </div>
                  </div>
                )}
                {ongletFiche === "documents" && (
                  <div className="space-y-3">
                    <div className="rounded-xl border border-[#8FB59B]/10 bg-[#344440]/30 p-4">
                      <p className="font-semibold text-[#DFE7E2]">Documents fournisseur (stockage privé)</p>
                      <p className="mt-1 text-xs text-[#A7B7A8]">PDF/photos liés aux BL, réceptions, factures, retours/avoirs. Accès par URL signée (établissement isolé). Le bucket n'est jamais public.</p>
                      <div className="mt-3 flex flex-wrap items-end gap-2">
                        <label className="text-xs text-[#A7B7A8]">Type
                          <select className="champ mt-1" value={docType} onChange={e=>setDocType(e.target.value as any)}>
                            <option value="autre">Autre</option><option value="bon_livraison">Bon de livraison</option><option value="facture">Facture</option><option value="retour">Retour</option><option value="avoir">Avoir</option>
                          </select>
                        </label>
                        <label className="text-xs text-[#A7B7A8]">Fichier (PDF/image)
                          <input className="champ mt-1" type="file" accept="application/pdf,image/*" onChange={e=>setDocFile(e.target.files?.[0] ?? null)} />
                        </label>
                        <button type="button" disabled={saving || !docFile} className="btn-or px-4 py-2 text-xs disabled:opacity-40" onClick={()=>void ajouterDocument()}>{saving?"Envoi…":"Ajouter le document"}</button>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs text-[#A7B7A8]">Aucune suppression physique : « Archiver » masque le document (fichier + ligne + auteur + date + motif conservés — décision 1.D). Remplacement : ajoutez le nouveau document, archivez l'ancien.</p>
                      <button type="button" className="btn-sec px-3 py-1.5 text-xs" onClick={()=>setVoirArchives(v=>!v)}>
                        {voirArchives ? "Masquer les archivés" : `Voir archivés (${docs.filter(d=>d.archive_le).length})`}
                      </button>
                    </div>
                    <div className="overflow-x-auto rounded-xl border border-[#8FB59B]/10">
                      <table className="w-full min-w-[980px] text-left text-sm">
                        <thead className="bg-[#344440]/50 text-xs uppercase text-[#A7B7A8]"><tr><th className="px-4 py-3">Fichier</th><th className="px-4 py-3">Type</th><th className="px-4 py-3">Document lié</th><th className="px-4 py-3">Date</th><th className="px-4 py-3">Auteur</th><th className="px-4 py-3">Actions</th></tr></thead>
                        <tbody className="divide-y divide-[#8FB59B]/10">
                          {pgDocs.slice.map((d) => {
                            const linked = d.document_type === "bon_livraison" ? bls.find(b=>b.id===d.related_id)?.internal_reference
                              : d.document_type === "facture" ? facturesF.find(f=>f.id===d.related_id)?.number
                              : d.document_type === "retour" ? retoursF.find(r=>r.id===d.related_id)?.reference
                              : d.document_type === "avoir" ? avoirs.find(a=>a.id===d.related_id)?.number
                              : null;
                            const busy = docBusy?.startsWith(d.id);
                            const archived = !!d.archive_le;
                            return (
                              <tr key={d.id} className={archived ? "opacity-60" : ""}>
                                <td className="px-4 py-3 text-[#DFE7E2]"><p className="font-semibold">{d.file_name}{archived && <span className="ml-2 rounded-full bg-[#C5716B]/15 px-2 py-0.5 text-[10px] font-semibold text-[#C5716B]">ARCHIVÉ</span>}</p><p className="text-[11px] text-[#A7B7A8]">{d.mime_type || "type inconnu"}{d.size_bytes ? ` · ${Math.round(d.size_bytes/1024)} Ko` : ""}{archived ? ` · archivé le ${new Date(d.archive_le!).toLocaleString("fr-FR")}${d.archive_motif ? ` — motif : ${d.archive_motif}` : ""}` : ""}</p></td>
                                <td className="px-4 py-3 text-[#A7B7A8]">{d.document_type}</td>
                                <td className="px-4 py-3 text-[#A7B7A8]">{linked || d.related_id?.slice(0,8) || "—"}</td>
                                <td className="px-4 py-3 text-[#A7B7A8]">{new Date(d.created_at).toLocaleString("fr-FR")}</td>
                                <td className="px-4 py-3 text-[#A7B7A8]">{d.uploaded_by ? (nomsProfils[d.uploaded_by] ?? d.uploaded_by.slice(0,8)) : "—"}</td>
                                <td className="px-4 py-3">
                                  <div className="flex flex-wrap gap-2">
                                    <button type="button" disabled={!!busy} className="btn-sec px-2 py-1 text-xs" onClick={()=>void ouvrirDocument(d,"apercu")}>{docBusy===d.id+"apercu"?"…":"Aperçu"}</button>
                                    <button type="button" disabled={!!busy} className="btn-sec px-2 py-1 text-xs" onClick={()=>void ouvrirDocument(d,"ouvrir")}>{docBusy===d.id+"ouvrir"?"…":"Ouvrir"}</button>
                                    <button type="button" disabled={!!busy} className="btn-sec px-2 py-1 text-xs" onClick={()=>void ouvrirDocument(d,"telecharger")}>{docBusy===d.id+"telecharger"?"…":"Télécharger"}</button>
                                    {archived
                                      ? <button type="button" disabled={!!busy} className="btn-sec px-2 py-1 text-xs" title="Restaurer dans les documents actifs." onClick={()=>void restaurerDocument(d)}>{docBusy===d.id+"restaure"?"…":"Restaurer"}</button>
                                      : <button type="button" disabled={!!busy} className="btn-sec px-2 py-1 text-xs" title="Archivage logique (aucune suppression — fichier et historique conservés)." onClick={()=>void archiverDocument(d)}>{docBusy===d.id+"arch"?"…":"Archiver"}</button>}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                      {!pgDocs.total && <p className="p-6 text-center text-sm text-[#A7B7A8]">{voirArchives ? "Aucun document (archivés inclus)." : "Aucun document actif. Ajoutez un PDF/photo lors de l'enregistrement d'un BL (stockage privé)."}</p>}
                    </div>
                    <div className="p-4 pt-2">
                      <BarrePagination page={pgDocs.page} pages={pgDocs.pages} total={pgDocs.total} unit="document(s)" canPrev={pgDocs.canPrev} canNext={pgDocs.canNext} onPrev={pgDocs.prev} onNext={pgDocs.next} />
                    </div>
                  </div>
                )}
                {docPreview && typeof document !== "undefined" && createPortal(
                  <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-4" role="dialog" aria-modal="true" aria-label="Aperçu document" onClick={(e)=>{ if(e.target===e.currentTarget) setDocPreview(null); }}>
                    <div className="carte my-4 w-full max-w-5xl max-h-[calc(100dvh-14rem)] overflow-auto p-4">
                      <div className="mb-3 flex items-center justify-between gap-3">
                        <div><p className="text-xs uppercase tracking-[0.15em] text-[#A7B7A8]">Aperçu document</p><p className="font-semibold text-[#DFE7E2]">{docPreview.name}</p></div>
                        <div className="flex gap-2"><a className="btn-sec px-3 py-2 text-xs" href={docPreview.url} target="_blank" rel="noopener noreferrer">Ouvrir / Télécharger</a><button type="button" className="btn-sec px-3 py-2 text-xs" onClick={()=>setDocPreview(null)}>Fermer</button></div>
                      </div>
                      {docPreview.mime.startsWith("image/") ? (
                        <img src={docPreview.url} alt={docPreview.name} className="max-h-[72vh] w-full rounded-lg object-contain bg-[#1E2A28]" />
                      ) : docPreview.mime === "application/pdf" || docPreview.name.toLowerCase().endsWith('.pdf') ? (
                        <iframe src={docPreview.url} title={docPreview.name} className="h-[72vh] w-full rounded-lg bg-white" />
                      ) : (
                        <div className="rounded-lg border border-[#8FB59B]/15 bg-[#344440]/30 p-6 text-sm text-[#A7B7A8]">Aperçu non disponible pour ce type de fichier. Utilisez « Ouvrir / Télécharger ».</div>
                      )}
                      <p className="mt-2 text-[11px] text-[#A7B7A8]">L'URL signée est temporaire. En cas d'expiration, fermez et rouvrez l'aperçu.</p>
                    </div>
                  </div>,
                  document.body
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modale création — fiche fournisseur professionnelle */}
      {ouvert && (
        <div className="ad-modal-overlay" role="dialog" aria-modal="true" aria-labelledby="nouveau-four-titre">
          <form onSubmit={(e) => void creerFournisseur(e)} className="carte form-pro ad-modal-panel w-full max-w-3xl">
            <header className="form-pro__head">
              <div className="min-w-0">
                <p className="form-pro__eyebrow">Achats · fiche fournisseur</p>
                <h2 id="nouveau-four-titre" className="titre-or mt-1 text-2xl font-extrabold">Nouveau fournisseur</h2>
                <p className="mt-1 text-sm text-[#A7B7A8]">
                  Coordonnées, informations commerciales et conditions — utilisables immédiatement dans les commandes d’achat.
                </p>
              </div>
              <button type="button" onClick={() => setOuvert(false)} className="form-pro__close" aria-label="Fermer">×</button>
            </header>

            {erreurs.length > 0 && (
              <div role="alert" className="form-pro__erreurs">
                <p className="font-bold">Corrigez les points suivants :</p>
                <ul>{erreurs.map((e) => <li key={e}>• {e}</li>)}</ul>
              </div>
            )}

            <fieldset className="form-section">
              <legend>Identité</legend>
              <div className="form-grid">
                <label className="form-field">
                  <span>Raison sociale *</span>
                  <input required className="champ" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoComplete="organization" placeholder="Ex. Maghreb Pièces SARL" />
                </label>
                <label className="form-field">
                  <span>Catégorie</span>
                  <select className="champ" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                    {CATEGORIES_FOURNISSEUR.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </label>
                <label className="form-field">
                  <span>Interlocuteur</span>
                  <input className="champ" value={form.contact} onChange={(e) => setForm({ ...form, contact: e.target.value })} autoComplete="name" placeholder="Nom du contact commercial" />
                </label>
              </div>
            </fieldset>

            <fieldset className="form-section">
              <legend>Coordonnées</legend>
              <div className="form-grid">
                <label className="form-field">
                  <span>Téléphone</span>
                  <input type="tel" inputMode="tel" className="champ" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} autoComplete="tel" placeholder="0522123456" />
                  <small>Format marocain : 05 / 06 / 07 / 08 + 8 chiffres.</small>
                </label>
                <label className="form-field">
                  <span>Email</span>
                  <input type="email" className="champ" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} autoComplete="email" placeholder="contact@fournisseur.ma" />
                </label>
                <label className="form-field">
                  <span>Adresse</span>
                  <input className="champ" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} autoComplete="street-address" placeholder="Zone industrielle, rue…" />
                </label>
                <label className="form-field">
                  <span>Ville</span>
                  <ChampVille value={form.city} onChange={(v) => setForm({ ...form, city: v })} ariaLabel="Ville" placeholder="Casablanca" inputClassName="champ w-full" />
                </label>
              </div>
            </fieldset>

            <fieldset className="form-section">
              <legend>Informations légales &amp; commerciales</legend>
              <div className="form-grid form-grid--3">
                <label className="form-field">
                  <span>ICE</span>
                  <input className="champ" inputMode="numeric" maxLength={15} value={form.ice} onChange={(e) => setForm({ ...form, ice: e.target.value.replace(/\D/g, "") })} placeholder="15 chiffres" />
                </label>
                <label className="form-field">
                  <span>Registre de commerce (RC)</span>
                  <input className="champ" value={form.rc} onChange={(e) => setForm({ ...form, rc: e.target.value })} placeholder="Ex. 12345" />
                </label>
                <label className="form-field">
                  <span>Conditions de paiement</span>
                  <input className="champ" value={form.conditions} onChange={(e) => setForm({ ...form, conditions: e.target.value })} placeholder="Ex. 30 jours fin de mois" />
                </label>
                <label className="form-field">
                  <span>Délai de livraison</span>
                  <input className="champ" value={form.delai} onChange={(e) => setForm({ ...form, delai: e.target.value })} placeholder="Ex. 7 jours" />
                </label>
              </div>
            </fieldset>

            <fieldset className="form-section">
              <legend>Notes internes</legend>
              <label className="form-field">
                <span>Observations</span>
                <textarea className="champ min-h-24 py-2" rows={3} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Remises négociées, qualité, historique…" />
              </label>
            </fieldset>

            <footer className="form-pro__foot">
              <p className="form-pro__footnote">* Champ obligatoire — la fiche est enregistrée dans Supabase.</p>
              <div className="flex gap-3">
                <button type="button" onClick={() => { if (peutAbandonner(objetModifie(form, FORM_FOURNISSEUR_VIDE))) setOuvert(false); }} className="btn-sec px-4 py-2 text-sm">Annuler</button>
                <button disabled={saving} type="submit" className="btn-or px-5 py-2 text-sm">
                  {saving ? "Enregistrement…" : "Créer le fournisseur"}
                </button>
              </div>
            </footer>
          </form>
        </div>
      )}
      {/* P1-B : modales professionnelles (remplacent prompt()/confirm()/alert()) */}
      {confirmation && (
        <ModaleAction
          ouvert
          titre={confirmation.titre}
          message={confirmation.message}
          libelleConfirmer={confirmation.libelleConfirmer}
          danger={confirmation.danger}
          busy={confirmationBusy}
          erreur={error}
          onConfirmer={() => void executerConfirmation()}
          onFermer={() => {
            if (!confirmationBusy) setConfirmation(null);
          }}
        />
      )}
      {demandeMotif && (
        <ModaleMotif
          ouvert
          titre={demandeMotif.titre}
          message={demandeMotif.message}
          libelleConfirmer={demandeMotif.libelleConfirmer}
          danger={demandeMotif.danger}
          motifLabel={demandeMotif.motifLabel}
          motifPlaceholder={demandeMotif.motifPlaceholder}
          motifObligatoire={demandeMotif.motifObligatoire}
          motif={demandeMotif.motif}
          onMotifChange={(v) => setDemandeMotif((p) => (p ? { ...p, motif: v } : p))}
          busy={motifBusy}
          erreur={error}
          onConfirmer={() => void executerMotif()}
          onFermer={() => {
            if (!motifBusy) setDemandeMotif(null);
          }}
        />
      )}
      {avoirUsage && (
        <ModaleAction
          ouvert
          titre={`Avoir ${avoirUsage.avoir.number} — utilisation / remboursement`}
          message={`Solde restant : ${formatMad(avoirRestant(avoirUsage.avoir))}. Montant contrôlé localement puis côté serveur (RPC transactionnelle anti-dépassement).`}
          libelleConfirmer={avoirUsage.type === "utilisation" ? "Enregistrer l'utilisation" : "Enregistrer le remboursement"}
          busy={avoirUsageBusy}
          erreur={avoirUsage.erreur}
          onConfirmer={() => void executerUsageAvoirModale()}
          onFermer={() => {
            if (!avoirUsageBusy) setAvoirUsage(null);
          }}
        >
          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-xs text-[#A7B7A8]" htmlFor="modale-avoir-montant">Montant (MAD)</label>
              <input
                id="modale-avoir-montant"
                className="champ w-full"
                type="number"
                min="0.01"
                step="0.01"
                max={avoirRestant(avoirUsage.avoir)}
                value={avoirUsage.montant}
                onChange={(e) => setAvoirUsage((p) => (p ? { ...p, montant: e.target.value, erreur: null } : p))}
              />
            </div>
            <fieldset>
              <legend className="mb-1 block text-xs text-[#A7B7A8]">Type d&apos;opération</legend>
              <div className="flex flex-wrap gap-4">
                <label className="flex items-center gap-2 text-sm text-[#DFE7E2]">
                  <input
                    type="radio"
                    name="modale-avoir-type"
                    checked={avoirUsage.type === "utilisation"}
                    onChange={() => setAvoirUsage((p) => (p ? { ...p, type: "utilisation", erreur: null } : p))}
                  />
                  Utilisation (facture / dette)
                </label>
                <label className="flex items-center gap-2 text-sm text-[#DFE7E2]">
                  <input
                    type="radio"
                    name="modale-avoir-type"
                    checked={avoirUsage.type === "remboursement"}
                    onChange={() => setAvoirUsage((p) => (p ? { ...p, type: "remboursement", erreur: null } : p))}
                  />
                  Remboursement fournisseur
                </label>
              </div>
            </fieldset>
          </div>
        </ModaleAction>
      )}
      {paiement && (
        <ModaleAction
          ouvert
          titre={`Paiement — facture ${paiement.facture.number}`}
          message={`Solde dû : ${formatMad(paiement.reste)}. Paiement partiel ou total — RPC transactionnelle avec verrou anti-double-paiement.`}
          libelleConfirmer="Enregistrer le paiement"
          busy={paiementBusy}
          erreur={paiement.erreur}
          onConfirmer={() => void executerPaiementModale()}
          onFermer={() => {
            if (!paiementBusy) setPaiement(null);
          }}
        >
          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-xs text-[#A7B7A8]" htmlFor="modale-paiement-montant">Montant (MAD)</label>
              <input
                id="modale-paiement-montant"
                className="champ w-full"
                type="number"
                min="0.01"
                step="0.01"
                max={paiement.reste}
                value={paiement.montant}
                onChange={(e) => setPaiement((p) => (p ? { ...p, montant: e.target.value, erreur: null } : p))}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[#A7B7A8]" htmlFor="modale-paiement-mode">Mode de règlement</label>
              <select
                id="modale-paiement-mode"
                className="champ w-full"
                value={paiement.mode}
                onChange={(e) => {
                  const mode = e.target.value;
                  setPaiement((p) => (p ? { ...p, mode, erreur: null } : p));
                  if (mode === "cheque") setChequeFournisseurModal(true);
                }}
              >
                <option value="espece">Espèces</option>
                <option value="cheque">Chèque</option>
                <option value="virement">Virement</option>
                <option value="carte">Carte</option>
                <option value="traites">Traités</option>
                <option value="autre">Autre</option>
              </select>
              <p className="mt-1 text-[10px] text-[#A7B7A8]">Valeurs alignées sur la contrainte de base supplier_payments (mode_check).</p>
              {paiement.mode === "cheque" && (
                <div className="mt-2 rounded-xl border border-[#F2D58A]/30 bg-[#F2D58A]/5 p-3">
                  <p className="text-xs font-bold text-[#F2D58A]">Chèque fournisseur</p>
                  <p className="mt-1 text-[11px] text-[#A7B7A8]">Banque: {chequeFournisseur.banque || "—"} · N°: {chequeFournisseur.numero || "—"} · Statut: {chequeFournisseur.statut}</p>
                  <button type="button" className="btn-sec mt-2 min-h-10 px-3 text-xs font-bold" onClick={() => setChequeFournisseurModal(true)}>
                    {chequeFournisseur.numero && chequeFournisseur.banque ? "Modifier les détails du chèque" : "Renseigner le chèque (photo / détails)"}
                  </button>
                </div>
              )}
            </div>
            <div>
              <label className="mb-1 block text-xs text-[#A7B7A8]" htmlFor="modale-paiement-ref">Référence (n° chèque, virement…)</label>
              <input
                id="modale-paiement-ref"
                className="champ w-full"
                value={paiement.reference}
                onChange={(e) => setPaiement((p) => (p ? { ...p, reference: e.target.value } : p))}
              />
            </div>
          </div>

          {chequeFournisseurModal && paiement.mode === "cheque" && (
            <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/70 p-2 sm:items-center" role="dialog" aria-modal="true" aria-label="Détails du chèque fournisseur">
              <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[#31ffb0]/25 bg-[#0a1f18] p-4 shadow-2xl">
                <div className="mb-3 flex items-start justify-between gap-3">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#8da298]">Paiement fournisseur par chèque</p>
                    <h3 className="text-base font-black text-[#F2F7F3]">Détails du chèque émis</h3>
                    <p className="mt-1 text-xs text-[#A7B7A8]">Fournisseur : <span className="font-semibold text-[#DFE7E2]">{selection?.name ?? "—"}</span> · Facture : <span className="font-semibold text-[#DFE7E2]">{paiement.facture.number}</span></p>
                  </div>
                  <button type="button" onClick={() => setChequeFournisseurModal(false)} aria-label="Fermer" className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#31ffb0]/20 bg-black/30 text-lg text-[#D9F4E7]">×</button>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <label className="form-field"><span>Banque *</span>
                    <select className="champ" value={chequeFournisseur.banque} onChange={(e) => setChequeFournisseur({ ...chequeFournisseur, banque: e.target.value })}>
                      <option value="">Sélectionner une banque</option>
                      {!BANQUES_MAROC.some((b) => b.nom === chequeFournisseur.banque) && chequeFournisseur.banque ? <option value={chequeFournisseur.banque}>{chequeFournisseur.banque} (valeur existante)</option> : null}
                      {banquePourSelect().map((g) => (
                        <optgroup key={g.categorie} label={g.label}>
                          {g.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                        </optgroup>
                      ))}
                    </select>
                  </label>
                  <label className="form-field"><span>Numéro de chèque *</span><input className="champ" value={chequeFournisseur.numero} onChange={(e) => setChequeFournisseur({ ...chequeFournisseur, numero: e.target.value })} /></label>
                  <label className="form-field"><span>Série</span><input className="champ" value={chequeFournisseur.serie} onChange={(e) => setChequeFournisseur({ ...chequeFournisseur, serie: e.target.value })} /></label>
                  <label className="form-field"><span>Titulaire</span><input className="champ" value={chequeFournisseur.titulaire} onChange={(e) => setChequeFournisseur({ ...chequeFournisseur, titulaire: e.target.value })} /></label>
                  <label className="form-field"><span>Bénéficiaire (fournisseur)</span><input className="champ" value={chequeFournisseur.beneficiaire} onChange={(e) => setChequeFournisseur({ ...chequeFournisseur, beneficiaire: e.target.value })} /></label>
                  <label className="form-field"><span>Montant (MAD)</span><input className="champ" readOnly value={paiement.montant || paiement.reste.toFixed(2)} /></label>
                  <ChampDateFr label="Date d'émission" value={chequeFournisseur.dateEmission} onChange={(iso) => setChequeFournisseur({ ...chequeFournisseur, dateEmission: iso })} />
                  {/* Cohérence : une échéance antérieure à l'émission est impossible. */}
                  <ChampDateFr label="Date d'échéance" value={chequeFournisseur.echeance} onChange={(iso) => setChequeFournisseur({ ...chequeFournisseur, echeance: iso })} min={chequeFournisseur.dateEmission || undefined} />
                  <ChampDateFr label="Date prévue de remise" value={chequeFournisseur.dateRemise} onChange={(iso) => setChequeFournisseur({ ...chequeFournisseur, dateRemise: iso })} />
                  <ChampDateFr label="Date de débit" value={chequeFournisseur.dateDebit} onChange={(iso) => setChequeFournisseur({ ...chequeFournisseur, dateDebit: iso })} />
                  <label className="form-field"><span>Statut</span>
                    <select className="champ" value={chequeFournisseur.statut} onChange={(e) => setChequeFournisseur({ ...chequeFournisseur, statut: e.target.value as typeof chequeFournisseur.statut })}>
                      <option value="en_attente">Préparé / en attente</option>
                      <option value="a_deposer">Émis / à remettre</option>
                      <option value="remis_fournisseur">Remis au fournisseur</option>
                      <option value="depose">En attente de débit</option>
                      <option value="encaisse">Débité / encaissé par le fournisseur</option>
                      <option value="rejete">Rejeté</option>
                      <option value="annule">Annulé</option>
                    </select>
                  </label>
                  <label className="form-field"><span>Référence facture</span><input className="champ" readOnly value={paiement.facture.number} /></label>
                  <label className="form-field sm:col-span-2"><span>Référence paiement</span><input className="champ" value={paiement.reference} onChange={(e) => setPaiement((p) => (p ? { ...p, reference: e.target.value } : p))} placeholder="Référence du paiement / chèque" /></label>
                  <label className="form-field sm:col-span-2"><span>Observations</span><input className="champ" value={chequeFournisseur.observations} onChange={(e) => setChequeFournisseur({ ...chequeFournisseur, observations: e.target.value })} /></label>
                </div>
                <div className="mt-3 rounded-xl border border-[#31ffb0]/15 bg-black/20 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-[#F2F7F3]">Photo du chèque</p>
                      <p className="text-[11px] text-[#A7B7A8]">Une seule capture/import. Photo conservée. Reconnaissance automatique uniquement si lecteur compatible configuré ; vérification humaine obligatoire.</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <label className="btn-sec inline-flex min-h-11 cursor-pointer items-center px-3 text-xs font-bold">
                        Photographier / Importer
                        <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={async (e) => {
                          const file = e.target.files?.[0]; e.target.value = ""; if (!file) return;
                          setChequeFournisseur((p) => ({ ...p, photoErreur: null, analyseInfo: null }));
                          try {
                            assertChequePhotoFile(file);
                            const preview = URL.createObjectURL(file);
                            setChequeFournisseur((p) => {
                              if (p.photoPreviewUrl) URL.revokeObjectURL(p.photoPreviewUrl);
                              return { ...p, photoFile: file, photoPreviewUrl: preview, photoErreur: null, analyseInfo: "Photo sélectionnée (bucket privé cheque-docs, upload à la confirmation du paiement). Aucun lecteur de chèques marocains certifié configuré : complétez/vérifiez les champs manuellement." };
                            });
                          } catch (err) { setChequeFournisseur((p) => ({ ...p, photoErreur: err instanceof Error ? err.message : "Capture photo impossible." })); }
                        }} />
                      </label>
                      {chequeFournisseur.photoFile ? <button type="button" className="btn-sec min-h-11 px-3 text-xs font-bold" onClick={() => setChequeFournisseur((p) => { if (p.photoPreviewUrl) URL.revokeObjectURL(p.photoPreviewUrl); return { ...p, photoFile: null, photoPreviewUrl: null, analyseInfo: null }; })}>Retirer la photo</button> : null}
                    </div>
                  </div>
                  {chequeFournisseur.photoErreur ? <p role="alert" className="mt-2 text-xs text-[#F0A8A4]">{chequeFournisseur.photoErreur}</p> : null}
                  {chequeFournisseur.analyseInfo ? <p role="status" className="mt-2 text-xs text-[#F2D58A]">{chequeFournisseur.analyseInfo}</p> : null}
                  {chequeFournisseur.photoPreviewUrl ? <img src={chequeFournisseur.photoPreviewUrl} alt="Photo du chèque fournisseur" className="mt-3 max-h-56 w-full rounded-xl border border-[#31ffb0]/15 object-contain" /> : <p className="mt-2 text-xs text-[#8DA298]">Aucune photo jointe. Saisie manuelle possible.</p>}
                </div>
                <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
                  <button type="button" className="btn-sec min-h-11 px-4 text-sm" onClick={() => setChequeFournisseurModal(false)}>Fermer</button>
                  <button type="button" className="btn-or min-h-11 px-4 text-sm" onClick={() => setChequeFournisseurModal(false)}>Valider les détails</button>
                </div>
                <p className="mt-2 text-[10px] text-[#8DA298]">Le chèque sera enregistré dans le module central Chèques après confirmation du paiement (aucun double paiement).</p>
              </div>
            </div>
          )}
        </ModaleAction>
      )}    </section>
  );
}