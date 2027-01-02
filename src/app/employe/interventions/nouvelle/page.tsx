/* eslint-disable @typescript-eslint/no-explicit-any, react/no-unescaped-entities */
"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { PageNavPremium } from "@/components/page-nav-premium";
import { EmployeShell } from "@/components/employe-shell";
import { ChampVille } from "@/components/ui/champ-ville";
import { createIntervention, addInterventionItem } from "@/modules/interventions/services/intervention.service";
import { listerClients, listerVehicules, creerClient, creerVehicule } from "@/modules/new-pos/services/customers.service";
import { marquesParCategorie, modelesParCategorie, filtrerParCategorie, OptionModele } from "@/modules/new-pos/core/catalogue-cascade";
import { chargerCatalogue, rechercherProduits } from "@/modules/new-pos/services/products.service";
import { CATEGORIES_BDD, LIBELLES_CATEGORIES, ICONES_CATEGORIES } from "@/modules/new-pos/core/categories";
import { ScanChamp } from "@/components/scan-champ";
import { SelectionVehicule, VEHICULE_VIDE, verifierValeurVehicule, type ValeurVehicule } from "@/components/selection-vehicule";
import type { TypeVehicule } from "@/lib/catalogue-auto";
import type { Client, Vehicule, Produit } from "@/modules/new-pos/types";

const TYPE_VEHICULE_BDD: Record<TypeVehicule, "voiture" | "utilitaire"> = {
  tourisme: "voiture",
  suv: "voiture",
  "4x4": "voiture",
  utilitaire: "utilitaire",
  pickup: "utilitaire",
};

import "../employe-interventions.css";

