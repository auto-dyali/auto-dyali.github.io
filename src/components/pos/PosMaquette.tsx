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

import { useEffect, useMemo, useRef, useState } from "react";
import { BANQUES_MAROC, banquePourSelect } from "@/lib/banques-maroc";
import { ChampDateFr } from "@/components/ui/champ-date-fr";
import { dateLocaleIso } from "@/lib/date-locale";
import { assertChequePhotoFile, deleteChequePhoto, uploadChequePhoto } from "@/lib/cheque-photo";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Logo } from "@/components/logo";
import { Icone } from "@/components/icones";
import { useProfil, useFeatures } from "@/lib/features";
import { BoutonWhatsAppIcone, useAttentionWhatsApp } from "@/components/whatsapp-centre-entry";
import { ScanChamp } from "@/components/scan-champ";
import { ComboRecherche } from "@/components/combo-recherche";
import { ClientFormulaire } from "@/modules/new-pos/components/client-form";
import { NumericKeypad } from "@/modules/new-pos/components/numeric-keypad";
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
import type { Client, ModePaiement, Prestation, Reglement } from "@/modules/new-pos/types";
import { getCheckoutPayload, checkoutIntervention } from "@/modules/interventions/services/intervention.service";
import { recalculerSoldeClient } from "@/modules/new-pos/services/customers.service.ts";
import { ReglementCreditsModal } from "@/modules/new-pos/components/reglement-credits-modal";
import { panierVide, majClient, majVehicule } from "@/modules/new-pos/core/cart-engine.ts";
import { chargerReglements } from "@/modules/new-pos/core/panier-persist.ts";
import {
  chargerVentesSuspendues,
  sauvegarderVentesSuspendues,
  type VenteSuspendue,
} from "@/modules/new-pos/core/ventes-suspendues.ts";
import type { TicketTermine } from "@/modules/new-pos/hooks/use-pos";

type Confirmation = "vider" | "deconnexion" | null;

const MODES_PAIEMENT: { cle: ModePaiement; label: string }[] = [
  { cle: "especes", label: "Espèces" },
  { cle: "visa", label: "Carte" },
  { cle: "virement", label: "Virement" },
  { cle: "mobile", label: "Mobile" },
  { cle: "cheque", label: "Chèque" },
  { cle: "credit", label: "Crédit" },
  { cle: "avoir", label: "Avoir" },
];

function libelleModePaiement(mode: ModePaiement): string {
  if (mode === "visa") return "Carte Visa";
  if (mode === "mastercard") return "Carte Mastercard";
  return MODES_PAIEMENT.find((m) => m.cle === mode)?.label ?? mode;
}

