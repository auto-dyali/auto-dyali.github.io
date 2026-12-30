"use client";

/**
 * NEW POS — Contrôleur central du moteur de vente.
 * État unique partagé Mini-POS / POS complet : catalogue, panier (cart-engine),
 * clients, véhicules, règlements, permissions, validation serveur + offline.
 * AUCUN calcul de vente ici : tout vient des moteurs purs du core
 * (pricing-engine, payment-engine, sales-engine).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/lib/supabase-browser";
import { useProfil } from "@/lib/features";
import { versCentimes } from "../core/money.ts";
import { calculerTicket } from "../core/pricing-engine.ts";
import type { Client, LignePanier, Prestation, Produit, Reglement, Totalities, Vehicule } from "../types";
import {
  panierVide, ajouterProduit, ajouterPrestation, ajouterPrestationLibre,
  ajouterMainOeuvre, incrementerQuantite, majQuantite, majRemiseLigne, majLigneTva, majPrixUnitaire,
  supprimerLigne, majRemiseGlobale, majClient, majVehicule,
  type EtatPanier,
} from "../core/cart-engine.ts";
import {
 validerReglements,
} from "../core/payment-engine.ts";
import { construirePayloadVente, tailleFile } from "../core/sales-engine.ts";
import { chargerPanier, chargerReglements, persisterPanier } from "../core/panier-persist.ts";
import { chargerCatalogue, rechercherProduits, type ResultatCatalogue } from "../services/products.service.ts";
import { listerClients, creerClient, listerVehicules, creerVehicule, recalculerSoldeClient } from "../services/customers.service.ts";
import { validerVente, synchroniserFile } from "../services/sales.service.ts";
import { creerFacture } from "../services/invoices.service.ts";

/** Photographie complète d'un ticket pour l'affichage/impression. */
export type TicketTermine = {
  reference: string;
  /** Identifiant serveur de la vente (absent hors ligne). */
  venteId?: string;
  statut: string;
  date: string;
  lignes: LignePanier[];
  totaux: Totalities;
  reglements: Reglement[];
  client: Client | null;
  vehicule: Vehicule | null;
};

