"use client";

/**
 * STOCK — source unique de vérité du catalogue.
 *
 * Tous les produits actifs de l'établissement sont affichés (aucune limite
 * arbitraire). Les filtres TYPE → MARQUE → MODÈLE/DÉSIGNATION utilisent les
 * mêmes helpers purs que le POS ; la création passe par creerProduitCatalogue
 * et n'utilise que les 22 catégories autorisées par products.category.
 */

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { supabase } from "@/lib/supabase-browser";
import { formatMad } from "@/lib/catalogue-test";
import { ScanChamp } from "@/components/scan-champ";
import { calculerAjustementStock, stockNormalise } from "@/lib/stock";
import { objetModifie, peutAbandonner } from "@/lib/form-annulation";
import { useFermetureEchap } from "@/lib/use-fermeture-echap";
import {
  CATEGORIES_BDD,
  creerProduitCatalogue,
  establishmentIdCourant,
} from "@/modules/new-pos/services/products.service";
import { iconeCategorie, libelleCategorie } from "@/modules/new-pos/core/categories";
import { marqueDe, marquesDisponibles, modelesDisponibles } from "@/modules/new-pos/core/catalogue-cascade";
import { versCentimes } from "@/modules/new-pos/core/money";
import type { Produit } from "@/modules/new-pos/types";
import { CartesMobileDataTable, type ColonneDataTable } from "@/components/data-table";

type Product = {
  id: string;
  establishment_id: string;
  sku: string;
  barcode: string | null;
  name: string;
  brand: string | null;
  manufacturer_ref: string | null;
  oem_ref: string | null;
  image_url: string | null;
  category: string;
  tax_rate: number;
  unit: string | null;
  purchase_price: number;
  sale_price: number;
  min_stock: number;
  /** Quantité réellement disponible à la vente (lue par la caisse). */
  stock: number;
  location?: string | null;
  description?: string | null;
};

type Ajustement = { product: Product; cible: string; motif: string };
type Mouvement = { id: string; direction: string; quantity: number; reference: string | null; created_at: string };
type Journal = { product: Product; lignes: Mouvement[] };

/** Couleur sémantique du état de stock (rupture / faible / normal). */
function tonStock(quantite: number, minStock: number): string {
  return quantite === 0 ? "text-[#C5716B]" : quantite <= minStock ? "text-[#D6A75C]" : "text-[#5D9E7F]";
}

/** Colonnes de la VUE SMARTPHONE (cartes) du stock — mêmes données que le
 *  tableau desktop, présentation adaptée (composant réutilisable DataTable). */
const STOCK_CARTES: ColonneDataTable<Product>[] = [
  { cle: "nom", libelle: "Produit", cartePrimaire: true, render: (p) => <span className="font-semibold text-[#E8ECE8]">{p.name}</span> },
  { cle: "categorie", libelle: "Catégorie", cartePrimaire: true, render: (p) => libelleCategorie(p.category) },
  { cle: "marque", libelle: "Marque", render: (p) => p.brand || "Sans marque" },
  { cle: "reference", libelle: "Référence", render: (p) => p.sku },
  { cle: "prixVente", libelle: "Prix vente", numerique: true, render: (p) => formatMad(Number(p.sale_price)) },
  { cle: "disponible", libelle: "Disponible", numerique: true, render: (p) => String(stockNormalise(p.stock)) },
  {
    cle: "etat",
    libelle: "État",
    render: (p) => {
      const q = stockNormalise(p.stock);
      return <span className={`font-semibold ${tonStock(q, p.min_stock)}`}>{q === 0 ? "Rupture" : q <= p.min_stock ? "Stock faible" : "Normal"}</span>;
    },
  },
];

type FormState = {
  category: string;
  name: string;
  brand: string;
  model: string;
  sku: string;
  barcode: string;
  oemRef: string;
  purchasePrice: string;
  salePrice: string;
  taxRate: string;
  unit: string;
  quantity: string;
  minStock: string;
  location: string;
  imageUrl: string;
  description: string;
};

const FORM_VIDE: FormState = {
  category: "",
  name: "",
  brand: "",
  model: "",
  sku: "",
  barcode: "",
  oemRef: "",
  purchasePrice: "",
  salePrice: "",
  taxRate: "20",
  unit: "unité",
  quantity: "0",
  minStock: "2",
  location: "",
  imageUrl: "",
  description: "",
};

const COLONNES_PRODUIT =
  "id, establishment_id, sku, barcode, name, brand, manufacturer_ref, oem_ref, image_url, category, tax_rate, unit, purchase_price, sale_price, min_stock, stock, location, description";
const COLONNES_PRODUIT_BASE =
  "id, establishment_id, sku, barcode, name, brand, manufacturer_ref, oem_ref, image_url, category, tax_rate, unit, purchase_price, sale_price, min_stock, stock";

