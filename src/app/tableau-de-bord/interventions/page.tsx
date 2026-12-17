/* eslint-disable @typescript-eslint/no-explicit-any, react-hooks/set-state-in-effect */
"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ShellApp } from "@/components/shell-app";
import { listInterventionsForEstablishment, cancelIntervention, managerValidateIntervention, managerRefuseIntervention, submitToCashier } from "@/modules/interventions/services/intervention.service";
import type { Intervention } from "@/modules/interventions/types/intervention.types";
import { formatInterventionStatus, interventionStatusColor, formatSeconds } from "@/modules/interventions/utils/intervention-format";

export default function ManagerInterventionsPage() {
  const [rows, setRows] = useState<Intervention[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("all");
  const [day, setDay] = useState("");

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
  async function onValidate(id: string, status: string) {
    if (!confirm("Valider cette intervention et l'envoyer à l'encaissement ?")) return;
    setBusyId(id);
    try {
      if (status === 'soumise_manager') await managerValidateIntervention(id);
      else await submitToCashier(id); // compat prod avant 0065 (manager autorisé)
      await refresh();
    }
    catch (e:any) { alert(e?.message ?? 'Erreur validation'); }
    finally { setBusyId(null); }
  }
  async function onRefuse(id: string, status: string) {
    const reason = window.prompt("Motif de refus (obligatoire) :");
    if (!reason || !reason.trim()) return;
    setBusyId(id);
    try {
      if (status === 'soumise_manager') await managerRefuseIntervention(id, reason.trim());
      else await cancelIntervention(id, reason.trim()); // compat prod avant 0065
      await refresh();
    }
    catch (e:any) { alert(e?.message ?? 'Erreur refus'); }
    finally { setBusyId(null); }
  }

  const filtered = useMemo(() => rows.filter(r => {
    if (status !== 'all' && r.status !== status) return false;
    if (day && r.day_date !== day) return false;
    if (q) {
      const hay = `${r.reference_code} ${r.type_intervention} ${r.description ?? ''} ${r.status}`.toLowerCase();
      if (!hay.includes(q.toLowerCase())) return false;
    }
    return true;
  }), [rows, status, day, q]);

  const stats = useMemo(() => ({
    total: rows.length,
    enCours: rows.filter(r => r.status === 'en_cours').length,
    aValider: rows.filter(r => r.status === 'terminee' || r.status === 'soumise_manager').length,
    aEncaisser: rows.filter(r => r.status === 'a_encaisser').length,
    payees: rows.filter(r => r.status === 'payee').length,
  }), [rows]);

  return (
    <ShellApp actif="Interventions" salutation="Interventions" sousTitre="Suivi et supervision des interventions">
    <main style={{ minHeight:'100vh', background:'#0f1a17', color:'#eef3ee', padding:16, borderRadius:16 }}>
      <div style={{ maxWidth:1200, margin:'0 auto' }}>
        <div style={{ display:'flex', justifyContent:'space-between', gap:12, alignItems:'center', flexWrap:'wrap' }}>
          <div>
            <h1 style={{ margin:0, fontSize:28 }}>Interventions</h1>
            <p style={{ color:'#9fb3a5', marginTop:6 }}>Supervision manager — statuts, encaissement, annulation.</p>
          </div>
          <div style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
            <Link href="/tableau-de-bord/interventions/a-encaisser/" style={{ background:'#c8a96a', color:'#122018', padding:'10px 14px', borderRadius:10, textDecoration:'none', fontWeight:700 }}>À encaisser</Link>
            <button onClick={refresh} style={{ background:'#22352f', color:'#eef3ee', border:'1px solid #355147', padding:'10px 14px', borderRadius:10 }}>Actualiser</button>
          </div>
        </div>

        <div style={{ display:'grid', gap:10, gridTemplateColumns:'repeat(auto-fit,minmax(150px,1fr))', marginTop:14 }}>
          {[['Total', stats.total], ['En cours', stats.enCours], ['À valider', stats.aValider], ['À encaisser', stats.aEncaisser], ['Payées', stats.payees]].map(([label, val]) => (
            <div key={String(label)} style={{ background:'#16231f', border:'1px solid #294038', borderRadius:12, padding:14 }}>
              <div style={{ color:'#9fb3a5', fontSize:12 }}>{label}</div>
              <div style={{ fontSize:24, fontWeight:800, marginTop:4 }}>{val as number}</div>
            </div>
          ))}
        </div>

        <div style={{ display:'grid', gap:10, gridTemplateColumns:'repeat(auto-fit,minmax(180px,1fr))', marginTop:14 }}>
          <input value={q} onChange={e=>setQ(e.target.value)} placeholder="Recherche réf / type / description" style={input} />
          <select value={status} onChange={e=>setStatus(e.target.value)} style={input}>
            <option value="all">Tous statuts</option>
            {['brouillon','en_cours','en_pause','terminee','soumise_manager','a_encaisser','payee','refusee','annulee'].map(s => <option key={s} value={s}>{formatInterventionStatus(s as any)}</option>)}
          </select>
          <input type="date" value={day} onChange={e=>setDay(e.target.value)} style={input} />
        </div>

        {loading && <p style={{ marginTop:16 }}>Chargement…</p>}
        {error && <p style={{ marginTop:16, color:'#fca5a5' }}>{error}</p>}

        <div style={{ marginTop:16, overflowX:'auto' }}>
          <table style={{ width:'100%', borderCollapse:'collapse', minWidth:860 }}>
            <thead>
              <tr style={{ textAlign:'left', color:'#9fb3a5', fontSize:13 }}>
                <th style={th}>Référence</th><th style={th}>Date</th><th style={th}>Type</th><th style={th}>Statut</th><th style={th}>Durée</th><th style={th}>Total</th><th style={th}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((it) => (
                <tr key={it.id} style={{ borderTop:'1px solid #294038' }}>
                  <td style={td}><div style={{ fontWeight:700 }}>{it.reference_code}</div><div style={{ color:'#9fb3a5', fontSize:12 }}>#{it.daily_number}</div></td>
                  <td style={td}>{it.day_date}</td>
                  <td style={td}>{it.type_intervention}</td>
                  <td style={td}><span style={{ color: interventionStatusColor(it.status), fontWeight:700 }}>{formatInterventionStatus(it.status)}</span></td>
                  <td style={td}>{formatSeconds(it.active_seconds)}</td>
                  <td style={td}>{Number(it.grand_total).toFixed(2)} DH</td>
                  <td style={td}>
                    <div style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
                      <Link href={`/tableau-de-bord/interventions/${it.id}/`} style={{ color:'#c8a96a', fontSize:13 }}>Détail</Link>
                      {it.status === 'a_encaisser' && <Link href={`/tableau-de-bord/interventions/a-encaisser/`} style={{ color:'#93c5fd', fontSize:13 }}>Encaisser</Link>}
                      {(it.status === 'soumise_manager' || it.status === 'terminee') && <button disabled={busyId===it.id} onClick={() => onValidate(it.id, it.status)} style={{ background:'#1f6f4a', color:'#fff', border:0, borderRadius:8, padding:'6px 10px', cursor:'pointer' }}>Valider</button>}
                      {(it.status === 'soumise_manager' || it.status === 'terminee') && <button disabled={busyId===it.id} onClick={() => onRefuse(it.id, it.status)} style={{ background:'transparent', color:'#fca5a5', border:'1px solid #7f1d1d', borderRadius:8, padding:'6px 10px', cursor:'pointer' }}>Refuser</button>}
                      {it.status !== 'payee' && it.status !== 'annulee' && it.status !== 'refusee' && it.status !== 'soumise_manager' && it.status !== 'terminee' && (
                        <button disabled={busyId===it.id} onClick={() => onCancel(it.id)} style={{ background:'transparent', color:'#fca5a5', border:'1px solid #7f1d1d', borderRadius:8, padding:'6px 10px', cursor:'pointer' }}>Annuler</button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!loading && filtered.length === 0 && <p style={{ color:'#9fb3a5', marginTop:12 }}>Aucune intervention.</p>}
        </div>
      </div>
    </main>
    </ShellApp>
  );
}

const th: React.CSSProperties = { padding:'10px 8px' };
const td: React.CSSProperties = { padding:'12px 8px', verticalAlign:'top' };
const input: React.CSSProperties = { background:'#16231f', color:'#eef3ee', border:'1px solid #355147', borderRadius:10, padding:'10px 12px', width:'100%' };
