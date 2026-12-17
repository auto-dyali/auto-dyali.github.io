/* eslint-disable @typescript-eslint/no-explicit-any, react/no-unescaped-entities */
"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createIntervention } from "@/modules/interventions/services/intervention.service";
import { listerClients, listerVehicules, creerClient, creerVehicule } from "@/modules/new-pos/services/customers.service";
import type { Client, Vehicule } from "@/modules/new-pos/types";

export default function NouvelleInterventionPage() {
  const router = useRouter();
  const [clients, setClients] = useState<Client[]>([]);
  const [vehicules, setVehicules] = useState<Vehicule[]>([]);
  const [qClient, setQClient] = useState("");
  const [clientId, setClientId] = useState("");
  const [vehicleId, setVehicleId] = useState("");
  const [typeIntervention, setTypeIntervention] = useState("Entretien / Vidange");
  const [motif, setMotif] = useState("");
  const [symptomes, setSymptomes] = useState("");
  const [description, setDescription] = useState("");
  const [diagnostic, setDiagnostic] = useState("");
  const [travaux, setTravaux] = useState("");
  const [observations, setObservations] = useState("");
  const [kilometrage, setKilometrage] = useState("");
  const [niveauCarburant, setNiveauCarburant] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadingData, setLoadingData] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // new client
  const [showNewClient, setShowNewClient] = useState(false);
  const [ncType, setNcType] = useState<"particulier"|"professionnel">("particulier");
  const [ncNom, setNcNom] = useState(""); const [ncPrenom, setNcPrenom] = useState("");
  const [ncTel, setNcTel] = useState(""); const [ncTel2, setNcTel2] = useState("");
  const [ncEmail, setNcEmail] = useState(""); const [ncAdresse, setNcAdresse] = useState("");
  const [ncVille, setNcVille] = useState(""); const [ncEntreprise, setNcEntreprise] = useState("");
  const [ncIce, setNcIce] = useState(""); const [ncObs, setNcObs] = useState("");
  const [ncSaving, setNcSaving] = useState(false);

  // new vehicle
  const [showNewVeh, setShowNewVeh] = useState(false);
  const [nvPlaque, setNvPlaque] = useState(""); const [nvMarque, setNvMarque] = useState("");
  const [nvModele, setNvModele] = useState(""); const [nvAnnee, setNvAnnee] = useState("");
  const [nvKm, setNvKm] = useState(""); const [nvFuel, setNvFuel] = useState("");
  const [nvVin, setNvVin] = useState(""); const [nvColor, setNvColor] = useState("");
  const [nvGearbox, setNvGearbox] = useState(""); const [nvVehicleType, setNvVehicleType] = useState("");
  const [nvVehObs, setNvVehObs] = useState(""); const [nvSaving, setNvSaving] = useState(false);

  async function loadClients() { const r = await listerClients(""); setClients(r.clients ?? []); }
  useEffect(() => { (async () => { try { await loadClients(); } catch (e:any) { setError(e?.message ?? "Erreur chargement clients"); } finally { setLoadingData(false); } })(); }, []);
  useEffect(() => { (async () => { if (!clientId) { setVehicules([]); setVehicleId(""); return; } try { const r = await listerVehicules(clientId); setVehicules(r.vehicules ?? []); } catch { setVehicules([]); } })(); }, [clientId]);

  const filteredClients = useMemo(() => {
    const q = qClient.trim().toLowerCase();
    if (!q) return clients;
    return clients.filter(c => [c.nomComplet, c.telephone, c.email, c.code].filter(Boolean).join(" ").toLowerCase().includes(q));
  }, [clients, qClient]);

  async function onCreateClient() {
    setNcSaving(true); setError(null);
    try {
      const r = await creerClient({ nom: ncNom, prenom: ncPrenom, telephone: ncTel, email: ncEmail, adresse: ncAdresse, ville: ncVille, genre: ncType, entreprise: ncEntreprise, notes: ncTel2 ? `Tél. secondaire: ${ncTel2}` : undefined, ice: ncIce || undefined, clientType: ncType });
      if (r.erreur || !r.client) { setError(r.erreur ?? "Création client échouée"); return; }
      await loadClients(); setClientId(r.client.id); setShowNewClient(false);
      setNcNom(""); setNcPrenom(""); setNcTel(""); setNcTel2(""); setNcEmail(""); setNcAdresse(""); setNcVille(""); setNcEntreprise(""); setNcIce("");
    } catch (e:any) { setError(e?.message ?? "Erreur création client"); } finally { setNcSaving(false); }
  }

  async function onCreateVehicle() {
    if (!clientId) { setError("Sélectionnez d'abord un client."); return; }
    setNvSaving(true); setError(null);
    try {
      const r = await creerVehicule({ clientId, plaque: nvPlaque, marque: nvMarque, modele: nvModele, annee: nvAnnee ? Number(nvAnnee) : null, mileage: nvKm ? Number(nvKm) : null, vin: nvVin || null, fuelType: nvFuel || null, color: nvColor || null, gearbox: nvGearbox || null, vehicleType: nvVehicleType || null, observations: nvVehObs || null });
      if (r.erreur || !r.vehicule) { setError(r.erreur ?? "Création véhicule échouée"); return; }
      const vr = await listerVehicules(clientId); setVehicules(vr.vehicules ?? []);
      setVehicleId(r.vehicule.id); setShowNewVeh(false);
      setNvPlaque(""); setNvMarque(""); setNvModele(""); setNvAnnee(""); setNvKm(""); setNvFuel(""); setNvVin(""); setNvColor(""); setNvGearbox(""); setNvVehicleType(""); setNvVehObs("");
    } catch (e:any) { setError(e?.message ?? "Erreur création véhicule"); } finally { setNvSaving(false); }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true); setError(null);
    try {
      const desc = [
        motif.trim() ? `Motif: ${motif.trim()}` : "",
        description.trim() ? `Problème signalé (client): ${description.trim()}` : "",
        symptomes.trim() ? `Symptômes/constat employé: ${symptomes.trim()}` : "",
        diagnostic.trim() ? `Diagnostic: ${diagnostic.trim()}` : "",
        travaux.trim() ? `Travaux demandés/réalisés: ${travaux.trim()}` : "",
        observations.trim() ? `Observations réception: ${observations.trim()}` : "",
        kilometrage.trim() ? `Kilométrage: ${kilometrage.trim()} km` : "",
        niveauCarburant.trim() ? `Niveau carburant: ${niveauCarburant.trim()}` : "",
      ].filter(Boolean).join("\n");
      const res = await createIntervention({
        client_id: clientId || null,
        vehicle_id: vehicleId || null,
        type_intervention: typeIntervention,
        description: desc || null,
        p_arrival_at: null,
        p_mileage_km: kilometrage.trim() ? Number(kilometrage.trim()) : null,
        p_fuel_level: niveauCarburant.trim() || null,
        p_customer_complaint: motif.trim() || null,
        p_symptoms: symptomes.trim() || null,
        p_employee_observations: observations.trim() || null,
        p_diagnosis_text: diagnostic.trim() || null,
        p_requested_work: travaux.trim() || null,
        p_performed_work: null,
        p_vehicle_condition_notes: null,
        p_accessories_notes: null,
        p_body_damage_notes: null,
        p_intervention_category: typeIntervention,
      });
      router.push(`/employe/interventions/`);
    } catch (err: any) { setError(err?.message ?? "Erreur lors de la création"); }
    finally { setLoading(false); }
  }

  const selectedVehicle = vehicules.find(v => v.id === vehicleId);

  return (
    <main style={{ minHeight: '100vh', background: '#0f1a17', color: '#eef3ee', padding: 16, position:'relative', overflow:'hidden' }}>
      <div aria-hidden style={{ position:'absolute', inset:0, backgroundImage:`url(${process.env.NEXT_PUBLIC_SITE_BASE_PATH ?? ""}/images/backgrounds/connexion.webp)`, backgroundSize:'cover', backgroundPosition:'center top', opacity:0.20 }} />
      <div aria-hidden style={{ position:'absolute', inset:0, background:'linear-gradient(180deg, rgba(10,22,18,.74) 0%, rgba(10,22,18,.90) 45%, rgba(8,18,14,.96) 100%)' }} />
      <div style={{ maxWidth: 980, margin: '0 auto', position:'relative', zIndex:1 }}>
        <Link href="/employe/interventions/" style={{ color: '#9fb3a5', textDecoration: 'none' }}>← Mes interventions</Link>
        <h1 style={{ margin: '8px 0 6px', fontSize: 30 }}>Nouvelle intervention</h1>
        <p style={{ marginTop: 0, color: '#9fb3a5' }}>Fiche de prise en charge. Numéro attribué automatiquement (01–50/jour/établissement).</p>

        <form onSubmit={onSubmit} style={{ display:'grid', gap:14 }}>
          <Section title="1. Client" subtitle="Rechercher un client existant ou en créer un nouveau.">
            <label style={labelStyle}><span>Recherche client (nom / téléphone)</span>
              <input value={qClient} onChange={e=>setQClient(e.target.value)} style={inputStyle} placeholder="Ex: Ahmed / 06..." />
            </label>
            <label style={labelStyle}><span>Client</span>
              <select value={clientId} onChange={(e)=>{ setClientId(e.target.value); setVehicleId(""); }} style={inputStyle} disabled={loadingData}>
                <option value="">— Sélectionner un client —</option>
                {filteredClients.map(c => <option key={c.id} value={c.id}>{c.nomComplet}{c.telephone ? ` (${c.telephone})` : ''}</option>)}
              </select>
            </label>
            <button type="button" onClick={()=>setShowNewClient(v=>!v)} style={ghostBtn}>{showNewClient ? 'Fermer' : '+ Nouveau client'}</button>
            {showNewClient && (
              <div style={subBox}>
                <div style={grid2}>
                  <label style={labelStyle}><span>Type</span><select value={ncType} onChange={e=>setNcType(e.target.value as any)} style={inputStyle}><option value="particulier">Particulier</option><option value="professionnel">Professionnel</option></select></label>
                  <label style={labelStyle}><span>Société (si pro)</span><input value={ncEntreprise} onChange={e=>setNcEntreprise(e.target.value)} style={inputStyle} /></label>
                  <label style={labelStyle}><span>ICE (si pro)</span><input value={ncIce} onChange={e=>setNcIce(e.target.value)} style={inputStyle} /></label>
                  <label style={labelStyle}><span>Prénom</span><input value={ncPrenom} onChange={e=>setNcPrenom(e.target.value)} style={inputStyle} /></label>
                  <label style={labelStyle}><span>Nom *</span><input value={ncNom} onChange={e=>setNcNom(e.target.value)} style={inputStyle} /></label>
                  <label style={labelStyle}><span>Téléphone principal *</span><input value={ncTel} onChange={e=>setNcTel(e.target.value)} style={inputStyle} /></label>
                  <label style={labelStyle}><span>Téléphone secondaire</span><input value={ncTel2} onChange={e=>setNcTel2(e.target.value)} style={inputStyle} /></label>
                  <label style={labelStyle}><span>Email</span><input value={ncEmail} onChange={e=>setNcEmail(e.target.value)} style={inputStyle} /></label>
                  <label style={labelStyle}><span>Ville</span><input value={ncVille} onChange={e=>setNcVille(e.target.value)} style={inputStyle} /></label>
                </div>
                <label style={labelStyle}><span>Adresse</span><input value={ncAdresse} onChange={e=>setNcAdresse(e.target.value)} style={inputStyle} /></label>
                <button type="button" disabled={ncSaving} onClick={onCreateClient} style={secondaryBtn}>{ncSaving ? 'Création…' : 'Créer le client'}</button>
              </div>
            )}
          </Section>

          <Section title="2. Véhicule" subtitle="Matricule obligatoire. Sélectionner un véhicule existant ou en créer un.">
            <label style={labelStyle}><span>Véhicule du client</span>
              <select value={vehicleId} onChange={(e)=>setVehicleId(e.target.value)} style={inputStyle} disabled={!clientId}>
                <option value="">{clientId ? '— Sélectionner un véhicule —' : 'Sélectionnez d’abord un client'}</option>
                {vehicules.map(v => <option key={v.id} value={v.id}>{v.plaque} — {[v.marque, v.modele].filter(Boolean).join(' ')}{v.annee ? ` (${v.annee})` : ''}</option>)}
              </select>
            </label>
            {selectedVehicle && <div style={{ color:'#cfdad3', fontSize:13, background:'#101b18', border:'1px solid #223732', padding:10, borderRadius:10 }}>Sélectionné: <strong>{selectedVehicle.plaque}</strong> · {[selectedVehicle.marque, selectedVehicle.modele].filter(Boolean).join(' ')} {selectedVehicle.annee ? `· ${selectedVehicle.annee}`:''}</div>}
            <button type="button" onClick={()=>setShowNewVeh(v=>!v)} style={ghostBtn}>{showNewVeh ? 'Fermer' : '+ Nouveau véhicule'}</button>
            {showNewVeh && (
              <div style={subBox}>
                <div style={grid2}>
                  <label style={labelStyle}><span>Immatriculation / matricule *</span><input value={nvPlaque} onChange={e=>setNvPlaque(e.target.value.toUpperCase())} style={inputStyle} placeholder="AA-123-BB" /></label>
                  <label style={labelStyle}><span>Marque *</span><input value={nvMarque} onChange={e=>setNvMarque(e.target.value)} style={inputStyle} /></label>
                  <label style={labelStyle}><span>Modèle *</span><input value={nvModele} onChange={e=>setNvModele(e.target.value)} style={inputStyle} /></label>
                  <label style={labelStyle}><span>Année</span><input value={nvAnnee} onChange={e=>setNvAnnee(e.target.value)} style={inputStyle} type="number" /></label>
                  <label style={labelStyle}><span>Kilométrage</span><input value={nvKm} onChange={e=>setNvKm(e.target.value)} style={inputStyle} type="number" min="0" /></label>
                  <label style={labelStyle}><span>Carburant</span><select value={nvFuel} onChange={e=>setNvFuel(e.target.value)} style={inputStyle}><option value="">—</option><option>Diesel</option><option>Essence</option><option>Hybride</option><option>Électrique</option><option>Autre</option></select></label>
                  <label style={labelStyle}><span>VIN / châssis (facultatif)</span><input value={nvVin} onChange={e=>setNvVin(e.target.value)} style={inputStyle} /></label>
                  <label style={labelStyle}><span>Couleur</span><input value={nvColor} onChange={e=>setNvColor(e.target.value)} style={inputStyle} /></label>
                  <label style={labelStyle}><span>Boîte de vitesses</span><select value={nvGearbox} onChange={e=>setNvGearbox(e.target.value)} style={inputStyle}><option value="">—</option><option>Manuelle</option><option>Automatique</option></select></label>
                  <label style={labelStyle}><span>Type de véhicule</span><select value={nvVehicleType} onChange={e=>setNvVehicleType(e.target.value)} style={inputStyle}><option value="">—</option><option>Voiture</option><option>Utilitaire</option><option>Camion</option><option>Moto</option><option>Autre</option></select></label>
                  <label style={labelStyle}><span>Observations véhicule</span><input value={nvVehObs} onChange={e=>setNvVehObs(e.target.value)} style={inputStyle} /></label>
                </div>
                <button type="button" disabled={nvSaving || !clientId} onClick={onCreateVehicle} style={secondaryBtn}>{nvSaving ? 'Création…' : 'Créer le véhicule'}</button>
              </div>
            )}
          </Section>

          <Section title="3. Réception / diagnostic" subtitle="Séparez la demande client, le constat et le diagnostic.">
            <div style={grid2}>
              <label style={labelStyle}><span>Type d'intervention *</span>
                <select value={typeIntervention} onChange={(e)=>setTypeIntervention(e.target.value)} style={inputStyle}>
                  {['Entretien / Vidange','Freinage','Diagnostic','Mécanique','Électricité','Climatisation','Pneus','Carrosserie','Autre'].map(t => <option key={t} value={t}>{t}</option>)}
                </select>
              </label>
              <label style={labelStyle}><span>Kilométrage actuel</span><input value={kilometrage} onChange={e=>setKilometrage(e.target.value)} style={inputStyle} type="number" min="0" /></label>
              <label style={labelStyle}><span>Niveau carburant (facultatif)</span><select value={niveauCarburant} onChange={e=>setNiveauCarburant(e.target.value)} style={inputStyle}><option value="">—</option><option>1/4</option><option>1/2</option><option>3/4</option><option>Plein</option><option>Réserve</option></select></label>
              <label style={labelStyle}><span>Motif de visite</span><input value={motif} onChange={(e) => setMotif(e.target.value)} style={inputStyle} placeholder="Ex: Vidange + contrôle" /></label>
            </div>
            <label style={labelStyle}><span>Problème signalé par le client</span><textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} style={inputStyle} /></label>
            <label style={labelStyle}><span>Symptômes / constat employé</span><textarea value={symptomes} onChange={(e) => setSymptomes(e.target.value)} rows={2} style={inputStyle} /></label>
            <label style={labelStyle}><span>Diagnostic (mécanicien)</span><textarea value={diagnostic} onChange={(e) => setDiagnostic(e.target.value)} rows={3} style={inputStyle} /></label>
            <label style={labelStyle}><span>Travaux demandés / à effectuer</span><textarea value={travaux} onChange={(e) => setTravaux(e.target.value)} rows={3} style={inputStyle} placeholder="Ex: Vidange moteur, filtre huile, filtre air..." /></label>
            <label style={labelStyle}><span>Observations réception / état véhicule</span><textarea value={observations} onChange={(e) => setObservations(e.target.value)} rows={2} style={inputStyle} placeholder="Rayures, accessoires remis, remarques..." /></label>
          </Section>

          {error && <div style={{ color: '#fca5a5', background:'#3a1d1d', border:'1px solid #7f1d1d', padding:12, borderRadius:10 }}>{error}</div>}
          <div style={{ display:'flex', gap:10, flexWrap:'wrap' }}>
            <button disabled={loading} type="submit" style={{ background: '#c8a96a', color: '#122018', padding: '16px 18px', borderRadius: 12, border: 0, fontWeight: 800, cursor: 'pointer', minHeight:52, fontSize:16, flex:'1 1 260px' }}>{loading ? 'Création…' : 'Créer la fiche intervention'}</button>
            <Link href="/employe/interventions/" style={{ padding:'16px 18px', borderRadius:12, border:'1px solid #355147', color:'#eef3ee', textDecoration:'none', minHeight:52, display:'inline-flex', alignItems:'center' }}>Annuler</Link>
          </div>
        </form>
      </div>
    </main>
  );
}