function Section({ title, subtitle, children }: { title: string; subtitle?: string; children: any }) {
  return (
    <section className="iv-section">
      <div className="iv-section-head">
        <div>
          <h2 className="iv-section-title">{title}</h2>
          {subtitle && <p className="iv-section-subtitle">{subtitle}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}

export default function NouvelleInterventionPage() {
  const router = useRouter();
  const [clients, setClients] = useState<Client[]>([]);
  const [vehicules, setVehicules] = useState<Vehicule[]>([]);
  const [qClient, setQClient] = useState("");
  const [clientId, setClientId] = useState("");
  const [vehicleId, setVehicleId] = useState("");
  const [typeIntervention, setTypeIntervention] = useState("Entretien / Vidange");
  const [motif, setMotif] = useState("");
  const [kilometrage, setKilometrage] = useState("");
  const [niveauCarburant, setNiveauCarburant] = useState("");
  const SANS_MARQUE = 'Sans marque';
  const [canEdit, setCanEdit] = useState(true);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingData, setLoadingData] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [showNewClient, setShowNewClient] = useState(false);
  const [ncType, setNcType] = useState<"particulier" | "professionnel">("particulier");
  const [ncNom, setNcNom] = useState(""); const [ncPrenom, setNcPrenom] = useState("");
  const [ncTel, setNcTel] = useState(""); const [ncTel2, setNcTel2] = useState("");
  const [ncEmail, setNcEmail] = useState(""); const [ncAdresse, setNcAdresse] = useState("");
  const [ncVille, setNcVille] = useState(""); const [ncEntreprise, setNcEntreprise] = useState("");
  const [ncIce, setNcIce] = useState(""); const [ncObs, setNcObs] = useState("");
  const [ncSaving, setNcSaving] = useState(false);

  const [showNewVeh, setShowNewVeh] = useState(false);
  const [qVehicule, setQVehicule] = useState("");
  const [nvPlaque, setNvPlaque] = useState("");
  const [selection, setSelection] = useState<ValeurVehicule>({ ...VEHICULE_VIDE });
  const [nvKm, setNvKm] = useState("");
  const [nvVin, setNvVin] = useState(""); const [nvColor, setNvColor] = useState("");
  const [nvVehObs, setNvVehObs] = useState(""); const [nvSaving, setNvSaving] = useState(false);

  const [produits, setProduits] = useState<Produit[]>([]);
  /** Catalogue STOCK chargé : évite qu'une lecture trop rapide soit traitée
   *  contre un catalogue encore vide (message « inconnu » à tort). */
  const [catalogueCharge, setCatalogueCharge] = useState(false);
  const [catType, setCatType] = useState("");
  const [catMarque, setCatMarque] = useState("");
  const [catModele, setCatModele] = useState("");
  const [qProduit, setQProduit] = useState("");
  const [productId, setProductId] = useState("");
  const [qty, setQty] = useState("1");
  /** Fiche du produit identifié (scan ou sélection manuelle). */
  const [fiche, setFiche] = useState<Produit | null>(null);
  const [scanInfo, setScanInfo] = useState<string | null>(null);
  const [scanErreur, setScanErreur] = useState<string | null>(null);
  type PieceLigne = {
    id: string;
    label: string;
    reference: string;
    categorie: string;
    quantity: number;
    unit_price: number;
    line_total: number;
  };
  const [pieces, setPieces] = useState<PieceLigne[]>([]);

  async function loadClients() { const r = await listerClients(""); setClients(r.clients ?? []); }
  useEffect(() => { (async () => { try { await loadClients(); } catch (e:any) { setError(e?.message ?? "Erreur chargement clients"); } finally { setLoadingData(false); } })(); }, []);
  useEffect(() => { (async () => { if (!clientId) { setVehicules([]); setVehicleId(""); return; } try { const r = await listerVehicules(clientId); setVehicules(r.vehicules ?? []); } catch { setVehicules([]); } })(); }, [clientId]);
  useEffect(() => {
    (async () => {
      try {
        const r = await chargerCatalogue();
        setProduits(r.produits ?? []);
        if (r.erreur) setError(`Catalogue STOCK indisponible : ${r.erreur}`);
      } catch (e: any) {
        setError(`Catalogue STOCK indisponible : ${e?.message ?? "erreur inconnue"}`);
      } finally {
        setCatalogueCharge(true);
      }
    })();
  }, []);

  const filteredClients = useMemo(() => {
    const q = qClient.trim().toLowerCase();
    if (!q) return clients;
    return clients.filter(c => [c.nomComplet, c.telephone, c.email, c.code].filter(Boolean).join(" ").toLowerCase().includes(q));
  }, [clients, qClient]);

  const filteredVehicules = useMemo(() => {
    const q = qVehicule.trim().toLowerCase();
    if (!q) return vehicules;
    return vehicules.filter(v => [
      v.plaque, v.marque, v.modele, v.annee, v.version, v.vin, v.motorisation,
      v.color, v.gearbox, v.observations,
    ].filter(Boolean).join(" ").toLowerCase().includes(q));
  }, [vehicules, qVehicule]);

  // Les 22 catégories officielles du STOCK (source unique migration 0021) :
  // aucune catégorie parallèle, aucun libellé inventé.
  const catMarques = useMemo(() => catType ? marquesParCategorie(produits, catType) : [], [produits, catType]);
  const catModeles = useMemo(() => catType && catMarque ? modelesParCategorie(produits, catType, catMarque) : [] as OptionModele[], [produits, catType, catMarque]);
  const produitsFiltres = useMemo(() => {
    // `filtrerParCategorie` attend une chaîne `recherche` (jamais `undefined`) :
    // la recherche texte est ensuite appliquée par `rechercherProduits`, la
    // source unique de recherche du catalogue STOCK.
    const base = catType
      ? filtrerParCategorie(produits, {
          categorie: catType,
          marque: catMarque,
          modele: catModele,
          recherche: "",
        })
      : produits;
    return rechercherProduits(base, qProduit);
  }, [produits, catType, catMarque, catModele, qProduit]);
  const ligneExistante = useMemo(() => {
    if (!fiche) return null;
    return pieces.find((l) => l.id === fiche.id) ?? null;
  }, [pieces, fiche]);

  async function onCreateClient() {
    setNcSaving(true); setError(null);
    try {
      const r = await creerClient({ nom: ncNom, prenom: ncPrenom, telephone: ncTel, email: ncEmail, adresse: ncAdresse, ville: ncVille, genre: ncType, entreprise: ncEntreprise, notes: ncTel2 ? `Tél. secondaire: ${ncTel2}` : undefined });
      if (r.erreur || !r.client) { setError(r.erreur ?? "Création client échouée"); return; }
      await loadClients(); setClientId(r.client.id); setShowNewClient(false);
      setNcNom(""); setNcPrenom(""); setNcTel(""); setNcTel2(""); setNcEmail(""); setNcAdresse(""); setNcVille(""); setNcEntreprise(""); setNcIce("");
    } catch (e:any) { setError(e?.message ?? "Erreur création client"); } finally { setNcSaving(false); }
  }

  async function onCreateVehicle() {
    if (!clientId) { setError("Sélectionnez d'abord un client."); return; }
    if (!selection.typeVehicule) { setError("Choisissez un type de véhicule."); return; }
    const erreurSelection = verifierValeurVehicule(selection, { exigerType: true });
    if (erreurSelection) { setError(erreurSelection); return; }
    const anneeNum = selection.annee.trim() ? Number(selection.annee.trim()) : null;
    const kmNum = nvKm.trim() ? Number(nvKm.trim()) : null;
    if (kmNum !== null && (!Number.isFinite(kmNum) || kmNum < 0)) {
      setError("Kilométrage invalide : saisissez un nombre positif.");
      return;
    }
    setNvSaving(true); setError(null);
    try {
      // Colonnes 0068 : version/finition + caractéristiques techniques issues du
      // catalogue sont conservées dans `version` (pas de colonne dédiée pour
      // cylindrée/puissance/transmission) ; énergie dans fuel_type, boîte dans
      // gearbox, type dans vehicle_type.
      const transmission = selection.transmission
        ? { traction: "Traction", propulsion: "Propulsion", "4x4": "4x4" }[selection.transmission]
        : "";
      const version = [
        selection.version?.trim(),
        selection.generationNom.trim(),
        selection.motorisationNom.trim(),
        selection.cylindree ? `${selection.cylindree} cm³` : "",
        selection.puissance ? `${selection.puissance} ch` : "",
        transmission,
      ].filter(Boolean).join(" · ") || null;
      const r = await creerVehicule({
        clientId,
        plaque: nvPlaque,
        marque: selection.marqueNom,
        modele: selection.modeleNom,
        annee: anneeNum,
        mileage: kmNum,
        vin: nvVin.trim() || null,
        fuelType: selection.energie ?? null,
        version,
        color: nvColor.trim() || null,
        gearbox: selection.boite?.trim() || null,
        vehicleType: TYPE_VEHICULE_BDD[selection.typeVehicule],
        observations: nvVehObs.trim() || null,
      });
      if (r.erreur || !r.vehicule) { setError(r.erreur ?? "Création véhicule échouée"); return; }
      const vr = await listerVehicules(clientId); setVehicules(vr.vehicules ?? []);
      setVehicleId(r.vehicule.id); setShowNewVeh(false); setQVehicule("");
      setNvPlaque(""); setNvKm(""); setNvVin(""); setNvColor(""); setNvVehObs("");
      setSelection({ ...VEHICULE_VIDE });
    } catch (e:any) { setError(e?.message ?? "Erreur création véhicule"); } finally { setNvSaving(false); }
  }

  /** Quantité entière positive contrôlée (aucune valeur invalide acceptée). */
  function quantiteValidee(valeur: string): number | null {
    const n = Number(String(valeur ?? "").trim());
    if (!Number.isInteger(n) || n < 1) return null;
    return n;
  }

  function stockProduit(p: Produit): number {
    return Number(p.stock ?? 0);
  }

  /**
   * Ajout contrôlé d'une pièce au brouillon de l'intervention.
   * - produit déjà présent → la quantité est PORTÉE (aucune seconde ligne) ;
   * - stock disponible contrôlé (stock réel − déjà ajouté) ;
   * - aucune écriture STOCK ici : la déduction n'existe qu'à l'encaissement
   *   AUTO POS, et les montants sont recalculés côté serveur.
   */
  function ajouterPiece(produit: Produit, quantiteDemandee: number): boolean {
    const stock = stockProduit(produit);
    const deja = pieces.find((l) => l.id === produit.id)?.quantity ?? 0;
    if (deja + quantiteDemandee > stock) {
      setScanErreur(
        `Stock insuffisant pour « ${produit.nom} » : ${deja} déjà dans l'intervention + ${quantiteDemandee} demandée(s) > ${stock} disponible(s). Aucun stock n'est modifié.`,
      );
      return false;
    }
    setPieces((prev) => {
      const existante = prev.find((l) => l.id === produit.id);
      if (existante) {
        const nouvelle = existante.quantity + quantiteDemandee;
        return prev.map((l) =>
          l.id === produit.id
            ? { ...l, quantity: nouvelle, line_total: nouvelle * l.unit_price }
            : l,
        );
      }
      return [
        ...prev,
        {
          id: produit.id,
          label: produit.nom,
          reference: produit.reference ?? "",
          categorie: produit.categorie,
          quantity: quantiteDemandee,
          unit_price: Number(produit.prixUnitaireCent),
          line_total: quantiteDemandee * Number(produit.prixUnitaireCent),
        },
      ];
    });
    setScanErreur(null);
    setScanInfo(
      deja > 0
        ? `« ${produit.nom} » : quantité portée à ${deja + quantiteDemandee} (aucune seconde ligne créée).`
        : `« ${produit.nom} » ajouté à l'intervention (qté ${quantiteDemandee}).`,
    );
    setFiche(null);
    setProductId("");
    setQty("1");
    return true;
  }

  /**
   * Traitement d'un code scanné (caméra, douchette HID ou saisie manuelle).
   * Recherche EXACTE d'abord (code-barres, référence, référence OEM), puis
   * recherche libre. Un code inconnu ne crée JAMAIS de produit et n'écrit
   * aucune donnée : message explicite + recherche manuelle proposée.
   */
  function traiterCodeScan(code: string) {
    const propre = code.trim();
    if (!propre) return;
    if (!catalogueCharge) {
      setScanErreur(null);
      setScanInfo("Catalogue STOCK en cours de chargement — patientez une seconde puis relancez la lecture.");
      return;
    }
    const exact = produits.find(
      (p) =>
        (p.codeBarres ?? "").trim() === propre ||
        (p.reference ?? "").trim() === propre ||
        (p.referenceOem ?? "").trim() === propre,
    );
    if (exact) {
      setFiche(exact);
      setProductId(exact.id);
      setQty("1");
      setScanErreur(null);
      setScanInfo(`Produit identifié : ${exact.nom}. Vérifiez la quantité puis confirmez l'ajout.`);
      return;
    }
    const approx = rechercherProduits(produits, propre);
    if (approx.length === 1) {
      setFiche(approx[0]);
      setProductId(approx[0].id);
      setQty("1");
      setScanErreur(null);
      setScanInfo(`Produit identifié (correspondance unique) : ${approx[0].nom}.`);
      return;
    }
    setFiche(null);
    setScanErreur(
      `Code « ${propre} » inconnu : aucun produit du STOCK de cet établissement ne correspond. Aucun produit n'a été créé — utilisez la recherche ou les catégories.`,
    );
    setScanInfo(null);
  }

  function updateItemQty(index: number, nouvelleQuantite: number) {
    const q = quantiteValidee(String(nouvelleQuantite));
    if (q === null) {
      setScanErreur("Quantité invalide : saisissez un entier positif (ex. 1, 2, 3).");
      return;
    }
    setPieces((prev) =>
      prev.map((item, i) => {
        if (i !== index) return item;
        const produit = produits.find((p) => p.id === item.id);
        const autres = prev
          .filter((l, j) => j !== index && l.id === item.id)
          .reduce((somme, l) => somme + l.quantity, 0);
        const stock = produit ? stockProduit(produit) : Number.MAX_SAFE_INTEGER;
        if (autres + q > stock) {
          setScanErreur(
            `Stock insuffisant pour « ${item.label} » : ${stock} disponible(s), ${autres + q} demandés.`,
          );
          return item;
        }
        return { ...item, quantity: q, line_total: q * item.unit_price };
      }),
    );
  }

  function removePiece(index: number) {
    setPieces((prev) => prev.filter((_, i) => i !== index));
    setScanInfo(null);
    setScanErreur(null);
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true); setError(null);
    try {
      const mileageNum = kilometrage.trim() ? Math.round(Number(kilometrage.trim())) : null;
      if (mileageNum !== null && (!Number.isFinite(mileageNum) || mileageNum < 0)) {
        setError("Kilométrage invalide : saisissez un nombre positif.");
        return;
      }
      const res = await createIntervention({
        client_id: clientId || null,
        vehicle_id: vehicleId || null,
        type_intervention: typeIntervention,
        description: motif.trim() || null,
        p_mileage_km: mileageNum,
        p_fuel_level: niveauCarburant.trim() || null,
      });
      // G3 : les pièces réellement utilisées sont enregistrées avec la fiche,
      // une ligne par pièce via la RPC existante intervention_add_item
      // (catalogue STOCK unique ; AUCUN décrément de stock à cette étape).
      const savedId = (res as { id?: string } | null)?.id;
      if (savedId) {
        for (const p of pieces) {
          try {
            await addInterventionItem(savedId, p.id, p.quantity);
          } catch (errAdd: any) {
            setError(`Fiche enregistrée, mais l'ajout de « ${p.label} » a échoué : ${errAdd?.message ?? 'erreur'}. Complétez-la sur la page détail.`);
            router.push(`/employe/interventions/detail/?id=${savedId}`);
            return;
          }
        }
      }
      router.push(`/employe/interventions/`);
    } catch (err: any) { setError(err?.message ?? "Erreur lors de la création"); }
    finally { setLoading(false); }
  }

  const selectedVehicle = vehicules.find(v => v.id === vehicleId);

  return (
    <EmployeShell actif="Nouvelle intervention" etroit>
        <PageNavPremium espace="employe" />
        <Link href="/employe/interventions/" className="ad-nav-btn ad-nav-btn--retour">← Retour</Link>
        <header className="iv-hero">
          <div className="iv-hero-main">
            <p className="iv-eyebrow">Réception atelier</p>
            <h1 className="iv-title">Nouvelle intervention</h1>
            <p className="iv-subtitle">Fiche de prise en charge structurée. Le numéro est attribué automatiquement ; la fiche reste « En attente », sans transfert à la caisse.</p>
          </div>
        </header>

        <form onSubmit={onSubmit} className="iv-form">
          <Section title="1. Client" subtitle="Rechercher un client existant ou en créer un nouveau.">
            <label className="iv-field"><span>Recherche client (nom / téléphone)</span>
              <input className="iv-input iv-input--long" value={qClient} onChange={e=>setQClient(e.target.value)} placeholder="Ex: Ahmed / 06..." />
            </label>
            <label className="iv-field"><span>Client</span>
              <select className="iv-input" value={clientId} onChange={(e)=>{ setClientId(e.target.value); setVehicleId(""); }} disabled={loadingData}>
                <option value="">— Sélectionner un client —</option>
                {filteredClients.map(c => <option key={c.id} value={c.id}>{c.nomComplet}{c.telephone ? ` (${c.telephone})` : ''}</option>)}
              </select>
            </label>
            <div className="iv-form-actions">
              <button type="button" className="iv-btn iv-btn-ghost" onClick={()=>setShowNewClient(v=>!v)}>{showNewClient ? 'Fermer' : '+ Nouveau client'}</button>
            </div>
            {showNewClient && (
              <div className="iv-subbox">
                <div className="iv-form-grid">
                  <label className="iv-field"><span>Type</span><select className="iv-input" value={ncType} onChange={e=>setNcType(e.target.value as any)}><option value="particulier">Particulier</option><option value="professionnel">Professionnel</option></select></label>
                  <label className="iv-field"><span>Société (si pro)</span><input className="iv-input iv-input--long" value={ncEntreprise} onChange={e=>setNcEntreprise(e.target.value)} /></label>
                  <label className="iv-field"><span>ICE (si pro)</span><input className="iv-input" value={ncIce} onChange={e=>setNcIce(e.target.value)} /></label>
                  <label className="iv-field"><span>Prénom</span><input className="iv-input" value={ncPrenom} onChange={e=>setNcPrenom(e.target.value)} /></label>
                  <label className="iv-field"><span>Nom *</span><input className="iv-input" value={ncNom} onChange={e=>setNcNom(e.target.value)} /></label>
                  <label className="iv-field"><span>Téléphone principal *</span><input className="iv-input" value={ncTel} onChange={e=>setNcTel(e.target.value)} /></label>
                  <label className="iv-field"><span>Téléphone secondaire</span><input className="iv-input" value={ncTel2} onChange={e=>setNcTel2(e.target.value)} /></label>
                  <label className="iv-field"><span>Email</span><input className="iv-input iv-input--long" value={ncEmail} onChange={e=>setNcEmail(e.target.value)} /></label>
                  <label className="iv-field"><span>Ville</span><ChampVille value={ncVille} onChange={setNcVille} ariaLabel="Ville" inputClassName="iv-input iv-input--long" /></label>
                </div>
                <label className="iv-field"><span>Adresse</span><input className="iv-input iv-input--long" value={ncAdresse} onChange={e=>setNcAdresse(e.target.value)} /></label>
                <div className="iv-form-actions"><button type="button" className="iv-btn" disabled={ncSaving} onClick={onCreateClient}>{ncSaving ? 'Création…' : 'Créer le client'}</button></div>
              </div>
            )}
          </Section>

          <Section title="2. Véhicule" subtitle="Rechercher un véhicule existant du client ou le créer depuis le catalogue international.">
            <label className="iv-field"><span>Recherche rapide véhicule (plaque, marque, modèle, référence)</span>
              <input className="iv-input iv-input--long" value={qVehicule} onChange={(e)=>setQVehicule(e.target.value)} placeholder="Ex. plaque, Clio, Duster, VIN…" disabled={!clientId} aria-label="Recherche rapide véhicule" />
            </label>
            <label className="iv-field"><span>Véhicule du client</span>
              <select className="iv-input" value={vehicleId} onChange={(e)=>setVehicleId(e.target.value)} disabled={!clientId}>
                <option value="">{clientId ? (filteredVehicules.length ? '— Sélectionner un véhicule —' : 'Aucun véhicule ne correspond') : 'Sélectionnez d’abord un client'}</option>
                {filteredVehicules.map(v => <option key={v.id} value={v.id}>{v.plaque} — {[v.marque, v.modele].filter(Boolean).join(' ')}{v.annee ? ` (${v.annee})` : ''}</option>)}
              </select>
            </label>
            {selectedVehicle && (
              <div className="iv-alert iv-alert-info">
                <div>
                  <strong>{selectedVehicle.plaque}</strong> · {[selectedVehicle.marque, selectedVehicle.modele].filter(Boolean).join(' ')} {selectedVehicle.annee ? `· ${selectedVehicle.annee}` : ''}
                  {selectedVehicle.version ? ` · ${selectedVehicle.version}` : ''}
                  {selectedVehicle.motorisation ? ` · ${selectedVehicle.motorisation}` : ''}
                  {selectedVehicle.gearbox ? ` · ${selectedVehicle.gearbox}` : ''}
                  {selectedVehicle.vehicleType ? ` · ${selectedVehicle.vehicleType}` : ''}
                </div>
              </div>
            )}
            <div className="iv-form-actions">
              <button type="button" className="iv-btn iv-btn-ghost" disabled={!clientId} onClick={()=>setShowNewVeh(v=>!v)}>{showNewVeh ? 'Fermer' : '+ Nouveau véhicule'}</button>
            </div>
            {showNewVeh && (
              <div className="iv-subbox">
                <p className="iv-meta iv-small" style={{ marginBottom: 10 }}>
                  Type → Marque → Modèle → Génération → Année → Motorisation. Pour un véhicule absent du catalogue, choisissez « Autre marque » / « Autre modèle » et complétez la saisie manuelle contrôlée.
                </p>
                <div className="iv-form-grid">
                  <label className="iv-field"><span>Immatriculation / matricule *</span><input className="iv-input" value={nvPlaque} onChange={e=>setNvPlaque(e.target.value.toUpperCase())} placeholder="AA-123-BB" autoComplete="off" /></label>
                  <label className="iv-field"><span>Kilométrage</span><input className="iv-input" value={nvKm} onChange={e=>setNvKm(e.target.value)} type="number" min="0" /></label>
                  <label className="iv-field"><span>VIN / châssis (facultatif)</span><input className="iv-input" value={nvVin} onChange={e=>setNvVin(e.target.value.toUpperCase())} maxLength={17} autoComplete="off" /></label>
                  <label className="iv-field"><span>Couleur</span><input className="iv-input" value={nvColor} onChange={e=>setNvColor(e.target.value)} placeholder="Ex. Blanc" /></label>
                </div>
                <div style={{ marginTop: 12 }}>
                  <SelectionVehicule
                    valeur={selection}
                    surChange={setSelection}
                    niveaux={5}
                    compact={false}
                    avecType
                    rechercheRapide
                    afficherDetails
                  />
                </div>
                <label className="iv-field" style={{ marginTop: 12 }}><span>Observations véhicule (facultatif)</span><input className="iv-input iv-input--long" value={nvVehObs} onChange={e=>setNvVehObs(e.target.value)} placeholder="Ex. rayure aile droite, accessoires…" /></label>
                <div className="iv-form-actions"><button type="button" className="iv-btn" disabled={nvSaving || !clientId} onClick={onCreateVehicle}>{nvSaving ? 'Création…' : 'Créer le véhicule'}</button></div>
              </div>
            )}
          </Section>

          <Section title="3. Réception" subtitle="Saisie rapide : type d'intervention, kilométrage et motif court. Les pièces et la main-d'œuvre sont ajoutées ci-dessous et sur la fiche.">
            <div className="iv-form-grid">
              <label className="iv-field"><span>Type d'intervention *</span>
                <select className="iv-input" value={typeIntervention} onChange={(e)=>setTypeIntervention(e.target.value)}>
                  {['Entretien / Vidange','Freinage','Diagnostic','Mécanique','Électricité','Climatisation','Pneus','Carrosserie','Autre'].map(t => <option key={t} value={t}>{t}</option>)}
                </select>
              </label>
              <label className="iv-field"><span>Kilométrage actuel</span><input className="iv-input" value={kilometrage} onChange={e=>setKilometrage(e.target.value)} type="number" min="0" /></label>
              <label className="iv-field"><span>Niveau carburant (facultatif)</span><select className="iv-input" value={niveauCarburant} onChange={e=>setNiveauCarburant(e.target.value)}><option value="">—</option><option>1/4</option><option>1/2</option><option>3/4</option><option>Plein</option><option>Réserve</option></select></label>
              <label className="iv-field"><span>Motif de visite</span><input className="iv-input iv-input--long" value={motif} onChange={(e) => setMotif(e.target.value)} placeholder="Ex: Vidange + contrôle" maxLength={160} /></label>
            </div>
          </Section>

          <Section
            title="4. Pièces / fournitures — Scanner ou rechercher un produit"
            subtitle="Catalogue STOCK unique de l'établissement : scan (caméra arrière smartphone/tablette, douchette USB/Bluetooth, saisie manuelle), 22 catégories officielles, quantité contrôlée. Aucun stock décrémenté avant encaissement."
          >
            {/* ---- Scanner : caméra arrière + douchette HID + saisie manuelle ---- */}
            <div className="iv-field" style={{ gap: 8 }}>
              <span style={{ fontWeight: 700, fontSize: 13 }}>Scanner un produit (EAN-13, EAN-8, UPC, Code 128, QR)</span>
              <ScanChamp
                onCode={traiterCodeScan}
                placeholder="Scanner (caméra / douchette) ou saisir un code-barres / QR…"
              />
              {!catalogueCharge && (
                <p role="status" className="iv-meta" style={{ marginTop: 0 }}>
                  Chargement du catalogue STOCK de l&apos;établissement…
                </p>
              )}
              {scanInfo && (
                <p role="status" className="iv-meta" style={{ marginTop: 0 }}>{scanInfo}</p>
              )}
              {scanErreur && (
                <p role="alert" className="iv-alert iv-alert-error" style={{ marginTop: 0 }}>{scanErreur}</p>
              )}
            </div>

            {/* ---- Fiche du produit lu / sélectionné ---- */}
            {fiche && (() => {
              const stock = stockProduit(fiche);
              const q = quantiteValidee(qty) ?? 1;
              const deja = ligneExistante?.quantity ?? 0;
              const insuffisant = deja + q > stock;
              return (
                <div className="iv-subbox" aria-label="Fiche du produit identifié">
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
                    {fiche.marque ? ` · Marque : ${fiche.marque}` : ""}
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                    <span style={{ fontWeight: 800 }}>{(Number(fiche.prixUnitaireCent) / 100).toFixed(2)} DH</span>
                    <span
                      className="iv-meta"
                      style={{ marginTop: 0, fontWeight: 700, color: stock > 0 ? "var(--ivd-green)" : "var(--iv-red)" }}
                    >
                      {stock > 0 ? `En stock : ${stock}` : "Rupture de stock"}
                    </span>
                    {deja > 0 && (
                      <span className="iv-meta" style={{ marginTop: 0, fontWeight: 700 }}>
                        Déjà dans l&apos;intervention : qté {deja}
                      </span>
                    )}
                  </div>
                  <div className="iv-form-grid" style={{ alignItems: "end" }}>
                    <label className="iv-field">
                      <span>Quantité</span>
                      <input
                        className="iv-input"
                        value={qty}
                        onChange={(e) => setQty(e.target.value.replace(/[^\d]/g, ""))}
                        inputMode="numeric"
                        min="1"
                        step="1"
                        aria-label="Quantité à ajouter"
                        disabled={!canEdit || busy}
                      />
                    </label>
                    <button
                      type="button"
                      className="iv-btn iv-btn-primary"
                      disabled={!canEdit || busy || stock <= 0 || insuffisant || quantiteValidee(qty) === null}
                      onClick={() => {
                        const q2 = quantiteValidee(qty);
                        if (q2 !== null) ajouterPiece(fiche, q2);
                      }}
                    >
                      {deja > 0
                        ? `Augmenter la quantité (${deja} → ${deja + q})`
                        : `Ajouter à l'intervention (qté ${q})`}
                    </button>
                    <button
                      type="button"
                      className="iv-btn iv-btn-ghost"
                      disabled={busy}
                      onClick={() => { setFiche(null); setScanErreur(null); setScanInfo(null); }}
                    >
                      Fermer la fiche
                    </button>
                  </div>
                  {insuffisant && (
                    <p role="alert" className="iv-alert iv-alert-error" style={{ marginTop: 0 }}>
                      Stock insuffisant : {deja} déjà dans l&apos;intervention + {q} demandée(s) &gt; {stock} disponible(s). Le serveur refusera l&apos;ajout.
                    </p>
                  )}
                </div>
              );
            })()}

            {/* ---- Catégories officielles du STOCK (22, source unique) ---- */}
            <div className="iv-form-grid">
              <label className="iv-field"><span>Catégorie</span>
                <select
                  className="iv-input"
                  value={catType}
                  onChange={(e)=>{ setCatType(e.target.value); setCatMarque(''); setCatModele(''); setProductId(''); }}
                  disabled={!canEdit||busy}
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
              <label className="iv-field"><span>Marque</span>
                <select className="iv-input" value={catMarque} onChange={(e)=>{ setCatMarque(e.target.value); setCatModele(''); setProductId(''); }} disabled={!canEdit||busy}>
                  <option value="">Toutes marques</option>
                  {catMarques.map((m: string) => <option key={m} value={m}>{m === SANS_MARQUE ? 'Sans marque' : m}</option>)}
                </select>
              </label>
              <label className="iv-field"><span>Modèle / désignation</span>
                <select className="iv-input" value={catModele} onChange={(e)=>{ setCatModele(e.target.value); setProductId(''); }} disabled={!canEdit||busy}>
                  <option value="">Tous modèles</option>
                  {catModeles.map((m: { value: string; label: string; hint?: string }) => <option key={m.value} value={m.value}>{m.label}</option>)}
                </select>
              </label>
            </div>
            <label className="iv-field"><span>Recherche produit</span>
              <input className="iv-input iv-input--long" value={qProduit} onChange={(e)=>setQProduit(e.target.value)} placeholder="Désignation, référence, code-barres, marque…" disabled={!canEdit||busy} aria-label="Rechercher un produit du catalogue STOCK" />
            </label>

            {/* ---- Résultats (désignation, référence, catégorie, prix, dispo) ---- */}
            <div role="list" aria-label="Produits du catalogue STOCK" style={{ display: "grid", gap: 6, maxHeight: 320, overflowY: "auto" }}>
              {produitsFiltres.length === 0 && (
                <p className="iv-meta" style={{ marginTop: 0 }}>Aucun produit ne correspond à ce filtre.</p>
              )}
              {produitsFiltres.slice(0, 30).map((p) => {
                const stock = stockProduit(p);
                const deja = pieces.find((l) => l.id === p.id)?.quantity ?? 0;
                return (
                  <div
                    key={p.id}
                    role="listitem"
                    style={{
                      display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap",
                      border: "1px solid var(--iv-border)", borderRadius: 12,
                      padding: "10px 12px", background: "rgba(18,35,29,0.6)",
                    }}
                  >
                    <span aria-hidden style={{ fontSize: 16 }}>{ICONES_CATEGORIES[p.categorie] ?? "📦"}</span>
                    <div style={{ minWidth: 0, flex: "1 1 180px" }}>
                      <div style={{ fontWeight: 700, fontSize: 13 }}>{p.nom}</div>
                      <div className="iv-meta" style={{ marginTop: 0 }}>
                        Réf {p.reference || "—"} · {LIBELLES_CATEGORIES[p.categorie] ?? p.categorie} · {(Number(p.prixUnitaireCent) / 100).toFixed(2)} DH
                        {deja > 0 ? ` · déjà ${deja} en intervention` : ""}
                      </div>
                    </div>
                    <span className="iv-meta" style={{ marginTop: 0, fontWeight: 700, color: stock > 0 ? "var(--ivd-green)" : "var(--iv-red)" }}>
                      {stock > 0 ? `stock ${stock}` : "rupture"}
                    </span>
                    <button
                      type="button"
                      className="iv-btn iv-btn-sm"
                      disabled={!canEdit || busy || stock <= 0}
                      onClick={() => { setFiche(p); setProductId(p.id); setQty("1"); setScanErreur(null); setScanInfo(null); }}
                    >
                      Sélectionner
                    </button>
                  </div>
                );
              })}
            </div>

            {/* ---- Ajout classique (sélect + quantité) — règles serveur inchangées ---- */}
            <div className="iv-form-grid" style={{ alignItems: 'end' }}>
              <label className="iv-field"><span>Produit catalogue</span>
                <select className="iv-input" value={productId} onChange={(e)=>{ setProductId(e.target.value); const p = produits.find(x => x.id === e.target.value); setFiche(p ?? null); }} disabled={!canEdit||busy}>
                  <option value="">— Sélectionner un produit —</option>
                  {produitsFiltres.map((p: Produit) => {
                    const stock = stockProduit(p);
                    return <option key={p.id} value={p.id}>{p.nom}{p.reference ? ` [${p.reference}]` : ''}{p.marque ? ` · ${p.marque}` : ''} · {(Number(p.prixUnitaireCent)/100).toFixed(2)} DH · Stock {stock}{stock <= 0 ? ' (rupture)' : ''}</option>;
                  })}
                </select>
              </label>
              <label className="iv-field"><span>Quantité</span>
                <input className="iv-input" value={qty} onChange={(e)=>setQty(e.target.value.replace(/[^\d]/g, ""))} inputMode="numeric" min="1" step="1" aria-label="Quantité" disabled={!canEdit||busy} />
              </label>
              <button
                type="button"
                className="iv-btn iv-btn-primary"
                disabled={!canEdit||busy || !productId || quantiteValidee(qty) === null}
                onClick={() => {
                  const p = produits.find(x => x.id === productId);
                  const q2 = quantiteValidee(qty);
                  if (p && q2 !== null) ajouterPiece(p, q2);
                }}
              >
                Ajouter la pièce
              </button>
            </div>

            {pieces.length > 0 && (
              <div className="iv-lines">
                <div className="iv-metric-label">
                  Pièces ajoutées ({pieces.length}) — seront enregistrées avec la fiche
                </div>
                {pieces.map((p, i) => (
                  <div key={`${p.id}-${i}`} className="iv-line">
                    <div>
                      <div className="iv-line-title">{p.label}</div>
                      <div className="iv-line-meta">
                        {p.reference ? `Réf ${p.reference} · ` : ''}{LIBELLES_CATEGORIES[p.categorie] ?? p.categorie} · PU {p.unit_price.toFixed(2)} DH · Sous-total {p.line_total.toFixed(2)} DH
                      </div>
                    </div>
                    <div className="iv-line-side">
                      <label className="iv-field">
                        <span className="iv-sr-only">Qté</span>
                        <input
                          className="iv-input iv-qty"
                          type="number" min="1" step="1" value={p.quantity}
                          aria-label={`Quantité de ${p.label}`}
                          onChange={(e) => updateItemQty(i, Number(e.target.value || 1))}
                        />
                      </label>
                      <button type="button" className="iv-btn iv-btn-sm iv-btn-danger" onClick={() => removePiece(i)}>Retirer</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <p className="iv-meta iv-small">
              Prix issus du catalogue STOCK et recalculés côté serveur à l&apos;enregistrement.
              Aucun stock décrémenté à cette étape : la déduction n&apos;existe qu&apos;à l&apos;encaissement AUTO POS.
            </p>
          </Section>

          {error && <div className="iv-alert iv-alert-error">{error}</div>}
          <div className="iv-form-actions">
            <button disabled={loading} type="submit" className="iv-btn iv-btn-primary iv-btn-lg">{loading ? <><span className="iv-spin" aria-hidden /> Création…</> : 'Créer la fiche intervention'}</button>
            <Link href="/employe/interventions/" className="iv-btn iv-btn-ghost iv-btn-lg">Annuler</Link>
          </div>
        </form>
    </EmployeShell>
  );
}