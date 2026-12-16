"use client";

/**
 * POS MAQUETTE — Point de Vente tactile fidèle à la maquette.
 *
 * Nouvelle couche visuelle uniquement : le moteur commercial reste `usePos`
 * (pricing-engine, payment-engine, sales-engine) et les données Supabase.
 * Aucun ancien composant POS (CatalogueVentes / PanierVentes / PosEcran)
 * n'est utilisé ici, aucune donnée produit n'est inventée.
 *
 * Les 3 zones : rail de types (catalogue réel), catalogue central avec
 * cascade TYPE → MARQUE → MODÈLE, panier fixe (ou coulissant sur tablette).
 * La main-d'œuvre est une ligne distincte, jamais remisée.
 */

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ScanChamp } from "@/components/scan-champ";
import { ComboRecherche } from "@/components/combo-recherche";
import { ClientFormulaire } from "@/modules/new-pos/components/client-form";
import { TicketVente } from "@/modules/new-pos/components/ticket";
import { usePos } from "@/modules/new-pos/hooks/use-pos";
import { afMAD, versCentimes } from "@/modules/new-pos/core/money.ts";
import {
  filtrerParCategorie,
  marquesParCategorie,
  modelesParCategorie,
  SANS_MARQUE,
} from "@/modules/new-pos/core/catalogue-cascade.ts";
import {
  CATEGORIES_BDD,
  iconeCategorie,
  libelleCategorie,
} from "@/modules/new-pos/core/categories.ts";
import { supabase } from "@/lib/supabase-browser";
import type { ModePaiement, Prestation, Reglement } from "@/modules/new-pos/types";
import { getCheckoutPayload, checkoutIntervention } from "@/modules/interventions/services/intervention.service";
import { panierVide, majClient, majVehicule } from "@/modules/new-pos/core/cart-engine.ts";
import { chargerReglements } from "@/modules/new-pos/core/panier-persist.ts";
import type { TicketTermine } from "@/modules/new-pos/hooks/use-pos";

type Confirmation = "vider" | "deconnexion" | null;

const MODES_PAIEMENT: { cle: ModePaiement; label: string; icone: string }[] = [
  { cle: "especes", label: "Espèces", icone: "💵" },
  { cle: "visa", label: "Carte", icone: "💳" },
  { cle: "virement", label: "Virement", icone: "🏛" },
  { cle: "mobile", label: "Mobile", icone: "📱" },
  { cle: "cheque", label: "Chèque", icone: "🧾" },
  { cle: "credit", label: "Crédit", icone: "📝" },
  { cle: "avoir", label: "Avoir", icone: "🎟" },
];

