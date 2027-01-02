"use client";

/**
 * Chantier 2 — Ajout de pièces dans une intervention Employé.
 *
 * Catalogue STOCK UNIQUE de l'établissement (aucun catalogue parallèle) :
 *  • les 22 catégories techniques de la migration 0021 (`CATEGORIES_BDD`,
 *    source unique partagée avec le STOCK et le POS) ;
 *  • recherche instantanée (désignation, référence, OEM, code-barres) ;
 *  • désignation / référence / catégorie / prix / disponibilité affichés ;
 *  • scan « Scanner un produit » : caméra arrière smartphone/tablette
 *    (html5-qrcode via `ScannerCamera`) + douchette USB/Bluetooth HID +
 *    saisie manuelle (via `ScanChamp`) ;
 *  • un code inconnu N CRÉE JAMAIS de produit : message explicite, aucune
 *    écriture ;
 *  • produit déjà présent dans l'intervention → proposition d'augmenter la
 *    quantité (RPC existante `intervention_update_item`).
 *
 * Règles métier conservées : la quantité et le stock sont contrôlés côté
 * serveur (`intervention_add_item`, migration 0066) ; aucune sortie de stock
 * n'est effectuée ici (le mouvement n'existe qu'à l'encaissement AUTO POS).
 */

import { useMemo, useState } from "react";
import { ScanChamp, bip } from "@/components/scan-champ";
import {
  CATEGORIES_BDD,
  LIBELLES_CATEGORIES,
  ICONES_CATEGORIES,
} from "@/modules/new-pos/core/categories";
import { rechercherProduits } from "@/modules/new-pos/services/products.service";
import type { Produit } from "@/modules/new-pos/types";
import type { InterventionItem } from "../types/intervention.types";

function prixMad(cent: number): string {
  return `${(Number(cent ?? 0) / 100).toFixed(2)} DH`;
}