/** Icônes vectorielles monochromes (style caisse professionnelle), au lieu d'emojis. */
function IconePaiement({ mode, className = "h-4 w-4" }: { mode: ModePaiement | "reglement"; className?: string }) {
  const commun = {
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    className,
    "aria-hidden": true,
  };
  switch (mode) {
    case "especes":
      return (
        <svg {...commun}>
          <rect x="2.5" y="6" width="19" height="12" rx="2" />
          <circle cx="12" cy="12" r="2.5" />
          <path d="M6 9.5v5M18 9.5v5" />
        </svg>
      );
    case "visa":
    case "mastercard":
      return (
        <svg {...commun}>
          <rect x="2.5" y="5" width="19" height="14" rx="2" />
          <path d="M2.5 10h19M6 15h4" />
        </svg>
      );
    case "virement":
      return (
        <svg {...commun}>
          <path d="M3 9.5 12 4l9 5.5M4 10h16M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18" />
        </svg>
      );
    case "mobile":
      return (
        <svg {...commun}>
          <rect x="7" y="2.5" width="10" height="19" rx="2" />
          <path d="M10.5 18.5h3" />
        </svg>
      );
    case "cheque":
      return (
        <svg {...commun}>
          <rect x="2.5" y="5" width="19" height="14" rx="2" />
          <path d="M6 15c2-3 4-3 6 0s4 3 6 0M6 9h5" />
        </svg>
      );
    case "credit":
      return (
        <svg {...commun}>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </svg>
      );
    case "avoir":
      return (
        <svg {...commun}>
          <path d="M3 8a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4V8Z" />
          <path d="M14 6v2M14 11v2M14 16v2" />
        </svg>
      );
    default:
      return (
        <svg {...commun}>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 8v8M8 12h8" />
        </svg>
      );
  }
}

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

  const [interventionCtx, setInterventionCtx] = useState<{ id: string; reference: string; total: number; clientId?: string | null; clientLabel?: string; vehicleLabel?: string; status?: string } | null>(null);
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
        const panierIntervention = {
          ...panierVide(),
          lignes,
          remiseGlobale: { pourcent: 0, montantCent: 0 },
          client: null,
          vehicule: null,
        };
        setReglements([]);
        let clientLabel = ''; let vehicleLabel = '';
        let clientIntervention: Client | null = null;
        try {
          const sb = (await import('@/lib/supabase-browser')).supabase;
          if (sb) {
            if (payload.intervention.client_id) {
              const { data } = await sb.from('clients').select('id, code, full_name, phone, email, address, city, notes, balance_due').eq('id', payload.intervention.client_id).maybeSingle();
              if (data) {
                clientLabel = `${data.full_name ?? ''}${data.phone ? ` (${data.phone})` : ''}`.trim();
                clientIntervention = {
                  id: String(data.id),
                  code: (data.code as string | null) ?? null,
                  nomComplet: String(data.full_name ?? ""),
                  telephone: (data.phone as string | null) ?? null,
                  email: (data.email as string | null) ?? null,
                  soldeDuCent: Math.round(Number(data.balance_due ?? 0) * 100),
                  address: (data.address as string | null) ?? null,
                  city: (data.city as string | null) ?? null,
                  notes: (data.notes as string | null) ?? null,
                };
              }
            }
            if (payload.intervention.vehicle_id) {
              const { data } = await sb.from('vehicles').select('plate,make,model').eq('id', payload.intervention.vehicle_id).maybeSingle();
              if (data) vehicleLabel = `${data.plate ?? ''}${data.make || data.model ? ` — ${[data.make, data.model].filter(Boolean).join(' ')}` : ''}`.trim();
            }
          }
        } catch {}
        setInterventionCtx({ id: payload.intervention.id, reference: payload.intervention.reference_code, total: Number(payload.intervention.grand_total ?? 0), clientId: payload.intervention.client_id ?? null, clientLabel, vehicleLabel, status: String((payload.intervention as { status?: string }).status ?? '') });
        setPanier(clientIntervention ? majClient(panierIntervention, clientIntervention) : panierIntervention);
        setInterventionErreur(null);
      } catch (e: unknown) {
        setInterventionErreur(e instanceof Error ? e.message : "Impossible de charger l'intervention.");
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
    statut: "en_attente" as "en_attente" | "recu" | "a_deposer" | "encaisse",
    date: dateLocaleIso(),
    serie: "",
    titulaire: "",
    beneficiaire: "",
    depotPrevu: "",
    observations: "",
    photoFile: null as File | null,
    photoPreviewUrl: null as string | null,
    photoStorageBucket: "",
    photoStoragePath: "",
    photoCapturedAt: "",
    photoUploading: false,
    sourceLecture: "manuel" as "manuel" | "ocr" | "camera",
  });
  const [chequeModalOuvert, setChequeModalOuvert] = useState(false);
  const [chequePhotoErreur, setChequePhotoErreur] = useState<string | null>(null);
  const [chequeCameraOuverte, setChequeCameraOuverte] = useState(false);
  const [chequeAnalyseInfo, setChequeAnalyseInfo] = useState<string | null>(null);
  // Nettoyage des objets locaux/distants si le POS est quitté sans finaliser la vente.
  const chequePhotoRef = useRef({ preview: null as string | null, path: "", bucket: "" });
  chequePhotoRef.current = { preview: cheque.photoPreviewUrl, path: cheque.photoStoragePath, bucket: cheque.photoStorageBucket };
  useEffect(() => () => {
    const cur = chequePhotoRef.current;
    if (cur.preview) URL.revokeObjectURL(cur.preview);
    if (cur.path) void deleteChequePhoto(cur.path, cur.bucket || undefined);
  }, []);
  const [refTpe, setRefTpe] = useState("");
  const [refVirement, setRefVirement] = useState("");

  // ---- main-d'œuvre ------------------------------------------------------
  const [mainOeuvreMontant, setMainOeuvreMontant] = useState("");
  const [mainOeuvreFeedback, setMainOeuvreFeedback] = useState<string | null>(null);
  const [calculatrice, setCalculatrice] = useState(false);

  // ---- écran / modales ---------------------------------------------------
  const [panierOuvert, setPanierOuvert] = useState(false);
  const [panierReduit, setPanierReduit] = useState(false);
  const [clientFormOuvert, setClientFormOuvert] = useState(false);
  // Accès « Crédits clients en attente » : règlement d'anciennes dettes, sans
  // toucher au panier courant (opération distincte de la validation d'un ticket).
  const [creditsEnAttenteOuvert, setCreditsEnAttenteOuvert] = useState(false);
  const [avertissementClient, setAvertissementClient] = useState<string | null>(null);
  const [rechClient, setRechClient] = useState("");
  const [confirmation, setConfirmation] = useState<Confirmation>(null);

  // ---- ventes suspendues (mise en attente / reprise, persistées) --------
  const [ventesSuspendues, setVentesSuspendues] = useState<VenteSuspendue[]>([]);
  useEffect(() => {
    const t = window.setTimeout(() => {
      setVentesSuspendues(chargerVentesSuspendues());
    }, 0);
    return () => window.clearTimeout(t);
  }, []);

  // ---- maquette : affichage, établissement, notifications, profil --------
  const profil = useProfil();
  const droits = useFeatures();
  const whatsappAutorise = !droits.loading && droits.allows("whatsapp");
  const attentionWhatsApp = useAttentionWhatsApp(whatsappAutorise);
  const [vue, setVue] = useState<"grille" | "liste">("grille");
  const [menuCompteOuvert, setMenuCompteOuvert] = useState(false);
  const [nomEtablissement, setNomEtablissement] = useState("");
  const [nbNotifications, setNbNotifications] = useState<number | null>(null);
  const lignesRef = useRef<HTMLDivElement | null>(null);

  // Établissement réel connecté (lecture RLS, identique au shell).
  useEffect(() => {
    if (!supabase) return;
    let vivant = true;
    void (async () => {
      try {
        const { data: profile } = await supabase!.rpc("get_my_profile");
        const row = (profile as Array<{ establishment_id?: string; establishment_name?: string }> | null)?.[0];
        if (!vivant || !row) return;
        const direct = (row.establishment_name ?? "").trim();
        if (direct) { setNomEtablissement(direct); return; }
        const eid = row.establishment_id;
        if (eid) {
          const { data: etab } = await supabase!.from("establishments").select("name").eq("id", eid).maybeSingle();
          if (!vivant) return;
          const nom = ((etab as { name?: string } | null)?.name ?? "").trim();
          if (nom) setNomEtablissement(nom);
        }
      } catch {
        /* pas bloquant : on n'invente pas de nom */
      }
    })();
    return () => { vivant = false; };
  }, []);

  // Compteur réel de notifications non lues (client_notifications.is_read).
  useEffect(() => {
    if (!supabase) return;
    let vivant = true;
    void (async () => {
      try {
        const { count } = await supabase!
          .from("client_notifications")
          .select("id", { count: "exact", head: true })
          .eq("is_read", false);
        if (vivant) setNbNotifications(typeof count === "number" ? count : 0);
      } catch {
        if (vivant) setNbNotifications(null);
      }
    })();
    return () => { vivant = false; };
  }, []);

  function defilerLignes(dy: number) {
    lignesRef.current?.scrollBy({ top: dy, behavior: "smooth" });
  }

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

  // Photo réelle par produit (cartes catalogue + lignes du panier).
  const imagesProduits = useMemo(() => {
    const m = new Map<string, string | null>();
    for (const p of catalogue.produits) m.set(p.id, p.image ?? null);
    return m;
  }, [catalogue.produits]);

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
  const modeEstEspeces = modeEffectif === "especes";
  const modeEstCarte = modeEffectif === "visa" || modeEffectif === "mastercard";
  const modeEstCheque = modeEffectif === "cheque";
  const modeEstVirement = modeEffectif === "virement";
  const modeEstCredit = modeEffectif === "credit" || modeEffectif === "avoir";

  // Saisie en cours (espèces) : montant reçu saisi au clavier.
  // La monnaie à rendre est calculée et affichée AVANT de cliquer sur
  // « Encaisser la Vente » ; reste à payer = 0 quand le montant reçu suffit.
  const saisieEspecesCent = modeEstEspeces ? montantCent : 0;
  const monnaieSaisieCent = Math.max(0, saisieEspecesCent - resteACouvrir);
  const resteApresSaisieCent =
    saisieEspecesCent > 0
      ? Math.max(0, resteACouvrir - saisieEspecesCent)
      : resteACouvrir;

  // Conditions propres au mode sélectionné (une seule fois, pas de doublon).
  const prerequisModeOk =
    resteACouvrir === 0
      ? true
      : modeEstCheque
        ? cheque.numero.trim().length > 0 && cheque.banque.trim().length > 0 && !cheque.photoUploading
        : modeEstVirement
          ? refVirement.trim().length > 0
          : modeEffectif === "credit"
            ? !!panier.client && (estGestionnaire || permPosEdit)
            : modeEffectif === "avoir"
              ? !!panier.client
              : true;

  // Espèces : montant reçu vide = montant exact ; sinon il doit couvrir le reste.
  const montantEspecesOk =
    !modeEstEspeces || resteACouvrir === 0 || montantCent === 0 || montantCent >= resteACouvrir;

  const peutEncaisser =
    panier.lignes.length > 0 && prerequisModeOk && montantEspecesOk;

  function construireReglementMode(
    montantDuCent: number,
    mode: ModePaiement,
  ): Reglement | null {
    if (montantDuCent <= 0) return null;
    const r: Reglement = { mode, montantCent: montantDuCent };
    if (mode === "cheque") {
      r.cheque = {
        numero: cheque.numero.trim(),
        banque: cheque.banque.trim(),
        date: cheque.date || dateLocaleIso(),
        echeance: cheque.echeance,
        statut: cheque.statut,
        serie: cheque.serie.trim() || undefined,
        titulaire: cheque.titulaire.trim() || undefined,
        beneficiaire: cheque.beneficiaire?.trim() || panier.client?.nomComplet || "",
        depotPrevu: cheque.depotPrevu || undefined,
        observations: cheque.observations.trim() || undefined,
        photoStorageBucket: cheque.photoStorageBucket || undefined,
        photoStoragePath: cheque.photoStoragePath || undefined,
        photoCapturedAt: cheque.photoCapturedAt || undefined,
        sourceLecture: cheque.sourceLecture,
      };
    }
    if (mode === "visa" || mode === "mastercard") {
      r.carte = { referenceTpe: refTpe.trim(), confirme: false };
    }
    if (mode === "virement") r.virement = { reference: refVirement.trim(), confirme: false };
    return r;
  }

  /** Encaissement unifié : ajoute le règlement du mode courant puis valide. */
  function encaisser(document: "ticket" | "facture" = "ticket") {
    if (!peutEncaisser) return;
    let regs = reglements;
    if (resteACouvrir > 0 && modeEffectif !== "credit") {
      // Espèces : on enregistre le montant reçu (le moteur calcule la monnaie
      // et n'envoie au serveur que le dû). Autres modes : le reste exact.
      // Crédit : aucun règlement encaissé n'est envoyé — la vente part en
      // statut ouvert (open) et son montant devient la dette du client.
      const montantDuCent =
        modeEstEspeces && montantCent > 0 ? montantCent : resteACouvrir;
      const r = construireReglementMode(montantDuCent, modeEffectif);
      if (r) regs = [...reglements, r];
    }
    void valider(document, regs);
  }

  async function valider(
    document: "ticket" | "facture" = "ticket",
    reglementsSupp?: Reglement[],
  ) {
    const regs = reglementsSupp ?? reglements;
    const dejaCouvertLocal = regs.reduce((s, r) => s + r.montantCent, 0);
    const resteLocal = Math.max(0, totaux.ttcCent - dejaCouvertLocal);
    const creditVente = modeEffectif === "credit" && resteLocal > 0;
    const peutValiderLocal =
      panier.lignes.length > 0 &&
      (resteLocal === 0 ||
        (regs.length === 0 && panier.client && (estGestionnaire || permPosEdit)));
    if (!peutValiderLocal) return;
    if (interventionCtx?.id) {
      if (interventionBusy) return;
      setInterventionBusy(true);
      setInterventionErreur(null);
      const ref = `INTPOS-${new Date().toISOString().slice(0,10).replace(/-/g,'')}-${Date.now().toString().slice(-6)}`;
      const regsPourPaiement: Reglement[] =
        regs.length > 0
          ? regs
          : creditVente
            ? []
            : [{ mode: "especes", montantCent: totaux.ttcCent }];
      const paymentsPayload = regsPourPaiement.map(r => ({
        method: r.mode === 'especes' ? 'cash' : r.mode === 'visa' || r.mode === 'mastercard' ? 'card' : r.mode === 'virement' ? 'transfer' : r.mode === 'cheque' ? 'cheque' : r.mode === 'credit' ? 'credit' : r.mode === 'mobile' ? 'mobile' : 'cash',
        amount: Number((r.montantCent/100).toFixed(2)),
        // CHÈQUES MÉGA PRO : le détail complet du chèque (photo privée
        // incluse) est transmis à la RPC atomique 0053 — l'encaissement
        // n'est validé que si le chèque central est créé dans la même
        // transaction serveur.
        ...(r.mode === 'cheque' && r.cheque ? {
          status: r.cheque.statut === 'encaisse' ? ('encaisse' as const) : ('en_attente' as const),
          cheque: r.cheque,
        } : {}),
      }));
      const ticketSnapshot: TicketTermine = {
        reference: ref,
        venteId: undefined,
        statut: creditVente ? (regsPourPaiement.length > 0 ? "partial" : "opened") : "paid",
        date: new Date().toISOString(),
        lignes: [...panier.lignes],
        totaux: { ...totaux },
        reglements: [...regsPourPaiement],
        client: panier.client ? { ...panier.client } : null,
        vehicule: panier.vehicule ? { ...panier.vehicule } : null,
      };
      try {
        const res = await checkoutIntervention(interventionCtx.id, ref, paymentsPayload);
        if (!res.ok) throw new Error((res as { message?: string; error?: string }).message || (res as { message?: string; error?: string }).error || 'Encaissement intervention refusé');
        if (creditVente) {
          const clientCreditId = interventionCtx.clientId ?? panier.client?.id;
          if (clientCreditId) await recalculerSoldeClient(clientCreditId);
        }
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
              const estId = (profilData as Array<{ establishment_id?: string }> | null)?.[0]?.establishment_id;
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
        setInterventionTicket({ ...ticketSnapshot, venteId: res.sale_id ?? undefined, reference: ref });
        if (document === 'facture') {
          setInterventionFacture({ numero: factureNumero, erreur: factureErreur });
        } else {
          setInterventionFacture(null);
        }
        vider();
        setReglements([]);
        setMontant("");
        setRefTpe("");
        setRefVirement("");
        if (creditVente) void rechargerClients();
        setInterventionCtx(null);
        return;
      } catch (e: unknown) {
        setInterventionErreur(e instanceof Error ? e.message : "Erreur encaissement intervention");
        return;
      } finally {
        setInterventionBusy(false);
      }
    }
        const ticket = await validerVenteCourante(dejaCouvertLocal, regs, document);
        if (ticket) {
          setMontant("");
          setRefTpe("");
          setRefVirement("");
          const photoUtilisee = cheque.photoStoragePath && regs.some((r) => r.cheque?.photoStoragePath === cheque.photoStoragePath);
          if (photoUtilisee) {
            if (cheque.photoPreviewUrl) URL.revokeObjectURL(cheque.photoPreviewUrl);
            setCheque((prev) => ({
              ...prev,
              photoFile: null,
              photoPreviewUrl: null,
              photoStorageBucket: "",
              photoStoragePath: "",
              photoCapturedAt: "",
            }));
          }
          if (ticket.statut !== "paid") {
            void rechargerClients();
          }
        }
  }

  // Raccourci clavier F9 — « Encaisser la Vente (F9) » (garde métier inchangée).
  const validerRef = useRef<typeof valider | null>(null);
  useEffect(() => {
    validerRef.current = valider;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "F9") return;
      e.preventDefault();
      const v = validerRef.current;
      if (v) void v("ticket");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // ---- ventes suspendues (mise en attente / reprise) ---------------------
  function suspendreVente() {
    if (panier.lignes.length === 0) return;
    const vente: VenteSuspendue = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      date: new Date().toISOString(),
      panier,
      reglements,
    };
    const next = [...ventesSuspendues, vente];
    setVentesSuspendues(next);
    sauvegarderVentesSuspendues(next);
    // Encaissement NON validé : on vide seulement le panier courant pour
    // servir une autre vente ; la vente suspendue reste en attente.
    vider();
    setMontant("");
    setRemisePct("0");
    setMainOeuvreMontant("");
    setMainOeuvreFeedback(null);
  }

  function reprendreVente() {
    if (ventesSuspendues.length === 0) return;
    const vente = ventesSuspendues[ventesSuspendues.length - 1];
    const next = ventesSuspendues.slice(0, -1);
    setVentesSuspendues(next);
    sauvegarderVentesSuspendues(next);
    setPanier(vente.panier);
    setReglements(vente.reglements ?? []);
    setRemisePct(String(vente.panier.remiseGlobale?.pourcent ?? 0));
    setMontant("");
    if (vente.panier.client) void choisirClient(vente.panier.client);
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
    <section data-testid="pos-cart" className="pos-cart-panel flex min-h-0 w-full flex-1 flex-col overflow-hidden p-2">
      {/* En-tête compact : titre, nombre d'articles, total, réduire/agrandir */}
      <div className="mb-1 flex shrink-0 items-center justify-between gap-2">
        <h2 className="flex min-w-0 items-center gap-1.5 text-sm font-extrabold text-[#F2F7F3]">
          <span aria-hidden className="text-[#F2D58A]">🛒</span>
          <span className="truncate">Panier de Vente</span>
          <span className="shrink-0 rounded-full bg-[#31ffb0]/15 px-1.5 py-0.5 text-[10px] font-black text-[#8dffce]">
            {nbArticles} article{nbArticles > 1 ? "s" : ""}
          </span>
          <span className="pos-price shrink-0 text-sm font-black sm:text-base">{afMAD(totaux.ttcCent)}</span>
        </h2>
        <button
          type="button"
          onClick={() => setPanierReduit((v) => !v)}
          aria-label={panierReduit ? "Agrandir le panier" : "Réduire le panneau panier"}
          title={panierReduit ? "Agrandir le panier" : "Réduire le panneau panier"}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#31ffb0]/25 bg-black/30 text-[10px] font-bold text-[#D9F4E7]"
        >
          {panierReduit ? "◀" : "▶"}
        </button>
      </div>

      <div className="mb-1 flex shrink-0 items-center gap-1.5">
        <ComboRecherche
          className="pos-client-combo min-w-0 flex-1"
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
          className="neon-btn-gold h-9 w-9 shrink-0 px-0 text-base"
        >
          ＋
        </button>
      </div>
      {panier.client && (
        <p className="mb-1 shrink-0 truncate text-[11px] text-[#8dffce]">👤 {panier.client.nomComplet}</p>
      )}
      {panier.client && (
        <button
          type="button"
          onClick={() => setCreditsEnAttenteOuvert(true)}
          data-testid="pos-credits-en-attente"
          className="mb-1 min-h-9 w-full shrink-0 rounded-lg border border-[#D6B66F]/40 bg-[#D6B66F]/10 px-2 py-1.5 text-[11px] font-bold text-[#F2D58A]"
        >
          💳 Crédits clients en attente
        </button>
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
        <>
          {/* Défilement vertical indépendant (barre visible + flèches ▲▼) —
              les totaux et les boutons restent FIXES quel que soit le nombre de lignes. */}
          <div className="flex min-h-0 flex-1 gap-1">
            <div
              ref={lignesRef}
              data-testid="cart-items"
              className="pos-lignes min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden pr-1"
            >
              <ul className="flex w-full min-w-0 flex-col gap-1">
                {panier.lignes.map((l) => {
                  const totalLigne = Math.round(l.quantite * l.prixUnitaireCent);
                  const image = l.productId ? imagesProduits.get(l.productId) ?? null : null;
                  return (
                    <li
                      key={l.id}
                      className={`pos-cart-line flex w-full items-center gap-1.5 rounded-lg border px-2 py-1 ${
                        l.mainOeuvre
                          ? "border-[#F2D58A]/35 bg-[#F2D58A]/5"
                          : "border-white/5 bg-black/25"
                      }`}
                    >
                      <span
                        aria-hidden
                        className="relative flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[#31ffb0]/20 bg-black/40 text-sm"
                      >
                        {image ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={image}
                            alt=""
                            loading="lazy"
                            onError={(e) => { e.currentTarget.style.display = "none"; }}
                            className="absolute inset-0 h-full w-full object-cover"
                          />
                        ) : (
                          <span>{l.mainOeuvre ? "🔧" : "📦"}</span>
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[11px] font-bold leading-tight text-[#F2F7F3]" title={l.libelle}>{l.libelle}</p>
                        <div className="mt-0.5 flex items-center gap-1.5">
                          <span className="shrink-0 text-[9px] font-semibold text-[#A7B7A8]">
                            {afMAD(l.prixUnitaireCent)}
                          </span>
                          {!l.mainOeuvre && (
                            <span className="flex items-center gap-0.5">
                              <button
                                type="button"
                                onClick={() =>
                                  l.quantite <= 1 ? op.supprimerLigne(l.id) : op.majQuantite(l.id, l.quantite - 1)
                                }
                                aria-label={`Diminuer ${l.libelle}`}
                                className="pos-qty-btn flex items-center justify-center rounded-md border border-[#31ffb0]/25 bg-black/40 text-xs font-bold text-[#D9F4E7]"
                              >
                                −
                              </button>
                              <span className="w-5 text-center text-[11px] font-extrabold text-[#F2F7F3]">{l.quantite}</span>
                              <button
                                type="button"
                                onClick={() => op.majQuantite(l.id, l.quantite + 1)}
                                aria-label={`Augmenter ${l.libelle}`}
                                className="pos-qty-btn flex items-center justify-center rounded-md border border-[#31ffb0]/25 bg-black/40 text-xs font-bold text-[#D9F4E7]"
                              >
                                +
                              </button>
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-0">
                        <span className="pos-price text-[11px] font-extrabold leading-tight">{afMAD(totalLigne)}</span>
                        <button
                          type="button"
                          onClick={() => op.supprimerLigne(l.id)}
                          aria-label={`Retirer ${l.libelle}`}
                          title={`Retirer ${l.libelle}`}
                          className="pos-del-btn flex items-center justify-center rounded-full bg-[#C66A68] text-[10px] font-black text-white"
                        >
                          −
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
            <div className="flex shrink-0 flex-col justify-center gap-1" role="group" aria-label="Défilement vertical du panier">
              <button
                type="button"
                onClick={() => defilerLignes(-220)}
                aria-label="Faire défiler le panier vers le haut"
                title="Défiler vers le haut"
                className="pos-fleche"
              >
                ▲
              </button>
              <button
                type="button"
                onClick={() => defilerLignes(220)}
                aria-label="Faire défiler le panier vers le bas"
                title="Défiler vers le bas"
                className="pos-fleche"
              >
                ▼
              </button>
            </div>
          </div>
        </>
      )}

      <dl data-testid="cart-totals" className="mt-1 shrink-0 space-y-px border-t border-[#31ffb0]/15 pt-1 text-[10px] leading-tight">
        <div className="flex items-center justify-between gap-2 text-[#CDE6DA]">
          <dt>Sous-total HT produits</dt>
          <dd className="font-bold text-[#F2F7F3]">{afMAD(produitsBrutCent)}</dd>
        </div>
        <div className="flex items-center justify-between gap-2 text-[#CDE6DA]">
          <dt>Remise</dt>
          <dd className="flex items-center gap-1">
            {totaux.remiseTotalCent > 0 && (
              <span className="mr-0.5 font-bold text-[#F2D58A]">−{afMAD(totaux.remiseTotalCent)}</span>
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
              className="h-10 w-24 rounded-lg border border-[#31ffb0]/30 bg-black/40 px-2 text-right text-[11px] font-extrabold text-[#F2F7F3] outline-none"
            />
            <span>%</span>
            <button
              type="button"
              disabled={!estGestionnaire && !permPosEdit}
              onClick={() =>
                op.majRemiseGlobale({ pourcent: Number(remisePct) || 0, montantCent: panier.remiseGlobale.montantCent })
              }
              className="h-10 rounded-lg border border-[#31ffb0]/30 bg-[#31ffb0]/10 px-2.5 text-[10px] font-bold text-[#D9F4E7] disabled:opacity-40"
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
        <div className="pos-total-ttc flex items-center justify-between rounded-lg px-2.5 py-1 text-base">
          <dt className="font-extrabold">Total TTC</dt>
          <dd className="font-black">{afMAD(totaux.ttcCent)}</dd>
        </div>
      </dl>

      <div data-testid="pos-payment" className="mt-1 shrink-0">
        {(reglements.length > 0 || monnaie > 0) && (
          <div className="mb-1 flex items-center justify-between gap-2">
            <span className="text-[9px] font-bold uppercase tracking-wide text-[#A7B7A8]">Moyens de paiement</span>
            <span className="text-[10px] font-bold text-[#A7B7A8]">
              {monnaie > 0 ? "Monnaie à rendre" : "Reste à payer"} :{" "}
              <span className={monnaie > 0 ? "text-[#8dffce]" : "text-[#F2D58A]"}>
                {afMAD(monnaie > 0 ? monnaie : resteACouvrir)}
              </span>
            </span>
          </div>
        )}
        {/* Barre des modes : un clic SÉLECTIONNE le mode (aucune modale
            dupliquée). Tout l'encaissement se fait ci-dessous, une seule fois. */}
        <div className="pos-pay-rail grid grid-cols-7 gap-0.5" role="group" aria-label="Moyens de paiement">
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
                  if (m.cle === "cheque") setChequeModalOuvert(true);
                  // La saisie clavier ne concerne que les espèces (montant reçu).
                  if (m.cle !== "especes") setMontant("");
                }}
                aria-pressed={actif}
                title={m.label}
                className={`pos-pay-btn flex min-h-[2.35rem] flex-col items-center justify-center gap-0.5 rounded-lg px-0 text-[9px] font-bold leading-none ${
                  actif
                    ? "border-[#31ffb0]/60 bg-[#31ffb0]/20 text-white"
                    : "border-[#31ffb0]/20 bg-black/30 text-[#CDE6DA]"
                }`}
              >
                <IconePaiement mode={m.cle} className="h-4 w-4 shrink-0" />
                <span className="max-w-full truncate">{m.label}</span>
              </button>
            );
          })}
        </div>

        {reglements.length > 0 && (
          <ul className="mt-1.5 max-h-24 space-y-1 overflow-y-auto text-[10px]" aria-label="Règlements ajoutés">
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
                  className="flex h-8 w-8 items-center justify-center text-[#F0A8A4]"
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
        )}

        {/* Espèces : reste à payer et monnaie à rendre calculés en direct
            pendant la saisie, AVANT de cliquer sur « Encaisser la Vente ». */}
        {modeEstEspeces && (
          <div className="mt-1 flex shrink-0 items-stretch gap-1 text-[10px]" aria-live="polite" data-testid="pos-cash-summary">
            <div className="flex flex-1 items-center justify-between gap-1 rounded-lg border border-[#31ffb0]/20 bg-black/35 px-2 py-1">
              <span className="text-[#A7B7A8]">Reste à payer</span>
              <span className={`font-black ${resteApresSaisieCent > 0 ? "text-[#F2D58A]" : "text-[#8dffce]"}`}>
                {afMAD(resteApresSaisieCent)}
              </span>
            </div>
            <div
              data-testid="pos-change"
              className={`flex flex-1 items-center justify-between gap-1 rounded-lg border px-2 py-1 ${
                monnaieSaisieCent > 0
                  ? "border-[#31ffb0]/50 bg-[#31ffb0]/15"
                  : "border-[#31ffb0]/15 bg-black/25"
              }`}
            >
              <span className={monnaieSaisieCent > 0 ? "font-bold text-[#8dffce]" : "text-[#A7B7A8]"}>
                Monnaie à rendre
              </span>
              <span className={`font-black ${monnaieSaisieCent > 0 ? "text-[#8dffce]" : "text-[#A7B7A8]"}`}>
                {afMAD(monnaieSaisieCent)}
              </span>
            </div>
          </div>
        )}
      </div>

      <div className="mt-1 grid shrink-0 grid-cols-4 gap-1">
        <button
          type="button"
          onClick={() => setConfirmation("vider")}
          aria-label="Vider le panier"
          title="Vider le panier"
          className="flex min-h-9 items-center justify-center gap-1 rounded-xl border border-[#31ffb0]/25 bg-black/40 px-1 text-[10px] font-bold text-[#CDE6DA]"
        >
          <span aria-hidden className="text-sm">🗑</span>
          Vider
        </button>
        <button
          type="button"
          disabled={!peutEncaisser}
          onClick={() => encaisser("ticket")}
          aria-label="Imprimer le ticket"
          title={peutEncaisser ? "Encaisser la vente et imprimer le ticket" : "Saisissez le montant ou choisissez un client"}
          className="flex min-h-9 items-center justify-center gap-1 rounded-xl border border-[#3b82f6]/50 bg-[#2563eb] px-1 text-[10px] font-bold text-white disabled:opacity-40"
        >
          <span aria-hidden className="text-sm">🖨</span>
          Ticket
        </button>
        <button
          type="button"
          disabled={!peutEncaisser}
          onClick={() => encaisser("facture")}
          aria-label="Générer la facture"
          title={peutEncaisser ? "Encaisser la vente et générer la facture" : "Saisissez le montant ou choisissez un client"}
          className="flex min-h-9 items-center justify-center gap-1 rounded-xl border border-[#a855f7]/50 bg-[#7c3aed] px-1 text-[10px] font-bold text-white disabled:opacity-40"
        >
          <span aria-hidden className="text-sm">🧾</span>
          Facture
        </button>
        <button
          type="button"
          disabled={panier.lignes.length === 0 && ventesSuspendues.length === 0}
          onClick={() => {
            if (panier.lignes.length > 0) suspendreVente();
            else reprendreVente();
          }}
          aria-label={
            panier.lignes.length > 0
              ? "Suspendre la vente en cours"
              : `Reprendre une vente suspendue (${ventesSuspendues.length})`
          }
          title={
            panier.lignes.length > 0
              ? "Suspendre la vente (encaissement en attente, reprise possible)"
              : ventesSuspendues.length > 0
                ? `Reprendre la dernière vente suspendue (${ventesSuspendues.length})`
                : "Aucune vente à suspendre ou reprendre"
          }
          className={`flex min-h-9 items-center justify-center gap-1 rounded-xl border px-1 text-[10px] font-bold transition-colors disabled:opacity-40 ${
            panier.lignes.length > 0
              ? "border-[#F2D58A]/55 bg-[#F2D58A]/15 text-[#F2D58A] hover:bg-[#F2D58A]/25"
              : ventesSuspendues.length > 0
                ? "border-[#31ffb0]/55 bg-[#31ffb0]/15 text-[#8dffce] hover:bg-[#31ffb0]/25"
                : "border-[#F2D58A]/35 bg-[#F2D58A]/10 text-[#F2D58A]"
          }`}
        >
          <span aria-hidden className="text-sm">
            {panier.lignes.length > 0 ? "⏸" : "▶"}
          </span>
          {panier.lignes.length > 0
            ? "Suspendre"
            : ventesSuspendues.length > 0
              ? `Reprendre (${ventesSuspendues.length})`
              : "Suspendre"}
        </button>
      </div>

      {/* Panneau du mode sélectionné + bouton « Encaisser la Vente ».
          Un seul flux : le mode choisit le panneau, le clavier (espèces) ou
          le panneau du mode donne le montant, ce bouton valide une seule fois. */}
      <div className="mt-1 grid shrink-0 grid-cols-[1.5fr_1fr] gap-1.5">
        {modeEstEspeces ? (
          <NumericKeypad value={montant} onChange={setMontant} />
        ) : modeEstCarte ? (
          <div className="flex flex-col gap-1 rounded-xl border border-[#31ffb0]/25 bg-black/35 p-1.5">
            <div className="grid grid-cols-2 gap-1" role="group" aria-label="Type de carte">
              {(["visa", "mastercard"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => { setCarteType(t); setModeChoisi(t); }}
                  aria-pressed={carteType === t}
                  className={`min-h-11 rounded-lg border text-xs font-bold transition-colors ${
                    carteType === t
                      ? "border-[#31ffb0]/60 bg-[#31ffb0]/20 text-white"
                      : "border-[#31ffb0]/20 bg-black/30 text-[#A7B7A8]"
                  }`}
                >
                  {t === "visa" ? "Visa" : "Mastercard"}
                </button>
              ))}
            </div>
            <div
              className="rounded-lg border border-[#31ffb0]/40 bg-[#04120c] px-2 py-1.5 text-center"
              aria-live="polite"
              data-testid="pos-tpe"
            >
              <p className="text-[8px] font-bold uppercase tracking-widest text-[#A7B7A8]">
                Montant affiché sur le TPE
              </p>
              <p className="pos-price text-lg font-black leading-tight text-[#8dffce]">
                {afMAD(resteACouvrir)}
              </p>
            </div>
            <input
              value={refTpe}
              onChange={(e) => setRefTpe(e.target.value)}
              placeholder="Référence TPE (optionnel)"
              aria-label="Référence TPE"
              className="min-h-11 w-full rounded-lg border border-[#31ffb0]/25 bg-black/40 px-2 text-xs text-[#F2F7F3] outline-none placeholder:text-[#8da298]"
            />
          </div>
        ) : modeEstCheque ? (
          <div className="flex flex-col gap-1 rounded-xl border border-[#31ffb0]/25 bg-black/35 p-1.5">
            <div className="grid grid-cols-2 gap-1 text-[10px] text-[#A7B7A8]">
              <div className="rounded-lg border border-[#31ffb0]/15 bg-black/30 px-2 py-1.5">
                <p className="font-bold text-[#D9F4E7]">Banque</p>
                <p className="truncate text-[#F2F7F3]">{cheque.banque || "—"}</p>
              </div>
              <div className="rounded-lg border border-[#31ffb0]/15 bg-black/30 px-2 py-1.5">
                <p className="font-bold text-[#D9F4E7]">N° chèque</p>
                <p className="truncate text-[#F2F7F3]">{cheque.numero || "—"}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setChequeModalOuvert(true)}
              className="min-h-11 rounded-lg border border-[#F2D58A]/45 bg-[#F2D58A]/10 px-2 text-xs font-bold text-[#F2D58A]"
            >
              {cheque.numero && cheque.banque ? "Modifier les détails du chèque" : "Renseigner le chèque (photo / détails)"}
            </button>
            <p className="text-[9px] font-bold leading-tight text-[#F2D58A]">
              Montant automatique : {afMAD(resteACouvrir)} · chèque = encaissement différé.
            </p>

            {chequeModalOuvert && (
              <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/70 p-2 sm:items-center" role="dialog" aria-modal="true" aria-label="Détails du chèque">
                <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[#31ffb0]/25 bg-[#0a1f18] p-4 shadow-2xl">
                  <div className="mb-3 flex items-start justify-between gap-3">
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#8da298]">Paiement par chèque</p>
                      <h3 className="text-base font-black text-[#F2F7F3]">Détails du chèque</h3>
                      <p className="mt-1 text-xs text-[#A7B7A8]">Montant du paiement : <span className="font-bold text-[#8dffce]">{afMAD(resteACouvrir)}</span></p>
                    </div>
                    <button type="button" onClick={() => setChequeModalOuvert(false)} aria-label="Fermer" className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#31ffb0]/20 bg-black/30 text-lg text-[#D9F4E7]">×</button>
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <label className="form-field">
                      <span>Banque *</span>
                      <select className="champ" value={cheque.banque} onChange={(e) => setCheque({ ...cheque, banque: e.target.value })}>
                        <option value="">Sélectionner une banque</option>
                        {!BANQUES_MAROC.some((b) => b.nom === cheque.banque) && cheque.banque ? <option value={cheque.banque}>{cheque.banque} (valeur existante)</option> : null}
                        {banquePourSelect().map((g) => (
                          <optgroup key={g.categorie} label={g.label}>
                            {g.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                          </optgroup>
                        ))}
                      </select>
                    </label>
                    <label className="form-field"><span>Numéro de chèque *</span><input className="champ" value={cheque.numero} onChange={(e) => setCheque({ ...cheque, numero: e.target.value })} placeholder="N° chèque" /></label>
                    <label className="form-field"><span>Série (si distincte)</span><input className="champ" value={cheque.serie} onChange={(e) => setCheque({ ...cheque, serie: e.target.value })} placeholder="Série" /></label>
                    <label className="form-field"><span>Titulaire / émetteur</span><input className="champ" value={cheque.titulaire} onChange={(e) => setCheque({ ...cheque, titulaire: e.target.value })} placeholder="Titulaire" /></label>
                    <label className="form-field"><span>Bénéficiaire</span><input className="champ" value={cheque.beneficiaire} onChange={(e) => setCheque({ ...cheque, beneficiaire: e.target.value })} placeholder={panier.client?.nomComplet || "Bénéficiaire"} /></label>
                    <label className="form-field"><span>Montant (MAD)</span><input className="champ" readOnly value={(resteACouvrir / 100).toFixed(2)} /></label>
                    <ChampDateFr label="Date d'émission" value={cheque.date} onChange={(iso) => setCheque({ ...cheque, date: iso })} />
                    {/* Cohérence : une échéance antérieure à l'émission est impossible. */}
                    <ChampDateFr label="Date d'échéance" value={cheque.echeance} onChange={(iso) => setCheque({ ...cheque, echeance: iso })} min={cheque.date || undefined} />
                    <ChampDateFr label="Date prévue de dépôt" value={cheque.depotPrevu} onChange={(iso) => setCheque({ ...cheque, depotPrevu: iso })} />
                    <label className="form-field"><span>Statut initial</span>
                      <select className="champ" value={cheque.statut} onChange={(e) => setCheque({ ...cheque, statut: e.target.value as typeof cheque.statut })}>
                        <option value="en_attente">En attente / en crédit</option>
                        <option value="recu">Reçu</option>
                        <option value="a_deposer">À déposer</option>
                        <option value="encaisse">Encaissé (confirmé)</option>
                      </select>
                    </label>
                    <label className="form-field sm:col-span-2"><span>Observations</span><input className="champ" value={cheque.observations} onChange={(e) => setCheque({ ...cheque, observations: e.target.value })} placeholder="Observation (optionnel)" /></label>
                  </div>

                  <div className="mt-3 rounded-xl border border-[#31ffb0]/15 bg-black/20 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-[#F2F7F3]">Photo du chèque</p>
                        <p className="text-[11px] text-[#A7B7A8]">Une seule capture : la photo est conservée. La reconnaissance automatique n’est activée que si un lecteur compatible est configuré ; vérification humaine obligatoire.</p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <label className="btn-sec inline-flex min-h-11 cursor-pointer items-center px-3 text-xs font-bold">
                          Photographier / Importer
                          <input
                            type="file"
                            accept="image/*"
                            capture="environment"
                            className="sr-only"
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              e.target.value = "";
                              if (!file) return;
                              setChequePhotoErreur(null);
                              setChequeAnalyseInfo(null);
                              try {
                                assertChequePhotoFile(file);
                                setCheque((prev) => ({ ...prev, photoUploading: true }));
                                if (!supabase) throw new Error("Supabase non configuré.");
                                const { data: profileRows } = await supabase.rpc("get_my_profile");
                                const establishmentId = (profileRows as { establishment_id?: string }[] | null)?.[0]?.establishment_id;
                                if (!establishmentId) throw new Error("Établissement introuvable pour le stockage privé de la photo.");
                                const uploaded = await uploadChequePhoto(file, establishmentId);
                                const oldPath = cheque.photoStoragePath;
                                const oldBucket = cheque.photoStorageBucket;
                                if (oldPath) void deleteChequePhoto(oldPath, oldBucket || uploaded.bucket);
                                if (cheque.photoPreviewUrl) URL.revokeObjectURL(cheque.photoPreviewUrl);
                                const preview = URL.createObjectURL(file);
                                setCheque((prev) => {
                                  return {
                                    ...prev,
                                    photoFile: file,
                                    photoPreviewUrl: preview,
                                    photoStorageBucket: uploaded.bucket,
                                    photoStoragePath: uploaded.storagePath,
                                    photoCapturedAt: uploaded.capturedAt,
                                    photoUploading: false,
                                    sourceLecture: "camera",
                                  };
                                });
                                setChequeAnalyseInfo("Photo enregistrée dans le stockage privé (bucket cheque-docs). Aucun lecteur de chèques marocains certifié n’est configuré dans cette version : vérifiez et complétez les champs manuellement avant validation.");
                              } catch (err) {
                                setCheque((prev) => ({ ...prev, photoUploading: false }));
                                setChequePhotoErreur(err instanceof Error ? err.message : "Capture photo impossible.");
                              }
                            }}
                          />
                        </label>
                        {cheque.photoUploading ? <span className="text-[11px] text-[#F2D58A]">Envoi photo…</span> : null}
                        {cheque.photoPreviewUrl || cheque.photoStoragePath ? (
                          <button type="button" className="btn-sec min-h-11 px-3 text-xs font-bold" onClick={() => {
                            const path = cheque.photoStoragePath;
                            const bucket = cheque.photoStorageBucket;
                            if (path) void deleteChequePhoto(path, bucket);
                            if (cheque.photoPreviewUrl) URL.revokeObjectURL(cheque.photoPreviewUrl);
                            setCheque((prev) => ({ ...prev, photoFile: null, photoPreviewUrl: null, photoStorageBucket: "", photoStoragePath: "", photoCapturedAt: "", sourceLecture: "manuel" }));
                            setChequeAnalyseInfo(null);
                          }}>Retirer la photo</button>
                        ) : null}
                      </div>
                    </div>
                    {chequePhotoErreur ? <p role="alert" className="mt-2 text-xs text-[#F0A8A4]">{chequePhotoErreur}</p> : null}
                    {chequeAnalyseInfo ? <p role="status" className="mt-2 text-xs text-[#F2D58A]">{chequeAnalyseInfo}</p> : null}
                    {cheque.photoPreviewUrl ? (
                      <div className="mt-3 overflow-hidden rounded-xl border border-[#31ffb0]/15 bg-black/30">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={cheque.photoPreviewUrl} alt="Photo du chèque capturée" className="max-h-56 w-full object-contain" />
                      </div>
                    ) : (
                      <p className="mt-2 text-xs text-[#8DA298]">Aucune photo jointe. La saisie manuelle reste possible.</p>
                    )}
                  </div>

                  <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
                    <button type="button" className="btn-sec min-h-11 px-4 text-sm" onClick={() => setChequeModalOuvert(false)}>Fermer</button>
                    <button type="button" className="btn-or min-h-11 px-4 text-sm" onClick={() => setChequeModalOuvert(false)}>Valider les détails</button>
                  </div>
                  <p className="mt-2 text-[10px] text-[#8DA298]">La validation enregistre les informations dans le paiement chèque du POS. La photo est conservée dans le stockage privé cheque-docs ; aucune donnée n’est envoyée à un service externe de reconnaissance.</p>
                </div>
              </div>
            )}
          </div>
        ) : modeEstVirement ? (
          <div className="flex flex-col justify-center gap-1 rounded-xl border border-[#31ffb0]/25 bg-black/35 p-1.5">
            <input
              value={refVirement}
              onChange={(e) => setRefVirement(e.target.value)}
              placeholder="Référence du virement *"
              aria-label="Référence du virement"
              className="min-h-11 w-full rounded-lg border border-[#31ffb0]/25 bg-black/40 px-2 text-xs text-[#F2F7F3] outline-none placeholder:text-[#8da298]"
            />
            <p className="text-center text-[10px] font-bold text-[#A7B7A8]">
              Montant à encaisser : <span className="text-[#8dffce]">{afMAD(resteACouvrir)}</span>
            </p>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center gap-1 rounded-xl border border-[#31ffb0]/25 bg-black/35 px-2 py-2 text-center">
            <IconePaiement mode={modeEffectif} className="h-6 w-6 text-[#8dffce]" />
            {modeEffectif === "credit" ? (
              <>
                <p className="text-xs font-black text-[#F2F7F3]">Crédit client</p>
                <p className="text-[10px] text-[#A7B7A8]">Montant porté au compte</p>
                <p className="pos-price text-lg font-black leading-tight text-[#8dffce]">{afMAD(resteACouvrir)}</p>
                {panier.client ? (
                  <p className="text-[9px] font-bold text-[#8dffce]">
                    👤 {panier.client.nomComplet} — ajouté à la fiche client
                  </p>
                ) : (
                  <p className="text-[9px] font-bold text-[#F2D58A]">Sélectionnez un client pour ce mode.</p>
                )}
              </>
            ) : (
              <>
                <p className="text-xs font-black text-[#F2F7F3]">{libelleModePaiement(modeEffectif)}</p>
                <p className="text-[10px] text-[#A7B7A8]">Montant à encaisser</p>
                <p className="pos-price text-lg font-black leading-tight text-[#8dffce]">{afMAD(resteACouvrir)}</p>
                {modeEstCredit && !panier.client && (
                  <p className="text-[9px] font-bold text-[#F2D58A]">Sélectionnez un client pour ce mode.</p>
                )}
              </>
            )}
          </div>
        )}
        <button
          type="button"
          disabled={!peutEncaisser}
          onClick={() => encaisser()}
          data-testid="pos-encaisser"
          aria-label={`Encaisser la vente en ${libelleModePaiement(modeEffectif)}`}
          title={`${panier.lignes.length} ligne${panier.lignes.length > 1 ? "s" : ""} · Encaisser ${afMAD(resteACouvrir)} en ${libelleModePaiement(modeEffectif)} et imprimer le ticket`}
          className="flex flex-col items-center justify-center gap-1 rounded-xl border border-[#31ffb0]/60 bg-[#0f5132] px-2 text-sm font-black text-[#8dffce] transition-colors hover:bg-[#146a42] disabled:opacity-40"
        >
          <span aria-hidden className="text-2xl">🖨</span>
          <span>Encaisser la Vente</span>
          <span className="text-[10px] font-bold text-[#A7B7A8]">(F9) · {afMAD(totaux.ttcCent)}</span>
        </button>
      </div>
      <p className="mt-1 text-center text-[10px] font-bold text-[#A7B7A8]" data-testid="pos-payment-hint">
        {modeEstEspeces ? (
          montant ? (
            <>
              Montant reçu : <span className="text-[#F2F7F3]">{montant} MAD</span>
              {monnaieSaisieCent > 0 && (
                <>
                  {" · "}Monnaie à rendre : <span className="text-[#8dffce]">{afMAD(monnaieSaisieCent)}</span>
                </>
              )}
            </>
          ) : (
            "Montant reçu — toucher pour saisir (vide = montant exact)"
          )
        ) : modeEstCarte ? (
          <>
            Montant affiché sur le TPE : <span className="text-[#8dffce]">{afMAD(resteACouvrir)}</span> · {carteType === "visa" ? "Visa" : "Mastercard"}
          </>
        ) : modeEffectif === "credit" ? (
          <>
            Crédit client : <span className="text-[#8dffce]">{afMAD(resteACouvrir)}</span> ·{" "}
            {panier.client ? `compte de ${panier.client.nomComplet}` : "client requis"}
          </>
        ) : (
          <>
            Montant à encaisser : <span className="text-[#8dffce]">{afMAD(resteACouvrir)}</span> · {libelleModePaiement(modeEffectif)}
          </>
        )}
      </p>
    </section>
  );

  return (
    <section
      aria-label="Point de Vente"
      className="maquette-pos pos-ecran flex w-full max-w-full flex-col gap-0 overflow-x-hidden pb-36 md:h-full md:min-h-0 md:overflow-hidden md:pb-36 xl:pb-0"
    >
      {/* ---- Barre supérieure unique du POS (touche la sidebar et le haut) --- */}
      <header className="sticky top-0 z-30 flex min-h-[70px] shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-x-0 border-t-0 border-b border-[#31ffb0]/20 bg-[#04120c]/85 px-3 py-2 shadow-[0_10px_30px_rgba(0,0,0,0.35)]">
        {/* Menu principal (tiroir shell) sur tablette / smartphone uniquement.
            Sur desktop, le menu latéral principal reste visible à gauche. */}
        <button
          type="button"
          onClick={() => window.dispatchEvent(new CustomEvent("auto-dyali:open-menu"))}
          aria-label="Ouvrir le menu principal"
          title="Ouvrir le menu principal"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#31ffb0]/20 bg-black/30 text-lg text-[#D9F4E7] lg:hidden"
        >
          ☰
        </button>
        <div className="flex min-w-0 items-center gap-2.5">
          <Logo compact className="shrink-0" />
          <div className="min-w-0 leading-tight">
            <p className="flex items-baseline gap-2">
              <span className="truncate text-sm font-black tracking-wide text-[#F2F7F3]">AUTO DYALI</span>
              <span className="truncate text-sm font-black tracking-wide text-[#31ffb0]">AUTO POS</span>
            </p>
            <p className="text-[9px] uppercase leading-tight tracking-[0.14em] text-[#A7B7A8]">Votre partenaire automobile de confiance</p>
          </div>
        </div>
        <div className="ml-auto flex items-center gap-1.5">
          {nomEtablissement && (
            <span
              className="hidden min-w-0 items-center gap-1.5 rounded-xl border border-[#31ffb0]/20 bg-black/30 px-2.5 py-1.5 text-[11px] font-bold text-[#D9F4E7] sm:flex"
              title={nomEtablissement}
            >
              <span aria-hidden>🏢</span>
              <span className="max-w-[10rem] truncate">{nomEtablissement}</span>
            </span>
          )}
          {whatsappAutorise && <BoutonWhatsAppIcone attention={attentionWhatsApp} />}
          <Link
            href="/tableau-de-bord/notifications"
            className="relative flex min-h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#31ffb0]/20 bg-black/30 text-base"
            aria-label={nbNotifications ? `Notifications (${nbNotifications} non lue${nbNotifications > 1 ? "s" : ""})` : "Notifications"}
            title="Notifications"
          >
            🔔
            {nbNotifications !== null && nbNotifications > 0 && (
              <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#C66A68] px-1 text-[9px] font-black text-white">
                {nbNotifications > 99 ? "99+" : nbNotifications}
              </span>
            )}
          </Link>
          <Link
            href="/tableau-de-bord/planning"
            className="flex min-h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#31ffb0]/20 bg-black/30 text-[#D9F4E7]"
            aria-label="Planning"
            title="Planning"
          >
            <Icone nom="planning" taille={20} />
          </Link>
          <div className="relative">
            <button
              type="button"
              onClick={() => setMenuCompteOuvert((v) => !v)}
              aria-expanded={menuCompteOuvert}
              aria-haspopup="menu"
              aria-label={`Mon compte — ${profil?.fullName || "Utilisateur"}`}
              title={profil?.fullName || "Utilisateur"}
              className="flex min-h-10 items-center gap-1.5 rounded-xl border border-[#31ffb0]/20 bg-black/30 px-2.5 text-[11px] font-bold text-[#F2F7F3]"
            >
              <span aria-hidden className="flex h-6 w-6 items-center justify-center rounded-full bg-[#10b981]/25 text-[9px] font-black text-[#8dffce]">
                {profil?.fullName ? profil.fullName.slice(0, 2).toUpperCase() : "AD"}
              </span>
              <span aria-hidden className="text-[9px] text-[#A7B7A8]">▾</span>
            </button>
            {menuCompteOuvert && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setMenuCompteOuvert(false)}
                  aria-hidden
                />
                <div
                  role="menu"
                  className="absolute right-0 top-full z-50 mt-1 w-56 rounded-xl border border-[#31ffb0]/25 bg-[#07180f] p-1.5 shadow-2xl"
                >
                  <p className="px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-[#A7B7A8]">
                    {profil?.fullName || "Utilisateur"} — {profil?.role === "saas_admin" ? "Super Admin" : profil?.role === "manager" ? "Manager" : profil?.role === "caissier" ? "Caissier" : "Utilisateur"}
                  </p>
                  <Link
                    role="menuitem"
                    href="/tableau-de-bord/parametres/compte"
                    onClick={() => setMenuCompteOuvert(false)}
                    className="flex min-h-10 items-center gap-2 rounded-lg px-2 text-[11px] font-bold text-[#D9F4E7] hover:bg-[#31ffb0]/10"
                  >
                    <span aria-hidden>👤</span> Mon compte
                  </Link>
                  <Link
                    role="menuitem"
                    href="/tableau-de-bord/notifications"
                    onClick={() => setMenuCompteOuvert(false)}
                    className="flex min-h-10 items-center gap-2 rounded-lg px-2 text-[11px] font-bold text-[#D9F4E7] hover:bg-[#31ffb0]/10"
                  >
                    <span aria-hidden>🔔</span> Notifications
                  </Link>
                  <Link
                    role="menuitem"
                    href="/tableau-de-bord/parametres"
                    onClick={() => setMenuCompteOuvert(false)}
                    className="flex min-h-10 items-center gap-2 rounded-lg px-2 text-[11px] font-bold text-[#D9F4E7] hover:bg-[#31ffb0]/10"
                  >
                    <span aria-hidden>⚙</span> Paramètres
                  </Link>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => { setMenuCompteOuvert(false); setConfirmation("deconnexion"); }}
                    className="flex min-h-10 w-full items-center gap-2 rounded-lg px-2 text-[11px] font-bold text-[#F0A8A4] hover:bg-[#C66A68]/10"
                  >
                    <span aria-hidden>⏻</span> Déconnexion
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-2 px-2 pb-2 sm:px-3 sm:pb-3">
        {/* ---- Bandeaux d'état -------------------------------------------- */}
      {interventionCtx && (
        <div role="status" className="rounded-xl border border-[#D8B56A]/50 bg-[#D8B56A]/10 px-3 py-2 text-xs text-[#F7F0DA]">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>Intervention à encaisser: <span className="font-bold">{interventionCtx.reference}</span></span>
            <span className="font-bold">Total {interventionCtx.total.toFixed(2)} DH</span>
            {interventionCtx.clientLabel ? <span>Client: <span className="font-semibold">{interventionCtx.clientLabel}</span></span> : null}
            {interventionCtx.vehicleLabel ? <span>Véhicule: <span className="font-semibold">{interventionCtx.vehicleLabel}</span></span> : null}
          </div>
          <div className="mt-1 text-[11px] text-[#d7e6d8]">Dossier chargé automatiquement (pièces + main-d&apos;œuvre). Aucune ressaisie.</div>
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

      {/* ---- Bandeau filtres sous le header : combos Type / Marque / Modèle,
             recherche et modes d'affichage sur toute la largeur du POS ---- */}
      <div className="pos-toolbar">
        <div className="pos-toolbar-combos">
          <ComboRecherche
            panneauSuperpose
            className="pos-filter-combo"
            ariaLabel="Étape 1 — Type"
            placeholder="Tous types"
            value={type}
            onChange={choisirType}
            options={[
              { value: "", label: "Tous types" },
              ...categoriesAffichees.map((c) => ({ value: c.cle, label: c.label, hint: c.nombre > 0 ? `${c.nombre} produit(s)` : undefined })),
            ]}
          />
          <ComboRecherche
            panneauSuperpose
            className="pos-filter-combo"
            ariaLabel="Étape 2 — Marque"
            placeholder="Toutes marques"
            value={marque}
            onChange={choisirMarque}
            options={[
              { value: "", label: "Toutes marques" },
              ...marques.map((m) => ({
                value: m,
                label: m,
                hint: m === SANS_MARQUE ? "Produits sans marque renseignée" : undefined,
              })),
            ]}
          />
          <ComboRecherche
            panneauSuperpose
            className="pos-filter-combo"
            ariaLabel="Étape 3 — Modèle ou désignation"
            placeholder="Tous modèles"
            value={modele}
            onChange={setModele}
            disabled={modeles.length === 0}
            options={[
              { value: "", label: "Tous modèles" },
              ...modeles.map((m) => ({ value: m.value, label: m.label, hint: m.hint })),
            ]}
          />
        </div>
        <div className="pos-toolbar-search-row">
          <label className="maquette-search pos-toolbar-search flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-full">
            <span aria-hidden className="text-[#D9F4E7]">⌕</span>
            <input
              value={recherche}
              onChange={(e) => setRecherche(e.target.value)}
              placeholder="Rechercher un produit…"
              title="Nom, marque, référence, code-barres"
              aria-label="Rechercher un produit"
              className="champ--long w-full min-w-0 border-0 bg-transparent text-sm text-[#F2F7F3] outline-none placeholder:text-[#8da298]"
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
          <div className="flex shrink-0 items-center gap-1" role="group" aria-label="Mode d’affichage">
            <button
              type="button"
              onClick={() => setVue("grille")}
              aria-pressed={vue === "grille"}
              title="Mode KPI (grille produits)"
              aria-label="Mode KPI"
              className={`flex h-11 items-center justify-center gap-1 rounded-lg border px-2 text-[11px] font-bold ${vue === "grille" ? "border-[#31ffb0]/60 bg-[#31ffb0]/20 text-[#8dffce]" : "border-[#31ffb0]/20 bg-black/30 text-[#CDE6DA]"}`}
            >
              <span aria-hidden className="text-base leading-none">⊞</span>
              <span className="hidden sm:inline">KPI</span>
            </button>
            <button
              type="button"
              onClick={() => setVue("liste")}
              aria-pressed={vue === "liste"}
              title="Mode Liste (lignes compactes)"
              aria-label="Mode Liste"
              className={`flex h-11 items-center justify-center gap-1 rounded-lg border px-2 text-[11px] font-bold ${vue === "liste" ? "border-[#31ffb0]/60 bg-[#31ffb0]/20 text-[#8dffce]" : "border-[#31ffb0]/20 bg-black/30 text-[#CDE6DA]"}`}
            >
              <span aria-hidden className="text-base leading-none">☰</span>
              <span className="hidden sm:inline">Liste</span>
            </button>
            <button
              type="button"
              onClick={() => void recataloguer()}
              title="Actualiser le catalogue (relire le STOCK)"
              aria-label="Actualiser le catalogue"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-[#F2D58A]/45 bg-[#F2D58A]/10 text-sm font-bold text-[#F2D58A]"
            >
              ↻
            </button>
          </div>
        </div>
      </div>

      {/* ---- Corps : catalogue + panier (le menu principal est dans le shell) ---- */}
      <div className={`grid min-h-0 flex-1 grid-cols-1 gap-2 ${panierReduit ? "xl:grid-cols-[minmax(0,1fr)_4.5rem]" : "xl:grid-cols-[minmax(0,1fr)_28rem] 2xl:grid-cols-[minmax(0,1fr)_32rem]"}`}>
        <div className="flex min-h-0 min-w-0 flex-col gap-2">
          <div className="flex min-h-0 flex-1">
            <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
              {/* Grille produits */}
              {chargementCat ? (
                <p className="py-10 text-center text-xs text-[#A7B7A8]">Chargement du catalogue…</p>
              ) : (
                <div className={vue === "liste" ? "pos-product-liste pos-hscroll grid min-h-0 flex-1 auto-rows-min grid-cols-1 content-start gap-1.5 overflow-y-auto pb-1 sm:grid-cols-2 xl:grid-cols-3" : "pos-product-grid pos-hscroll grid min-h-0 flex-1 auto-rows-min content-start gap-2 overflow-y-auto pb-1"}>
                  {produitsVisibles.map((p) => {
                    const epuise = p.source === "bdd" && p.stock <= 0;
                    if (vue === "liste") {
                      return (
                        <button
                          key={p.id}
                          type="button"
                          disabled={epuise}
                          onClick={() => op.ajouterProduit(p)}
                          title={epuise ? `${p.nom} — stock épuisé` : `Ajouter ${p.nom} au panier`}
                          className="flex w-full items-center gap-1.5 rounded-xl border border-white/5 bg-black/25 p-1.5 text-left transition hover:-translate-y-0.5 disabled:opacity-40"
                        >
                          <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[#31ffb0]/20 bg-black/45 text-base">{iconeCategorie(p.categorie)}</span>
                          <span className="min-w-0 flex-1">
                            <span className="line-clamp-2 text-[11px] font-bold leading-tight text-[#F2F7F3]" title={p.nom}>{p.nom}</span>
                            <span className="mt-0.5 block truncate text-[9px] text-[#8da298]">{p.marque?.trim() || "Sans marque"} · {p.reference ?? "Réf. non renseignée"}</span>
                            <span className="mt-0.5 flex min-w-0 items-center gap-1.5">
                              <span className="pos-price truncate text-xs font-extrabold">{afMAD(p.prixUnitaireCent)}</span>
                              <span className={`shrink-0 text-[9px] font-bold ${p.stock > 0 ? "text-[#8dffce]" : "text-[#F0A8A4]"}`}>Qté {p.stock}</span>
                            </span>
                          </span>
                          <span aria-hidden className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[#8dffce]/60 bg-[#10b981] text-sm font-black text-[#04120c]">+</span>
                        </button>
                      );
                    }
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
                        className="pos-product-card group flex min-h-[9.5rem] flex-col items-center p-2 text-center transition hover:-translate-y-0.5 disabled:opacity-40"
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
                        <span className="mt-1 line-clamp-2 min-h-[2.2rem] w-full text-center text-[12px] font-bold leading-snug text-[#F2F7F3]" title={p.nom}>
                          {p.nom}
                        </span>
                        <span className="w-full truncate text-center text-[10px] font-bold uppercase tracking-wide text-[#8dffce]">
                          {p.marque?.trim() || "Sans marque"}
                        </span>
                        <span className="w-full truncate text-center text-[9px] text-[#8da298]">
                          {p.reference ? `Réf. ${p.reference}` : "Réf. non renseignée"}
                          {p.codeBarres ? ` · ${p.codeBarres}` : ""}
                        </span>
                        <span className="mt-auto flex w-full items-center justify-center gap-2 pt-1">
                          <span className="min-w-0 text-center">
                            <span className="pos-price block truncate text-sm font-extrabold">{afMAD(p.prixUnitaireCent)}</span>
                            <span className={`block text-[9px] font-bold ${p.stock > 0 ? "text-[#8dffce]" : "text-[#F0A8A4]"}`}>
                              Qté : {p.stock}
                            </span>
                          </span>
                          <span
                            aria-hidden
                            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#8dffce]/60 bg-[#10b981] text-lg font-black text-[#04120c] shadow-[0_0_12px_rgba(49,255,176,0.35)]"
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
                  {servicesVisibles.map((service) => {
                    if (vue === "liste") {
                      return (
                        <button
                          key={service.id}
                          type="button"
                          onClick={() => op.ajouterPrestation(service)}
                          title={`Ajouter ${service.nom} au panier`}
                          className="flex w-full items-center gap-1.5 rounded-xl border border-white/5 bg-black/25 p-1.5 text-left transition hover:-translate-y-0.5"
                        >
                          <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[#F2D58A]/30 bg-black/45 text-base">🔧</span>
                          <span className="min-w-0 flex-1">
                            <span className="line-clamp-2 text-[11px] font-bold leading-tight text-[#F2F7F3]" title={service.nom}>{service.nom}</span>
                            <span className="mt-0.5 flex min-w-0 items-center gap-1.5">
                              <span className="pos-price truncate text-xs font-extrabold">{afMAD(service.prixUnitaireCent)}</span>
                              <span className="shrink-0 text-[9px] font-bold uppercase text-[#F2D58A]">Service</span>
                            </span>
                          </span>
                          <span aria-hidden className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[#F2D58A]/60 bg-[#F2D58A]/20 text-sm font-black text-[#04120c]">+</span>
                        </button>
                      );
                    }
                    return (
                      <button
                      key={service.id}
                      type="button"
                      onClick={() => op.ajouterPrestation(service)}
                      title={`Ajouter ${service.nom} au panier`}
                      className="pos-product-card group flex min-h-[9.5rem] flex-col items-center p-2 text-center transition hover:-translate-y-0.5 disabled:opacity-40"
                    >
                      <span className="flex h-20 w-full shrink-0 items-center justify-center rounded-xl border border-[#F2D58A]/20 bg-black/45 text-3xl" aria-hidden>🔧</span>
                      <span className="mt-1 line-clamp-2 min-h-[2.2rem] w-full text-center text-[12px] font-bold leading-snug text-[#F2F7F3]" title={service.nom}>
                        {service.nom}
                      </span>
                      <span className="w-full text-center text-[10px] font-bold uppercase tracking-wide text-[#F2D58A]">Service</span>
                      <span className="mt-auto flex w-full items-center justify-center gap-2 pt-1">
                        <span className="pos-price min-w-0 truncate text-sm font-extrabold">{afMAD(service.prixUnitaireCent)}</span>
                        <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#8dffce]/60 bg-[#10b981] text-lg font-black text-[#04120c]">+</span>
                      </span>
                    </button>
                  );
                  })}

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
            className="relative ml-auto w-full max-w-2xl shrink-0 rounded-2xl border border-[#31ffb0]/30 bg-[#04120c]/85 p-2 shadow-[0_10px_28px_rgba(0,0,0,0.32)]"
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                <p className="flex shrink-0 items-center gap-1 text-xs font-extrabold text-[#F2F7F3]">
                  <span aria-hidden className="text-sm">🔧</span>
                  <span className="hidden sm:inline">Main-d&apos;œuvre de réparation</span>
                  <span className="sm:hidden">Main-d&apos;œuvre</span>
                  <span className="ml-1 hidden rounded-full border border-[#F2D58A]/30 bg-[#F2D58A]/10 px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wide text-[#F2D58A] lg:inline">
                    JAMAIS REMISÉE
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

        {/* Colonne droite : scan (même largeur que le panier) au-dessus du panier.
            Sur mobile/tablette cette colonne passe en premier (scan en haut),
            le panier fixe n'existant qu'à partir de xl. */}
        <div className="order-first flex min-h-0 min-w-0 flex-col gap-2 xl:order-none">
          <div
            data-testid="pos-scan-bar"
            className={`${panierReduit ? "hidden" : "flex"} shrink-0 items-center gap-2 rounded-xl border border-[#31ffb0]/25 bg-[#04120c]/75 p-1.5`}
          >
            <span className="hidden shrink-0 items-center gap-1.5 rounded-lg border border-[#31ffb0]/20 bg-black/30 px-2.5 py-2 text-[10px] font-bold uppercase tracking-wider text-[#8dffce] sm:flex">
              <span aria-hidden>📷</span> Scan
            </span>
            <div className="min-w-0 flex-1">
              <ScanChamp
                compact
                long
                onCode={(code) => {
                  const p = catalogue.produits.find(
                    (x) => x.codeBarres === code || x.reference === code,
                  );
                  if (p) op.ajouterProduit(p);
                  else setRecherche(code);
                }}
              />
            </div>
          </div>
          <aside aria-label="Panier de Vente" className="hidden min-h-0 flex-1 xl:flex">
          {panierReduit ? (
            <section data-testid="pos-cart" className="pos-cart-panel flex min-h-0 w-full flex-1 flex-col items-center gap-3 overflow-hidden p-2">
              <button
                type="button"
                onClick={() => setPanierReduit(false)}
                aria-label="Agrandir le panier"
                title="Agrandir le panier"
                className="flex min-h-10 w-10 items-center justify-center rounded-lg border border-[#31ffb0]/25 bg-black/30 text-sm font-bold text-[#D9F4E7]"
              >
                ◀
              </button>
              <span aria-hidden className="text-lg text-[#F2D58A]">🛒</span>
              <span className="rounded-full bg-[#31ffb0]/15 px-1.5 py-0.5 text-[10px] font-black text-[#8dffce]">{nbArticles}</span>
              <span className="pos-price text-center text-[10px] font-black [writing-mode:vertical-rl] rotate-180">{afMAD(totaux.ttcCent)}</span>
            </section>
          ) : panneauPanier}
          </aside>
        </div>
      </div>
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

      {/* ---- Règlement d'anciennes dettes (moteur partagé) -------------- */}
      {creditsEnAttenteOuvert && panier.client && (
        <ReglementCreditsModal
          clientId={panier.client.id}
          clientNom={panier.client.nomComplet}
          onClose={() => setCreditsEnAttenteOuvert(false)}
          onReglé={() => { void rechargerClients(); }}
        />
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
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent("auto-dyali:open-menu"))}
              aria-label="Ouvrir le menu principal"
              className="ad-nav-btn shrink-0 lg:hidden"
            >
              ← Menu
            </button>
            <div className="min-w-0">
              <p className="font-bold text-[#A7B7A8]">{panier.lignes.length} article{panier.lignes.length > 1 ? "s" : ""}</p>
              <p className="text-[10px] text-[#8da298]">
                {modeEstEspeces && monnaieSaisieCent > 0
                  ? `Monnaie : ${afMAD(monnaieSaisieCent)}`
                  : monnaie > 0
                    ? `Monnaie : ${afMAD(monnaie)}`
                    : `Reste : ${afMAD(resteACouvrir)}`}
              </p>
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
                    if (m.cle === "cheque") setChequeModalOuvert(true);
                    if (m.cle !== "especes") setMontant("");
                    setPanierOuvert(true);
                  }}
                  aria-pressed={actif}
                  className={`flex min-h-11 shrink-0 items-center gap-1 rounded-lg border px-2.5 text-[10px] font-bold ${
                    actif
                      ? "border-[#31ffb0]/60 bg-[#31ffb0]/20 text-white"
                      : "border-[#31ffb0]/25 bg-black/35 text-[#F2F7F3]"
                  }`}
                >
                  <IconePaiement mode={m.cle} className="h-4 w-4 shrink-0" />{m.label}
                </button>
              );
            })}
            <button
              type="button"
              disabled={!peutEncaisser}
              onClick={() => encaisser()}
              className="ml-auto flex min-h-11 shrink-0 items-center gap-1 rounded-lg bg-[#10b981] px-3 text-[10px] font-black text-[#04120c] disabled:opacity-40"
            >
              ✓ Encaisser
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