export function PosMaquette() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const interventionId = searchParams.get("interventionId");
  const {
    estGestionnaire, permPosEdit,
    catalogue, chargementCat, recataloguer,
    panier, totaux, reglements, op, vider, setReglements,
    clients, choisirClient, vehicules, chargementVehicules,
    fileRetard, syncInfo, validerVenteCourante, erreurBandeau, infoValidation,
    ticketTermine, fermerTicket, documentFinal, factureNumero, factureErreur,
    rechargerClients,
    setPanier,
  } = usePos();

  const [interventionCtx, setInterventionCtx] = useState<{ id: string; reference: string; total: number; clientLabel?: string; vehicleLabel?: string; status?: string } | null>(null);
  const [interventionErreur, setInterventionErreur] = useState<string | null>(null);
  const [interventionBusy, setInterventionBusy] = useState(false);
  const [interventionTicket, setInterventionTicket] = useState<TicketTermine | null>(null);
  const [interventionFacture, setInterventionFacture] = useState<{ numero: string | null; erreur: string | null } | null>(null);

  useEffect(() => {
    (async () => {
      if (!interventionId) return;
      setInterventionErreur(null);
      try {
        const payload = await getCheckoutPayload(interventionId);
        // do not silently overwrite cart
        if (panier.lignes.length > 0 && !interventionCtx) {
          const ok = window.confirm("Le panier contient déjà des articles. Remplacer le panier par l'intervention à encaisser ? (Annuler = conserver le panier actuel)");
          if (!ok) { setInterventionErreur("Chargement intervention annulé : panier existant conservé."); return; }
        }
        // build cart from intervention items
        const lignes = (payload.items ?? []).map((it, idx) => ({
          id: `int-${idx}-${it.product_id ?? it.label}`,
          productId: it.product_id ?? null,
          serviceId: it.service_id ?? null,
          libelle: it.label,
          quantite: Number(it.quantity ?? 1),
          prixUnitaireCent: Math.round(Number(it.unit_price ?? 0) * 100),
          remisePourcent: 0,
          remiseCent: Math.round(Number(it.discount ?? 0) * 100),
          tauxTva: Number(it.tax_rate ?? 0),
          unite: "u",
          stocke: !!it.product_id,
          mainOeuvre: it.kind === 'main_oeuvre',
        }));
        setPanier({
          ...panierVide(),
          lignes,
          remiseGlobale: { pourcent: 0, montantCent: 0 },
          client: null,
          vehicule: null,
        });
        setReglements([]);
        let clientLabel = ''; let vehicleLabel = '';
        try {
          const sb: any = (await import('@/lib/supabase-browser')).supabase;
          if (sb) {
            if (payload.intervention.client_id) {
              const { data } = await sb.from('clients').select('full_name,phone').eq('id', payload.intervention.client_id).maybeSingle();
              if (data) clientLabel = `${data.full_name ?? ''}${data.phone ? ` (${data.phone})` : ''}`.trim();
            }
            if (payload.intervention.vehicle_id) {
              const { data } = await sb.from('vehicles').select('plate,make,model').eq('id', payload.intervention.vehicle_id).maybeSingle();
              if (data) vehicleLabel = `${data.plate ?? ''}${data.make || data.model ? ` — ${[data.make, data.model].filter(Boolean).join(' ')}` : ''}`.trim();
            }
          }
        } catch {}
        setInterventionCtx({ id: payload.intervention.id, reference: payload.intervention.reference_code, total: Number(payload.intervention.grand_total ?? 0), clientLabel, vehicleLabel, status: String((payload.intervention as any).status ?? '') });
        setInterventionErreur(null);
      } catch (e: any) {
        setInterventionErreur(e?.message ?? "Impossible de charger l'intervention.");
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [interventionId]);

  // ---- filtres catalogue -------------------------------------------------
  const [recherche, setRecherche] = useState("");
  const [type, setType] = useState("");
  const [marque, setMarque] = useState("");
  const [modele, setModele] = useState("");

  // ---- panier / paiement -------------------------------------------------
  const [remisePct, setRemisePct] = useState(() => String(panier.remiseGlobale.pourcent || 0));
  const [modeChoisi, setModeChoisi] = useState<ModePaiement>("especes");
  const [carteType, setCarteType] = useState<"visa" | "mastercard">("visa");
  const [montant, setMontant] = useState("");
  const [cheque, setCheque] = useState({
    numero: "",
    banque: "",
    echeance: "",
    statut: "en_attente" as const,
    date: new Date().toISOString().slice(0, 10),
  });
  const [refTpe, setRefTpe] = useState("");
  const [refVirement, setRefVirement] = useState("");
  const [paiementOuvert, setPaiementOuvert] = useState(false);

  // ---- main-d'œuvre ------------------------------------------------------
  const [mainOeuvreMontant, setMainOeuvreMontant] = useState("");
  const [mainOeuvreFeedback, setMainOeuvreFeedback] = useState<string | null>(null);
  const [calculatrice, setCalculatrice] = useState(false);

  // ---- écran / modales ---------------------------------------------------
  const [panierOuvert, setPanierOuvert] = useState(false);
  const [clientFormOuvert, setClientFormOuvert] = useState(false);
  const [avertissementClient, setAvertissementClient] = useState<string | null>(null);
  const [rechClient, setRechClient] = useState("");
  const [confirmation, setConfirmation] = useState<Confirmation>(null);

  // ---- types / catégories issues du catalogue réel -----------------------
  const categoriesAffichees = useMemo(
    () => CATEGORIES_BDD.map((c, i) => ({
      cle: c,
      label: libelleCategorie(c),
      icone: iconeCategorie(c),
      numero: i + 1,
      nombre: catalogue.produits.filter((p) => p.categorie === c).length,
    })),
    [catalogue.produits],
  );

  const marques = useMemo(
    () => marquesParCategorie(catalogue.produits, type),
    [catalogue.produits, type],
  );
  const modeles = useMemo(
    () => modelesParCategorie(catalogue.produits, type, marque),
    [catalogue.produits, type, marque],
  );
  const produitsVisibles = useMemo(
    () => filtrerParCategorie(catalogue.produits, { categorie: type, marque, modele, recherche }),
    [catalogue.produits, type, marque, modele, recherche],
  );

  const servicesVisibles = useMemo(() => {
    if (type && type !== "main_oeuvre") return [] as Prestation[];
    const q = recherche.trim().toLowerCase();
    return catalogue.prestations.filter((s) => !q || s.nom.toLowerCase().includes(q));
  }, [catalogue.prestations, type, recherche]);

  function choisirType(cle: string) {
    setType(cle);
    setMarque("");
    setModele("");
  }

  function choisirMarque(valeur: string) {
    setMarque(valeur);
    setModele("");
  }

  // ---- paiement ----------------------------------------------------------
  const dejaCouvert = reglements.reduce((s, r) => s + r.montantCent, 0);
  const resteACouvrir = Math.max(0, totaux.ttcCent - dejaCouvert);
  const monnaie = Math.max(0, dejaCouvert - totaux.ttcCent);
  const montantCent = versCentimes(montant);
  const modeEffectif: ModePaiement =
    modeChoisi === "visa" || modeChoisi === "mastercard" ? carteType : modeChoisi;

  function ajouterReglement() {
    if (montantCent <= 0) return;
    const r: Reglement = { mode: modeEffectif, montantCent };
    if (modeEffectif === "cheque") r.cheque = { ...cheque, date: new Date().toISOString().slice(0, 10) };
    if (modeEffectif === "visa" || modeEffectif === "mastercard") {
      r.carte = { referenceTpe: refTpe.trim(), confirme: false };
    }
    if (modeEffectif === "virement") r.virement = { reference: refVirement.trim(), confirme: false };
    setReglements([...reglements, r]);
    setMontant("");
    setRefTpe("");
    setRefVirement("");
  }

  // ---- main-d'œuvre ------------------------------------------------------
  const ligneMainOeuvre = panier.lignes.find((l) => l.mainOeuvre);
  const mainOeuvreExistanteCent = ligneMainOeuvre
    ? Math.round(ligneMainOeuvre.quantite * ligneMainOeuvre.prixUnitaireCent)
    : 0;

  function ajouterMainOeuvre(valeur?: number) {
    const brut = valeur ?? Number(String(mainOeuvreMontant).replace(",", "."));
    if (!Number.isFinite(brut) || brut <= 0) return;
    op.ajouterMainOeuvre(brut);
    setMainOeuvreMontant("");
    setCalculatrice(false);
    setMainOeuvreFeedback(
      `Main-d'œuvre de ${afMAD(versCentimes(brut))} ${ligneMainOeuvre ? "mise à jour" : "ajoutée au total"}.`,
    );
  }

  function saisirChiffre(caractere: string) {
    setMainOeuvreMontant((v) => {
      if (caractere === "C") return "";
      if (caractere === "⌫") return v.slice(0, -1);
      if (caractere === "," && (v.includes(",") || v === "")) return v;
      return `${v}${caractere}`;
    });
  }

  // ---- validation --------------------------------------------------------
  const peutValider =
    panier.lignes.length > 0 &&
    (resteACouvrir === 0 ||
      (reglements.length === 0 && panier.client && (estGestionnaire || permPosEdit)));

  async function valider(document: "ticket" | "facture" = "ticket") {
    if (!peutValider) return;
    setPaiementOuvert(false);
    if (interventionCtx?.id) {
      if (interventionBusy) return;
      setInterventionBusy(true);
      setInterventionErreur(null);
      const ref = `INTPOS-${new Date().toISOString().slice(0,10).replace(/-/g,'')}-${Date.now().toString().slice(-6)}`;
      const paymentsPayload = (reglements.length > 0 ? reglements : [{ mode: 'especes' as ModePaiement, montantCent: totaux.ttcCent }]).map(r => ({
        method: r.mode === 'especes' ? 'cash' : r.mode === 'visa' || r.mode === 'mastercard' ? 'card' : r.mode === 'virement' ? 'transfer' : r.mode === 'cheque' ? 'cheque' : r.mode === 'credit' ? 'credit' : r.mode === 'mobile' ? 'mobile' : 'cash',
        amount: Number((r.montantCent/100).toFixed(2)),
      }));
      const ticketSnapshot: TicketTermine = {
        reference: ref,
        venteId: undefined,
        statut: 'paid',
        date: new Date().toISOString(),
        lignes: [...panier.lignes],
        totaux: { ...totaux },
        reglements: reglements.length > 0 ? [...reglements] : [{ mode: 'especes' as ModePaiement, montantCent: totaux.ttcCent }],
        client: panier.client ? { ...panier.client } : null,
        vehicule: panier.vehicule ? { ...panier.vehicule } : null,
      };
      try {
        const res = await checkoutIntervention(interventionCtx.id, ref, paymentsPayload);
        if (!res.ok) throw new Error((res as any).message || (res as any).error || 'Encaissement intervention refusé');
        let factureNumero: string | null = null;
        let factureErreur: string | null = null;
        if (document === 'facture' && res.sale_id) {
          // Safe: invoice only, no sale/stock/payment mutation. Reuse existing sale.
          if (!supabase) {
            factureErreur = "Facture non créée: Supabase non configuré.";
          } else {
            const { data: existingInv } = await supabase.from('invoices').select('number').eq('sale_id', res.sale_id).limit(1).maybeSingle();
            if (existingInv?.number) {
              factureNumero = existingInv.number as string;
            } else {
              const { data: profilData } = await supabase.rpc('get_my_profile');
              const estId = (profilData as any)?.[0]?.establishment_id;
              if (!estId) {
                factureErreur = "Facture non créée: établissement introuvable.";
              } else {
                const auj = new Date();
                const seq = Date.now().toString(36).slice(-5).toUpperCase();
                const numero = `FAC-${auj.getFullYear()}${String(auj.getMonth() + 1).padStart(2, '0')}-${seq}`;
                const { error: invErr } = await supabase.from('invoices').insert({ establishment_id: estId, sale_id: res.sale_id, number: numero, total: totaux.ttcCent / 100 });
                if (invErr) factureErreur = invErr.message.includes('duplicate') ? 'Numéro de facture déjà utilisé, réessayez.' : invErr.message;
                else factureNumero = numero;
              }
            }
          }
        }
        setInterventionTicket({ ...ticketSnapshot, venteId: res.sale_id ?? undefined, reference: ref, statut: 'paid' });
        if (document === 'facture') {
          setInterventionFacture({ numero: factureNumero, erreur: factureErreur });
        } else {
          setInterventionFacture(null);
        }
        vider();
        setReglements([]);
        setInterventionCtx(null);
        return;
      } catch (e: any) {
        setInterventionErreur(e?.message ?? "Erreur encaissement intervention");
        return;
      } finally {
        setInterventionBusy(false);
      }
    }
        await validerVenteCourante(dejaCouvert, reglements, document);
  }

  async function seDeconnecter() {
    await supabase?.auth.signOut();
    router.replace("/connexion/");
  }

  function confirmerAction() {
    if (confirmation === "vider") {
      vider();
      setRemisePct("0");
      setMainOeuvreMontant("");
      setMainOeuvreFeedback(null);
    }
    if (confirmation === "deconnexion") void seDeconnecter();
    setConfirmation(null);
  }

  // ---- lignes panier -----------------------------------------------------
  const nbArticles = Math.round(panier.lignes.reduce((s, l) => s + l.quantite, 0));
  const produitsBrutCent = totaux.brutCent - totaux.mainOeuvreCent;
  const produitsNetCent = totaux.baseHtNetCent - totaux.mainOeuvreCent;
  const tvaAffichee = totaux.tvaParTaux.filter((g) => g.tvaCent > 0);

  // ---- panneau panier (réutilisé fixe + tiroir) --------------------------
  const panneauPanier = (
    <section className="pos-cart-panel flex min-h-0 w-full flex-1 flex-col overflow-y-auto p-3">
      <div className="mb-2 flex shrink-0 items-center justify-between gap-2">
        <h2 className="flex min-w-0 items-center gap-2 text-sm font-extrabold text-[#F2F7F3] sm:text-base">
          <span aria-hidden className="text-[#F2D58A]">🛒</span>
          <span className="truncate">Panier de Vente</span>
          <span className="shrink-0 text-[11px] font-bold text-[#8dffce]">({nbArticles} article{nbArticles > 1 ? "s" : ""})</span>
        </h2>
        <button
          type="button"
          onClick={() => setConfirmation("vider")}
          aria-label="Vider le panier"
          title="Vider le panier"
          className="flex min-h-10 min-w-10 shrink-0 items-center justify-center rounded-lg border border-[#C66A68]/35 bg-[#C66A68]/10 text-base text-[#F0A8A4]"
        >
          🗑
        </button>
      </div>

      <div className="mb-2 flex shrink-0 items-center gap-1.5">
        <ComboRecherche
          className="min-w-0 flex-1"
          options={clients.map((c) => ({
            value: c.id,
            label: c.nomComplet,
            hint: c.telephone ?? undefined,
          }))}
          value={panier.client?.id ?? ""}
          onChange={(id) => choisirClient(clients.find((x) => x.id === id) ?? null)}
          placeholder="Client (optionnel)…"
          ariaLabel="Sélectionner un client"
          vide="Aucun client ne correspond."
        />
        <button
          type="button"
          onClick={() => setClientFormOuvert(true)}
          aria-label="Nouveau client"
          title="Nouveau client"
          className="neon-btn-gold h-10 w-10 shrink-0 px-0 text-base"
        >
          ＋
        </button>
      </div>
      {panier.client && (
        <p className="mb-1 shrink-0 truncate text-[11px] text-[#8dffce]">👤 {panier.client.nomComplet}</p>
      )}
      {panier.client && vehicules.length > 0 && (
        <select
          value={panier.vehicule?.id ?? ""}
          onChange={(e) => op.majVehicule(vehicules.find((v) => v.id === e.target.value) ?? null)}
          aria-label="Véhicule du client"
          className="mb-1 min-h-10 w-full shrink-0 rounded-lg border border-[#31ffb0]/25 bg-black/40 px-2 text-[11px] font-bold text-[#F2F7F3] outline-none"
        >
          <option value="">Véhicule (optionnel)</option>
          {vehicules.map((v) => (
            <option key={v.id} value={v.id}>{v.plaque} — {v.marque} {v.modele}</option>
          ))}
        </select>
      )}
      {chargementVehicules && <p className="mb-1 shrink-0 text-[10px] text-[#A7B7A8]">Chargement des véhicules…</p>}

      {panier.lignes.length === 0 ? (
        <p className="flex min-h-24 flex-1 items-center justify-center py-4 text-center text-xs text-[#A7B7A8]">
          Panier vide — touchez un article du catalogue.
        </p>
      ) : (
        <ul className="pos-lignes flex flex-col gap-1.5">
          {panier.lignes.map((l) => {
            const totalLigne = Math.round(l.quantite * l.prixUnitaireCent);
            return (
              <li
                key={l.id}
                className={`flex items-start gap-2 rounded-xl border p-2 ${
                  l.mainOeuvre
                    ? "border-[#F2D58A]/35 bg-[#F2D58A]/5"
                    : "border-white/5 bg-black/25"
                }`}
              >
                <span
                  aria-hidden
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#31ffb0]/20 bg-black/40 text-base"
                >
                  {l.mainOeuvre ? "🔧" : "📦"}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-bold text-[#F2F7F3]" title={l.libelle}>{l.libelle}</p>
                  <p className="text-[10px] text-[#A7B7A8]">
                    {l.quantite} × {afMAD(l.prixUnitaireCent)}
                  </p>
                  {!l.mainOeuvre && (
                    <div className="mt-1 flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          l.quantite <= 1 ? op.supprimerLigne(l.id) : op.majQuantite(l.id, l.quantite - 1)
                        }
                        aria-label={`Diminuer ${l.libelle}`}
                        className="flex h-10 w-10 items-center justify-center rounded-md border border-[#31ffb0]/25 bg-black/40 text-sm font-bold text-[#D9F4E7]"
                      >
                        −
                      </button>
                      <span className="w-7 text-center text-xs font-extrabold text-[#F2F7F3]">{l.quantite}</span>
                      <button
                        type="button"
                        onClick={() => op.majQuantite(l.id, l.quantite + 1)}
                        aria-label={`Augmenter ${l.libelle}`}
                        className="flex h-10 w-10 items-center justify-center rounded-md border border-[#31ffb0]/25 bg-black/40 text-sm font-bold text-[#D9F4E7]"
                      >
                        +
                      </button>
                    </div>
                  )}
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <span className="pos-price text-xs font-extrabold">{afMAD(totalLigne)}</span>
                  <button
                    type="button"
                    onClick={() => op.supprimerLigne(l.id)}
                    aria-label={`Retirer ${l.libelle}`}
                    className="flex h-10 w-10 items-center justify-center rounded-full bg-[#C66A68] text-sm font-black text-white"
                  >
                    −
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <dl className="mt-2 shrink-0 space-y-1 border-t border-[#31ffb0]/15 pt-2 text-[11px]">
        <div className="flex items-center justify-between gap-2 text-[#CDE6DA]">
          <dt>Sous-total HT produits</dt>
          <dd className="font-bold text-[#F2F7F3]">{afMAD(produitsBrutCent)}</dd>
        </div>
        <div className="flex items-center justify-between gap-2 text-[#CDE6DA]">
          <dt>Remise</dt>
          <dd className="flex items-center gap-1">
            {totaux.remiseTotalCent > 0 && (
              <span className="mr-1 font-bold text-[#F2D58A]">−{afMAD(totaux.remiseTotalCent)}</span>
            )}
            <input
              type="number"
              min={0}
              max={100}
              step={1}
              inputMode="numeric"
              value={remisePct}
              onChange={(e) => setRemisePct(e.target.value)}
              aria-label="Remise en pourcentage"
              className="h-10 w-14 rounded-lg border border-[#31ffb0]/25 bg-black/40 px-2 text-right text-[11px] font-bold text-[#F2F7F3] outline-none"
            />
            <span>%</span>
            <button
              type="button"
              disabled={!estGestionnaire && !permPosEdit}
              onClick={() =>
                op.majRemiseGlobale({ pourcent: Number(remisePct) || 0, montantCent: panier.remiseGlobale.montantCent })
              }
              className="h-10 rounded-lg border border-[#31ffb0]/30 bg-[#31ffb0]/10 px-2 text-[10px] font-bold text-[#D9F4E7] disabled:opacity-40"
            >
              OK
            </button>
          </dd>
        </div>
        <div className="flex items-center justify-between gap-2 text-[#CDE6DA]">
          <dt>Base HT nette produits</dt>
          <dd className="font-bold text-[#F2F7F3]">{afMAD(produitsNetCent)}</dd>
        </div>
        {tvaAffichee.map((g) => (
          <div key={g.taux} className="flex justify-between text-[#CDE6DA]">
            <dt>TVA ({g.taux}%)</dt>
            <dd className="font-bold text-[#F2F7F3]">{afMAD(g.tvaCent)}</dd>
          </div>
        ))}
        {totaux.mainOeuvreCent > 0 && (
          <div className="flex items-center justify-between gap-2 font-bold text-[#8dffce]">
            <dt>🔧 Main-d&apos;œuvre</dt>
            <dd>{afMAD(totaux.mainOeuvreCent)}</dd>
          </div>
        )}
        <div className="pos-total-ttc flex items-center justify-between rounded-xl px-3 py-2 text-base">
          <dt className="font-extrabold">Total TTC</dt>
          <dd className="font-black">{afMAD(totaux.ttcCent)}</dd>
        </div>
      </dl>

      <div className="mt-2 shrink-0">
        <div className="grid grid-cols-4 gap-1">
          {MODES_PAIEMENT.map((m) => {
            const actif =
              m.cle === "visa"
                ? modeChoisi === "visa" || modeChoisi === "mastercard"
                : modeChoisi === m.cle;
            return (
              <button
                key={m.cle}
                type="button"
                onClick={() => {
                  if (m.cle === "visa") setModeChoisi(carteType);
                  else setModeChoisi(m.cle);
                  setPaiementOuvert(true);
                }}
                aria-pressed={actif}
                title={m.label}
                className={`flex min-h-11 flex-col items-center justify-center gap-0 rounded-lg border px-1 text-[9px] font-bold leading-tight ${
                  actif
                    ? "border-[#31ffb0]/60 bg-[#31ffb0]/20 text-white"
                    : "border-[#31ffb0]/20 bg-black/30 text-[#CDE6DA]"
                }`}
              >
                <span aria-hidden className="text-base">{m.icone}</span>
                {m.label}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setPaiementOuvert(true)}
            className="flex min-h-11 flex-col items-center justify-center gap-0 rounded-lg border border-[#F2D58A]/35 bg-[#F2D58A]/10 px-1 text-[9px] font-bold leading-tight text-[#F2D58A]"
          >
            <span aria-hidden className="text-base">＋</span>
            Règlement
          </button>
        </div>

        {reglements.length > 0 && (
          <ul className="mt-1.5 space-y-1 text-[10px]" aria-label="Règlements ajoutés">
            {reglements.map((r, i) => (
              <li key={`${r.mode}-${i}`} className="flex items-center gap-2 rounded-md bg-black/30 px-2 py-1">
                <span className="font-bold text-[#F2F7F3]">{r.mode}</span>
                {r.mode === "cheque" && r.cheque?.statut === "en_attente" && (
                  <span className="text-[#F2D58A]">en attente</span>
                )}
                <span className="ml-auto font-mono text-[#F2D58A]">{afMAD(r.montantCent)}</span>
                <button
                  type="button"
                  onClick={() => setReglements(reglements.filter((_, j) => j !== i))}
                  aria-label="Retirer ce règlement"
                  className="min-h-10 min-w-10 text-[#F0A8A4]"
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
        )}

        {(resteACouvrir > 0 || monnaie > 0) && (
          <div className="mt-1 flex justify-between text-[10px] font-bold">
            <span className="text-[#A7B7A8]">{monnaie > 0 ? "Monnaie à rendre" : "Reste à payer"}</span>
            <span className={monnaie > 0 ? "text-[#8dffce]" : "text-[#F2D58A]"}>
              {afMAD(monnaie > 0 ? monnaie : resteACouvrir)}
            </span>
          </div>
        )}
      </div>

      <div className="mt-2 grid shrink-0 grid-cols-3 gap-1.5">
        <button
          type="button"
          onClick={() => setConfirmation("vider")}
          className="flex min-h-11 flex-col items-center justify-center rounded-xl border border-[#31ffb0]/25 bg-black/40 text-[10px] font-bold text-[#CDE6DA]"
        >
          <span aria-hidden className="text-base">🗑</span>
          Vider
        </button>
        <button
          type="button"
          disabled={!peutValider}
          onClick={() => void valider("ticket")}
          title={peutValider ? "Valider la vente et imprimer le ticket" : "Encaissez le total ou choisissez un client"}
          className="flex min-h-11 flex-col items-center justify-center rounded-xl border border-[#3b82f6]/50 bg-[#2563eb] text-[10px] font-bold text-white disabled:opacity-40"
        >
          <span aria-hidden className="text-base">🖨</span>
          Ticket
        </button>
        <button
          type="button"
          disabled={!peutValider}
          onClick={() => void valider("facture")}
          title={peutValider ? "Valider la vente et générer la facture" : "Encaissez le total ou choisissez un client"}
          className="flex min-h-11 flex-col items-center justify-center rounded-xl border border-[#a855f7]/50 bg-[#7c3aed] text-[10px] font-bold text-white disabled:opacity-40"
        >
          <span aria-hidden className="text-base">🧾</span>
          Facture
        </button>
      </div>

      <button
        type="button"
        disabled={!peutValider}
        onClick={() => void valider("ticket")}
        className="pos-final-btn mt-2 flex min-h-12 w-full shrink-0 items-center justify-center gap-2 rounded-xl text-sm font-black"
      >
        <span aria-hidden>✓</span> Valider la Vente <span aria-hidden>›</span>
      </button>
      <p className="mt-1 shrink-0 text-center text-[9px] text-[#8da298]">
        {panier.lignes.length} ligne{panier.lignes.length > 1 ? "s" : ""} · Ticket / facture imprimés après validation
      </p>
    </section>
  );

  return (
    <section
      aria-label="Point de Vente"
      className="maquette-pos pos-ecran flex w-full max-w-full flex-col gap-2 overflow-x-hidden pb-36 md:h-full md:min-h-0 md:overflow-hidden md:pb-36 xl:pb-0"
    >
      {/* ---- Barre supérieure compacte (titre + indicateur de cascade) --- */}
      <header className="flex shrink-0 flex-wrap items-center gap-2 rounded-2xl border border-[#31ffb0]/20 bg-[#04120c]/80 px-2.5 py-2 shadow-[0_10px_30px_rgba(0,0,0,0.35)]">
        <div className="min-w-0">
          <p className="truncate text-[11px] font-extrabold uppercase tracking-[0.14em] text-[#8dffce] sm:text-xs">
            POS — Vente &amp; Réparation
          </p>
        </div>


      </header>

      {/* ---- Bandeaux d'état -------------------------------------------- */}
      {interventionCtx && (
        <div role="status" className="rounded-xl border border-[#D8B56A]/50 bg-[#D8B56A]/10 px-3 py-2 text-xs text-[#F7F0DA]">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>Intervention à encaisser: <span className="font-bold">{interventionCtx.reference}</span></span>
            <span className="font-bold">Total {interventionCtx.total.toFixed(2)} DH</span>
            {interventionCtx.clientLabel ? <span>Client: <span className="font-semibold">{interventionCtx.clientLabel}</span></span> : null}
            {interventionCtx.vehicleLabel ? <span>Véhicule: <span className="font-semibold">{interventionCtx.vehicleLabel}</span></span> : null}
          </div>
          <div className="mt-1 text-[11px] text-[#d7e6d8]">Dossier chargé automatiquement (pièces + main-d'œuvre). Aucune ressaisie.</div>
        </div>
      )}
      {interventionErreur && (
        <div role="alert" className="rounded-xl border border-[#C66A68]/60 bg-[#C66A68]/15 px-3 py-2 text-xs text-[#F0A8A4]">
          {interventionErreur}
        </div>
      )}
      {erreurBandeau && (
        <div role="alert" className="rounded-xl border border-[#C66A68]/60 bg-[#C66A68]/15 px-3 py-2 text-xs text-[#F0A8A4]">
          {erreurBandeau}
        </div>
      )}
      {factureErreur && (
        <div role="status" className="rounded-xl border border-[#D6A34D]/50 bg-[#D6A34D]/10 px-3 py-2 text-xs text-[#F2D58A]">
          {factureErreur}
        </div>
      )}
      {avertissementClient && (
        <div role="status" className="flex shrink-0 items-start justify-between gap-2 rounded-xl border border-[#D6A34D]/50 bg-[#D6A34D]/10 px-3 py-2 text-xs text-[#F2D58A]">
          <span>{avertissementClient}</span>
          <button type="button" onClick={() => setAvertissementClient(null)} aria-label="Fermer l’avertissement" className="shrink-0 text-[#F2D58A]">✕</button>
        </div>
      )}
      {infoValidation && (
        <div role="status" className="rounded-xl border border-[#31ffb0]/50 bg-[#31ffb0]/10 px-3 py-2 text-xs text-[#8dffce]">{infoValidation}</div>
      )}
      {syncInfo && <div className="rounded-xl border border-[#31ffb0]/30 bg-black/30 px-3 py-2 text-xs text-[#A7B7A8]">{syncInfo}</div>}
      {fileRetard > 0 && (
        <div className="rounded-xl border border-[#D6A34D]/50 bg-[#D6A34D]/10 px-3 py-2 text-xs text-[#F2D58A]">
          {fileRetard} vente(s) en attente de synchronisation (hors ligne).
        </div>
      )}
      {catalogue.mode === "test" && (
        <p role="status" className="rounded-xl border border-[#D6A34D]/40 bg-black/30 px-3 py-2 text-xs text-[#F2D58A]">
          Catalogue de démonstration — la base réelle n’est pas joignable. Aucun prix affiché n’est un prix réel.
        </p>
      )}

      {/* ---- Corps : catalogue + panier --------------------------------- */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-2 xl:grid-cols-[minmax(0,1fr)_23rem] 2xl:grid-cols-[minmax(0,1fr)_26rem]">
        <div className="flex min-h-0 min-w-0 flex-col gap-2">
          <div className="flex min-h-0 flex-1 gap-2">
            {/* ÉTAPE 1 — 22 catégories officielles, colonne verticale à défilement propre */}
            <aside
              aria-label="Catégories de produits"
              className="hidden w-40 shrink-0 flex-col gap-1.5 md:flex xl:w-44"
            >
              <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto pr-0.5 pos-categories">
                <button
                  type="button"
                  aria-pressed={!type}
                  onClick={() => choisirType("")}
                  data-actif={!type}
                  className="pos-cat-pill flex min-h-11 items-center gap-1.5 px-2 text-left text-[10px] font-bold sm:text-[11px]"
                >
                  <span aria-hidden className="text-base">⊞</span>
                  <span className="min-w-0 flex-1 truncate">Toutes les catégories</span>
                  <span className="shrink-0 text-[9px] opacity-70">{catalogue.produits.length}</span>
                </button>
                {categoriesAffichees.map((c) => (
                  <button
                    key={c.cle}
                    type="button"
                    aria-pressed={type === c.cle}
                    onClick={() => choisirType(c.cle)}
                    data-actif={type === c.cle}
                    title={`${c.numero}. ${libelleCategorie(c.cle)}`}
                    className="pos-cat-pill flex min-h-11 items-center gap-1.5 px-2 text-left text-[10px] font-bold sm:text-[11px]"
                  >
                    <span className="w-4 shrink-0 text-right text-[9px] opacity-60">{c.numero}</span>
                    <span aria-hidden className="text-base">{c.icone}</span>
                    <span className="min-w-0 flex-1 truncate">{c.label}</span>
                    {c.nombre > 0 && <span className="shrink-0 text-[9px] opacity-70">{c.nombre}</span>}
                  </button>
                ))}
              </div>
              <Link
                href="/tableau-de-bord"
                className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border border-[#31ffb0]/20 bg-black/30 px-2 text-left text-[10px] font-bold text-[#CDE6DA] hover:bg-[#31ffb0]/10 sm:text-[11px]"
              >
                <span aria-hidden>←</span>
                <span className="min-w-0 flex-1 leading-tight">Retour au Menu</span>
              </Link>
            </aside>

            <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
              {/* Catégories en bande défilante sous md (la colonne verticale reste sur md+) */}
              <div className="flex shrink-0 gap-1.5 overflow-x-auto pb-0.5 md:hidden pos-hscroll" aria-label="Catégories de produits">
                <button
                  type="button"
                  aria-pressed={!type}
                  onClick={() => choisirType("")}
                  className="pos-cat-pill flex min-h-10 shrink-0 items-center gap-1.5 px-2 text-left text-[10px] font-bold"
                >
                  <span aria-hidden>⊞</span><span className="whitespace-nowrap">Toutes</span>
                </button>
                {categoriesAffichees.map((c) => (
                  <button
                    key={c.cle}
                    type="button"
                    aria-pressed={type === c.cle}
                    onClick={() => choisirType(c.cle)}
                    className="pos-cat-pill flex min-h-10 shrink-0 items-center gap-1.5 px-2 text-left text-[10px] font-bold"
                  >
                    <span className="text-[9px] opacity-60">{c.numero}</span>
                    <span aria-hidden>{c.icone}</span>
                    <span className="whitespace-nowrap">{c.label}</span>
                  </button>
                ))}
                <Link
                  href="/tableau-de-bord"
                  className="flex min-h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-[#31ffb0]/20 bg-black/30 px-2 text-left text-[10px] font-bold text-[#CDE6DA]"
                >
                  <span aria-hidden>←</span> Retour au Menu
                </Link>
              </div>

              {/* Recherche + scan */}
              <div className="flex min-w-0 shrink-0 flex-wrap items-center gap-2">
                <label className="maquette-search flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-full px-3">
                  <span aria-hidden className="text-[#D9F4E7]">⌕</span>
                  <input
                    value={recherche}
                    onChange={(e) => setRecherche(e.target.value)}
                    placeholder="Rechercher un produit… (nom, marque, référence, code-barres)"
                    aria-label="Rechercher un produit"
                    className="w-full min-w-0 border-0 bg-transparent text-sm text-[#F2F7F3] outline-none placeholder:text-[#8da298]"
                  />
                  {recherche && (
                    <button
                      type="button"
                      onClick={() => setRecherche("")}
                      aria-label="Effacer la recherche"
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/10 text-xs text-[#F2F7F3]"
                    >
                      ✕
                    </button>
                  )}
                </label>
                <span className="min-w-0 sm:min-w-36">
                  <ScanChamp
                    compact
                    onCode={(code) => {
                      const p = catalogue.produits.find(
                        (x) => x.codeBarres === code || x.reference === code,
                      );
                      if (p) op.ajouterProduit(p);
                      else setRecherche(code);
                    }}
                  />
                </span>
                <button
                  type="button"
                  onClick={() => void recataloguer()}
                  title="Relire le catalogue du STOCK (aucune création depuis la caisse)"
                  className="min-h-11 shrink-0 rounded-full border border-[#F2D58A]/45 bg-[#F2D58A]/10 px-3 text-[11px] font-bold text-[#F2D58A]"
                >
                  ↻ Actualiser
                </button>
              </div>

              {/* ÉTAPES 2 et 3 — deux ComboBox à choix unique, recherchables */}
              <div className="grid shrink-0 gap-2 sm:grid-cols-2">
                <div className="min-w-0">
                  <p className="mb-1 text-[9px] font-extrabold uppercase tracking-[0.14em] text-[#8dffce]">Marque</p>
                  <ComboRecherche
                    ariaLabel="Étape 2 — Marque"
                    placeholder="Toutes les marques"
                    value={marque}
                    onChange={choisirMarque}
                    options={[
                      { value: "", label: "Toutes les marques" },
                      ...marques.map((m) => ({
                        value: m,
                        label: m,
                        hint: m === SANS_MARQUE ? "Produits sans marque renseignée" : undefined,
                      })),
                    ]}
                  />
                </div>
                <div className="min-w-0">
                  <p className="mb-1 text-[9px] font-extrabold uppercase tracking-[0.14em] text-[#8dffce]">Modèle / désignation</p>
                  <ComboRecherche
                    ariaLabel="Étape 3 — Modèle ou désignation"
                    placeholder="Toutes les désignations"
                    value={modele}
                    onChange={setModele}
                    disabled={modeles.length === 0}
                    options={[
                      { value: "", label: "Toutes les désignations" },
                      ...modeles.map((m) => ({ value: m.value, label: m.label, hint: m.hint })),
                    ]}
                  />
                </div>
              </div>

              {/* Grille produits */}
              {chargementCat ? (
                <p className="py-10 text-center text-xs text-[#A7B7A8]">Chargement du catalogue…</p>
              ) : (
                <div className="pos-product-grid pos-hscroll grid min-h-0 flex-1 auto-rows-min grid-cols-2 content-start gap-2 overflow-y-auto pb-1 sm:grid-cols-3 2xl:grid-cols-4">
                  {produitsVisibles.map((p) => {
                    const epuise = p.source === "bdd" && p.stock <= 0;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        disabled={epuise}
                        onClick={() => op.ajouterProduit(p)}
                        title={
                          epuise
                            ? `${p.nom} — stock épuisé`
                            : `Ajouter ${p.nom} au panier`
                        }
                        className="pos-product-card group flex min-h-[10.5rem] flex-col p-2 text-left transition hover:-translate-y-0.5 disabled:opacity-40"
                      >
                        <span className="pos-product-media relative flex h-20 w-full shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#31ffb0]/15 bg-black/45" aria-hidden>
                          <span className="text-3xl">{iconeCategorie(p.categorie)}</span>
                          {p.image && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={p.image}
                              alt=""
                              loading="lazy"
                              onError={(e) => { e.currentTarget.style.display = "none"; }}
                              className="absolute inset-0 h-full w-full object-cover"
                            />
                          )}
                          <span className="pos-stock absolute bottom-1 left-1">
                            {p.source === "test" ? "démo" : p.stock > 0 ? `Stock ${p.stock}` : "Épuisé"}
                          </span>
                          {!p.image && (
                            <span className="absolute bottom-1 right-1 rounded-md bg-black/70 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-[#A7B7A8]">
                              Pas de photo
                            </span>
                          )}
                        </span>
                        <span className="mt-1 line-clamp-2 min-h-[2.2rem] text-[12px] font-bold leading-snug text-[#F2F7F3]" title={p.nom}>
                          {p.nom}
                        </span>
                        <span className="truncate text-[10px] font-bold uppercase tracking-wide text-[#8dffce]">
                          {p.marque?.trim() || "Sans marque"}
                        </span>
                        <span className="truncate text-[9px] text-[#8da298]">
                          {p.reference ? `Réf. ${p.reference}` : "Réf. non renseignée"}
                          {p.codeBarres ? ` · ${p.codeBarres}` : ""}
                        </span>
                        <span className="mt-auto flex items-center justify-between gap-1 pt-1">
                          <span className="min-w-0">
                            <span className="pos-price block truncate text-sm font-extrabold">{afMAD(p.prixUnitaireCent)}</span>
                            <span className={`block text-[9px] font-bold ${p.stock > 0 ? "text-[#8dffce]" : "text-[#F0A8A4]"}`}>
                              Qté disponible : {p.stock}
                            </span>
                          </span>
                          <span
                            aria-hidden
                            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#8dffce]/60 bg-[#10b981] text-lg font-black text-[#04120c] shadow-[0_0_12px_rgba(49,255,176,0.35)]"
                          >
                            +
                          </span>
                        </span>
                      </button>
                    );
                  })}

                  {servicesVisibles.length > 0 && (
                    <p className="col-span-full mt-1 flex items-center gap-2 text-[10px] font-bold uppercase tracking-wide text-[#A7B7A8]">
                      <span aria-hidden>🔧</span> Prestations &amp; main-d&apos;œuvre
                    </p>
                  )}
                  {servicesVisibles.map((service) => (
                    <button
                      key={service.id}
                      type="button"
                      onClick={() => op.ajouterPrestation(service)}
                      title={`Ajouter ${service.nom} au panier`}
                      className="pos-product-card group flex min-h-[10.5rem] flex-col p-2 text-left transition hover:-translate-y-0.5 disabled:opacity-40"
                    >
                      <span className="flex h-20 w-full shrink-0 items-center justify-center rounded-xl border border-[#F2D58A]/20 bg-black/45 text-3xl" aria-hidden>🔧</span>
                      <span className="mt-1 line-clamp-2 min-h-[2.2rem] text-[12px] font-bold leading-snug text-[#F2F7F3]" title={service.nom}>
                        {service.nom}
                      </span>
                      <span className="text-[10px] font-bold uppercase tracking-wide text-[#F2D58A]">Service</span>
                      <span className="mt-auto flex items-center justify-between gap-1 pt-1">
                        <span className="pos-price min-w-0 truncate text-sm font-extrabold">{afMAD(service.prixUnitaireCent)}</span>
                        <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#8dffce]/60 bg-[#10b981] text-lg font-black text-[#04120c]">+</span>
                      </span>
                    </button>
                  ))}

                  {produitsVisibles.length === 0 && servicesVisibles.length === 0 && (
                    <div className="col-span-full py-10 text-center text-sm text-[#A7B7A8]">
                      <p>Aucun article ne correspond à ces filtres.</p>
                      {(type || marque || modele || recherche) && (
                        <button
                          type="button"
                          onClick={() => { choisirType(""); setRecherche(""); }}
                          className="mt-2 rounded-lg border border-[#31ffb0]/30 px-3 py-1.5 text-xs font-bold text-[#8dffce]"
                        >
                          Réinitialiser les filtres
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Main-d'œuvre — jamais une remise, ligne distincte du panier */}
          <section
            aria-label="Main-d'œuvre de réparation"
            className="relative shrink-0 rounded-2xl border border-[#31ffb0]/30 bg-[#04120c]/85 p-2 shadow-[0_10px_28px_rgba(0,0,0,0.32)]"
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                <p className="flex shrink-0 items-center gap-1 text-xs font-extrabold text-[#F2F7F3]">
                  <span aria-hidden className="text-sm">🔧</span>
                  <span className="hidden sm:inline">Main-d&apos;œuvre de réparation</span>
                  <span className="sm:hidden">Main-d&apos;œuvre</span>
                  <span className="ml-1 hidden rounded-full border border-[#F2D58A]/30 bg-[#F2D58A]/10 px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wide text-[#F2D58A] lg:inline">
                    jamais remisée
                  </span>
                </p>
                <input
                  value={mainOeuvreMontant}
                  onChange={(e) => setMainOeuvreMontant(e.target.value)}
                  inputMode="decimal"
                  placeholder={mainOeuvreExistanteCent > 0 ? String(mainOeuvreExistanteCent / 100) : "0,00"}
                  aria-label="Montant de la main-d'œuvre en MAD"
                  className="h-10 w-24 rounded-lg border border-white/60 bg-white px-2 text-right text-sm font-extrabold text-[#111] outline-none"
                />
                <button
                  type="button"
                  onClick={() => setCalculatrice((v) => !v)}
                  aria-pressed={calculatrice}
                  aria-label="Afficher le pavé numérique"
                  title="Pavé numérique"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#31ffb0]/30 bg-black/40 text-base text-[#D9F4E7]"
                >
                  🧮
                </button>
                <div className="flex shrink-0 items-center gap-1">
                  {[50, 100, 150, 200, 250].map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => ajouterMainOeuvre(v)}
                      className="min-h-11 rounded-lg border border-[#31ffb0]/25 bg-black/40 px-2.5 text-xs font-bold text-[#D9F4E7] hover:bg-[#31ffb0]/10"
                    >
                      {v}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex min-w-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => ajouterMainOeuvre()}
                  disabled={versCentimes(mainOeuvreMontant) <= 0}
                  className="pos-final-btn flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-3 text-[11px] font-black disabled:opacity-60"
                >
                  <span aria-hidden>✓</span>
                  {ligneMainOeuvre ? "Mettre à jour" : "Ajouter la main-d'œuvre"}
                </button>
                {ligneMainOeuvre && (
                  <button
                    type="button"
                    onClick={() => {
                      op.supprimerLigne(ligneMainOeuvre.id);
                      setMainOeuvreFeedback("Main-d'œuvre retirée du panier.");
                    }}
                    title={`Retirer la main-d'œuvre (${afMAD(mainOeuvreExistanteCent)})`}
                    aria-label={`Retirer la main-d'œuvre (${afMAD(mainOeuvreExistanteCent)})`}
                    className="min-h-10 shrink-0 rounded-lg border border-[#C66A68]/40 bg-[#C66A68]/10 px-2.5 text-[10px] font-bold text-[#F0A8A4]"
                  >
                    ✕ {afMAD(mainOeuvreExistanteCent)}
                  </button>
                )}
              </div>
            </div>

            {calculatrice && (
              <div className="absolute bottom-full right-2 z-30 mb-1 grid w-full max-w-[15rem] grid-cols-4 gap-1 rounded-xl border border-[#31ffb0]/35 bg-[#07180f] p-1.5 shadow-2xl" role="group" aria-label="Pavé numérique main-d'œuvre">
                {["7", "8", "9", "⌫", "4", "5", "6", "C", "1", "2", "3", ",", "0", "00", "000", "OK"].map((touche) => (
                  <button
                    key={touche}
                    type="button"
                    onClick={() => {
                      if (touche === "OK") {
                        setCalculatrice(false);
                        return;
                      }
                      if (touche === "00") saisirChiffre("00");
                      else if (touche === "000") saisirChiffre("000");
                      else saisirChiffre(touche);
                    }}
                    className={`min-h-10 rounded-lg border text-sm font-bold ${
                      touche === "OK"
                        ? "border-[#8dffce]/50 bg-[#10b981] text-[#04120c]"
                        : "border-[#31ffb0]/20 bg-black/40 text-[#D9F4E7]"
                    }`}
                  >
                    {touche}
                  </button>
                ))}
              </div>
            )}

            {mainOeuvreFeedback && (
              <p role="status" className="mt-1.5 text-[10px] font-bold text-[#8dffce]">{mainOeuvreFeedback}</p>
            )}
          </section>
        </div>

        {/* Panier fixe à droite si la largeur le permet */}
        <aside aria-label="Panier de Vente" className="hidden min-h-0 xl:flex">
          {panneauPanier}
        </aside>
      </div>

      {/* Panier coulissant tablette / smartphone */}
      <button
        type="button"
        onClick={() => setPanierOuvert(true)}
        className="pos-final-btn fixed bottom-4 right-4 z-40 flex min-h-12 items-center gap-2 rounded-full px-4 text-sm font-black shadow-2xl xl:hidden"
        aria-label={`Ouvrir le panier — ${panier.lignes.length} ligne(s), total ${afMAD(totaux.ttcCent)}`}
      >
        <span aria-hidden>🛒</span>
        Panier ({nbArticles})
        <span aria-hidden>·</span>
        {afMAD(totaux.ttcCent)}
      </button>

      {panierOuvert && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/70 p-2 sm:p-4 xl:hidden" role="dialog" aria-modal="true" aria-label="Panier de vente">
          <div className="absolute inset-0" onClick={() => setPanierOuvert(false)} aria-hidden />
          <div className="relative flex h-full w-full max-w-md flex-col">
            <button
              type="button"
              onClick={() => setPanierOuvert(false)}
              aria-label="Fermer le panier"
              className="mb-2 flex min-h-11 w-11 shrink-0 items-center justify-center self-end rounded-xl border border-[#31ffb0]/25 bg-[#07180f] text-lg text-[#F2F7F3]"
            >
              ✕
            </button>
            <div className="flex min-h-0 flex-1 flex-col">{panneauPanier}</div>
          </div>
        </div>
      )}

      {/* ---- Modale client --------------------------------------------- */}
      {clientFormOuvert && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto overscroll-contain bg-black/70 p-4 sm:items-center" role="dialog" aria-modal="true" aria-label="Nouveau client">
          <div className="my-auto flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#31ffb0]/25 bg-[#07180f] p-3 shadow-2xl">
            <div className="mb-2 flex shrink-0 items-center justify-between gap-3 px-1">
              <h2 className="text-base font-extrabold text-[#F2F7F3]">Nouveau client</h2>
              <button type="button" onClick={() => setClientFormOuvert(false)} aria-label="Fermer le formulaire client" className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#31ffb0]/25 bg-black/30 text-lg text-[#F2F7F3]">✕</button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto pr-1">
              <ClientFormulaire
                surCreer={(c) => { void choisirClient(c); void rechargerClients(); setClientFormOuvert(false); }}
                surSelectionner={choisirClient}
                surAvertissement={setAvertissementClient}
                clients={clients}
                recherche={rechClient}
                surRecherche={setRechClient}
              />
            </div>
          </div>
        </div>
      )}

      {/* ---- Modale paiement ------------------------------------------- */}
      {paiementOuvert && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 sm:items-center" role="dialog" aria-modal="true" aria-label="Fenêtre de paiement">
          <div className="neon-panel max-h-[92dvh] w-full max-w-md overflow-y-auto p-5">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 className="text-base font-extrabold text-[#F2F7F3]">Paiement — {modeEffectif}</h2>
              <button type="button" onClick={() => setPaiementOuvert(false)} aria-label="Fermer la fenêtre de paiement" className="min-h-11 min-w-11 rounded-xl border border-[#31ffb0]/25 bg-black/30 text-lg text-[#F2F7F3]">✕</button>
            </div>

            {(modeEffectif === "visa" || modeEffectif === "mastercard") && (
              <div className="mb-3 grid grid-cols-2 gap-2" role="group" aria-label="Type de carte">
                {(["visa", "mastercard"] as const).map((t) => (
                  <button key={t} type="button" onClick={() => { setCarteType(t); setModeChoisi(t); }} aria-pressed={carteType === t} className={`min-h-11 rounded-lg border text-xs font-bold ${carteType === t ? "border-[#31ffb0]/60 bg-[#31ffb0]/15 text-white" : "border-[#31ffb0]/20 bg-black/30 text-[#A7B7A8]"}`}>
                    {t === "visa" ? "Visa" : "Mastercard"}
                  </button>
                ))}
                <input value={refTpe} onChange={(e) => setRefTpe(e.target.value)} placeholder="Référence TPE" aria-label="Référence TPE" className="col-span-2 min-h-11 rounded-lg border border-[#31ffb0]/25 bg-black/40 px-3 text-sm text-[#F2F7F3] outline-none placeholder:text-[#8da298]" />
              </div>
            )}
            {modeEffectif === "cheque" && (
              <div className="mb-3 grid grid-cols-2 gap-2">
                <input value={cheque.numero} onChange={(e) => setCheque({ ...cheque, numero: e.target.value })} placeholder="N° chèque" aria-label="N° chèque" className="min-h-11 rounded-lg border border-[#31ffb0]/25 bg-black/40 px-3 text-sm text-[#F2F7F3] outline-none" />
                <input value={cheque.banque} onChange={(e) => setCheque({ ...cheque, banque: e.target.value })} placeholder="Banque" aria-label="Banque" className="min-h-11 rounded-lg border border-[#31ffb0]/25 bg-black/40 px-3 text-sm text-[#F2F7F3] outline-none" />
                <input type="date" value={cheque.echeance} onChange={(e) => setCheque({ ...cheque, echeance: e.target.value })} aria-label="Échéance" className="min-h-11 rounded-lg border border-[#31ffb0]/25 bg-black/40 px-3 text-sm text-[#F2F7F3] outline-none" />
                <p className="col-span-2 text-[10px] text-[#F2D58A]">Chèque = encaissement différé, jamais espèces.</p>
              </div>
            )}
            {modeEffectif === "virement" && (
              <input value={refVirement} onChange={(e) => setRefVirement(e.target.value)} placeholder="Référence du virement" aria-label="Référence du virement" className="mb-3 min-h-11 w-full rounded-lg border border-[#31ffb0]/25 bg-black/40 px-3 text-sm text-[#F2F7F3] outline-none placeholder:text-[#8da298]" />
            )}

            <div className="flex items-end gap-2">
              <label className="flex min-w-0 flex-1 flex-col gap-1 text-[11px] font-bold text-[#A7B7A8]">
                Montant (MAD)
                <input value={montant} onChange={(e) => setMontant(e.target.value)} inputMode="decimal" placeholder={(resteACouvrir / 100).toFixed(2)} aria-label="Montant du règlement" className="min-h-11 rounded-lg border border-[#31ffb0]/25 bg-black/40 px-3 text-right text-base font-bold text-[#F2F7F3] outline-none" />
              </label>
              <button
                type="button"
                onClick={() => setMontant((resteACouvrir / 100).toFixed(2))}
                className="min-h-11 shrink-0 rounded-lg border border-[#31ffb0]/30 bg-[#31ffb0]/10 px-3 text-[10px] font-bold text-[#D9F4E7]"
              >
                Tout le reste
              </button>
              <button type="button" disabled={montantCent <= 0} onClick={ajouterReglement} className="neon-btn-gold min-h-11 shrink-0 px-4 text-xs">Ajouter</button>
            </div>

            {reglements.length > 0 && (
              <ul className="mt-3 space-y-1.5 text-xs" aria-label="Règlements ajoutés">
                {reglements.map((r, i) => (
                  <li key={`${r.mode}-${i}`} className="flex items-center gap-2 rounded-lg border border-white/5 bg-black/30 px-2 py-1.5">
                    <span className="font-bold text-[#F2F7F3]">{r.mode}</span>
                    <span className="ml-auto font-mono text-[#F2D58A]">{afMAD(r.montantCent)}</span>
                    {r.mode === "cheque" && r.cheque?.statut === "en_attente" && <span className="text-[10px] text-[#F2D58A]">en attente</span>}
                    <button type="button" onClick={() => setReglements(reglements.filter((_, j) => j !== i))} aria-label="Retirer ce règlement" className="min-h-11 min-w-11 text-[#F0A8A4]">✕</button>
                  </li>
                ))}
              </ul>
            )}

            <div className="mt-3 flex justify-between border-t border-[#31ffb0]/15 pt-2 text-xs font-bold text-[#F2F7F3]">
              <span>{monnaie > 0 ? "Monnaie à rendre" : "Reste à payer"}</span>
              <span className={monnaie > 0 ? "text-[#8dffce]" : "text-[#F2D58A]"}>{afMAD(monnaie > 0 ? monnaie : resteACouvrir)}</span>
            </div>

            <div className="mt-4 flex gap-2">
              <button type="button" onClick={() => setPaiementOuvert(false)} className="neon-btn-ghost min-h-12 flex-1 text-xs">Fermer</button>
              <button type="button" disabled={!peutValider} onClick={() => void valider("ticket")} className="pos-final-btn min-h-12 flex-1 rounded-xl text-sm font-black">✓ Finaliser la Vente</button>
            </div>
          </div>
        </div>
      )}

      {/* ---- Confirmation (vider / déconnexion) ------------------------ */}
      {confirmation && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-5" role="dialog" aria-modal="true" aria-label="Confirmation">
          <div className="w-full max-w-sm rounded-2xl border border-[#31ffb0]/25 bg-[#07180f] p-5 shadow-2xl">
            <h2 className="text-base font-extrabold text-[#F2F7F3]">
              {confirmation === "vider" ? "Vider le panier ?" : "Se déconnecter ?"}
            </h2>
            <p className="mt-2 text-xs leading-5 text-[#A7B7A8]">
              {confirmation === "vider"
                ? "Les lignes, la remise et la main-d'œuvre en cours seront supprimées. Cette action ne touche aucune vente déjà validée."
                : "Votre session sera fermée. Le panier reste conservé sur ce poste pour la prochaine connexion."}
            </p>
            <div className="mt-4 flex gap-2">
              <button type="button" onClick={() => setConfirmation(null)} className="neon-btn-ghost min-h-11 flex-1 text-xs">Annuler</button>
              <button
                type="button"
                onClick={confirmerAction}
                className="min-h-11 flex-1 rounded-xl bg-[#C66A68] px-3 text-xs font-bold text-white"
              >
                {confirmation === "vider" ? "Vider" : "Se déconnecter"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ---- Ticket / facture ----------------------------------------- */}
      {ticketTermine && (
        <TicketVente
          ticket={ticketTermine}
          onFermer={fermerTicket}
          document={documentFinal}
          factureNumero={factureNumero}
          documentErreur={factureErreur}
        />
      )}
      {interventionTicket && !ticketTermine && (
        <TicketVente
          ticket={interventionTicket}
          onFermer={() => { setInterventionTicket(null); setInterventionFacture(null); router.push('/tableau-de-bord/interventions/a-encaisser/'); }}
          document={interventionFacture ? 'facture' : 'ticket'}
          factureNumero={interventionFacture?.numero ?? null}
          documentErreur={interventionFacture?.erreur ?? null}
        />
      )}

      {/* ---- Barre de paiement fixe (smartphone / tablette) ------------- */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-[#31ffb0]/20 bg-[#04120c]/96 px-2 pt-2 backdrop-blur md:px-3 xl:hidden" style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 0.5rem)" }}>
        <div className="mx-auto flex max-w-5xl flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <Link href="/tableau-de-bord" aria-label="Retour au menu principal" className="flex min-h-11 shrink-0 items-center rounded-lg border border-[#31ffb0]/25 bg-black/30 px-2.5 text-[10px] font-bold text-[#CDE6DA] md:hidden">
              ← Menu
            </Link>
            <div className="min-w-0">
              <p className="font-bold text-[#A7B7A8]">{panier.lignes.length} article{panier.lignes.length > 1 ? "s" : ""}</p>
              <p className="text-[10px] text-[#8da298]">{monnaie > 0 ? `Monnaie : ${afMAD(monnaie)}` : `Reste : ${afMAD(resteACouvrir)}`}</p>
            </div>
            <div className="text-right">
              <p className="text-[10px] font-bold uppercase tracking-wide text-[#A7B7A8]">Total TTC</p>
              <p className="pos-price text-lg font-extrabold">{afMAD(totaux.ttcCent)}</p>
            </div>
            <button type="button" onClick={() => setPanierOuvert(true)} className="flex min-h-11 shrink-0 items-center gap-1 rounded-xl border border-[#31ffb0]/35 bg-[#31ffb0]/10 px-3 text-xs font-bold text-[#D9F4E7]">
              <span aria-hidden>🧾</span><span className="hidden sm:inline">Panier</span>
            </button>
          </div>
          <div className="flex gap-1.5 overflow-x-auto pb-0.5">
            {MODES_PAIEMENT.map((m) => (
              <button
                key={m.cle}
                type="button"
                onClick={() => { setModeChoisi(m.cle); if (resteACouvrir > 0) setMontant((resteACouvrir / 100).toFixed(2)); setPaiementOuvert(true); }}
                className="flex min-h-11 shrink-0 items-center gap-1 rounded-lg border border-[#31ffb0]/25 bg-black/35 px-2.5 text-[10px] font-bold text-[#F2F7F3]"
              >
                <span aria-hidden>{m.icone}</span>{m.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setPaiementOuvert(true)}
              className="flex min-h-11 shrink-0 items-center gap-1 rounded-lg border border-[#F2D58A]/35 bg-[#F2D58A]/10 px-2.5 text-[10px] font-bold text-[#F2D58A]"
            >
              <span aria-hidden>＋</span>Règlement
            </button>
            <button
              type="button"
              disabled={!peutValider}
              onClick={() => void valider("ticket")}
              className="ml-auto flex min-h-11 shrink-0 items-center gap-1 rounded-lg bg-[#10b981] px-3 text-[10px] font-black text-[#04120c] disabled:opacity-40"
            >
              ✓ Valider
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