function Section({ title, subtitle, children }: { title: string; subtitle?: string; children: any }) {
  return <section style={{ background:'#16231f', border:'1px solid #294038', borderRadius:16, padding:16, display:'grid', gap:12 }}>
    <div><h2 style={{ margin:0, fontSize:20 }}>{title}</h2>{subtitle && <p style={{ margin:'6px 0 0', color:'#9fb3a5', fontSize:13 }}>{subtitle}</p>}</div>
    {children}
  </section>;
}

const inputStyle: React.CSSProperties = { background: '#0f1a17', color: '#eef3ee', border: '1px solid #355147', borderRadius: 12, padding: '14px 14px', fontSize: 16, width: '100%', minHeight: 48, boxSizing: 'border-box' };
const labelStyle: React.CSSProperties = { display: 'grid', gap: 6, fontSize:14 };
const grid2: React.CSSProperties = { display:'grid', gap:12, gridTemplateColumns:'repeat(auto-fit,minmax(220px,1fr))' };
const subBox: React.CSSProperties = { background:'#101b18', border:'1px solid #223732', borderRadius:12, padding:12, display:'grid', gap:10 };
const ghostBtn: React.CSSProperties = { background:'transparent', color:'#c8a96a', border:'1px solid #355147', padding:'12px 14px', borderRadius:10, minHeight:44, fontWeight:700, justifySelf:'start' };
const secondaryBtn: React.CSSProperties = { background:'#22352f', color:'#eef3ee', border:'1px solid #355147', padding:'12px 14px', borderRadius:10, minHeight:48, fontWeight:700, justifySelf:'start' };
