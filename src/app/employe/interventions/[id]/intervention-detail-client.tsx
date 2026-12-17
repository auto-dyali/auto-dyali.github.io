/* eslint-disable @typescript-eslint/no-explicit-any, react-hooks/purity, react/no-unescaped-entities */
"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import type { Intervention, InterventionItem } from "@/modules/interventions/types/intervention.types";
import { getIntervention, listInterventionItems, listInterventionEvents, timerStart, timerPause, timerResume, timerFinish, submitToCashier, setInterventionLabor, addInterventionItem, removeInterventionItem, updateInterventionItem, updateIntervention } from "@/modules/interventions/services/intervention.service";
import { formatInterventionStatus, interventionStatusColor, formatSeconds } from "@/modules/interventions/utils/intervention-format";
import { chargerCatalogue } from "@/modules/new-pos/services/products.service";
import { listerClients, listerVehicules } from "@/modules/new-pos/services/customers.service";
import { filtrerParCategorie, marquesParCategorie, modelesParCategorie, SANS_MARQUE } from "@/modules/new-pos/core/catalogue-cascade.ts";
import type { Client, Produit, Vehicule } from "@/modules/new-pos/types";
import type { InterventionEvent } from "@/modules/interventions/types/intervention.types";

export default function InterventionDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params?.id;
  const [it, setIt] = useState<Intervention | null>(null);
  const [items, setItems] = useState<InterventionItem[]>([]);
  const [events, setEvents] = useState<InterventionEvent[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [vehicules, setVehicules] = useState<Vehicule[]>([]);
  const [produits, setProduits] = useState<Produit[]>([]);
  const [catType, setCatType] = useState("");
  const [catMarque, setCatMarque] = useState("");
  const [catModele, setCatModele] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [laborLabel, setLaborLabel] = useState("Main-d'œuvre");
  const [laborAmount, setLaborAmount] = useState("0");
  const [clientId, setClientId] = useState("");
  const [vehicleId, setVehicleId] = useState("");
  const [typeIntervention, setTypeIntervention] = useState("");
  const [description, setDescription] = useState("");
  const [productId, setProductId] = useState("");
  const [qty, setQty] = useState("1");
  const [qProduit, setQProduit] = useState("");
  const [tick, setTick] = useState(Date.now());
  const [selectedVehicle, setSelectedVehicle] = useState<Vehicule | null>(null);
  // Champs structurés (migration 0068)
  const [arrivalAt, setArrivalAt] = useState("");
  const [mileageKm, setMileageKm] = useState("");
  const [fuelLevel, setFuelLevel] = useState("");
  const [customerComplaint, setCustomerComplaint] = useState("");
  const [symptoms, setSymptoms] = useState("");
  const [employeeObservations, setEmployeeObservations] = useState("");
  const [diagnosisText, setDiagnosisText] = useState("");
  const [requestedWork, setRequestedWork] = useState("");
  const [performedWork, setPerformedWork] = useState("");
  const [vehicleConditionNotes, setVehicleConditionNotes] = useState("");
  const [accessoriesNotes, setAccessoriesNotes] = useState("");
  const [bodyDamageNotes, setBodyDamageNotes] = useState("");
  const [interventionCategory, setInterventionCategory] = useState("");

  async function refresh() {
    if (!id) return;
    const [a, b, ev] = await Promise.all([getIntervention(id), listInterventionItems(id), listInterventionEvents(id)]);
    setIt(a); setItems(b); setEvents(ev);
    if (a) {
      setClientId(a.client_id ?? "");
      setVehicleId(a.vehicle_id ?? "");
      setTypeIntervention(a.type_intervention ?? "");
      setDescription(a.description ?? "");
      setArrivalAt(a.arrival_at ?? "");
      setMileageKm(a.mileage_km != null ? String(a.mileage_km) : "");
      setFuelLevel(a.fuel_level ?? "");
      setCustomerComplaint(a.customer_complaint ?? "");
      setSymptoms(a.symptoms ?? "");
      setEmployeeObservations(a.employee_observations ?? "");
      setDiagnosisText(a.diagnosis_text ?? "");
      setRequestedWork(a.requested_work ?? "");
      setPerformedWork(a.performed_work ?? "");
      setVehicleConditionNotes(a.vehicle_condition_notes ?? "");
      setAccessoriesNotes(a.accessories_notes ?? "");
      setBodyDamageNotes(a.body_damage_notes ?? "");
      setInterventionCategory(a.intervention_category ?? "");
      const mo = b.find(x => x.kind === 'main_oeuvre');
      if (mo) { setLaborLabel(mo.label); setLaborAmount(String(mo.unit_price)); }
      if (a.vehicle_id) {
        setSelectedVehicle(vehicules.find(x => x.id === a.vehicle_id) ?? null);
      } else {
        setSelectedVehicle(null);
      }
    }
  }

  useEffect(() => { (async () => {
    try {
      await refresh();
      const [c, cat] = await Promise.all([listerClients(""), chargerCatalogue()]);
      setClients(c.clients ?? []);
      setProduits((cat.produits ?? []));
    } catch (e:any) { setError(e?.message ?? 'Erreur'); }
    finally { setLoading(false); }
  })(); }, [id]);

  useEffect(() => { (async () => {
    if (!clientId) { setVehicules([]); setVehicleId(""); return; }
    const r = await listerVehicules(clientId);
    setVehicules(r.vehicules ?? []);
  })(); }, [clientId]);

  useEffect(() => { const t = setInterval(() => setTick(Date.now()), 1000); return () => clearInterval(t); }, []);

  const elapsed = useMemo(() => {
    if (!it) return 0;
    let s = Number(it.active_seconds || 0);
    if (it.status === 'en_cours' && it.last_started_at) s += Math.max(0, Math.floor((tick - new Date(it.last_started_at).getTime()) / 1000));
    return s;
  }, [it, tick]);

  const catTypes = useMemo(() => Array.from(new Set(produits.map(p => p.categorie).filter(Boolean))), [produits]);
  const catMarques = useMemo(() => catType ? marquesParCategorie(produits, catType) : [], [produits, catType]);
  const catModeles = useMemo(() => catType && catMarque ? modelesParCategorie(produits, catType, catMarque) : [], [produits, catType, catMarque]);
  const produitsFiltres = useMemo(() => {
    let base = catType ? filtrerParCategorie(produits, { categorie: catType, marque: catMarque || undefined, modele: catModele || undefined } as any) : produits;
    const q = qProduit.trim().toLowerCase();
    if (q) base = base.filter(p => [p.nom, p.reference, p.marque, p.modele, p.categorie].filter(Boolean).join(' ').toLowerCase().includes(q));
    return base;
  }, [produits, catType, catMarque, catModele, qProduit]);

  async function run(fn: () => Promise<any>) {
    setBusy(true); setError(null);
    try {
      const res = await fn();
      if (res && res.ok === false) setError(res.message || res.error || 'Action refusée');
      await refresh();
    } catch (e:any) { setError(e?.message ?? 'Erreur'); }
    finally { setBusy(false); }
  }

  const basePath = process.env.NEXT_PUBLIC_SITE_BASE_PATH ?? "";
  const bg = (<><div aria-hidden style={{ position:'absolute', inset:0, backgroundImage:`url(${basePath}/images/backgrounds/connexion.webp)`, backgroundSize:'cover', backgroundPosition:'center top', opacity:0.20 }} /><div aria-hidden style={{ position:'absolute', inset:0, background:'linear-gradient(180deg, rgba(10,22,18,.74) 0%, rgba(10,22,18,.90) 45%, rgba(8,18,14,.96) 100%)' }} /></>);
  if (loading) return <main style={{...page, position:'relative', overflow:'hidden'}}>{bg}<div style={{position:'relative',zIndex:1}}><p>Chargement…</p></div></main>;
  if (!it) return <main style={{...page, position:'relative', overflow:'hidden'}}>{bg}<div style={{position:'relative',zIndex:1}}><p>Intervention introuvable.</p><Link href="/employe/interventions/" style={{color:'#9fb3a5'}}>Retour</Link></div></main>;

  const canEdit = ['brouillon','en_cours','en_pause','terminee'].includes(it.status);
  const canStart = ['brouillon','en_pause'].includes(it.status);
  const canPause = it.status === 'en_cours';
  const canResume = it.status === 'en_pause';
  const canFinish = ['en_cours','en_pause'].includes(it.status);
  const canSubmit = it.status === 'terminee';

  return (
    <main style={{...page, position:'relative', overflow:'hidden'}}>
      {bg}
      <div style={{ maxWidth: 980, margin: '0 auto', display: 'grid', gap: 16, position:'relative', zIndex:1 }}>
        <div>
          <Link href="/employe/interventions/" style={{ color: '#9fb3a5', textDecoration: 'none' }}>← Mes interventions</Link>
          <div style={{ display:'flex', justifyContent:'space-between', gap:12, flexWrap:'wrap', marginTop:8 }}>
            <div>
              <h1 style={{ margin: 0, fontSize: 28 }}>{it.reference_code}</h1>
              <div style={{ color: '#9fb3a5', marginTop: 4 }}>N° {it.daily_number} · {it.day_date}</div>
            </div>
            <span style={{ alignSelf:'flex-start', background: interventionStatusColor(it.status)+'22', color: interventionStatusColor(it.status), border:`1px solid ${interventionStatusColor(it.status)}55`, padding:'8px 12px', borderRadius:999, fontWeight:700 }}>
              {formatInterventionStatus(it.status)}
            </span>
          </div>
        </div>

        {error && <div style={{ background:'#3a1d1d', border:'1px solid #7f1d1d', color:'#fecaca', padding:12, borderRadius:10 }}>{error}</div>}

        <section style={card}>
          <h2 style={h2}>Véhicule / client</h2>
          <div style={{ display:'grid', gap:10, gridTemplateColumns:'repeat(auto-fit,minmax(240px,1fr))' }}>
            <label style={label}><span>Client</span>
              <select value={clientId} onChange={(e)=>{ setClientId(e.target.value); setVehicleId(""); }} style={input} disabled={!canEdit||busy}>
                <option value="">— Sélectionner —</option>
                {clients.map(c => <option key={c.id} value={c.id}>{c.nomComplet}{c.telephone ? ` (${c.telephone})` : ''}</option>)}
              </select>
            </label>
            <label style={label}><span>Véhicule</span>
              <select value={vehicleId} onChange={(e)=>setVehicleId(e.target.value)} style={input} disabled={!canEdit||busy || !clientId}>
                <option value="">— Sélectionner —</option>
                {vehicules.map(v => <option key={v.id} value={v.id}>{v.plaque} — {v.marque} {v.modele}</option>)}
              </select>
            </label>
            <label style={label}><span>Type d'intervention</span>
              <input value={typeIntervention} onChange={(e)=>setTypeIntervention(e.target.value)} style={input} disabled={!canEdit||busy} />
            </label>
          </div>
          {it.vehicle_id && (
            <div style={{ marginTop:10, display:'grid', gap:10, gridTemplateColumns:'repeat(auto-fit,minmax(200px,1fr))' }}>
              <div style={{ background:'#101b18', border:'1px solid #223732', borderRadius:10, padding:'10px 12px' }}>
                <div style={{ color:'#9fb3a5', fontSize:11, textTransform:'uppercase', letterSpacing:'0.05em' }}>Immatriculation</div>
                <div style={{ fontWeight:700 }}>{selectedVehicle?.plaque || '—'}</div>
              </div>
              <div style={{ background:'#101b18', border:'1px solid #223732', borderRadius:10, padding:'10px 12px' }}>
                <div style={{ color:'#9fb3a5', fontSize:11, textTransform:'uppercase', letterSpacing:'0.05em' }}>Marque · Modèle</div>
                <div style={{ fontWeight:700 }}>{[selectedVehicle?.marque, selectedVehicle?.modele].filter(Boolean).join(' ') || '—'}</div>
              </div>
              <div style={{ background:'#101b18', border:'1px solid #223732', borderRadius:10, padding:'10px 12px' }}>
                <div style={{ color:'#9fb3a5', fontSize:11, textTransform:'uppercase', letterSpacing:'0.05em' }}>Année · km</div>
                <div style={{ fontWeight:700 }}>{(selectedVehicle?.annee ? selectedVehicle.annee + ' · ' : '') + (selectedVehicle?.kilometrage ? selectedVehicle.kilometrage + ' km' : '') || '—'}</div>
              </div>
              <div style={{ background:'#101b18', border:'1px solid #223732', borderRadius:10, padding:'10px 12px' }}>
                <div style={{ color:'#9fb3a5', fontSize:11, textTransform:'uppercase', letterSpacing:'0.05em' }}>Carburant · VIN</div>
                <div style={{ fontWeight:700 }}>{(selectedVehicle?.motorisation || selectedVehicle?.vin || '—')}</div>
              </div>
            </div>
          )}
          {it.vehicle_id && (
            <div style={{ marginTop:16, background:'#101b18', border:'1px solid #223732', borderRadius:10, padding:'10px 12px' }}>
              <div style={{ display:'grid', gap:8, gridTemplateColumns:'repeat(auto-fit,minmax(200px,1fr))' }}>
                <div style={{ background:'#0f1a17', border:'1px solid #223732', borderRadius:8, padding:'8px 10px' }}>
                  <div style={{ color:'#9fb3a5', fontSize:11, textTransform:'uppercase', letterSpacing:'0.05em' }}>Réception</div>
                  <div style={{ fontWeight:700, fontSize:13 }}>{it.arrival_at ? new Date(it.arrival_at).toLocaleString('fr-MA') : '—'}</div>
                </div>
                <div style={{ background:'#0f1a17', border:'1px solid #223732', borderRadius:8, padding:'8px 10px' }}>
                  <div style={{ color:'#9fb3a5', fontSize:11, textTransform:'uppercase', letterSpacing:'0.05em' }}>Kilométrage réception</div>
                  <div style={{ fontWeight:700, fontSize:13 }}>{it.mileage_km ? it.mileage_km + ' km' : '—'}</div>
                </div>
                <div style={{ background:'#0f1a17', border:'1px solid #223732', borderRadius:8, padding:'8px 10px' }}>
                  <div style={{ color:'#9fb3a5', fontSize:11, textTransform:'uppercase', letterSpacing:'0.05em' }}>Niveau carburant</div>
                  <div style={{ fontWeight:700, fontSize:13 }}>{it.fuel_level || '—'}</div>
                </div>
              </div>
            </div>
          )}
          <label style={{...label, marginTop:10}}><span>Description / diagnostic structuré</span>
            <textarea value={description} onChange={(e)=>setDescription(e.target.value)} style={input} rows={3} disabled={!canEdit||busy} />
          </label>
          {it.cancel_reason && (
            <div style={{ marginTop:10, background:'#3a1d1d', border:'1px solid #7f1d1d', borderRadius:10, padding:12 }}>
              <div style={{ color:'#fca5a5', fontSize:12, fontWeight:700, marginBottom:4 }}>Annulé / Refusé</div>
              <div style={{ color:'#fecaca', fontSize:13 }}>{it.cancel_reason}</div>
            </div>
          )}
          <div style={{ marginTop:10 }}>
            <button disabled={!canEdit||busy} style={btn(canEdit)} onClick={() => run(() => updateIntervention(it.id, { client_id: clientId || null, vehicle_id: vehicleId || null, type_intervention: typeIntervention, description, p_arrival_at: arrivalAt, p_mileage_km: mileageKm ? Number(mileageKm) : null, p_fuel_level: fuelLevel, p_customer_complaint: customerComplaint, p_symptoms: symptoms, p_employee_observations: employeeObservations, p_diagnosis_text: diagnosisText, p_requested_work: requestedWork, p_performed_work: performedWork, p_vehicle_condition_notes: vehicleConditionNotes, p_accessories_notes: accessoriesNotes, p_body_damage_notes: bodyDamageNotes, p_intervention_category: interventionCategory }))}>Enregistrer</button>
          </div>
        </section>

        <section style={card}>
          <h2 style={h2}>Diagnostic et travaux</h2>
          <div style={{ display:'grid', gap:10, gridTemplateColumns:'repeat(auto-fit,minmax(200px,1fr))' }}>
            <div style={{ background:'#0f1a17', border:'1px solid #223732', borderRadius:8, padding:'8px 10px' }}>
              <div style={{ color:'#9fb3a5', fontSize:11, textTransform:'uppercase', letterSpacing:'0.05em' }}>Motif client</div>
              <div style={{ fontWeight:700, fontSize:13 }}>{customerComplaint || '—'}</div>
            </div>
            <div style={{ background:'#0f1a17', border:'1px solid #223732', borderRadius:8, padding:'8px 10px' }}>
              <div style={{ color:'#9fb3a5', fontSize:11, textTransform:'uppercase', letterSpacing:'0.05em' }}>Symptômes</div>
              <div style={{ fontWeight:700, fontSize:13 }}>{symptoms || '—'}</div>
            </div>
            <div style={{ background:'#0f1a17', border:'1px solid #223732', borderRadius:8, padding:'8px 10px' }}>
              <div style={{ color:'#9fb3a5', fontSize:11, textTransform:'uppercase', letterSpacing:'0.05em' }}>Diagnostic</div>
              <div style={{ fontWeight:700, fontSize:13 }}>{diagnosisText || '—'}</div>
            </div>
            <div style={{ background:'#0f1a17', border:'1px solid #223732', borderRadius:8, padding:'8px 10px' }}>
              <div style={{ color:'#9fb3a5', fontSize:11, textTransform:'uppercase', letterSpacing:'0.05em' }}>Travaux demandés</div>
              <div style={{ fontWeight:700, fontSize:13 }}>{requestedWork || '—'}</div>
            </div>
            <div style={{ background:'#0f1a17', border:'1px solid #223732', borderRadius:8, padding:'8px 10px' }}>
              <div style={{ color:'#9fb3a5', fontSize:11, textTransform:'uppercase', letterSpacing:'0.05em' }}>Travaux réalisés</div>
              <div style={{ fontWeight:700, fontSize:13 }}>{performedWork || '—'}</div>
            </div>
            <div style={{ background:'#0f1a17', border:'1px solid #223732', borderRadius:8, padding:'8px 10px' }}>
              <div style={{ color:'#9fb3a5', fontSize:11, textTransform:'uppercase', letterSpacing:'0.05em' }}>État véhicule</div>
              <div style={{ fontWeight:700, fontSize:13 }}>{vehicleConditionNotes || '—'}</div>
            </div>
            <div style={{ background:'#0f1a17', border:'1px solid #223732', borderRadius:8, padding:'8px 10px' }}>
              <div style={{ color:'#9fb3a5', fontSize:11, textTransform:'uppercase', letterSpacing:'0.05em' }}>Accessoires</div>
              <div style={{ fontWeight:700, fontSize:13 }}>{accessoriesNotes || '—'}</div>
            </div>
            <div style={{ background:'#0f1a17', border:'1px solid #223732', borderRadius:8, padding:'8px 10px' }}>
              <div style={{ color:'#9fb3a5', fontSize:11, textTransform:'uppercase', letterSpacing:'0.05em' }}>Dommages</div>
              <div style={{ fontWeight:700, fontSize:13 }}>{bodyDamageNotes || '—'}</div>
            </div>
            <div style={{ background:'#0f1a17', border:'1px solid #223732', borderRadius:8, padding:'8px 10px' }}>
              <div style={{ color:'#9fb3a5', fontSize:11, textTransform:'uppercase', letterSpacing:'0.05em' }}>Catégorie</div>
              <div style={{ fontWeight:700, fontSize:13 }}>{interventionCategory || '—'}</div>
            </div>
          </div>
        </section>

        <section style={card}>
          <div style={{ display:'flex', justifyContent:'space-between', gap:16, flexWrap:'wrap', alignItems:'center' }}>
            <div style={{ display:'flex', alignItems:'center', gap:10 }}>
              <div style={{ color:'#9fb3a5', fontSize:13 }}>Chronomètre (serveur)</div>
              {it.status === 'en_cours' && (
                <span style={{ display:'inline-block', width:8, height:8, borderRadius:'50%', background:'#34d399', animation:'pulse 2s infinite' }} />
              )}
              <div style={{ fontSize: 40, fontWeight: 800, letterSpacing: 1 }}>{formatSeconds(elapsed)}</div>
            </div>
            <div style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
              <button disabled={busy || !canStart} onClick={() => run(() => timerStart(it.id))} style={{...btn(canStart), minHeight:46, minWidth:110}}>Démarrer</button>
              <button disabled={busy || !canPause} onClick={() => run(() => timerPause(it.id))} style={{...btn(canPause), minHeight:46, minWidth:110}}>Pause</button>
              <button disabled={busy || !canResume} onClick={() => run(() => timerResume(it.id))} style={{...btn(canResume), minHeight:46, minWidth:110}}>Reprendre</button>
              <button disabled={busy || !canFinish} onClick={() => run(() => timerFinish(it.id))} style={{...btn(canFinish, true), minHeight:46, minWidth:110}}>Terminer</button>
            </div>
          </div>
          <p style={{ color:'#9fb3a5', marginTop:10, marginBottom:0, fontSize:13 }}>Chronomètre indépendant de ce ticket. Mise en pause manuelle obligatoire. Plusieurs tickets peuvent courir simultanément.</p>
          <style>{`@keyframes pulse { 0%,100%{opacity:1} 50%{opacity:0.4} }`}</style>
        </section>

        <section style={card}>
          <h2 style={h2}>Pièces / fournitures (catalogue stock)</h2>
          <p style={{ color:'#9fb3a5', marginTop:0, fontSize:13 }}>Catalogue unique de l'établissement. Vérifiez le stock disponible avant ajout.</p>
          <div style={{ display:'grid', gap:10, gridTemplateColumns:'repeat(auto-fit,minmax(180px,1fr))', marginBottom:10 }}>
            <label style={label}><span>Type</span>
              <select value={catType} onChange={(e)=>{ setCatType(e.target.value); setCatMarque(''); setCatModele(''); setProductId(''); }} style={input} disabled={!canEdit||busy}>
                <option value="">Tous types</option>
                {catTypes.map(t => <option key={t} value={t}>{t}</option>)}
              </select>
            </label>
            <label style={label}><span>Marque</span>
              <select value={catMarque} onChange={(e)=>{ setCatMarque(e.target.value); setCatModele(''); setProductId(''); }} style={input} disabled={!canEdit||busy || !catType}>
                <option value="">Toutes marques</option>
                {catMarques.map(m => <option key={m} value={m}>{m === SANS_MARQUE ? 'Sans marque' : m}</option>)}
              </select>
            </label>
            <label style={label}><span>Modèle / désignation</span>
              <select value={catModele} onChange={(e)=>{ setCatModele(e.target.value); setProductId(''); }} style={input} disabled={!canEdit||busy || !catType}>
                <option value="">Tous modèles</option>
                {catModeles.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
              </select>
            </label>
          </div>
          <label style={{...label, marginBottom:10}}><span>Recherche produit</span>
            <input value={qProduit} onChange={(e)=>setQProduit(e.target.value)} style={input} placeholder="Nom, référence, marque..." disabled={!canEdit||busy} />
          </label>
          <div style={{ display:'grid', gap:10, gridTemplateColumns:'repeat(auto-fit,minmax(220px,1fr))', alignItems:'end' }}>
            <label style={label}><span>Produit</span>
              <select value={productId} onChange={(e)=>setProductId(e.target.value)} style={input} disabled={!canEdit||busy}>
                <option value="">— Sélectionner un produit —</option>
                {produitsFiltres.map(p => {
                  const stock = Number(p.stock ?? 0);
                  const dispo = stock > 0;
                  return <option key={p.id} value={p.id}>{p.nom}{p.reference ? ` [${p.reference}]` : ''}{p.marque ? ` · ${p.marque}` : ''} · {(Number(p.prixUnitaireCent)/100).toFixed(2)} DH · Stock {stock}{!dispo ? ' (rupture)' : ''}</option>;
                })}
              </select>
            </label>
            <label style={label}><span>Quantité</span>
              <input value={qty} onChange={(e)=>setQty(e.target.value)} type="number" min="1" step="1" style={input} disabled={!canEdit||busy} />
            </label>
            <button disabled={!canEdit||busy || !productId} style={btn(canEdit && !!productId, true)} onClick={() => run(async () => {
              const p = produits.find(x => x.id === productId);
              const q = Math.max(1, Number(qty||1));
              if (p && Number(p.stock ?? 0) < q) throw new Error(`Stock insuffisant pour "${p.nom}" (disponible: ${Number(p.stock ?? 0)}).`);
              await addInterventionItem(it.id, productId, q);
              setProductId(''); setQty('1');
            })}>Ajouter la pièce</button>
          </div>
          {(() => {
            const p = produits.find(x => x.id === productId);
            if (!p) return null;
            const stock = Number(p.stock ?? 0);
            const q = Math.max(1, Number(qty||1));
            const insuffisant = stock < q;
            return (
              <div style={{ marginTop:10, padding:12, borderRadius:12, border:`1px solid ${insuffisant ? '#7f1d1d' : '#2f6a50'}`, background: insuffisant ? '#3a1d1d' : '#10281f' }}>
                <div style={{ fontWeight:700 }}>{p.nom}</div>
                <div style={{ color:'#cfdad3', fontSize:13, marginTop:4 }}>
                  Réf: {p.reference || '—'} · Marque: {p.marque || '—'} · Prix: {(Number(p.prixUnitaireCent)/100).toFixed(2)} DH · Unité: {p.unite || 'u'}
                </div>
                <div style={{ marginTop:4, fontWeight:700, color: insuffisant ? '#fca5a5' : '#86efac' }}>
                  Stock disponible: {stock} {stock <= 0 ? '— rupture' : insuffisant ? '— quantité insuffisante' : '— disponible'}
                </div>
              </div>
            );
          })()}
          <p style={{ color:'#9fb3a5', marginBottom:0, fontSize:13 }}>Prix issus du catalogue. Aucun stock décrémenté avant encaissement. Contrôle final au paiement POS.</p>
        </section>

        <section style={card}>
          <h2 style={h2}>Main-d'œuvre</h2>
          <div style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
            <input value={laborLabel} onChange={(e)=>setLaborLabel(e.target.value)} placeholder="Libellé" style={{...input, flex:'1 1 220px'}} disabled={!canEdit || busy} />
            <input value={laborAmount} onChange={(e)=>setLaborAmount(e.target.value)} placeholder="Montant DH" type="number" min="0" step="0.01" style={{...input, width:160}} disabled={!canEdit || busy} />
            <button disabled={!canEdit || busy} onClick={() => run(() => setInterventionLabor(it.id, laborLabel, Number(laborAmount || 0), 0))} style={btn(canEdit)}>Enregistrer MO</button>
          </div>
          <p style={{ color:'#9fb3a5', marginBottom:0, fontSize:13 }}>Ligne distincte, sans remise.</p>
        </section>

        <section style={card}>
          <h2 style={h2}>Lignes / total</h2>
          {items.length === 0 ? <p style={{ color:'#9fb3a5' }}>Aucune ligne.</p> : (
            <div style={{ display:'grid', gap:8 }}>
              {items.map((l) => (
                <div key={l.id} style={{ display:'flex', justifyContent:'space-between', gap:10, padding:'10px 0', borderBottom:'1px solid #294038', flexWrap:'wrap', alignItems:'center' }}>
                  <div>
                    <div style={{ fontWeight:600 }}>{l.label}</div>
                    <div style={{ color:'#9fb3a5', fontSize:13 }}>{l.kind === 'main_oeuvre' ? "Main-d'œuvre" : 'Pièce'} · Qté {Number(l.quantity)} · PU {Number(l.unit_price).toFixed(2)}</div>
                  </div>
                  <div style={{ display:'flex', gap:8, alignItems:'center', flexWrap:'wrap' }}>
                    {canEdit && l.kind === 'piece' && (
                      <>
                        <input type="number" min="1" step="1" defaultValue={Number(l.quantity)} onBlur={(e)=>{ const q=Number(e.target.value||l.quantity); if(q>0 && q!==Number(l.quantity)) run(()=>updateInterventionItem(l.id,q)); }} style={{ ...input, width:84, minHeight:40, padding:'8px 10px' }} disabled={busy} />
                      </>
                    )}
                    <div style={{ fontWeight:700, minWidth:90, textAlign:'right' }}>{Number(l.line_total).toFixed(2)} DH</div>
                    {canEdit && <button disabled={busy} onClick={() => run(() => removeInterventionItem(l.id))} style={{ background:'transparent', color:'#fca5a5', border:'1px solid #7f1d1d', borderRadius:8, padding:'10px 12px', cursor:'pointer', minHeight:44 }}>Retirer</button>}
                  </div>
                </div>
              ))}
            </div>
          )}
          <div style={{ marginTop: 14, borderTop:'1px solid #294038', paddingTop: 12, display:'grid', gap:6 }}>
            <Row label="Pièces" value={it.parts_total} />
            <Row label="Main-d'œuvre" value={it.labor_total} />
            <Row label="Remise" value={-(it.discount_total || 0)} />
            <Row label="TVA" value={it.tax_total} />
            <Row label="Total" value={it.grand_total} bold />
          </div>
        </section>

        <section style={card}>
          <h2 style={h2}>Terminer / Envoyer</h2>
          <p style={{ color:'#9fb3a5', marginTop:0 }}>Vérifiez le récapitulatif (pièces, main-d’œuvre, total) puis envoyez l’intervention à la validation/caisse. Aucun stock n’est décrémenté avant encaissement.</p>
          <div style={{ background:'#101b18', border:'1px solid #223732', borderRadius:12, padding:12, marginBottom:12 }}>
            <Row label="Total pièces" value={it.parts_total} />
            <Row label="Main-d'œuvre" value={it.labor_total} />
            <Row label="Remise" value={-(it.discount_total || 0)} />
            <Row label="TVA" value={it.tax_total} />
            <Row label="Total à encaisser" value={it.grand_total} bold />
          </div>
          <button disabled={busy || !canSubmit} onClick={() => run(() => submitToCashier(it.id))} style={{...btn(canSubmit, true), width:'100%', fontSize:17, minHeight:56}}>
            TERMINER ET ENVOYER À LA CAISSE
          </button>
          {!canSubmit && (
            <p style={{ color:'#9fb3a5', fontSize:13, marginBottom:0 }}>
              {it.status === 'refusee' ? 'Refusée : ne peut pas être envoyée à la caisse.'
               : it.status === 'annulee' ? 'Annulée : ne peut pas être envoyée à la caisse.'
               : it.status === 'a_encaisser' || it.status === 'payee' || it.status === 'validee' || it.status === 'soumise_manager' ? 'Déjà transmise à la validation/caisse.'
               : 'Disponible quand l’intervention est terminée et non encore envoyée.'}
            </p>
          )}
        </section>

        <section style={card}>
          <h2 style={h2}>Historique des événements</h2>
          {events.length === 0 ? <p style={{ color:'#9fb3a5' }}>Aucun événement.</p> : (
            <div style={{ display:'grid', gap:8 }}>
              {events.map(ev => {
                const meta = ev.meta as Record<string, unknown> | undefined;
                const detail = meta?.reason ? String(meta.reason) : meta?.previous_status ? `${String(meta.previous_status)} → ${String(meta.new_status)}` : undefined;
                return (
                  <div key={ev.id} style={{ display:'flex', justifyContent:'space-between', gap:10, padding:'8px 0', borderBottom:'1px solid #294038', flexWrap:'wrap' }}>
                    <div style={{ minWidth:0 }}>
                      <div style={{ fontWeight:600 }}>{ev.event_type}</div>
                      <div style={{ color:'#9fb3a5', fontSize:12 }}>{ev.actor_profile_id ? `Acteur: ${ev.actor_profile_id.slice(0,8)}…` : ''}{detail ? ` · ${detail}` : ''}</div>
                    </div>
                    <div style={{ color:'#9fb3a5', fontSize:13 }}>{new Date(ev.occurred_at).toLocaleString('fr-MA')}</div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

function Row({ label, value, bold }: { label: string; value: number; bold?: boolean }) {
  return <div style={{ display:'flex', justifyContent:'space-between', fontWeight: bold ? 800 : 500 }}><span>{label}</span><span>{Number(value).toFixed(2)} DH</span></div>;
}
const page: React.CSSProperties = { minHeight:'100vh', background:'#0f1a17', color:'#eef3ee', padding:16 };
const card: React.CSSProperties = { background:'#16231f', border:'1px solid #294038', borderRadius:14, padding:14 };
const h2: React.CSSProperties = { margin:'0 0 12px', fontSize:20 };
const input: React.CSSProperties = { background:'#0f1a17', color:'#eef3ee', border:'1px solid #355147', borderRadius:10, padding:'12px 14px', fontSize:16, width:'100%' };
const label: React.CSSProperties = { display:'grid', gap:6 };
function btn(enabled: boolean, primary=false): React.CSSProperties { return { background: enabled ? (primary ? '#c8a96a' : '#22352f') : '#1a2623', color: enabled ? (primary ? '#122018' : '#eef3ee') : '#6b7c76', border:'1px solid #355147', padding:'12px 14px', borderRadius:10, fontWeight:700, cursor: enabled ? 'pointer' : 'not-allowed' }; }