export function AjoutProduitIntervention({
  produits,
  items,
  busy = false,
  disabled = false,
  onAdd,
  onIncrease,
}: {
  produits: Produit[];
  items: InterventionItem[];
  busy?: boolean;
  disabled?: boolean;
  /** Ajoute une ligne pièce (RPC serveur : quantité + stock contrôlés). */
  onAdd: (productId: string, quantite: number) => Promise<void>;
  /** Augmente la quantité d'une ligne existante (RPC serveur). */
  onIncrease: (itemId: string, nouvelleQuantite: number) => Promise<void>;
}) {
  const [categorie, setCategorie] = useState("");
  const [recherche, setRecherche] = useState("");
  const [productId, setProductId] = useState("");
  const [qty, setQty] = useState("1");
  const [fiche, setFiche] = useState<Produit | null>(null);
  const [erreurScan, setErreurScan] = useState<string | null>(null);
  const [infoScan, setInfoScan] = useState<string | null>(null);

  const filtres = useMemo(() => {
    const parCategorie = categorie ? produits.filter((p) => p.categorie === categorie) : produits;
    return rechercherProduits(parCategorie, recherche);
  }, [produits, categorie, recherche]);

  const ligneExistante = useMemo(() => {
    if (!fiche) return null;
    return items.find((l) => l.kind === "piece" && l.product_id === fiche.id) ?? null;
  }, [items, fiche]);

  function traiterCode(code: string) {
    const propre = code.trim();
    if (!propre) return;
    // Recherche EXACTE d'abord (code-barres, référence/SKU), puis recherche libre.
    const exact = produits.find(
      (p) =>
        (p.codeBarres ?? "") === propre ||
        (p.reference ?? "") === propre ||
        (p.referenceOem ?? "") === propre,
    );
    if (exact) {
      setFiche(exact);
      setProductId(exact.id);
      setErreurScan(null);
      setInfoScan(`Produit identifié : ${exact.nom}. Confirmez l'ajout ci-dessous.`);
      return;
    }
    const approx = rechercherProduits(produits, propre);
    if (approx.length === 1) {
      setFiche(approx[0]);
      setProductId(approx[0].id);
      setErreurScan(null);
      setInfoScan(`Produit identifié (correspondance unique) : ${approx[0].nom}.`);
      return;
    }
    // Code inconnu : jamais de création automatique de produit.
    setFiche(null);
    setErreurScan(
      `Code « ${propre} » inconnu : aucun produit du STOCK de cet établissement ne correspond. Aucun produit n'a été créé — utilisez les catégories ou la recherche.`,
    );
    setInfoScan(null);
    bip("erreur");
  }

  const quantite = Math.max(1, Math.round(Number(qty || 1)));
  const dispo = fiche ? Number(fiche.stock ?? 0) : 0;
  const dejaDansIntervention = ligneExistante ? Number(ligneExistante.quantity) : 0;

  return (
    <div style={{ display: "grid", gap: 12 }}>
      {/* ---- Scan (caméra smartphone/tablette + douchette + manuel) ---- */}
      <div className="iv-field" style={{ display: "grid", gap: 6 }}>
        <span style={{ fontWeight: 700, fontSize: 13 }}>Scanner un produit</span>
        <ScanChamp
          onCode={traiterCode}
          placeholder="Scanner (caméra / douchette) ou saisir un code-barres / QR…"
        />
        {infoScan && <p role="status" className="iv-meta" style={{ marginTop: 0 }}>{infoScan}</p>}
        {erreurScan && (
          <p role="alert" className="iv-alert iv-alert-error" style={{ marginTop: 0 }}>
            {erreurScan}
          </p>
        )}
      </div>

      {/* ---- Fiche du produit lu / sélectionné ---- */}
      {fiche && (
        <div className="iv-section" style={{ marginTop: 0, padding: 14 }}>
          <div style={{ display: "grid", gap: 6 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span aria-hidden style={{ fontSize: 18 }}>{ICONES_CATEGORIES[fiche.categorie] ?? "📦"}</span>
              <strong style={{ fontSize: 15 }}>{fiche.nom}</strong>
              <span className="iv-meta" style={{ marginTop: 0 }}>
                {LIBELLES_CATEGORIES[fiche.categorie] ?? fiche.categorie}
              </span>
            </div>
            <div className="iv-meta" style={{ marginTop: 0 }}>
              Référence : {fiche.reference || "—"}
              {fiche.referenceOem ? ` · OEM : ${fiche.referenceOem}` : ""}
              {fiche.codeBarres ? ` · Code-barres : ${fiche.codeBarres}` : ""}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <span style={{ fontWeight: 800 }}>{prixMad(fiche.prixUnitaireCent)}</span>
              <span
                className="iv-meta"
                style={{
                  marginTop: 0,
                  color: dispo > 0 ? "var(--ivd-green)" : "var(--iv-red)",
                  fontWeight: 700,
                }}
              >
                {dispo > 0 ? `En stock : ${dispo}` : "Rupture de stock"}
              </span>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                className="iv-btn iv-btn-primary"
                disabled={disabled || busy || dispo <= 0 || (ligneExistante !== null && dejaDansIntervention + quantite > dispo)}
                onClick={() => void onAdd(fiche.id, quantite)}
              >
                Confirmer l&apos;ajout (qté {quantite})
              </button>
              {ligneExistante && (
                <button
                  type="button"
                  className="iv-btn"
                  disabled={disabled || busy || dejaDansIntervention + quantite > dispo}
                  onClick={() => void onIncrease(ligneExistante.id, dejaDansIntervention + quantite)}
                >
                  Déjà dans l&apos;intervention (qté {dejaDansIntervention}) — augmenter à {dejaDansIntervention + quantite}
                </button>
              )}
              <button type="button" className="iv-btn iv-btn-ghost" disabled={busy} onClick={() => { setFiche(null); setErreurScan(null); setInfoScan(null); }}>
                Fermer la fiche
              </button>
            </div>
            {dispo > 0 && dejaDansIntervention + quantite > dispo && (
              <p role="alert" className="iv-alert iv-alert-error" style={{ marginTop: 0 }}>
                Stock insuffisant : {dejaDansIntervention} déjà en intervention + {quantite} demandée(s) &gt; {dispo} disponible(s). Le serveur refusera l&apos;ajout.
              </p>
            )}
          </div>
        </div>
      )}

      {/* ---- Catégories (22, source unique) + recherche ---- */}
      <div className="iv-form-grid" style={{ alignItems: "end" }}>
        <label className="iv-field">
          <span>Catégorie</span>
          <select
            className="iv-input"
            value={categorie}
            onChange={(e) => setCategorie(e.target.value)}
            disabled={disabled || busy}
            aria-label="Catégorie du catalogue STOCK"
          >
            <option value="">Toutes les catégories ({produits.length})</option>
            {CATEGORIES_BDD.map((c) => (
              <option key={c} value={c}>
                {ICONES_CATEGORIES[c] ?? ""} {LIBELLES_CATEGORIES[c] ?? c}
              </option>
            ))}
          </select>
        </label>
        <label className="iv-field">
          <span>Recherche</span>
          <input
            className="iv-input"
            value={recherche}
            onChange={(e) => setRecherche(e.target.value)}
            placeholder="Désignation, référence, code-barres…"
            aria-label="Rechercher un produit du catalogue STOCK"
            disabled={disabled || busy}
          />
        </label>
      </div>

      {/* ---- Résultats (désignation, référence, catégorie, prix, dispo) ---- */}
      <div role="list" aria-label="Produits du catalogue STOCK" style={{ display: "grid", gap: 6, maxHeight: 320, overflowY: "auto" }}>
        {filtres.length === 0 && (
          <p className="iv-meta" style={{ marginTop: 0 }}>Aucun produit ne correspond à ce filtre.</p>
        )}
        {filtres.slice(0, 30).map((p) => {
          const stock = Number(p.stock ?? 0);
          return (
            <div
              key={p.id}
              role="listitem"
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                flexWrap: "wrap",
                border: "1px solid var(--iv-border)",
                borderRadius: 12,
                padding: "10px 12px",
                background: "rgba(18,35,29,0.6)",
              }}
            >
              <span aria-hidden style={{ fontSize: 16 }}>{ICONES_CATEGORIES[p.categorie] ?? "📦"}</span>
              <div style={{ minWidth: 0, flex: "1 1 180px" }}>
                <div style={{ fontWeight: 700, fontSize: 13 }}>{p.nom}</div>
                <div className="iv-meta" style={{ marginTop: 0 }}>
                  Réf {p.reference || "—"} · {LIBELLES_CATEGORIES[p.categorie] ?? p.categorie} · {prixMad(p.prixUnitaireCent)}
                </div>
              </div>
              <span
                className="iv-meta"
                style={{ marginTop: 0, fontWeight: 700, color: stock > 0 ? "var(--ivd-green)" : "var(--iv-red)" }}
              >
                {stock > 0 ? `stock ${stock}` : "rupture"}
              </span>
              <button
                type="button"
                className="iv-btn iv-btn-sm"
                disabled={disabled || busy || stock <= 0}
                onClick={() => { setFiche(p); setProductId(p.id); setErreurScan(null); setInfoScan(null); }}
              >
                Sélectionner
              </button>
            </div>
          );
        })}
      </div>

      {/* ---- Ajout classique (sélect + quantité) — règles serveur inchangées ---- */}
      <div className="iv-form-grid" style={{ alignItems: "end" }}>
        <label className="iv-field">
          <span>Produit catalogue</span>
          <select
            className="iv-input"
            value={productId}
            onChange={(e) => setProductId(e.target.value)}
            disabled={disabled || busy}
          >
            <option value="">— Sélectionner un produit —</option>
            {filtres.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nom} · {prixMad(p.prixUnitaireCent)} · {LIBELLES_CATEGORIES[p.categorie] ?? p.categorie}
              </option>
            ))}
          </select>
        </label>
        <label className="iv-field">
          <span>Quantité</span>
          <input
            className="iv-input"
            value={qty}
            onChange={(e) => setQty(e.target.value)}
            type="number"
            min="1"
            step="1"
            disabled={disabled || busy}
          />
        </label>
        <button
          type="button"
          className="iv-btn iv-btn-primary"
          disabled={disabled || busy || !productId}
          onClick={() => void onAdd(productId, quantite)}
        >
          Ajouter pièce
        </button>
      </div>
    </div>
  );
}