export function usePos() {
  const profil = useProfil();
  const estGestionnaire = profil.is(["manager", "saas_admin"]);

  // ---- catalogue ---------------------------------------------------------
  const [catalogue, setCatalogue] = useState<ResultatCatalogue>({
    produits: [], prestations: [], mode: "test", familles: [], erreur: null,
  });
  const [chargementCat, setChargementCat] = useState(true);

  const recataloguer = useCallback(async () => {
    setChargementCat(true);
    const r = await chargerCatalogue();
    setCatalogue(r);
    setChargementCat(false);
  }, []);

  useEffect(() => { const t = window.setTimeout(() => void recataloguer(), 0); return () => window.clearTimeout(t); }, [recataloguer]);

  // ---- panier (persisté : partagé Mini-POS ↔ POS complet, survit à la navigation) ----
  // Initialisation SSR-sûre : le panier démarre vide. Il est restauré une
  // seule fois après le montage (voir l'effet ci-dessous) pour éviter un
  // mismatch d'hydratation (le HTML serveur et le premier rendu client
  // doivent être identiques), puis persisté à chaque changement.
  const [panier, setPanier] = useState<EtatPanier>(panierVide());
  const [reglements, setReglements] = useState<Reglement[]>([]);

  // Restauration unique au montage (client uniquement), puis persistance.
  // La première exécution restaure le panier stocké ; les suivantes écrivent
  // l'état courant. Cela évite que la persistance écrase le stockage avant
  // la restauration (donc aucune perte ni duplication).
  const restaurationFaite = useRef(false);
  useEffect(() => {
    if (!restaurationFaite.current) {
      restaurationFaite.current = true;
      setPanier(chargerPanier());
      setReglements(chargerReglements());
      return;
    }
    persisterPanier(panier, reglements);
  }, [panier, reglements]);

  // ---- droits (permissions serveur, complément de RLS) --------------------
  // Fermé par défaut : tant que la permission n'est pas confirmée par le
  // serveur, on n'autorise aucune action sensible (évite la fuite de droits
  // pendant la fenêtre entre le rendu et la réponse Supabase).
  const [permPosEdit, setPermPosEdit] = useState(false);
  useEffect(() => {
    if (profil.role === null) return;
    let vivant = true;
    // Différé (comme le reste du hook) : aucun setState synchrone dans l'effet.
    const timer = window.setTimeout(() => {
      void (async () => {
        if (estGestionnaire) { if (vivant) setPermPosEdit(true); return; } // manager / saas_admin = tout
        if (!supabase) {
          if (vivant) setPermPosEdit(false);
          return;
        }
        try {
          const { data: prof } = await supabase.rpc("get_my_profile");
          const establishmentId = (prof as Array<{ establishment_id?: string }> | null)?.[0]?.establishment_id;
          if (!establishmentId) {
            if (vivant) setPermPosEdit(false);
            return;
          }
          const { data } = await supabase
            .from("permissions")
            .select("module, can_edit")
            .eq("establishment_id", establishmentId)
            .eq("role", profil.role);
          if (!vivant) return;
          setPermPosEdit((data ?? []).some((r) => r.module === "pos" && r.can_edit));
        } catch {
          if (vivant) setPermPosEdit(false);
        }
      })();
    }, 0);
    return () => { vivant = false; window.clearTimeout(timer); };
  }, [profil.role, estGestionnaire]);

  // ---- clients / véhicules ----------------------------------------------
  const [clients, setClients] = useState<Client[]>([]);
  const [erreurClients, setErreurClients] = useState<string | null>(null);
  const [vehicules, setVehicules] = useState<Vehicule[]>([]);
  const [chargementVehicules, setChargementVehicules] = useState(false);

  const rechargerClients = useCallback(async (q = "") => {
    const r = await listerClients(q);
    setClients(r.clients);
    setErreurClients(r.erreur);
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => void rechargerClients(), 0);
    return () => window.clearTimeout(t);
  }, [rechargerClients]);

  const choisirClient = useCallback(async (c: Client | null) => {
    setPanier((p) => majClient(p, c));
    setVehicules([]);
    if (!c) return;
    setChargementVehicules(true);
    const r = await listerVehicules(c.id);
    setChargementVehicules(false);
    setVehicules(r.vehicules);
  }, []);

  // ---- moteurs (pricing unique — Mini-POS et POS identiques) -------------
  const totaux = useMemo(
    () => calculerTicket(panier.lignes, panier.remiseGlobale),
    [panier.lignes, panier.remiseGlobale],
  );


  // ---- file offline -------------------------------------------------------
  const [fileRetard, setFileRetard] = useState(() => {
    if (typeof localStorage === "undefined") return 0;
    return tailleFile();
  });
  const [syncInfo, setSyncInfo] = useState<string | null>(null);

  const rafraichirFile = useCallback(async () => {
    const r = await synchroniserFile();
    setFileRetard(tailleFile());
    if (r.synchronisees.length > 0) {
      setSyncInfo(`${r.synchronisees.length} vente(s) hors ligne synchronisée(s) : ${r.synchronisees.join(", ")}`);
    }
    if (r.echecs.length > 0) {
      setSyncInfo(`Échec synchronisation : ${r.echecs.map((e) => `${e.reference} (${e.erreur})`).join(", ")}`);
    }
    if (r.synchronisees.length === 0 && r.echecs.length === 0) {
      setSyncInfo("Aucune vente en attente de synchronisation.");
    }
  }, []);

  // Retour réseau : synchronise automatiquement (pas de setState dans l'effet
  // proprement dit : la mise à jour d'état se fait dans le gestionnaire d'événement).
  useEffect(() => {
    const sync = async () => { await rafraichirFile(); };
    window.addEventListener("online", sync);
    return () => window.removeEventListener("online", sync);
  }, [rafraichirFile]);

  // ---- validation ----------------------------------------------------------
  const [erreurBandeau, setErreurBandeau] = useState<string | null>(null);
  const [ticketTermine, setTicketTermine] = useState<TicketTermine | null>(null);
  const [infoValidation, setInfoValidation] = useState<string | null>(null);
  /** Nature du document affiché après validation (ticket de caisse / facture). */
  const [documentFinal, setDocumentFinal] = useState<"ticket" | "facture">("ticket");
  const [factureNumero, setFactureNumero] = useState<string | null>(null);
  const [factureErreur, setFactureErreur] = useState<string | null>(null);
  const enCours = useRef(false);

  const validerVenteCourante = useCallback(async (
    payeCent: number,
    regs: Reglement[],
    document: "ticket" | "facture" = "ticket",
  ): Promise<TicketTermine | null> => {
    setErreurBandeau(null);
    setInfoValidation(null);
    setFactureErreur(null);
    setFactureNumero(null);
    setDocumentFinal("ticket");
    if (enCours.current) return null; // anti double-clic strict
    if (panier.lignes.length === 0) { setErreurBandeau("Le panier est vide."); return null; }
    enCours.current = true;
    try {
      // Vérification de disponibilité du stock avant calcul
      let stockOk = true;
      for (const ligne of panier.lignes) {
        if (!ligne.productId) continue;
        if (ligne.quantite <= 0) continue;
        try {
          if (!supabase) { stockOk = false; break; }
          const { data: prod, error } = await supabase.from("products").select("stock").eq("id", ligne.productId).single();
          if (error || !prod) { stockOk = false; break; }
          if (ligne.quantite > Number(prod.stock ?? 0)) { stockOk = false; break; }
        } catch { stockOk = false; break; }
      }
      if (!stockOk) { setErreurBandeau("Stock insuffisant pour un ou plusieurs produits."); return null; }
      const totauxTicket = calculerTicket(panier.lignes, panier.remiseGlobale, payeCent);
      const erreurs = validerReglements(
        totauxTicket, regs,
        {
          clientPresente: !!panier.client,
          autoriseCredit: permPosEdit || estGestionnaire,
          soldeAvoirCent: 0, // solde avoir réel inconnu côté client : le serveur recontrôle
        },
      );
      if (erreurs.length > 0) { setErreurBandeau(erreurs.join(" ")); return null; }

      const construit = construirePayloadVente(panier, regs, { payeCent, soldeAvoirCent: 0 });
      if ("erreur" in construit) { setErreurBandeau(construit.erreur); return null; }

      const res = await validerVente(construit.payload);
      // fileRetard se rafraîchit via rafraichirFile() (bouton / retour réseau)
      if (!res.ok) {
        // PGRST202 : la RPC n'est pas déployée sur la base (ou cache PostgREST
        // périmé). Message actionnable plutôt que l'erreur technique anglaise.
        const rpcAbsente = /PGRST202|Could not find the function[\s\S]*create_pos_sale/i.test(res.erreur ?? "");
        setErreurBandeau(res.enAttenteSync
          ? `Ticket ${construit.reference} conservé hors ligne — synchronisation automatique dès le retour du réseau.`
          : rpcAbsente
            ? "Service d'encaissement indisponible sur le serveur : la fonction create_pos_sale n'est pas déployée (migrations 0021/0025 à appliquer ou cache de schéma à recharger). Aucune vente n'a été enregistrée."
            : res.erreur ?? "Validation refusée par le serveur.");
        return null;
      }
      if (res.enAttenteSync) {
        setInfoValidation(`Ticket ${construit.reference} en attente de synchronisation — il est conservé localement et partira automatiquement.`);
      } else {
        const venteCredit = construit.payload.status === "opened";
        const soldeOuvert = construit.payload.status !== "paid";
        if (soldeOuvert && panier.client && res.venteId) {
          // Vente non soldée (crédit ou partiel) : le solde de la fiche client
          // est recalculé depuis les ventes réellement non soldées.
          await recalculerSoldeClient(panier.client.id);
        }
        const alerteCheques = res.echecs && res.echecs.length > 0
          ? ` Attention chèque central : ${res.echecs.join(" ; ")}`
          : "";
        setInfoValidation(
          (venteCredit
            ? `Vente ${res.reference} enregistrée à crédit — ajoutée au compte de ${panier.client?.nomComplet ?? "client"}.`
            : soldeOuvert
              ? `Vente ${res.reference} enregistrée avec un reste à payer — ajoutée au compte de ${panier.client?.nomComplet ?? "client"}.`
              : `Vente ${res.reference} enregistrée (${res.statut ?? "ok"}).`) + alerteCheques,
        );
      }
      const photo: TicketTermine = {
        reference: construit.reference,
        venteId: res.venteId,
        statut: res.statut ?? "paid",
        date: new Date().toLocaleString("fr-FR"),
        lignes: panier.lignes,
        totaux: totauxTicket,
        reglements: regs,
        client: panier.client,
        vehicule: panier.vehicule,
      };

      // Facture : uniquement après une vente réellement enregistrée côté
      // serveur (numéro unique rattaché à la vente). Hors ligne, la vente
      // reste valable mais la facture sera générée après synchronisation.
      if (document === "facture") {
        if (!res.venteId) {
          setFactureErreur(
            "Vente enregistrée hors ligne : la facture sera générée depuis Facturation après synchronisation.",
          );
        } else {
          const facture = await creerFacture(res.venteId, totauxTicket.ttcCent);
          if (facture.numero) {
            setFactureNumero(facture.numero);
            setDocumentFinal("facture");
          } else {
            setFactureErreur(
              facture.erreur ?? "La facture n'a pas pu être générée. Le ticket de vente reste disponible.",
            );
          }
        }
      }

      setTicketTermine(photo);
      // Reset contrôlé : panier neuf pour la vente suivante.
      setPanier(panierVide());
      setReglements([]);
      setVehicules([]);
      return photo;
    } finally {
      enCours.current = false;
    }
  }, [panier, permPosEdit, estGestionnaire]);

  /** Ferme le ticket sans toucher au panier suivant (déjà réinitialisé). */
  const fermerTicket = useCallback(() => setTicketTermine(null), []);

  // ---- opérations panier (déléguées au cart-engine) -----------------------
  const op = useMemo(() => ({
    ajouterProduit: (p: Produit, q = 1) => setPanier((e) => ajouterProduit(e, p, q)),
    ajouterPrestation: (p: Prestation, q = 1) => setPanier((e) => ajouterPrestation(e, p, q)),
    ajouterPrestationLibre: (n: string, prixMad: number, tva = 0) =>
      setPanier((e) => ajouterPrestationLibre(e, n, versCentimes(prixMad), tva)),
    ajouterMainOeuvre: (montantMad: number) =>
      setPanier((e) => ajouterMainOeuvre(e, versCentimes(montantMad))),
    majQuantite: (id: string, q: number) => setPanier((e) => majQuantite(e, id, q)),
    incrementerQuantite: (id: string, d = 1) => setPanier((e) => incrementerQuantite(e, id, d)),
    majRemiseLigne: (id: string, o: { pourcent?: number; montantCent?: number }) => setPanier((e) => majRemiseLigne(e, id, o)),
    majLigneTva: (id: string, t: number) => setPanier((e) => majLigneTva(e, id, t)),
    majPrixUnitaire: (id: string, c: number) => setPanier((e) => majPrixUnitaire(e, id, c)),
    supprimerLigne: (id: string) => setPanier((e) => supprimerLigne(e, id)),
    majRemiseGlobale: (r: { pourcent: number; montantCent: number }) => setPanier((e) => majRemiseGlobale(e, r)),
    majVehicule: (v: Vehicule | null) => setPanier((e) => majVehicule(e, v)),
  }), []);

  const vider = useCallback(() => {
    setPanier(panierVide());
    setReglements([]);
    setVehicules([]);
  }, []);

  return {
    // identité + droits
    profil, estGestionnaire, permPosEdit, role: profil.role,
    // catalogue
    catalogue, chargementCat, recataloguer, rechercher: rechercherProduits,
    // panier
    panier, totaux, reglements, op, vider,
    setPanier: (p: EtatPanier) => setPanier(p),
    setReglements: (rs: Reglement[]) => setReglements(rs),
    // clients / véhicules
    clients, erreurClients, rechargerClients, choisirClient,
    vehicules, chargementVehicules, creerClient, creerVehicule,
    // offline
    fileRetard, syncInfo,
    // validation
    validerVenteCourante, erreurBandeau, infoValidation, ticketTermine, fermerTicket,
    documentFinal, factureNumero, factureErreur,
  };
}
