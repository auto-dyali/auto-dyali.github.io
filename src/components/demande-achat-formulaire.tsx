"use client";

import { useState, type FormEvent } from "react";
import { CATEGORIES_BDD, libelleCategorie } from "@/modules/new-pos/core/categories";
import { marquesPour, modelesPour, produitsPour } from "@/lib/cascade-stock";
import type { Produit } from "@/modules/new-pos/types";

type LigneForm = {
  label: string;
  kind: "product" | "service";
  product_id: string | null;
  type_cat: string | null;
  marque: string | null;
  modele: string | null;
  quantity: string;
  unit_price: string;
  discount_pct: string;
  tva_pct: string;
};

export function DemandeAchatFormulaire({
  catalogue,
  fournisseurs,
  onSubmit,
  onAnnuler,
  saving
}: {
  catalogue: Produit[];
  fournisseurs: { id: string; name: string }[];
  onSubmit: (payload: {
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
  }) => void;
  onAnnuler: () => void;
  saving: boolean;
}) {
  const [form, setForm] = useState({
    supplier_id: "",
    subject: "",
    urgency: "normale",
    notes: ""
  });
  const [lignes, setLignes] = useState<LigneForm[]>([
    {
      label: "",
      kind: "product",
      product_id: null,
      type_cat: null,
      marque: null,
      modele: null,
      quantity: "1",
      unit_price: "0",
      discount_pct: "0",
      tva_pct: "20"
    }
  ]);
  const [erreur, setErreur] = useState<string | null>(null);

  const ajouterLigne = () =>
    setLignes([
      ...lignes,
      {
        label: "",
        kind: "product",
        product_id: null,
        type_cat: null,
        marque: null,
        modele: null,
        quantity: "1",
        unit_price: "0",
        discount_pct: "0",
        tva_pct: "20"
      }
    ]);
  const supprimerLigne = (i: number) =>
    setLignes(lignes.filter((_, idx) => idx !== i));
  const majLigne = (i: number, patch: Record<string, unknown>) =>
    setLignes(lignes.map((l, idx) => (idx === i ? { ...l, ...patch } : l)));

  const totalForm = () =>
    lignes.reduce(
      (s, l) =>
        s +
        Number(l.quantity) *
          Number(l.unit_price) *
          (1 - Number(l.discount_pct) / 100) *
          (1 + Number(l.tva_pct) / 100),
      0
    );

  /* --- Handlers de sélection en cascade --- */

  const onTypeChange = (i: number, categorie: string | null) => {
    const ligne = lignes[i];
    majLigne(i, {
      type_cat: categorie,
      marque: null,
      modele: null,
      product_id: null,
      label: categorie ? "" : ligne.label,
      kind: categorie ? "product" : ligne.kind
    });
  };

  const onMarqueChange = (i: number, marque: string | null) => {
    const ligne = lignes[i];
    majLigne(i, {
      marque,
      modele: null,
      product_id: null,
      label: marque ? "" : ligne.label
    });
  };

  const onModeleChange = (i: number, modele: string | null) => {
    const ligne = lignes[i];
    // Le changement de modèle réinitialise le produit : l'utilisateur doit
    // sélectionner explicitement le PRODUIT RÉEL (jamais de présélection implicite).
    majLigne(i, {
      modele,
      product_id: null,
      label: modele ? "" : ligne.label
    });
  };

  const onProduitChange = (i: number, product_id: string | null) => {
    const ligne = lignes[i];
    const p = catalogue.find((x) => x.id === product_id);
    majLigne(i, {
      product_id,
      label: p ? p.nom : ligne.label,
      // Prix et TVA RÉELS du catalogue STOCK (purchase_price / tax_rate de la
      // base) — jamais d'initialisation artificielle lorsqu'un prix réel existe.
      unit_price: p ? String(p.prixUnitaireCent / 100) : ligne.unit_price,
      tva_pct: p ? String(p.tauxTva) : ligne.tva_pct
    });
  };

  const validerFormulaire = (): string | null => {
    if (!form.subject.trim()) return "Le sujet de la demande est requis.";
    for (const l of lignes) {
      if (!l.label.trim()) return "Chaque ligne doit avoir un libellé.";
      if (l.kind === "product" && !l.product_id)
        return `Ligne "${l.label.trim()}" : sélectionnez un produit du catalogue STOCK via la cascade Type → Marque → Modèle → Produit.`;
      if (Number(l.quantity) <= 0)
        return `Ligne "${l.label.trim()}" : quantité invalide.`;
    }
    return null;
  };

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const erreur = validerFormulaire();
    if (erreur) {
      setErreur(erreur);
      return;
    }
    const lignesPayload = lignes
      .filter((l) => l.label.trim())
      .map((l) => ({
        label: l.label.trim(),
        kind: l.kind,
        product_id: l.kind === "service" ? null : l.product_id,
        quantity: Number(l.quantity || 0),
        unit_price: Number(l.unit_price || 0),
        discount_pct: Number(l.discount_pct || 0),
        tva_pct: Number(l.tva_pct || 0)
      }));
    onSubmit({
      supplier_id: form.supplier_id || null,
      subject: form.subject.trim(),
      urgency: form.urgency,
      notes: form.notes.trim() || null,
      lignes: lignesPayload
    });
  }

  return (
    <div className="carte my-4 w-full max-w-2xl p-6">
      <div className="flex items-center justify-between gap-3 mb-4">
        <div>
          <p className="text-xs uppercase tracking-[0.15em] text-[#A7B7A8]">
            Nouvelle demande
          </p>
          <h2 className="titre-or mt-1 text-xl font-extrabold">
            Demande d’achat fournisseur
          </h2>
        </div>
        <button
          type="button"
          onClick={onAnnuler}
          className="text-2xl text-[#A7B7A8]"
          aria-label="Fermer"
        >
          ×
        </button>
      </div>
      {erreur && (
        <p
          role="alert"
          className="mb-4 rounded-lg bg-[#C5716B]/15 px-4 py-3 text-sm text-[#C5716B]"
        >
          {erreur}
        </p>
      )}
      <form
        onSubmit={handleSubmit}
        className="grid gap-4 sm:grid-cols-3"
      >
        <div className="sm:col-span-2">
          <label className="form-field">
            <span>Sujet de la demande *</span>
            <input
              required
              className="champ min-h-11"
              placeholder="Ex: Achat de 10 filtres à huile"
              value={form.subject}
              onChange={(e) => setForm({ ...form, subject: e.target.value })}
            />
          </label>
        </div>
        <div className="sm:col-span-1">
          <label className="form-field">
            <span>Fournisseur (optionnel)</span>
            <select
              className="champ min-h-11"
              value={form.supplier_id}
              onChange={(e) =>
                setForm({ ...form, supplier_id: e.target.value })}
            >
              <option value="">Aucun fournisseur prédéfini</option>
              {fournisseurs.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="sm:col-span-1">
          <label className="form-field">
            <span>Urgence</span>
            <select
              className="champ min-h-11"
              value={form.urgency}
              onChange={(e) => setForm({ ...form, urgency: e.target.value })}
            >
              <option value="basse">Basse</option>
              <option value="normale">Normale</option>
              <option value="haute">Haute</option>
              <option value="critique">Critique</option>
            </select>
          </label>
        </div>
        <div className="sm:col-span-2">
          <label className="form-field">
            <span>Motif / notes</span>
            <textarea
              className="champ min-h-[80px]"
              rows={2}
              placeholder="Motif de la demande…"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
          </label>
        </div>
        <div className="sm:col-span-3">
          <label className="form-field">
            <span>Ligne(s) de produit — catalogue STOCK (22 catégories)</span>
          </label>
          {lignes.map((l, i) => (
            <div
              key={i || l.label}
              className="grid gap-2 sm:grid-cols-7 items-end mb-2 p-3 rounded-lg border border-[#8FB59B]/10 bg-[#344440]/20"
            >
              {/* TYPE (catégorie STOCK) — 22 options via CATEGORIES_BDD */}
              <select
                className="champ min-h-11"
                aria-label="Type (catégorie STOCK)"
                value={l.type_cat || ""}
                onChange={(e) => onTypeChange(i, e.target.value || null)}
              >
                <option value="">TYPE (catégorie STOCK)</option>
                {CATEGORIES_BDD.map((c) => (
                  <option key={c} value={c}>
                    {libelleCategorie(c)}
                  </option>
                ))}
              </select>
              {/* MARQUE — filtrée par TYPE */}
              {l.type_cat ? (
                <>
                  <select
                    key={`marque-${l.type_cat || ""}`}
                    className="champ min-h-11"
                    aria-label="Marque"
                    value={l.marque || ""}
                    onChange={(e) => onMarqueChange(i, e.target.value || null)}
                  >
                    <option value="">MARQUE</option>
                    {marquesPour(l.type_cat, catalogue).map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                  {/* MODÈLE / DÉSIGNATION — filtré par TYPE + MARQUE */}
                  {l.marque ? (
                    <>
                      <select
                        key={`modele-${l.type_cat || ""}-${l.marque || ""}`}
                        className="champ min-h-11"
                        aria-label="Modèle / Désignation"
                        value={l.modele || ""}
                        onChange={(e) => onModeleChange(i, e.target.value || null)}
                      >
                        <option value="">MODÈLE / DÉSIGNATION</option>
                        {modelesPour(l.type_cat, l.marque, catalogue).map((mo) => (
                          <option key={mo} value={mo}>{mo}</option>
                        ))}
                      </select>
                      {/* PRODUIT RÉEL — filtré par TYPE + MARQUE + MODÈLE */}
                      {l.modele && (
                        <>
                          <select
                            key={`produit-${l.type_cat || ""}-${l.marque || ""}-${l.modele || ""}`}
                            className="champ min-h-11"
                            aria-label="Produit réel"
                            value={l.product_id || ""}
                            onChange={(e) => onProduitChange(i, e.target.value || null)}
                          >
                            <option value="">PRODUIT RÉEL</option>
                            {produitsPour(
                              l.type_cat,
                              l.marque,
                              l.modele,
                              catalogue
                            ).map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.nom}{p.reference ? ` (${p.reference})` : ""}
                              </option>
                            ))}
                          </select>
                          <input
                            className="champ min-h-11 text-right"
                            type="number"
                            min="0"
                            step="0.01"
                            placeholder="Qté"
                            value={l.quantity}
                            onChange={(e) =>
                              majLigne(i, { quantity: e.target.value })}
                          />
                          <input
                            className="champ min-h-11 text-right"
                            type="number"
                            min="0"
                            step="0.01"
                            placeholder="PU HT"
                            value={l.unit_price}
                            onChange={(e) =>
                              majLigne(i, { unit_price: e.target.value })}
                          />
                        </>
                      )}
                    </>
                  ) : (
                    <input
                      className="champ min-h-11"
                      placeholder="Désignation du service/frais"
                      value={l.label}
                      onChange={(e) => majLigne(i, { label: e.target.value })}
                    />
                  )}
                </>
              ) : (
                <input
                  className="champ min-h-11"
                  placeholder="Sélectionnez d'abord un TYPE (catégorie STOCK)"
                  disabled
                  value=""
                />
              )}
              {/* Remise % */}
              <input
                className="champ min-h-11 text-right"
                type="number"
                min="0"
                step="0.01"
                placeholder="Remise %"
                value={l.discount_pct}
                onChange={(e) =>
                  majLigne(i, { discount_pct: e.target.value })}
              />
              {/* TVA % */}
              <input
                className="champ min-h-11 text-right"
                type="number"
                min="0"
                step="0.01"
                placeholder="TVA %"
                value={l.tva_pct}
                onChange={(e) => majLigne(i, { tva_pct: e.target.value })}
              />
              <button
                type="button"
                onClick={() => supprimerLigne(i)}
                className="text-[#C5716B] text-xs hover:underline"
                disabled={lignes.length <= 1}
              >
                −
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={ajouterLigne}
            className="btn-sec text-xs px-3 py-2 flex items-center gap-1.5"
          >
            <span aria-hidden="true">＋</span> Ajouter une ligne
          </button>
          <p className="mt-2 text-right text-sm font-bold text-[#DFE7E2]">
            Total estimé : {money(totalForm())}
          </p>
        </div>
        <div className="sm:col-span-3 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={onAnnuler}
            className="btn-sec px-4 py-2 text-xs disabled:opacity-40"
          >
            Annuler
          </button>
          <button
            type="submit"
            disabled={saving}
            className="btn-or px-4 py-2 text-xs disabled:opacity-40"
          >
            {saving ? "Création…" : "Créer la demande"}
          </button>
        </div>
      </form>
    </div>
  );
}

function money(v: unknown) {
  return `${Number(v ?? 0).toLocaleString("fr-FR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })} MAD`;
}
