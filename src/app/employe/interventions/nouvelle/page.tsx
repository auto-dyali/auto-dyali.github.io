"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createIntervention } from "@/modules/interventions/services/intervention.service";
import { listerClients, listerVehicules, creerClient } from "@/modules/new-pos/services/customers.service";
import type { Client, Vehicule } from "@/modules/new-pos/types";

export default function NouvelleInterventionPage() {
  const router = useRouter();
  const [clients, setClients] = useState<Client[]>([]);
  const [vehicules, setVehicules] = useState<Vehicule[]>([]);
  const [clientId, setClientId] = useState("");
  const [vehicleId, setVehicleId] = useState("");
  const [typeIntervention, setTypeIntervention] = useState("Diagnostic");
  const [motif, setMotif] = useState("");
  const [description, setDescription] = useState("");
  const [diagnostic, setDiagnostic] = useState("");
  const [travaux, setTravaux] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadingData, setLoadingData] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showNewClient, setShowNewClient] = useState(false);
  const [ncNom, setNcNom] = useState("");
  const [ncPrenom, setNcPrenom] = useState("");
  const [ncTel, setNcTel] = useState("");
  const [ncSaving, setNcSaving] = useState(false);

  async function loadClients() {
    const r = await listerClients(""); setClients(r.clients ?? []);
  }
  useEffect(() => { (async () => {
    try { await loadClients(); }
    catch (e: any) { setError(e?.message ?? "Erreur chargement clients"); }
    finally { setLoadingData(false); }
  })(); }, []);

  useEffect(() => { (async () => {
    if (!clientId) { setVehicules([]); setVehicleId(""); return; }
    try { const r = await listerVehicules(clientId); setVehicules(r.vehicules ?? []); }
    catch { setVehicules([]); }
  })(); }, [clientId]);

  async function onCreateClient() {
    setNcSaving(true); setError(null);
    try {
      const r = await creerClient({ nom: ncNom, prenom: ncPrenom, telephone: ncTel, genre: "particulier" });
      if (r.erreur || !r.client) { setError(r.erreur ?? "Création client échouée"); return; }
      await loadClients();
      setClientId(r.client.id);
      setShowNewClient(false);
      setNcNom(""); setNcPrenom(""); setNcTel("");
    } catch (e:any) { setError(e?.message ?? "Erreur création client"); }
    finally { setNcSaving(false); }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true); setError(null);
    try {
      const desc = [
        motif.trim() ? `Motif: ${motif.trim()}` : "",
        description.trim() ? `Problème: ${description.trim()}` : "",
        diagnostic.trim() ? `Diagnostic: ${diagnostic.trim()}` : "",
        travaux.trim() ? `Travaux: ${travaux.trim()}` : "",
      ].filter(Boolean).join("\n");
      const res = await createIntervention({
        client_id: clientId || null,
        vehicle_id: vehicleId || null,
        type_intervention: typeIntervention,
        description: desc || null,
      });
      router.push(`/employe/interventions/${res.id}/`);
    } catch (err: any) {
      setError(err?.message ?? "Erreur lors de la création");
    } finally { setLoading(false); }
  }

  return (
    <main style={{ minHeight: '100vh', background: '#0f1a17', color: '#eef3ee', padding: 16 }}>
      <div style={{ maxWidth: 860, margin: '0 auto' }}>
        <Link href="/employe/interventions/" style={{ color: '#9fb3a5', textDecoration: 'none' }}>← Mes interventions</Link>
        <h1 style={{ margin: '8px 0 6px', fontSize: 28 }}>Nouvelle intervention</h1>
        <p style={{ marginTop: 0, color: '#9fb3a5' }}>Créez la fiche intervention. Le numéro journalier est attribué automatiquement (serveur).</p>
        <form onSubmit={onSubmit} style={{ background: '#16231f', border: '1px solid #294038', borderRadius: 14, padding: 16, display: 'grid', gap: 14 }}>
          <div style={{ display:'grid', gap:14, gridTemplateColumns:'repeat(auto-fit,minmax(240px,1fr))' }}>
            <label style={labelStyle}><span>Client</span>
              <select value={clientId} onChange={(e)=>{ setClientId(e.target.value); setVehicleId(""); }} style={inputStyle} disabled={loadingData}>
                <option value="">— Sélectionner un client —</option>
                {clients.map(c => <option key={c.id} value={c.id}>{c.nomComplet}{c.telephone ? ` (${c.telephone})` : ''}</option>)}
              </select>
            </label>
            <label style={labelStyle}><span>Véhicule</span>
              <select value={vehicleId} onChange={(e)=>setVehicleId(e.target.value)} style={inputStyle} disabled={!clientId}>
                <option value="">{clientId ? '— Sélectionner un véhicule —' : 'Sélectionnez d’abord un client'}</option>
                {vehicules.map(v => <option key={v.id} value={v.id}>{v.plaque} — {[v.marque, v.modele].filter(Boolean).join(' ')}</option>)}
              </select>
            </label>
          </div>

          <div>
            <button type="button" onClick={()=>setShowNewClient(v=>!v)} style={{ background:'transparent', color:'#c8a96a', border:'1px solid #355147', padding:'10px 12px', borderRadius:10 }}>
              {showNewClient ? 'Fermer création client' : '+ Nouveau client (rapide)'}
            </button>
            {showNewClient && (
              <div style={{ marginTop:10, display:'grid', gap:10, gridTemplateColumns:'repeat(auto-fit,minmax(180px,1fr))' }}>
                <input value={ncPrenom} onChange={e=>setNcPrenom(e.target.value)} placeholder="Prénom" style={inputStyle} />
                <input value={ncNom} onChange={e=>setNcNom(e.target.value)} placeholder="Nom *" style={inputStyle} />
                <input value={ncTel} onChange={e=>setNcTel(e.target.value)} placeholder="Téléphone *" style={inputStyle} />
                <button type="button" disabled={ncSaving} onClick={onCreateClient} style={{ background:'#22352f', color:'#eef3ee', border:'1px solid #355147', padding:'12px 14px', borderRadius:10, fontWeight:700 }}>
                  {ncSaving ? 'Création…' : 'Créer client'}
                </button>
              </div>
            )}
            <p style={{ color:'#9fb3a5', fontSize:12, marginBottom:0 }}>Création client soumise aux droits/RLS existants.</p>
          </div>

          <label style={labelStyle}><span>Type d'intervention / motif de visite</span>
            <input value={typeIntervention} onChange={(e) => setTypeIntervention(e.target.value)} required style={inputStyle} placeholder="Ex: Vidange, Freinage, Diagnostic..." />
          </label>
          <label style={labelStyle}><span>Motif / demande client</span>
            <input value={motif} onChange={(e) => setMotif(e.target.value)} style={inputStyle} placeholder="Ce que le client demande" />
          </label>
          <label style={labelStyle}><span>Description du problème signalé</span>
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} style={inputStyle} />
          </label>
          <div style={{ display:'grid', gap:14, gridTemplateColumns:'repeat(auto-fit,minmax(240px,1fr))' }}>
            <label style={labelStyle}><span>Diagnostic (préliminaire)</span>
              <textarea value={diagnostic} onChange={(e) => setDiagnostic(e.target.value)} rows={3} style={inputStyle} />
            </label>
            <label style={labelStyle}><span>Travaux à effectuer</span>
              <textarea value={travaux} onChange={(e) => setTravaux(e.target.value)} rows={3} style={inputStyle} />
            </label>
          </div>

          {error && <div style={{ color: '#fca5a5', background:'#3a1d1d', border:'1px solid #7f1d1d', padding:10, borderRadius:10 }}>{error}</div>}
          <div style={{ display:'flex', gap:10, flexWrap:'wrap' }}>
            <button disabled={loading} type="submit" style={{ background: '#c8a96a', color: '#122018', padding: '14px 16px', borderRadius: 10, border: 0, fontWeight: 700, cursor: 'pointer' }}>
              {loading ? 'Création…' : 'Créer l’intervention'}
            </button>
            <Link href="/employe/interventions/" style={{ padding:'14px 16px', borderRadius:10, border:'1px solid #355147', color:'#eef3ee', textDecoration:'none' }}>Annuler</Link>
          </div>
        </form>
      </div>
    </main>
  );
}

const inputStyle: React.CSSProperties = { background: '#0f1a17', color: '#eef3ee', border: '1px solid #355147', borderRadius: 10, padding: '12px 14px', fontSize: 16, width: '100%' };
const labelStyle: React.CSSProperties = { display: 'grid', gap: 6 };