function enProduit(p: Product): Produit {
  return {
    id: p.id,
    nom: p.name,
    marque: p.brand,
    modele: p.manufacturer_ref,
    reference: p.sku,
    referenceOem: p.oem_ref,
    codeBarres: p.barcode,
    categorie: p.category,
    familles: [p.category],
    prixUnitaireCent: versCentimes(Number(p.sale_price ?? 0)),
    tauxTva: Number(p.tax_rate ?? 20),
    stock: Number(p.stock ?? 0),
    unite: p.unit ?? undefined,
    image: p.image_url,
    source: "bdd",
  };
}

function champ(label: string, hint?: string) {
  return (
    <span className="grid gap-1 text-[11px] font-bold uppercase tracking-wide text-[#A7B7A8]">
      {label}
      {hint && <small className="normal-case tracking-normal text-[10px] font-normal text-[#8da298]">{hint}</small>}
    </span>
  );
}

const INPUT = "champ min-h-11 w-full";
const SECTION = "rounded-xl border border-[#8FB59B]/20 bg-black/20 p-4";
const TITRE_SECTION = "mb-3 text-xs font-extrabold uppercase tracking-[0.14em] text-[#8dffce]";

export function StockModule() {
  const [products, setProducts] = useState<Product[]>([]);
  const [query, setQuery] = useState("");
  const [typeFiltre, setTypeFiltre] = useState("");
  const [marqueFiltre, setMarqueFiltre] = useState("");
  const [modeleFiltre, setModeleFiltre] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [avertissement, setAvertissement] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  useFermetureEchap(open, () => setOpen(false));
  const [saving, setSaving] = useState(false);
  const [ajustement, setAjustement] = useState<Ajustement | null>(null);
  const [journal, setJournal] = useState<Journal | null>(null);
  const [edition, setEdition] = useState<Product | null>(null);
  const [suppression, setSuppression] = useState<Product | null>(null);
  const [form, setForm] = useState<FormState>(FORM_VIDE);

  function produitEnForm(p: Product): FormState {
    return {
      category: p.category ?? "",
      name: p.name ?? "",
      brand: p.brand ?? "",
      model: p.manufacturer_ref ?? "",
      sku: p.sku ?? "",
      barcode: p.barcode ?? "",
      oemRef: p.oem_ref ?? "",
      purchasePrice: String(p.purchase_price ?? ""),
      salePrice: String(p.sale_price ?? ""),
      taxRate: String(p.tax_rate ?? 20),
      unit: p.unit ?? "unité",
      quantity: String(stockNormalise(p.stock)),
      minStock: String(p.min_stock ?? 0),
      location: p.location ?? "",
      imageUrl: p.image_url ?? "",
      description: p.description ?? "",
    };
  }

  function ouvrirCreation() {
    setEdition(null);
    setForm(FORM_VIDE);
    setOpen(true);
  }

  function ouvrirEdition(product: Product) {
    setEdition(product);
    setForm(produitEnForm(product));
    setOpen(true);
  }

  async function loadStock() {
    if (!supabase) {
      setError("Supabase n’est pas configuré.");
      setLoading(false);
      return;
    }
    const db = supabase;
    const etablissementId = await establishmentIdCourant();
    const charger = async (colonnes: string) => {
      let req = db.from("products").select(colonnes).eq("is_active", true);
      if (etablissementId) req = req.eq("establishment_id", etablissementId);
      return req.order("name");
    };
    // products.stock est LA source de vérité : c'est la valeur contrôlée par
    // create_pos_sale_v2. Les lots ne servent qu'au coût d'achat.
    let { data, error: productError } = await charger(COLONNES_PRODUIT);
    if (productError && /column .*location.* does not exist|column .*description.* does not exist/i.test(productError.message)) {
      ({ data, error: productError } = await charger(COLONNES_PRODUIT_BASE));
    }
    if (productError) setError(productError.message);
    else setProducts((data ?? []) as unknown as Product[]);
    setLoading(false);
  }

  useEffect(() => {
    const timer = window.setTimeout(() => void loadStock(), 0);
    return () => window.clearTimeout(timer);
  }, []);

  const catalogue = useMemo(() => products.map(enProduit), [products]);
  const duType = useMemo(
    () => catalogue.filter((p) => !typeFiltre || p.categorie === typeFiltre),
    [catalogue, typeFiltre],
  );
  const marques = useMemo(() => marquesDisponibles(duType, "tout"), [duType]);
  const modeles = useMemo(
    () => modelesDisponibles(duType, "tout", marqueFiltre),
    [duType, marqueFiltre],
  );

  const filtered = useMemo(() => {
    const termes = query.toLowerCase().split(/\s+/).filter(Boolean);
    return products.filter((p) => {
      if (typeFiltre && p.category !== typeFiltre) return false;
      if (marqueFiltre && marqueDe({ marque: p.brand }) !== marqueFiltre) return false;
      if (modeleFiltre && p.name !== modeleFiltre) return false;
      if (termes.length === 0) return true;
      const cible = `${p.name} ${p.sku} ${p.manufacturer_ref ?? ""} ${p.oem_ref ?? ""} ${p.barcode ?? ""} ${p.brand ?? ""} ${p.category}`.toLowerCase();
      return termes.every((t) => cible.includes(t));
    });
  }, [products, query, typeFiltre, marqueFiltre, modeleFiltre]);

  function reinitialiserFiltres() {
    setQuery("");
    setTypeFiltre("");
    setMarqueFiltre("");
    setModeleFiltre("");
  }

  async function journaliserMouvement(product: Pick<Product, "id" | "establishment_id">, direction: "in" | "out", quantite: number, reference: string) {
    if (!supabase || quantite <= 0) return null;
    const { error: moveError } = await supabase.from("stock_movements").insert({
      establishment_id: product.establishment_id,
      product_id: product.id,
      direction,
      quantity: quantite,
      reference,
    });
    return moveError;
  }

  async function addProduct(event: FormEvent) {
    event.preventDefault();
    if (saving) return; // anti double-soumission (Entrée)
    if (!supabase) return;
    setSaving(true);
    setError(null);
    setAvertissement(null);
    const creation = await creerProduitCatalogue({
      category: form.category,
      sku: form.sku,
      name: form.name,
      brand: form.brand,
      model: form.model,
      barcode: form.barcode,
      oemRef: form.oemRef,
      imageUrl: form.imageUrl,
      location: form.location,
      description: form.description,
      salePrice: form.salePrice,
      purchasePrice: form.purchasePrice || form.salePrice,
      stock: stockNormalise(form.quantity),
      minStock: form.minStock,
      taxRate: form.taxRate,
      unit: form.unit,
    });
    if (creation.erreur) {
      setError(creation.erreur);
      setSaving(false);
      if (creation.produitId) await loadStock();
      return;
    }
    if (creation.avertissement) setAvertissement(creation.avertissement);
    setForm(FORM_VIDE);
    setOpen(false);
    await loadStock();
    // Le nouveau produit est immédiatement visible dans le tableau et dans le POS.
    setTypeFiltre(form.category);
    setMarqueFiltre("");
    setModeleFiltre("");
    setQuery("");
    setSaving(false);
  }

  async function enregistrerEdition(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!supabase || !edition) return;
    setSaving(true);
    setError(null);
    setAvertissement(null);
    if (!CATEGORIES_BDD.includes(form.category as (typeof CATEGORIES_BDD)[number])) {
      setError("Catégorie non autorisée.");
      setSaving(false);
      return;
    }
    if (!form.name.trim() || !form.sku.trim()) {
      setError("La désignation et la référence (SKU) sont obligatoires.");
      setSaving(false);
      return;
    }
    const base: Record<string, unknown> = {
      name: form.name.trim(),
      sku: form.sku.trim(),
      barcode: form.barcode.trim() || null,
      category: form.category,
      brand: form.brand.trim() || null,
      manufacturer_ref: form.model.trim() || null,
      oem_ref: form.oemRef.trim() || null,
      image_url: form.imageUrl.trim() || null,
      purchase_price: Number(form.purchasePrice || 0),
      sale_price: Number(form.salePrice || 0),
      min_stock: stockNormalise(form.minStock),
      tax_rate: Number(form.taxRate || 20),
      unit: form.unit.trim() || "unité",
    };
    const full: Record<string, unknown> = { ...base };
    if (form.location.trim()) full.location = form.location.trim();
    if (form.description.trim()) full.description = form.description.trim();

    let req = supabase.from("products").update(full).eq("id", edition.id);
    if (edition.establishment_id) req = req.eq("establishment_id", edition.establishment_id);
    let { error: updateError } = await req;
    if (updateError && /column .*location.* does not exist|column .*description.* does not exist/i.test(updateError.message)) {
      let retry = supabase.from("products").update(base).eq("id", edition.id);
      if (edition.establishment_id) retry = retry.eq("establishment_id", edition.establishment_id);
      ({ error: updateError } = await retry);
      if (!updateError) setAvertissement("Produit modifié, mais emplacement/description non enregistrés car la colonne n’existe pas encore sur la base.");
    }
    if (updateError) {
      setError(updateError.message);
      setSaving(false);
      return;
    }
    setOpen(false);
    setEdition(null);
    await loadStock();
    setSaving(false);
  }

  async function confirmerSuppression() {
    if (saving) return; // anti double-soumission
    if (!supabase || !suppression) return;
    setSaving(true);
    setError(null);
    setAvertissement(null);
    try {
      const checks = await Promise.all([
        supabase.from("sale_items").select("id", { count: "exact", head: true }).eq("product_id", suppression.id),
        supabase.from("stock_movements").select("id", { count: "exact", head: true }).eq("product_id", suppression.id),
      ]);
      const [saleItems, mouvements] = checks;
      if (saleItems.error) throw saleItems.error;
      if (mouvements.error) throw mouvements.error;

      // Vérification complémentaire lots/achats si la table existe.
      let nbLots = 0;
      const lots = await supabase.from("stock_lots").select("id", { count: "exact", head: true }).eq("product_id", suppression.id);
      if (!lots.error) nbLots = lots.count ?? 0;

      const totalLiens = (saleItems.count ?? 0) + (mouvements.count ?? 0) + nbLots;
      if (totalLiens > 0) {
        // Historique lié : ne jamais casser les relations -> désactivation/archivage catalogue.
        let req = supabase.from("products").update({ is_active: false }).eq("id", suppression.id);
        if (suppression.establishment_id) req = req.eq("establishment_id", suppression.establishment_id);
        const { error: desactError } = await req;
        if (desactError) throw desactError;
        setAvertissement(
          `Produit « ${suppression.name} » retiré du catalogue actif (historique conservé : ${saleItems.count ?? 0} ligne(s) de vente, ${mouvements.count ?? 0} mouvement(s), ${nbLots} lot(s)).`
        );
      } else {
        // Aucun lien détecté : suppression définitive possible uniquement si les contraintes le permettent.
        let req = supabase.from("products").delete().eq("id", suppression.id);
        if (suppression.establishment_id) req = req.eq("establishment_id", suppression.establishment_id);
        const { error: delError } = await req;
        if (delError) {
          // FK/contrainte réelle : repli sûr en désactivation.
          let des = supabase.from("products").update({ is_active: false }).eq("id", suppression.id);
          if (suppression.establishment_id) des = des.eq("establishment_id", suppression.establishment_id);
          const { error: desactError } = await des;
          if (desactError) throw desactError;
          setAvertissement(`Produit « ${suppression.name} » retiré du catalogue actif (suppression définitive refusée par la base : ${delError.message}).`);
        }
      }
      setSuppression(null);
      await loadStock();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Suppression impossible.");
    } finally {
      setSaving(false);
    }
  }

  async function enregistrerAjustement(event: FormEvent) {
    event.preventDefault();
    if (saving) return; // anti double-soumission (Entrée)
    if (!supabase || !ajustement) return;
    setSaving(true);
    setError(null);
    const cible = stockNormalise(ajustement.cible);
    const mouvement = calculerAjustementStock(ajustement.product.stock, cible);
    if (!mouvement) {
      setAjustement(null);
      setSaving(false);
      return;
    }
    const { error: updateError } = await supabase
      .from("products")
      .update({ stock: cible })
      .eq("id", ajustement.product.id)
      .eq("establishment_id", ajustement.product.establishment_id);
    if (updateError) {
      setError(updateError.message);
      setSaving(false);
      return;
    }
    const motif = ajustement.motif.trim() || "Ajustement inventaire";
    const moveError = await journaliserMouvement(
      ajustement.product,
      mouvement.direction,
      mouvement.quantite,
      `AJUSTEMENT — ${motif}`,
    );
    if (moveError) setError(`Stock ajusté, mais mouvement non journalisé : ${moveError.message}`);
    setAjustement(null);
    await loadStock();
    setSaving(false);
  }

  async function ouvrirJournal(product: Product) {
    if (!supabase) return;
    setError(null);
    let req = supabase
      .from("stock_movements")
      .select("id, direction, quantity, reference, created_at")
      .eq("product_id", product.id);
    const etablissementId = await establishmentIdCourant();
    if (etablissementId) req = req.eq("establishment_id", etablissementId);
    const { data, error: journalError } = await req.order("created_at", { ascending: false }).limit(50);
    if (journalError) setError(journalError.message);
    else setJournal({ product, lignes: (data ?? []) as Mouvement[] });
  }

  /** Actions du produit — réutilisées à l'identique en desktop (colonne droite)
   *  et en carte smartphone (boutons ≥ 44px), pour éviter toute divergence. */
  function actionsStock(product: Product) {
    return (
      <>
        <button type="button" onClick={() => ouvrirEdition(product)} className="min-h-11 rounded-lg border border-[#8FB59B]/30 px-3 text-xs font-semibold text-[#DFE7E2]">
          Modifier
        </button>
        <button type="button" onClick={() => setAjustement({ product, cible: String(stockNormalise(product.stock)), motif: "" })} className="min-h-11 rounded-lg border border-[#8FB59B]/30 px-3 text-xs font-semibold text-[#DFE7E2]">
          Ajuster
        </button>
        <button type="button" onClick={() => void ouvrirJournal(product)} className="min-h-11 rounded-lg border border-[#8FB59B]/30 px-3 text-xs font-semibold text-[#DFE7E2]">
          Mouvements
        </button>
        <button type="button" onClick={() => setSuppression(product)} className="min-h-11 rounded-lg border border-[#C5716B]/40 px-3 text-xs font-semibold text-[#F0B7B2]">
          Supprimer
        </button>
      </>
    );
  }

  return (
    <>
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs uppercase tracking-[0.2em] text-[#A7B7A8]">Stock réel Supabase — source unique du catalogue</p>
          <h1 className="titre-or mt-1 text-2xl font-extrabold">Produits et pièces</h1>
          <p className="mt-1 text-sm text-[#A7B7A8]">Quantité disponible utilisée par la caisse — ajustable après inventaire.</p>
        </div>
        <button type="button" onClick={ouvrirCreation} className="btn-or min-h-11 px-5 text-sm">
          + Nouveau produit
        </button>
      </div>

      {error && <p role="alert" className="mb-4 rounded-lg bg-[#C5716B]/15 px-4 py-3 text-sm text-[#C5716B]">{error}</p>}
      {avertissement && <p role="status" className="mb-4 rounded-lg border border-[#D6A34D]/40 bg-[#D6A34D]/10 px-4 py-3 text-sm text-[#F2D58A]">{avertissement}</p>}

      <section className="carte overflow-hidden">
        {/* ---- Filtres dépendants TYPE → MARQUE → MODÈLE ------------------ */}
        <div className="space-y-3 border-b border-[#8FB59B]/10 p-4">
          <div className="grid gap-3 md:grid-cols-3">
            <label className="grid gap-1 text-[11px] font-bold uppercase tracking-wide text-[#A7B7A8]">
              Type / catégorie
              <select className={INPUT} value={typeFiltre} onChange={(e) => { setTypeFiltre(e.target.value); setMarqueFiltre(""); setModeleFiltre(""); }}>
                <option value="">Tous les types ({products.length})</option>
                {CATEGORIES_BDD.map((c) => (
                  <option key={c} value={c}>
                    {libelleCategorie(c)} ({products.filter((p) => p.category === c).length})
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-[11px] font-bold uppercase tracking-wide text-[#A7B7A8]">
              Marque
              <select className={INPUT} value={marqueFiltre} disabled={!typeFiltre} onChange={(e) => { setMarqueFiltre(e.target.value); setModeleFiltre(""); }}>
                <option value="">Toutes les marques</option>
                {marques.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </label>
            <label className="grid gap-1 text-[11px] font-bold uppercase tracking-wide text-[#A7B7A8]">
              Modèle / désignation
              <select className={INPUT} value={modeleFiltre} disabled={!marqueFiltre} onChange={(e) => setModeleFiltre(e.target.value)}>
                <option value="">Toutes les désignations</option>
                {modeles.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </label>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1">
              <label className="grid gap-1 text-[11px] font-bold uppercase tracking-wide text-[#A7B7A8]">
                Recherche (désignation, SKU, référence constructeur, code-barres)
                <input className={INPUT} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Ex. FIL-001, 5W30, 803295…" />
              </label>
            </div>
            <div className="sm:w-64"><ScanChamp compact onCode={(code) => setQuery(code)} placeholder="Scanner pour localiser…" /></div>
            <button type="button" onClick={reinitialiserFiltres} className="min-h-11 rounded-lg border border-[#8FB59B]/30 px-4 text-sm font-semibold text-[#DFE7E2]">
              ↺ Réinitialiser les filtres
            </button>
          </div>
        </div>

        {loading ? (
          <p className="p-8 text-center text-sm text-[#A7B7A8]">Chargement du stock…</p>
        ) : (
          <>
          <div className="hidden overflow-x-auto sm:block">
            <table className="w-full min-w-[1180px] text-left text-sm">
              <thead className="bg-[#344440]/50 text-xs uppercase text-[#A7B7A8]">
                <tr>
                  <th className="px-3 py-3">Photo</th>
                  <th className="px-3 py-3">Type / catégorie</th>
                  <th className="px-3 py-3">Marque</th>
                  <th className="px-3 py-3">Modèle / désignation</th>
                  <th className="px-3 py-3">Référence</th>
                  <th className="px-3 py-3">Prix achat</th>
                  <th className="px-3 py-3">Prix vente</th>
                  <th className="px-3 py-3">Disponible</th>
                  <th className="px-3 py-3">Seuil</th>
                  <th className="px-3 py-3">État</th>
                  <th className="px-3 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#8FB59B]/10">
                {filtered.map((product) => {
                  const quantite = stockNormalise(product.stock);
                  const low = quantite <= product.min_stock;
                  return (
                    <tr key={product.id}>
                      <td className="px-3 py-3">
                        <span className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-lg border border-[#8FB59B]/20 bg-black/30 text-lg">
                          {product.image_url ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={product.image_url} alt="" className="h-full w-full object-cover" onError={(e) => { e.currentTarget.style.display = "none"; }} />
                          ) : (
                            <span aria-hidden>{iconeCategorie(product.category)}</span>
                          )}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-[#E8ECE8]/80">{libelleCategorie(product.category)}</td>
                      <td className="px-3 py-3 text-[#E8ECE8]/80">{product.brand || "Sans marque"}</td>
                      <td className="px-3 py-3"><p className="font-semibold text-[#E8ECE8]">{product.name}</p><p className="text-xs text-[#A7B7A8]">{product.manufacturer_ref || "—"}</p></td>
                      <td className="px-3 py-3 font-mono text-xs text-[#DFE7E2]">{product.sku}{product.barcode ? ` · ${product.barcode}` : ""}</td>
                      <td className="px-3 py-3 text-[#A7B7A8]">{formatMad(Number(product.purchase_price))}</td>
                      <td className="px-3 py-3 text-[#DFE7E2]">{formatMad(Number(product.sale_price))}</td>
                      <td className="px-3 py-3 font-semibold tabular-nums text-[#E8ECE8]">{quantite}</td>
                      <td className="px-3 py-3 tabular-nums text-[#A7B7A8]">{product.min_stock}</td>
                      <td className={`px-3 py-3 font-semibold ${quantite === 0 ? "text-[#C5716B]" : low ? "text-[#D6A75C]" : "text-[#5D9E7F]"}`}>
                        {quantite === 0 ? "Rupture" : low ? "Stock faible" : "Normal"}
                      </td>
                      <td className="px-3 py-3 text-right">
                        <div className="flex flex-wrap justify-end gap-2">
                          {actionsStock(product)}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!filtered.length && <p className="p-8 text-center text-sm text-[#A7B7A8]">Aucun produit trouvé.</p>}
            <p className="border-t border-[#8FB59B]/10 px-4 py-2 text-xs text-[#A7B7A8]">
              {filtered.length} produit(s) affiché(s) sur {products.length} actif(s) — aucune limite d’affichage.
            </p>
          </div>
          <CartesMobileDataTable
            colonnes={STOCK_CARTES}
            lignes={filtered}
            vide={{ titre: "Aucun produit trouvé.", détail: "Aucun produit ne correspond à vos filtres." }}
            actions={actionsStock}
          />
          </>
        )}
      </section>

      {/* ---- Formulaire professionnel de création / modification --------- */}
      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto overscroll-contain bg-black/65 p-4 sm:items-center" role="dialog" aria-modal="true" aria-labelledby="nouveau-produit-titre">
          <form onSubmit={edition ? enregistrerEdition : addProduct} className="carte my-auto flex max-h-[calc(100dvh-2rem)] w-full max-w-3xl flex-col overflow-hidden p-5 sm:p-6">
            <div className="mb-4 flex shrink-0 items-start justify-between gap-4">
              <div>
                <h2 id="nouveau-produit-titre" className="titre-or text-xl font-extrabold">{edition ? "Modifier le produit" : "Nouveau produit"}</h2>
                <p className="mt-1 text-xs text-[#A7B7A8]">
                  {edition
                    ? "Modifiez les informations réelles du produit. La quantité disponible se corrige via « Ajuster » (mouvement de stock)."
                    : "Les 22 catégories autorisées par la base sont conservées. Ce produit sera visible immédiatement dans le POS."}
                </p>
              </div>
              <button type="button" onClick={() => { if (peutAbandonner(objetModifie(form, edition ? produitEnForm(edition) : FORM_VIDE))) setOpen(false); }} className="min-h-11 min-w-11 text-2xl text-[#A7B7A8]" aria-label="Fermer">×</button>
            </div>

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
              <section className={SECTION}>
                <h3 className={TITRE_SECTION}>1. Identification</h3>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="sm:col-span-2">
                    {champ("Type / catégorie réelle *")}
                    <select required className={`${INPUT} mt-1`} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                      <option value="">Choisir une catégorie…</option>
                      {CATEGORIES_BDD.map((c) => <option key={c} value={c}>{libelleCategorie(c)} — {c}</option>)}
                    </select>
                    <small className="mt-1 block text-[10px] text-[#8da298]">Valeur technique enregistrée dans `products.category` — aucune catégorie parallèle.</small>
                  </label>
                  <label>
                    {champ("Désignation *")}
                    <input required className={`${INPUT} mt-1`} placeholder="Ex. Filtre à huile moteur" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                  </label>
                  <label>
                    {champ("Marque")}
                    <input className={`${INPUT} mt-1`} placeholder="Bosch, Total, Michelin…" value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} />
                  </label>
                  <label>
                    {champ("Modèle / variante", "Enregistré comme référence fabricant")}
                    <input className={`${INPUT} mt-1`} placeholder="Ex. 5W30, W712/95…" value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} />
                  </label>
                  <label>
                    {champ("Référence / SKU *")}
                    <input required className={`${INPUT} mt-1`} placeholder="FIL-HUI-001" value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} />
                  </label>
                  <label>
                    {champ("Code-barres")}
                    <input className={`${INPUT} mt-1`} placeholder="EAN-13" value={form.barcode} onChange={(e) => setForm({ ...form, barcode: e.target.value })} />
                  </label>
                  <label>
                    {champ("Référence constructeur / OEM")}
                    <input className={`${INPUT} mt-1`} placeholder="Réf. d'origine" value={form.oemRef} onChange={(e) => setForm({ ...form, oemRef: e.target.value })} />
                  </label>
                </div>
                <div className="mt-3">
                  <ScanChamp onCode={(code) => setForm((f) => ({ ...f, sku: code }))} placeholder="Scanner l'EAN-13 pour remplir la référence…" />
                </div>
              </section>

              <section className={SECTION}>
                <h3 className={TITRE_SECTION}>2. Informations commerciales</h3>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label>
                    {champ("Prix d'achat HT (MAD)")}
                    <input min="0" step="0.01" type="number" inputMode="decimal" className={`${INPUT} mt-1`} placeholder="0.00" value={form.purchasePrice} onChange={(e) => setForm({ ...form, purchasePrice: e.target.value })} />
                  </label>
                  <label>
                    {champ("Prix de vente HT (MAD) *")}
                    <input required min="0" step="0.01" type="number" inputMode="decimal" className={`${INPUT} mt-1`} placeholder="0.00" value={form.salePrice} onChange={(e) => setForm({ ...form, salePrice: e.target.value })} />
                  </label>
                  <label>
                    {champ("TVA")}
                    <select className={`${INPUT} mt-1`} value={form.taxRate} onChange={(e) => setForm({ ...form, taxRate: e.target.value })}>
                      <option value="20">20 %</option>
                      <option value="10">10 %</option>
                      <option value="7">7 %</option>
                      <option value="0">0 % (exonéré)</option>
                    </select>
                  </label>
                  <label>
                    {champ("Unité")}
                    <input className={`${INPUT} mt-1`} placeholder="unité, litre, pièce…" value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} />
                  </label>
                </div>
              </section>

              <section className={SECTION}>
                <h3 className={TITRE_SECTION}>3. Stock</h3>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label>
                    {champ(edition ? "Quantité disponible (lecture)" : "Quantité initiale")}
                    <input min="0" step="1" type="number" inputMode="numeric" className={`${INPUT} mt-1`} placeholder="0" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} disabled={!!edition} readOnly={!!edition} />
                    <small className="mt-1 block text-[10px] text-[#8da298]">
                      {edition ? "La quantité se modifie via le bouton « Ajuster » (mouvement de stock journalisé)." : "Crée une entrée réelle dans le journal de stock."}
                    </small>
                  </label>
                  <label>
                    {champ("Seuil d'alerte")}
                    <input min="0" step="1" type="number" inputMode="numeric" className={`${INPUT} mt-1`} placeholder="2" value={form.minStock} onChange={(e) => setForm({ ...form, minStock: e.target.value })} />
                  </label>
                  {edition && (
                    <div className="sm:col-span-2">
                      <button type="button" onClick={() => { if (edition) { const cible = edition; setOpen(false); setEdition(null); setAjustement({ product: cible, cible: String(stockNormalise(cible.stock)), motif: "" }); } }} className="min-h-10 rounded-lg border border-[#8FB59B]/30 px-3 text-xs font-semibold text-[#DFE7E2]">
                        Ajuster la quantité (mouvement)
                      </button>
                    </div>
                  )}
                  <label className="sm:col-span-2">
                    {champ("Emplacement", "Enregistré si la colonne products.location existe")}
                    <input className={`${INPUT} mt-1`} placeholder="Rayon, étagère…" value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} />
                  </label>
                </div>
              </section>

              <section className={SECTION}>
                <h3 className={TITRE_SECTION}>4. Présentation</h3>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label>
                    {champ("Photo (URL réelle)", "Champ image_url de products")}
                    <input type="url" className={`${INPUT} mt-1`} placeholder="https://…" value={form.imageUrl} onChange={(e) => setForm({ ...form, imageUrl: e.target.value })} />
                    <span className="mt-2 flex h-20 items-center justify-center overflow-hidden rounded-lg border border-[#8FB59B]/20 bg-black/30 text-2xl">
                      {form.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={form.imageUrl} alt="Aperçu" className="h-full w-full object-cover" onError={(e) => { e.currentTarget.style.display = "none"; }} />
                      ) : (
                        <span aria-hidden>{iconeCategorie(form.category || "piece")}</span>
                      )}
                    </span>
                  </label>
                  <label>
                    {champ("Description", "Enregistré si la colonne products.description existe")}
                    <textarea rows={4} className={`${INPUT} mt-1 resize-y`} placeholder="Caractéristiques utiles…" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
                    <small className="mt-1 block text-[10px] text-[#8da298]">Si la colonne est absente, le champ est ignoré avec un avertissement — aucune migration n’est appliquée automatiquement.</small>
                  </label>
                </div>
              </section>
            </div>

            <div className="mt-4 flex shrink-0 justify-end gap-3">
              <button type="button" onClick={() => { if (peutAbandonner(objetModifie(form, edition ? produitEnForm(edition) : FORM_VIDE))) setOpen(false); }} className="min-h-11 rounded-lg px-4 text-sm text-[#A7B7A8]">Annuler</button>
              <button disabled={saving} type="submit" className="btn-or min-h-11 px-5 text-sm">{saving ? "Enregistrement…" : (edition ? "Enregistrer les modifications" : "Créer le produit")}</button>
            </div>
          </form>
        </div>
      )}

      {ajustement && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto overscroll-contain bg-black/65 p-5" role="dialog" aria-modal="true" aria-labelledby="ajustement-titre">
          <form onSubmit={enregistrerAjustement} className="carte my-auto w-full max-w-md p-6">
            <h2 id="ajustement-titre" className="titre-or text-xl font-extrabold">Ajuster le stock</h2>
            <p className="mt-2 text-sm text-[#A7B7A8]">{ajustement.product.name} — stock actuel : <span className="font-semibold text-[#E8ECE8]">{stockNormalise(ajustement.product.stock)}</span></p>
            <div className="mt-5 grid gap-3">
              <label className="grid gap-1 text-xs text-[#A7B7A8]">Stock physique constaté<input required min="0" step="1" type="number" className="champ min-h-11" value={ajustement.cible} onChange={(e) => setAjustement({ ...ajustement, cible: e.target.value })} /></label>
              <label className="grid gap-1 text-xs text-[#A7B7A8]">Motif<input className="champ min-h-11" placeholder="Inventaire, casse, erreur de saisie…" value={ajustement.motif} onChange={(e) => setAjustement({ ...ajustement, motif: e.target.value })} /></label>
              <p className="text-xs text-[#A7B7A8]">Le mouvement correspondant est ajouté au journal de stock.</p>
            </div>
            <div className="mt-6 flex justify-end gap-3">
              <button type="button" onClick={() => setAjustement(null)} className="min-h-11 rounded-lg px-4 text-sm text-[#A7B7A8]">Annuler</button>
              <button disabled={saving} type="submit" className="btn-or min-h-11 px-4 text-sm">{saving ? "Enregistrement…" : "Enregistrer"}</button>
            </div>
          </form>
        </div>
      )}

      {suppression && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto overscroll-contain bg-black/65 p-5" role="dialog" aria-modal="true" aria-labelledby="suppression-produit-titre">
          <div className="carte my-auto w-full max-w-md p-6">
            <h2 id="suppression-produit-titre" className="titre-or text-xl font-extrabold">Confirmer la suppression</h2>
            <p className="mt-3 text-sm text-[#E8ECE8]">Vous êtes sur le point de supprimer ce produit du catalogue.</p>
            <div className="mt-3 rounded-lg border border-[#8FB59B]/15 bg-black/20 px-3 py-2 text-sm">
              <p className="font-semibold text-[#E8ECE8]">{suppression.name}</p>
              <p className="text-xs text-[#A7B7A8]">Référence : {suppression.sku || "—"}{suppression.barcode ? ` · ${suppression.barcode}` : ""}</p>
            </div>
            <p className="mt-3 text-xs text-[#A7B7A8]">
              Si le produit a un historique (ventes, mouvements, lots), il sera retiré du catalogue actif sans effacer l’historique. Sinon, une suppression définitive sera tentée si la base le permet.
            </p>
            <div className="mt-6 flex justify-end gap-3">
              <button type="button" onClick={() => setSuppression(null)} className="min-h-11 rounded-lg px-4 text-sm text-[#A7B7A8]">Annuler</button>
              <button type="button" disabled={saving} onClick={() => void confirmerSuppression()} className="min-h-11 rounded-lg bg-[#C5716B] px-4 text-sm font-semibold text-white hover:bg-[#B05A55] disabled:opacity-60">
                {saving ? "Traitement…" : "Supprimer / retirer du catalogue"}
              </button>
            </div>
          </div>
        </div>
      )}

      {journal && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto overscroll-contain bg-black/65 p-5" role="dialog" aria-modal="true" aria-labelledby="journal-titre">
          <div className="carte my-auto w-full max-w-lg p-6">
            <h2 id="journal-titre" className="titre-or text-xl font-extrabold">Mouvements de stock</h2>
            <p className="mt-2 text-sm text-[#A7B7A8]">{journal.product.name} — {journal.product.sku}</p>
            <ul className="mt-4 max-h-[50vh] space-y-1.5 overflow-y-auto text-xs">
              {journal.lignes.map((m) => (
                <li key={m.id} className="flex items-center gap-2 rounded-lg border border-[#8FB59B]/15 bg-black/20 px-3 py-2">
                  <span className={m.direction === "in" ? "text-[#5D9E7F]" : "text-[#C5716B]"}>{m.direction === "in" ? "↑ entrée" : "↓ sortie"}</span>
                  <span className="font-mono text-[#E8ECE8]">{Number(m.quantity)}</span>
                  <span className="min-w-0 flex-1 truncate text-[#A7B7A8]">{m.reference || "—"}</span>
                  <span className="text-[#8da298]">{new Date(m.created_at).toLocaleString("fr-FR")}</span>
                </li>
              ))}
              {!journal.lignes.length && <li className="py-4 text-center text-[#A7B7A8]">Aucun mouvement enregistré.</li>}
            </ul>
            <div className="mt-5 flex justify-end">
              <button type="button" onClick={() => setJournal(null)} className="btn-or min-h-11 px-5 text-sm">Fermer</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
