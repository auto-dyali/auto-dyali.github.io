/* eslint-disable @typescript-eslint/no-explicit-any, react/no-unescaped-entities */
"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createIntervention, addInterventionItem } from "@/modules/interventions/services/intervention.service";
import { listerClients, listerVehicules, creerClient, creerVehicule } from "@/modules/new-pos/services/customers.service";
import { marquesParCategorie, modelesParCategorie, filtrerParCategorie, OptionModele } from "@/modules/new-pos/core/catalogue-cascade";
import { chargerCatalogue } from "@/modules/new-pos/services/products.service";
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
  const [catType, setCatType] = useState("");
  const [catMarque, setCatMarque] = useState("");
  const [catModele, setCatModele] = useState("");
  const [qProduit, setQProduit] = useState("");
  const [productId, setProductId] = useState("");
  const [qty, setQty] = useState("1");
  const [pieces, setPieces] = useState<{ id: string; label: string; quantity: number; unit_price: number; line_total: number }[]>([]);

  async function loadClients() { const r = await listerClients(""); setClients(r.clients ?? []); }
  useEffect(() => { (async () => { try { await loadClients(); } catch (e:any) { setError(e?.message ?? "Erreur chargement clients"); } finally { setLoadingData(false); } })(); }, []);
  useEffect(() => { (async () => { if (!clientId) { setVehicules([]); setVehicleId(""); return; } try { const r = await listerVehicules(clientId); setVehicules(r.vehicules ?? []); } catch { setVehicules([]); } })(); }, [clientId]);
  useEffect(() => { (async () => { try { const r = await chargerCatalogue(); setProduits(r.produits ?? []); } catch (e: any) { console.warn("Erreur chargement catalogue", e); } })(); }, []);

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

  const catTypes = useMemo(() => Array.from(new Set(produits.map(p => p.categorie).filter(Boolean))), [produits]);
  const catMarques = useMemo(() => catType ? marquesParCategorie(produits, catType) : [], [produits, catType]);
  const catModeles = useMemo(() => catType && catMarque ? modelesParCategorie(produits, catType, catMarque) : [] as OptionModele[], [produits, catType, catMarque]);
  const produitsFiltres = useMemo(() => {
    let base = catType ? filtrerParCategorie(produits, { categorie: catType, marque: catMarque || undefined, modele: catModele || undefined } as any) : produits;
    const q = qProduit.trim().toLowerCase();
    if (q) base = base.filter(p => [p.nom, p.reference, p.marque, p.modele, p.categorie].filter(Boolean).join(" ").toLowerCase().includes(q));
    return base;
  }, [produits, catType, catMarque, catModele, qProduit]);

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

  async function addPiece() {
    if (!productId) return;
    const p = produits.find(x => x.id === productId);
    if (!p) return;
    const q = Math.max(1, Number(qty || 1));
    if (Number(p.stock ?? 0) < q) {
      setError(`Stock insuffisant pour "${p.nom}" (disponible: ${Number(p.stock ?? 0)}).`);
      return;
    }
    setPieces(prev => [...prev, {
      id: p.id,
      label: p.nom,
      quantity: q,
      unit_price: Number(p.prixUnitaireCent),
      line_total: q * Number(p.prixUnitaireCent),
    }]);
    setProductId("");
    setQty("1");
  }

  async function updateItemQty(index: number, newQty: number) {
    setPieces(prev => prev.map((item, i) => i === index ? { ...item, quantity: Math.max(1, newQty), line_total: Math.max(1, newQty) * item.unit_price } : item));
  }

  async function removePiece(index: number) {
    setPieces(prev => prev.filter((_, i) => i !== index));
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
    <main className="iv-page">
      <div className="iv-shell iv-shell-narrow">
        <Link href="/employe/interventions/" className="iv-backlink">← Mes interventions</Link>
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
              <input className="iv-input" value={qClient} onChange={e=>setQClient(e.target.value)} placeholder="Ex: Ahmed / 06..." />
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
                  <label className="iv-field"><span>Société (si pro)</span><input className="iv-input" value={ncEntreprise} onChange={e=>setNcEntreprise(e.target.value)} /></label>
                  <label className="iv-field"><span>ICE (si pro)</span><input className="iv-input" value={ncIce} onChange={e=>setNcIce(e.target.value)} /></label>
                  <label className="iv-field"><span>Prénom</span><input className="iv-input" value={ncPrenom} onChange={e=>setNcPrenom(e.target.value)} /></label>
                  <label className="iv-field"><span>Nom *</span><input className="iv-input" value={ncNom} onChange={e=>setNcNom(e.target.value)} /></label>
                  <label className="iv-field"><span>Téléphone principal *</span><input className="iv-input" value={ncTel} onChange={e=>setNcTel(e.target.value)} /></label>
                  <label className="iv-field"><span>Téléphone secondaire</span><input className="iv-input" value={ncTel2} onChange={e=>setNcTel2(e.target.value)} /></label>
                  <label className="iv-field"><span>Email</span><input className="iv-input" value={ncEmail} onChange={e=>setNcEmail(e.target.value)} /></label>
                  <label className="iv-field"><span>Ville</span><input className="iv-input" value={ncVille} onChange={e=>setNcVille(e.target.value)} /></label>
                </div>
                <label className="iv-field"><span>Adresse</span><input className="iv-input" value={ncAdresse} onChange={e=>setNcAdresse(e.target.value)} /></label>
                <div className="iv-form-actions"><button type="button" className="iv-btn" disabled={ncSaving} onClick={onCreateClient}>{ncSaving ? 'Création…' : 'Créer le client'}</button></div>
              </div>
            )}
          </Section>

          <Section title="2. Véhicule" subtitle="Rechercher un véhicule existant du client ou le créer depuis le catalogue international.">
            <label className="iv-field"><span>Recherche rapide véhicule (plaque, marque, modèle, référence)</span>
              <input className="iv-input" value={qVehicule} onChange={(e)=>setQVehicule(e.target.value)} placeholder="Ex. plaque, Clio, Duster, VIN…" disabled={!clientId} aria-label="Recherche rapide véhicule" />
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
                <label className="iv-field" style={{ marginTop: 12 }}><span>Observations véhicule (facultatif)</span><input className="iv-input" value={nvVehObs} onChange={e=>setNvVehObs(e.target.value)} placeholder="Ex. rayure aile droite, accessoires…" /></label>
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
              <label className="iv-field"><span>Motif de visite</span><input className="iv-input" value={motif} onChange={(e) => setMotif(e.target.value)} placeholder="Ex: Vidange + contrôle" maxLength={160} /></label>
            </div>
          </Section>

          <Section title="4. Pièces / fournitures (catalogue STOCK)" subtitle="Sélectionnez les pièces consommées lors de l'intervention.">
            <div className="iv-form-grid">
              <label className="iv-field"><span>Type</span>
                <select className="iv-input" value={catType} onChange={(e)=>{ setCatType(e.target.value); setCatMarque(''); setCatModele(''); setProductId(''); }} disabled={!canEdit||busy}>
                  <option value="">Tous types</option>
                  {catTypes.map(t => <option key={t} value={t}>{t}</option>)}
                </select>
              </label>
              <label className="iv-field"><span>Marque</span>
                <select className="iv-input" value={catMarque} onChange={(e)=>{ setCatMarque(e.target.value); setCatModele(''); setProductId(''); }} disabled={!canEdit||busy || !catType}>
                  <option value="">Toutes marques</option>
                  {catMarques.map((m: string) => <option key={m} value={m}>{m === SANS_MARQUE ? 'Sans marque' : m}</option>)}
                </select>
              </label>
              <label className="iv-field"><span>Modèle / désignation</span>
                <select className="iv-input" value={catModele} onChange={(e)=>{ setCatModele(e.target.value); setProductId(''); }} disabled={!canEdit||busy || !catType}>
                  <option value="">Tous modèles</option>
                  {catModeles.map((m: { value: string; label: string; hint?: string }) => <option key={m.value} value={m.value}>{m.label}</option>)}
                </select>
              </label>
            </div>
            <label className="iv-field"><span>Recherche produit</span>
              <input className="iv-input" value={qProduit} onChange={(e)=>setQProduit(e.target.value)} placeholder="Nom, référence, marque..." disabled={!canEdit||busy} />
            </label>
            <div className="iv-form-grid" style={{ alignItems: 'end' }}>
              <label className="iv-field"><span>Produit</span>
                <select className="iv-input" value={productId} onChange={(e)=>setProductId(e.target.value)} disabled={!canEdit||busy}>
                  <option value="">— Sélectionner un produit —</option>
                  {produitsFiltres.map((p: Produit) => {
                    const stock = Number(p.stock ?? 0);
                    const dispo = stock > 0;
                    return <option key={p.id} value={p.id}>{p.nom}{p.reference ? ` [${p.reference}]` : ''}{p.marque ? ` · ${p.marque}` : ''} · {(Number(p.prixUnitaireCent)/100).toFixed(2)} DH · Stock {stock}{!dispo ? ' (rupture)' : ''}</option>;
                  })}
                </select>
              </label>
              <label className="iv-field"><span>Quantité</span>
                <input className="iv-input" value={qty} onChange={(e)=>setQty(e.target.value)} type="number" min="1" step="1" disabled={!canEdit||busy} />
              </label>
              <button type="button" className="iv-btn iv-btn-primary" disabled={!canEdit||busy || !productId} onClick={addPiece}>Ajouter la pièce</button>
            </div>
            {(() => {
              const p = produits.find(x => x.id === productId);
              if (!p) return null;
              const stock = Number(p.stock ?? 0);
              const q = Math.max(1, Number(qty||1));
              const insuffisant = stock < q;
              return (
                <div className={`iv-alert ${insuffisant ? 'iv-alert-error' : 'iv-alert-success'}`}>
                  <div>
                    <div style={{ fontWeight:700 }}>{p.nom}</div>
                    <div className="iv-small iv-muted" style={{ marginTop:4 }}>
                      Réf: {p.reference || '—'} · Marque: {p.marque || '—'} · Prix: {(Number(p.prixUnitaireCent)/100).toFixed(2)} DH · Unité: {p.unite || 'u'}
                    </div>
                    <div style={{ marginTop:4, fontWeight:700 }}>
                      Stock disponible: {stock} {stock <= 0 ? '— rupture' : insuffisant ? '— quantité insuffisante' : '— disponible'}
                    </div>
                  </div>
                </div>
              );
            })()}
            {pieces.length > 0 && (
              <div className="iv-lines">
                <div className="iv-metric-label">
                  Pièces ajoutées ({pieces.length}) — seront enregistrées avec la fiche
                </div>
                {pieces.map((p, i) => (
                  <div key={`${p.id}-${i}`} className="iv-line">
                    <div>
                      <div className="iv-line-title">{p.label}</div>
                      <div className="iv-line-meta">PU {p.unit_price.toFixed(2)} DH · Sous-total {p.line_total.toFixed(2)} DH</div>
                    </div>
                    <div className="iv-line-side">
                      <label className="iv-field">
                        <span className="iv-sr-only">Qté</span>
                        <input
                          className="iv-input iv-qty"
                          type="number" min="1" step="1" value={p.quantity}
                          onChange={(e) => updateItemQty(i, Number(e.target.value || 1))}
                        />
                      </label>
                      <button type="button" className="iv-btn iv-btn-sm iv-btn-danger" onClick={() => removePiece(i)}>Retirer</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <p className="iv-meta iv-small">Prix issus du catalogue. Aucun stock décrémenté avant encaissement.</p>
          </Section>

          {error && <div className="iv-alert iv-alert-error">{error}</div>}
          <div className="iv-form-actions">
            <button disabled={loading} type="submit" className="iv-btn iv-btn-primary iv-btn-lg">{loading ? <><span className="iv-spin" aria-hidden /> Création…</> : 'Créer la fiche intervention'}</button>
            <Link href="/employe/interventions/" className="iv-btn iv-btn-ghost iv-btn-lg">Annuler</Link>
          </div>
        </form>
      </div>
    </main>
  );
}