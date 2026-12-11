"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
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
};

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
  ordered: { label: "Commandée", classe: "bg-[#8FB59B]/15 text-[#DFE7E2]" },
  partial: { label: "Réception partielle", classe: "bg-[#8FB59B]/20 text-[#DFE7E2]" },
  received: { label: "Reçue", classe: "bg-[#5D9E7F]/15 text-[#7FBF9E]" },
  cancelled: { label: "Annulée", classe: "bg-[#C5716B]/15 text-[#C5716B]" },
};

export function FournisseursModule() {
  const [fournisseurs, setFournisseurs] = useState<Fournisseur[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [recherche, setRecherche] = useState("");
  const [ouvert, setOuvert] = useState(false);
  const [erreurs, setErreurs] = useState<string[]>([]);
  const [form, setForm] = useState<FormFournisseur>(FORM_FOURNISSEUR_VIDE);

  const [selection, setSelection] = useState<Fournisseur | null>(null);
  const [commandes, setCommandes] = useState<Commande[]>([]);
  const [chargementFiche, setChargementFiche] = useState(false);
  const [traitement, setTraitement] = useState<string | null>(null);

  async function charger() {
    if (!supabase) {
      setError("Supabase n’est pas configuré.");
      setLoading(false);
      return;
    }
    const { data, error: queryError } = await supabase
      .from("suppliers")
      .select("id, name, contact_name, phone, email, notes, balance_due")
      .order("name");
    if (queryError && !queryError.message.includes("does not exist")) setError(queryError.message);
    else setFournisseurs((data ?? []) as Fournisseur[]);
    setLoading(false);
  }

  useEffect(() => {
    const timer = window.setTimeout(() => void charger(), 0);
    return () => window.clearTimeout(timer);
    // Rechargement initial unique.
  }, []);

  const filtres = useMemo(() => {
    const q = recherche.trim().toLowerCase();
    if (!q) return fournisseurs;
    return fournisseurs.filter((f) => {
      const meta = metaFournisseurDe(f);
      return (
        f.name.toLowerCase().includes(q) ||
        (f.contact_name ?? "").toLowerCase().includes(q) ||
        (f.phone ?? "").includes(q) ||
        (f.email ?? "").toLowerCase().includes(q) ||
        (meta.categorie ?? "").toLowerCase().includes(q) ||
        (meta.ville ?? "").toLowerCase().includes(q) ||
        (meta.ice ?? "").includes(q)
      );
    });
  }, [fournisseurs, recherche]);

  const totalDettes = fournisseurs.reduce((s, f) => s + Number(f.balance_due ?? 0), 0);

  async function ouvrirFiche(fournisseur: Fournisseur) {
    if (!supabase) return;
    setSelection(fournisseur);
    setChargementFiche(true);
    setCommandes([]);
    const { data, error: reqError } = await supabase
      .from("purchase_orders")
      .select("id, reference, status, ordered_at, expected_at, received_at, total_amount, paid_amount")
      .eq("supplier_id", fournisseur.id)
      .order("ordered_at", { ascending: false })
      .limit(30);
    if (!reqError) setCommandes((data ?? []) as Commande[]);
    setChargementFiche(false);
  }

  async function recevoirCommande(commande: Commande) {
    if (!supabase || !selection) return;
    if (saving) return; // anti double-soumission
    setTraitement(commande.id);
    setError(null);
    try {
      const { data: profileRows } = await supabase.rpc("get_my_profile");
      const establishmentId = profileRows?.[0]?.establishment_id;
      if (!establishmentId) throw new Error("Établissement introuvable.");
      const { data: sessionData } = await supabase.auth.getSession();

      // Articles de la commande → réception + mise à jour du stock
      const { data: items, error: itemsError } = await supabase
        .from("purchase_order_items")
        .select("id, product_id, quantity, received_quantity")
        .eq("purchase_order_id", commande.id);
      if (itemsError) throw new Error(itemsError.message);

      let totalRecu = 0;
      for (const item of (items ?? []) as { id: string; product_id: string | null; quantity: number; received_quantity: number }[]) {
        // Contrôle (Phase 3) : jamais de quantité reçue > commandée ni négative.
        if (Number(item.received_quantity) < 0 || Number(item.received_quantity) > Number(item.quantity)) {
          throw new Error(`Réception invalide pour la référence ${commande.reference} : quantité reçue hors limites.`);
        }
        const reste = Math.max(0, Number(item.quantity) - Number(item.received_quantity));
        if (reste <= 0) continue;
        totalRecu += reste;
        await supabase
          .from("purchase_order_items")
          .update({ received_quantity: Number(item.quantity) })
          .eq("id", item.id);
        if (item.product_id) {
          await supabase.from("stock_movements").insert({
            establishment_id: establishmentId,
            product_id: item.product_id,
            direction: "in",
            quantity: reste,
            reference: commande.reference,
            actor_id: sessionData.session?.user.id ?? null,
          });
          const { data: produit } = await supabase.from("products").select("stock").eq("id", item.product_id).single();
          if (produit) {
            await supabase.from("products").update({ stock: Number(produit.stock) + reste }).eq("id", item.product_id);
          }
        }
      }

      const { error: majError } = await supabase
        .from("purchase_orders")
        .update({ status: "received", received_at: new Date().toISOString() })
        .eq("id", commande.id);
      if (majError) throw new Error(majError.message);

      setNotice(
        totalRecu > 0
          ? `Commande ${commande.reference} reçue — ${totalRecu} unité(s) ajoutées au stock.`
          : `Commande ${commande.reference} marquée reçue (aucun article en attente).`,
      );
      await ouvrirFiche(selection);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Réception impossible.");
    } finally {
      setTraitement(null);
    }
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

  function ouvrirFormulaire() {
    setForm(FORM_FOURNISSEUR_VIDE);
    setErreurs([]);
    setError(null);
    setNotice(null);
    setOuvert(true);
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
      {/* KPI réels */}
      <div className="grid gap-4 sm:grid-cols-3">
        <article className="carte p-5">
          <p className="text-xs text-[#A7B7A8]">Fournisseurs</p>
          <p className="titre-or mt-1 text-2xl font-extrabold">{loading ? "…" : fournisseurs.length}</p>
        </article>
        <article className="carte p-5">
          <p className="text-xs text-[#A7B7A8]">Dettes fournisseurs</p>
          <p className="titre-or mt-1 text-2xl font-extrabold">{loading ? "…" : formatMad(totalDettes)}</p>
        </article>
        <article className="carte p-5">
          <p className="text-xs text-[#A7B7A8]">Commandes en attente</p>
          <p className="titre-or mt-1 text-2xl font-extrabold">
            {loading ? "…" : commandes.filter((c) => c.status === "ordered" || c.status === "partial").length}
          </p>
        </article>
      </div>

      {notice && <p role="status" className="rounded-lg bg-[#5D9E7F]/10 px-4 py-3 text-sm text-[#7FBF9E]">{notice}</p>}
      {error && <p role="alert" className="rounded-lg bg-[#C5716B]/15 px-4 py-3 text-sm text-[#C5716B]">{error}</p>}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs uppercase tracking-[0.2em] text-[#A7B7A8]">Achats Supabase</p>
          <h1 className="titre-or mt-1 text-2xl font-extrabold">Fournisseurs</h1>
          <p className="mt-1 text-sm text-[#A7B7A8]">Contacts, commandes et dettes du garage.</p>
        </div>
        <button type="button" onClick={ouvrirFormulaire} className="btn-or px-5 py-2.5 text-sm">
          + Nouveau fournisseur
        </button>
      </div>

      <section className="carte overflow-hidden">
        <div className="border-b border-[#8FB59B]/10 p-4">
          <input
            type="search"
            value={recherche}
            onChange={(e) => setRecherche(e.target.value)}
            placeholder="Rechercher : nom, contact, téléphone…"
            className="champ min-h-11 w-full"
            aria-label="Rechercher un fournisseur"
          />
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
                {filtres.map((f) => {
                  const solde = Number(f.balance_due ?? 0);
                  const meta = metaFournisseurDe(f);
                  return (
                    <tr key={f.id}>
                      <td className="px-5 py-4">
                        <p className="font-semibold text-[#E8ECE8]">{f.name}</p>
                        <p className="mt-1 flex flex-wrap items-center gap-1.5">
                          {meta.categorie && <span className="badge-pro">{meta.categorie}</span>}
                          {meta.ice && <span className="text-[10px] text-[#8FB59B]">ICE {meta.ice}</span>}
                        </p>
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
                        <button type="button" onClick={() => void ouvrirFiche(f)} className="btn-sec px-3 py-1.5 text-xs">
                          Ouvrir la fiche
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!filtres.length && (
              <p className="p-8 text-center text-sm text-[#A7B7A8]">Aucun fournisseur — créez le premier avec « + Nouveau fournisseur ».</p>
            )}
          </div>
        )}
      </section>

      {/* Fiche fournisseur */}
      {selection && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/70 p-5">
          <div className="carte my-4 w-full max-w-3xl p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs uppercase tracking-[0.2em] text-[#A7B7A8]">Fiche fournisseur</p>
                <h2 className="titre-or mt-1 text-xl font-extrabold">{selection.name}</h2>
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

            <p className="mt-5 text-[10px] uppercase tracking-[0.15em] text-[#A7B7A8]">Commandes d’achat</p>
            {chargementFiche ? (
              <p className="py-6 text-center text-sm text-[#A7B7A8]">Chargement…</p>
            ) : (
              <div className="mt-2 overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead className="bg-[#344440]/50 text-xs uppercase text-[#A7B7A8]">
                    <tr>
                      <th className="px-4 py-3">Référence</th>
                      <th className="px-4 py-3">Commandée le</th>
                      <th className="px-4 py-3">Statut</th>
                      <th className="px-4 py-3 text-right">Total</th>
                      <th className="px-4 py-3 text-right">Payé</th>
                      <th className="px-4 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#8FB59B]/10">
                    {commandes.map((c) => {
                      const info = STATUTS_PO[c.status] ?? STATUTS_PO.draft;
                      return (
                        <tr key={c.id}>
                          <td className="px-4 py-3 font-semibold text-[#DFE7E2]">{c.reference}</td>
                          <td className="px-4 py-3 text-[#A7B7A8]">{new Date(c.ordered_at).toLocaleDateString("fr-FR")}</td>
                          <td className="px-4 py-3">
                            <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${info.classe}`}>{info.label}</span>
                          </td>
                          <td className="px-4 py-3 text-right font-bold text-[#E8ECE8]">{formatMad(Number(c.total_amount))}</td>
                          <td className="px-4 py-3 text-right text-[#A7B7A8]">{formatMad(Number(c.paid_amount))}</td>
                          <td className="px-4 py-3 text-right">
                            {(c.status === "ordered" || c.status === "partial") && (
                              <button
                                type="button"
                                disabled={traitement === c.id}
                                onClick={() => void recevoirCommande(c)}
                                className="btn-or px-2.5 py-1.5 text-xs disabled:opacity-40"
                              >
                                {traitement === c.id ? "Réception…" : "Réceptionner"}
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {!commandes.length && (
                  <p className="p-6 text-center text-sm text-[#A7B7A8]">
                    Aucune commande — créez-en depuis la page Achats.
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modale création — fiche fournisseur professionnelle */}
      {ouvert && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto overscroll-contain bg-black/75 p-4 sm:p-6" role="dialog" aria-modal="true" aria-labelledby="nouveau-four-titre">
          <form onSubmit={(e) => void creerFournisseur(e)} className="carte form-pro my-auto w-full max-w-3xl max-h-[calc(100dvh-2rem)] overflow-y-auto">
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
                  <input className="champ" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} autoComplete="address-level2" placeholder="Casablanca" />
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
    </section>
  );
}
