"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { supabase } from "@/lib/supabase-browser";
import { formatMad } from "@/lib/catalogue-test";
import { ScanChamp } from "@/components/scan-champ";
import { calculerAjustementStock, stockNormalise } from "@/lib/stock";
import { objetModifie, peutAbandonner } from "@/lib/form-annulation";

type Product = {
  id: string;
  establishment_id: string;
  sku: string;
  barcode: string | null;
  name: string;
  brand: string | null;
  category: string;
  purchase_price: number;
  sale_price: number;
  min_stock: number;
  /** Quantité réellement disponible à la vente (lue par la caisse). */
  stock: number;
};

type Ajustement = {
  product: Product;
  cible: string;
  motif: string;
};

export function StockModule() {
  const [products, setProducts] = useState<Product[]>([]);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("Toutes");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [ajustement, setAjustement] = useState<Ajustement | null>(null);
  const FORM_PRODUIT_VIDE = { sku: "", name: "", brand: "", category: "piece", purchase: "", price: "", quantity: "", minStock: "2" };
  const [form, setForm] = useState(FORM_PRODUIT_VIDE);

  async function loadStock() {
    if (!supabase) {
      setError("Supabase n’est pas configuré.");
      setLoading(false);
      return;
    }
    // products.stock est LA source de vérité : c'est la valeur contrôlée par
    // create_pos_sale_v2. Les lots (product_lots) ne servent qu'au coût d'achat.
    const { data, error: productError } = await supabase
      .from("products")
      .select("id, establishment_id, sku, barcode, name, brand, category, purchase_price, sale_price, min_stock, stock")
      .eq("is_active", true)
      .order("name");
    if (productError) setError(productError.message);
    else setProducts((data ?? []) as Product[]);
    setLoading(false);
  }

  useEffect(() => {
    const timer = window.setTimeout(() => void loadStock(), 0);
    return () => window.clearTimeout(timer);
  }, []);

  const categories = useMemo(() => ["Toutes", ...Array.from(new Set(products.map((product) => product.category)))], [products]);
  const filtered = products.filter((product) => {
    const text = `${product.sku} ${product.barcode ?? ""} ${product.name} ${product.brand ?? ""} ${product.category}`.toLowerCase();
    return text.includes(query.toLowerCase()) && (category === "Toutes" || product.category === category);
  });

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
    const { data: profileRows, error: profileError } = await supabase.rpc("get_my_profile");
    const establishmentId = profileRows?.[0]?.establishment_id;
    if (profileError || !establishmentId) {
      setError("Impossible de retrouver l’établissement du Manager.");
      setSaving(false);
      return;
    }
    const quantiteInitiale = stockNormalise(form.quantity);
    const prixAchat = Number(form.purchase || form.price);
    const { data: product, error: insertError } = await supabase.from("products").insert({
      establishment_id: establishmentId,
      sku: form.sku.trim(),
      name: form.name.trim(),
      brand: form.brand.trim() || null,
      category: form.category,
      sale_price: Number(form.price),
      purchase_price: prixAchat,
      min_stock: Number(form.minStock || 2),
      // Sans cette valeur, le produit affiché « en stock » (lots) restait à 0
      // pour la caisse et toute vente échouait en « Stock insuffisant ».
      stock: quantiteInitiale,
    }).select("id, establishment_id").single();
    if (insertError || !product) {
      setError(insertError?.message ?? "Le produit n’a pas pu être créé.");
      setSaving(false);
      return;
    }
    const created = { id: product.id, establishment_id: product.establishment_id };
    if (quantiteInitiale > 0) {
      const moveError = await journaliserMouvement(created, "in", quantiteInitiale, "STOCK INITIAL");
      // Le lot conserve le coût d'achat ; il ne représente pas le disponible.
      const { error: lotError } = await supabase.from("product_lots").insert({
        establishment_id: establishmentId,
        product_id: product.id,
        quantity: quantiteInitiale,
        unit_cost: prixAchat,
      });
      if (moveError || lotError) {
        setError(moveError?.message ?? lotError?.message ?? "Produit créé, mais le journal de stock n’a pas pu être enregistré.");
        setSaving(false);
        await loadStock();
        return;
      }
    }
    setForm(FORM_PRODUIT_VIDE);
    setOpen(false);
    await loadStock();
    setSaving(false);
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

  return (
    <>
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs uppercase tracking-[0.2em] text-[#A7B7A8]">Stock réel Supabase</p>
          <h1 className="titre-or mt-1 text-2xl font-extrabold">Produits et pièces</h1>
          <p className="mt-1 text-sm text-[#A7B7A8]">Quantité disponible utilisée par la caisse — ajustable après inventaire.</p>
        </div>
        <button type="button" onClick={() => setOpen(true)} className="btn-or min-h-11 px-5 text-sm">+ Nouveau produit</button>
      </div>
      {error && <p role="alert" className="mb-4 rounded-lg bg-[#C5716B]/15 px-4 py-3 text-sm text-[#C5716B]">{error}</p>}
      <section className="carte overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-[#8FB59B]/10 p-4 sm:flex-row">
          <div className="flex-1">
            <input className="champ min-h-11 w-full" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Référence, marque, produit…" />
            <div className="mt-2"><ScanChamp compact onCode={(code) => setQuery(code)} placeholder="Scanner pour localiser…" /></div>
          </div>
          <select className="champ min-h-11 sm:w-48" value={category} onChange={(event) => setCategory(event.target.value)}>{categories.map((value) => <option key={value}>{value}</option>)}</select>
        </div>
        {loading ? <p className="p-8 text-center text-sm text-[#A7B7A8]">Chargement du stock…</p> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-[#344440]/50 text-xs uppercase text-[#A7B7A8]">
                <tr>
                  <th className="px-4 py-3">Produit</th>
                  <th className="px-4 py-3">Catégorie</th>
                  <th className="px-4 py-3">Stock</th>
                  <th className="px-4 py-3">Prix achat</th>
                  <th className="px-4 py-3">Prix vente</th>
                  <th className="px-4 py-3">État</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#8FB59B]/10">
                {filtered.map((product) => {
                  const quantite = stockNormalise(product.stock);
                  const low = quantite <= product.min_stock;
                  return (
                    <tr key={product.id}>
                      <td className="px-4 py-4"><p className="font-semibold text-[#E8ECE8]">{product.name}</p><p className="text-xs text-[#A7B7A8]">{product.sku}{product.brand ? ` · ${product.brand}` : ""}</p></td>
                      <td className="px-4 py-4 text-[#E8ECE8]/80">{product.category}</td>
                      <td className="px-4 py-4 font-semibold tabular-nums text-[#E8ECE8]">{quantite}</td>
                      <td className="px-4 py-4 text-[#A7B7A8]">{formatMad(Number(product.purchase_price))}</td>
                      <td className="px-4 py-4 text-[#DFE7E2]">{formatMad(Number(product.sale_price))}</td>
                      <td className={`px-4 py-4 font-semibold ${quantite === 0 ? "text-[#C5716B]" : low ? "text-[#D6A75C]" : "text-[#5D9E7F]"}`}>{quantite === 0 ? "Rupture" : low ? "Stock faible" : "Normal"}</td>
                      <td className="px-4 py-4 text-right"><button type="button" onClick={() => setAjustement({ product, cible: String(quantite), motif: "" })} className="rounded-lg border border-[#8FB59B]/30 px-3 py-1.5 text-xs font-semibold text-[#DFE7E2]">Ajuster</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!filtered.length && <p className="p-8 text-center text-sm text-[#A7B7A8]">Aucun produit trouvé.</p>}
          </div>
        )}
      </section>
      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto overscroll-contain bg-black/65 p-4 sm:items-center" role="dialog" aria-modal="true" aria-labelledby="nouveau-produit-titre">
          <form onSubmit={addProduct} className="carte my-auto w-full max-w-2xl max-h-[calc(100dvh-2rem)] overflow-y-auto p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="nouveau-produit-titre" className="titre-or text-xl font-extrabold">Nouveau produit</h2>
                <p className="mt-1 text-xs text-[#A7B7A8]">Référence unique, prix d’achat réel et seuil d’alerte : la caisse et les rapports utilisent ces valeurs.</p>
              </div>
              <button type="button" onClick={() => setOpen(false)} className="text-2xl text-[#A7B7A8]" aria-label="Fermer">×</button>
            </div>

            <div className="mt-4 rounded-xl border border-[#8FB59B]/20 bg-black/20 p-3">
              <p className="mb-1 text-xs text-[#A7B7A8]">Scanner le code-barres pour remplir la référence :</p>
              <ScanChamp onCode={(code) => setForm((f) => ({ ...f, sku: code }))} placeholder="EAN-13 du produit…" />
            </div>

            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <label className="form-field">
                <span>SKU / référence *</span>
                <input required className="champ" placeholder="FILT-001" value={form.sku} onChange={(event) => setForm({ ...form, sku: event.target.value })} />
              </label>
              <label className="form-field">
                <span>Marque</span>
                <input className="champ" placeholder="Bosch, Michelin…" value={form.brand} onChange={(event) => setForm({ ...form, brand: event.target.value })} />
              </label>
              <label className="form-field sm:col-span-2">
                <span>Nom du produit *</span>
                <input required className="champ" placeholder="Filtre à huile" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
              </label>
              <label className="form-field">
                <span>Catégorie</span>
                <select className="champ" value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })}>
                  <option value="piece">Pièce / filtre</option>
                  <option value="lubrifiant">Lubrifiant</option>
                  <option value="accessoire">Accessoire</option>
                  <option value="merchandise">Marchandise</option>
                  <option value="autrep">Autre</option>
                </select>
              </label>
              <label className="form-field">
                <span>Stock initial (unités)</span>
                <input min="0" step="1" type="number" className="champ" placeholder="0" value={form.quantity} onChange={(event) => setForm({ ...form, quantity: event.target.value })} />
              </label>
              <label className="form-field">
                <span>Prix d’achat HT (MAD)</span>
                <input min="0" step="0.01" type="number" className="champ" placeholder="0.00" value={form.purchase} onChange={(event) => setForm({ ...form, purchase: event.target.value })} />
                <small>Coût réel du lot, utilisé pour la marge.</small>
              </label>
              <label className="form-field">
                <span>Prix de vente HT (MAD) *</span>
                <input required min="0" step="0.01" type="number" className="champ" placeholder="0.00" value={form.price} onChange={(event) => setForm({ ...form, price: event.target.value })} />
              </label>
              <label className="form-field">
                <span>Seuil d’alerte stock</span>
                <input min="0" step="1" type="number" className="champ" placeholder="2" value={form.minStock} onChange={(event) => setForm({ ...form, minStock: event.target.value })} />
                <small>Déclenche « stock faible » dans la liste.</small>
              </label>
            </div>

            <div className="mt-6 flex justify-end gap-3">
              <button type="button" onClick={() => { if (peutAbandonner(objetModifie(form, FORM_PRODUIT_VIDE))) setOpen(false); }} className="rounded-lg px-4 py-2 text-sm text-[#A7B7A8]">Annuler</button>
              <button disabled={saving} type="submit" className="btn-or px-4 py-2 text-sm">{saving ? "Enregistrement…" : "Créer le produit"}</button>
            </div>
          </form>
        </div>
      )}

      {ajustement && <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto overscroll-contain bg-black/65 p-5" role="dialog" aria-modal="true" aria-labelledby="ajustement-titre"><form onSubmit={enregistrerAjustement} className="carte my-auto w-full max-w-md p-6"><h2 id="ajustement-titre" className="titre-or text-xl font-extrabold">Ajuster le stock</h2><p className="mt-2 text-sm text-[#A7B7A8]">{ajustement.product.name} — stock actuel : <span className="font-semibold text-[#E8ECE8]">{stockNormalise(ajustement.product.stock)}</span></p><div className="mt-5 grid gap-3">
        <label className="grid gap-1 text-xs text-[#A7B7A8]">Stock physique constaté<input required min="0" step="1" type="number" className="champ min-h-11" value={ajustement.cible} onChange={(event) => setAjustement({ ...ajustement, cible: event.target.value })} /></label>
        <label className="grid gap-1 text-xs text-[#A7B7A8]">Motif<input className="champ min-h-11" placeholder="Inventaire, casse, erreur de saisie…" value={ajustement.motif} onChange={(event) => setAjustement({ ...ajustement, motif: event.target.value })} /></label>
        <p className="text-xs text-[#A7B7A8]">Le mouvement correspondant est ajouté au journal de stock.</p>
      </div><div className="mt-6 flex justify-end gap-3"><button type="button" onClick={() => setAjustement(null)} className="rounded-lg px-4 py-2 text-sm text-[#A7B7A8]">Annuler</button><button disabled={saving} type="submit" className="btn-or px-4 py-2 text-sm">{saving ? "Enregistrement…" : "Enregistrer"}</button></div></form></div>}
    </>
  );
}
