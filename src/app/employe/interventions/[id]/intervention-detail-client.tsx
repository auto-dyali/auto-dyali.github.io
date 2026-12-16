"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import type { Intervention, InterventionItem } from "@/modules/interventions/types/intervention.types";
import { getIntervention, listInterventionItems, listInterventionEvents, timerStart, timerPause, timerResume, timerFinish, submitToCashier, setInterventionLabor, addInterventionItem, removeInterventionItem, updateIntervention } from "@/modules/interventions/services/intervention.service";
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
  const [tick, setTick] = useState(Date.now());

  async function refresh() {
    if (!id) return;
    const [a, b, ev] = await Promise.all([getIntervention(id), listInterventionItems(id), listInterventionEvents(id)]);
    setIt(a); setItems(b); setEvents(ev);
    if (a) {
      setClientId(a.client_id ?? "");
      setVehicleId(a.vehicle_id ?? "");
      setTypeIntervention(a.type_intervention ?? "");
      setDescription(a.description ?? "");
      const mo = b.find(x => x.kind === 'main_oeuvre');
      if (mo) { setLaborLabel(mo.label); setLaborAmount(String(mo.unit_price)); }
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
    if (!catType) return produits;
    return filtrerParCategorie(produits, { categorie: catType, marque: catMarque || undefined, modele: catModele || undefined } as any);
  }, [produits, catType, catMarque, catModele]);

  async function run(fn: () => Promise<any>) {
    setBusy(true); setError(null);
    try {
      const res = await fn();
      if (res && res.ok === false) setError(res.message || res.error || 'Action refusée');
      await refresh();
    } catch (e:any) { setError(e?.message ?? 'Erreur'); }
    finally { setBusy(false); }
  }

  if (loading) return <main style={page}><p>Chargement…</p></main>;
  if (!it) return <main style={page}><p>Intervention introuvable.</p><Link href="/employe/interventions/" style={{color:'#9fb3a5'}}>Retour</Link></main>;

  const canEdit = ['brouillon','en_cours','en_pause','terminee'].includes(it.status);
  const canStart = ['brouillon','en_pause'].includes(it.status);
  const canPause = it.status === 'en_cours';
  const canResume = it.status === 'en_pause';
  const canFinish = ['en_cours','en_pause'].includes(it.status);
  const canSubmit = it.status === 'terminee';

  return (
    <main style={page}>
      <div style={{ maxWidth: 980, margin: '0 auto', display: 'grid', gap: 16 }}>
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
          <div style={{ display:'grid', gap:10, gridTemplateColumns:'repeat(auto-fit,minmax(220px,1fr))' }}>
            <label style={label}><span>Client</span>
              <select value={clientId} onChange={(e)=>{ setClientId(e.target.value); setVehicleId(""); }} style={input} disabled={!canEdit||busy}>
                <option value="">— Sélectionner —</option>
                {clients.map(c => <option key={c.id} value={c.id}>{c.nomComplet}</option>)}
              </select>
            </label>
            <label style={label}><span>Véhicule</span>
              <select value={vehicleId} onChange={(e)=>setVehicleId(e.target.value)} style={input} disabled={!canEdit||busy || !clientId}>
                <option value="">— Sélectionner —</option>
                {vehicules.map(v => <option key={v.id} value={v.id}>{v.plaque} — {v.marque} {v.modele}</option>)}
              </select>
            </label>
            <label style={label}><span>Type</span>
              <input value={typeIntervention} onChange={(e)=>setTypeIntervention(e.target.value)} style={input} disabled={!canEdit||busy} />
            </label>
          </div>
          <label style={{...label, marginTop:10}}><span>Description</span>
            <textarea value={description} onChange={(e)=>setDescription(e.target.value)} style={input} rows={3} disabled={!canEdit||busy} />
          </label>
          <div style={{ marginTop:10 }}>
            <button disabled={!canEdit||busy} style={btn(canEdit)} onClick={() => run(() => updateIntervention(it.id, { client_id: clientId || null, vehicle_id: vehicleId || null, type_intervention: typeIntervention, description }))}>Enregistrer</button>
          </div>
        </section>

        <section style={card}>
          <div style={{ display:'flex', justifyContent:'space-between', gap:16, flexWrap:'wrap', alignItems:'center' }}>
            <div>
              <div style={{ color:'#9fb3a5', fontSize:13 }}>Chrono (serveur)</div>
              <div style={{ fontSize: 40, fontWeight: 800, letterSpacing: 1 }}>{formatSeconds(elapsed)}</div>
            </div>
            <div style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
              <button disabled={busy || !canStart} onClick={() => run(() => timerStart(it.id))} style={btn(canStart)}>Démarrer</button>
              <button disabled={busy || !canPause} onClick={() => run(() => timerPause(it.id))} style={btn(canPause)}>Pause</button>
              <button disabled={busy || !canResume} onClick={() => run(() => timerResume(it.id))} style={btn(canResume)}>Reprendre</button>
              <button disabled={busy || !canFinish} onClick={() => run(() => timerFinish(it.id))} style={btn(canFinish)}>Terminer</button>
            </div>
          </div>
          <p style={{ color:'#9fb3a5', marginTop:10, marginBottom:0, fontSize:13 }}>Une seule intervention active à la fois. Mise en pause manuelle obligatoire.</p>
        </section>

        <section style={card}>
          <h2 style={h2}>Pièces / fournitures (catalogue)</h2>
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
          <div style={{ display:'flex', gap:8, flexWrap:'wrap', alignItems:'end' }}>
            <label style={{...label, flex:'1 1 260px'}}><span>Produit</span>
              <select value={productId} onChange={(e)=>setProductId(e.target.value)} style={input} disabled={!canEdit||busy}>
                <option value="">— Sélectionner un produit —</option>
                {produitsFiltres.map(p => <option key={p.id} value={p.id}>{p.nom}{p.marque ? ` · ${p.marque}` : ''}{p.modele ? ` · ${p.modele}` : ''} · {(Number(p.prixUnitaireCent)/100).toFixed(2)} DH</option>)}
              </select>
            </label>
            <label style={{...label, width:120}}><span>Qté</span>
              <input value={qty} onChange={(e)=>setQty(e.target.value)} type="number" min="1" step="1" style={input} disabled={!canEdit||busy} />
            </label>
            <button disabled={!canEdit||busy || !productId} style={btn(canEdit && !!productId)} onClick={() => run(async () => { await addInterventionItem(it.id, productId, Number(qty||1)); setProductId(''); })}>Ajouter pièce</button>
          </div>
          <p style={{ color:'#9fb3a5', marginBottom:0, fontSize:13 }}>Prix issus du catalogue. Aucun stock décrémenté avant encaissement.</p>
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
                  <div style={{ display:'flex', gap:10, alignItems:'center' }}>
                    <div style={{ fontWeight:700 }}>{Number(l.line_total).toFixed(2)} DH</div>
                    {canEdit && <button disabled={busy} onClick={() => run(() => removeInterventionItem(l.id))} style={{ background:'transparent', color:'#fca5a5', border:'1px solid #7f1d1d', borderRadius:8, padding:'8px 10px', cursor:'pointer' }}>Retirer</button>}
                  </div>
                </div>
              ))}
            </div>
          )}
          <div style={{ marginTop: 14, borderTop:'1px solid #294038', paddingTop: 12, display:'grid', gap:6 }}>
            <Row label="Pièces" value={it.parts_total} />
            <Row label="Main-d'œuvre" value={it.labor_total} />
            <Row label="TVA" value={it.tax_total} />
            <Row label="Total" value={it.grand_total} bold />
          </div>
        </section>

        <section style={card}>
          <h2 style={h2}>Caisse</h2>
          <p style={{ color:'#9fb3a5', marginTop:0 }}>Après terminaison, envoyez l'intervention à la caisse. Encaissement via AUTO POS (aucun stock avant encaissement).</p>
          <button disabled={busy || !canSubmit} onClick={() => run(() => submitToCashier(it.id))} style={btn(canSubmit, true)}>
            Envoyer à la caisse
          </button>
        </section>

        <section style={card}>
          <h2 style={h2}>Historique des événements</h2>
          {events.length === 0 ? <p style={{ color:'#9fb3a5' }}>Aucun événement.</p> : (
            <div style={{ display:'grid', gap:8 }}>
              {events.map(ev => (
                <div key={ev.id} style={{ display:'flex', justifyContent:'space-between', gap:10, padding:'8px 0', borderBottom:'1px solid #294038', flexWrap:'wrap' }}>
                  <div>
                    <div style={{ fontWeight:600 }}>{ev.event_type}</div>
                    <div style={{ color:'#9fb3a5', fontSize:12 }}>{ev.actor_profile_id ? `Acteur: ${ev.actor_profile_id.slice(0,8)}…` : ''}</div>
                  </div>
                  <div style={{ color:'#9fb3a5', fontSize:13 }}>{new Date(ev.occurred_at).toLocaleString('fr-MA')}</div>
                </div>
              ))}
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
const card: React.CSSProperties = { background:'#16231f', border:'1px solid #294038', borderRadius:14, padding:16 };
const h2: React.CSSProperties = { margin:'0 0 12px', fontSize:20 };
const input: React.CSSProperties = { background:'#0f1a17', color:'#eef3ee', border:'1px solid #355147', borderRadius:10, padding:'12px 14px', fontSize:16, width:'100%' };
const label: React.CSSProperties = { display:'grid', gap:6 };
function btn(enabled: boolean, primary=false): React.CSSProperties { return { background: enabled ? (primary ? '#c8a96a' : '#22352f') : '#1a2623', color: enabled ? (primary ? '#122018' : '#eef3ee') : '#6b7c76', border:'1px solid #355147', padding:'12px 14px', borderRadius:10, fontWeight:700, cursor: enabled ? 'pointer' : 'not-allowed' }; }
