"use client";
import { useEffect, useState } from "react";
import { ShellApp } from "@/components/shell-app";
import { listInterventionsForEstablishment, cancelIntervention } from "@/modules/interventions/services/intervention.service";
import type { Intervention } from "@/modules/interventions/types/intervention.types";
import { formatInterventionStatus, interventionStatusColor, formatSeconds } from "@/modules/interventions/utils/intervention-format";

export default function ManagerInterventionsPage() {
  const [rows, setRows] = useState<Intervention[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function refresh() {
    setLoading(true);
    try { setRows(await listInterventionsForEstablishment()); setError(null); }
    catch (e:any) { setError(e?.message ?? 'Erreur'); }
    finally { setLoading(false); }
  }
  useEffect(() => { refresh(); }, []);

  async function onCancel(id: string) {
    const reason = window.prompt("Motif d'annulation (obligatoire) :");
    if (!reason || !reason.trim()) return;
    setBusyId(id);
    try { await cancelIntervention(id, reason.trim()); await refresh(); }
    catch (e:any) { alert(e?.message ?? 'Erreur'); }
    finally { setBusyId(null); }
  }

  return (
    <ShellApp actif="Interventions" salutation="Interventions" sousTitre="Suivi et supervision des interventions">
    <main style={{ minHeight:'100vh', background:'#0f1a17', color:'#eef3ee', padding:16, borderRadius:16 }}>
      <div style={{ maxWidth:1200, margin:'0 auto' }}>
        <div style={{ display:'flex', justifyContent:'space-between', gap:12, alignItems:'center', flexWrap:'wrap' }}>
          <div>
            <h1 style={{ margin:0, fontSize:28 }}>Interventions</h1>
            <p style={{ color:'#9fb3a5', margin:'6px 0 0' }}>Supervision établissement (manager).</p>
          </div>
          <div style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
            <a href="/tableau-de-bord/interventions/a-encaisser/" style={{ background:'#c8a96a', color:'#122018', padding:'10px 14px', borderRadius:10, textDecoration:'none', fontWeight:700 }}>À encaisser</a>
            <button onClick={refresh} style={{ background:'#22352f', color:'#eef3ee', border:'1px solid #355147', padding:'10px 14px', borderRadius:10 }}>Actualiser</button>
          </div>
        </div>
        {loading && <p style={{ marginTop:16 }}>Chargement…</p>}
        {error && <p style={{ marginTop:16, color:'#fca5a5' }}>{error}</p>}
        <div style={{ marginTop:16, overflowX:'auto' }}>
          <table style={{ width:'100%', borderCollapse:'collapse', minWidth:900 }}>
            <thead>
              <tr style={{ textAlign:'left', color:'#9fb3a5', fontSize:13 }}>
                {['Réf','Jour','Type','Statut','Durée','Total','Actions'].map(h => <th key={h} style={{ padding:'10px 8px', borderBottom:'1px solid #294038' }}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {rows.map((it) => (
                <tr key={it.id} style={{ borderBottom:'1px solid #1f312c' }}>
                  <td style={td}><div style={{ fontWeight:700 }}>{it.reference_code}</div><div style={{ color:'#9fb3a5', fontSize:12 }}>{it.id.slice(0,8)}</div></td>
                  <td style={td}>{it.day_date} · N°{it.daily_number}</td>
                  <td style={td}>{it.type_intervention}</td>
                  <td style={td}><span style={{ color: interventionStatusColor(it.status), fontWeight:700 }}>{formatInterventionStatus(it.status)}</span></td>
                  <td style={td}>{formatSeconds(it.active_seconds)}</td>
                  <td style={td}>{Number(it.grand_total).toFixed(2)} DH</td>
                  <td style={td}>
                    {['payee','annulee'].includes(it.status) ? <span style={{ color:'#6b7c76' }}>—</span> : (
                      <button disabled={busyId===it.id} onClick={() => onCancel(it.id)} style={{ background:'#3a1d1d', color:'#fecaca', border:'1px solid #7f1d1d', padding:'8px 10px', borderRadius:8, cursor:'pointer' }}>
                        {busyId===it.id ? '...' : 'Annuler'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {!loading && rows.length === 0 && <tr><td style={td} colSpan={7}>Aucune intervention.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </main>
    </ShellApp>
  );
}
const td: React.CSSProperties = { padding:'10px 8px', verticalAlign:'top' };
