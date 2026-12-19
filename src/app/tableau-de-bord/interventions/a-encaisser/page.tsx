/* eslint-disable @typescript-eslint/no-explicit-any, react-hooks/set-state-in-effect */
"use client";
import { useEffect, useState } from "react";
import { ShellApp } from "@/components/shell-app";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { listInterventionsForEstablishment } from "@/modules/interventions/services/intervention.service";
import type { Intervention } from "@/modules/interventions/types/intervention.types";
import { formatSeconds } from "@/modules/interventions/utils/intervention-format";
import { supabase } from "@/lib/supabase-browser";

type RefMaps = { clients: Record<string, string>; vehicles: Record<string, string>; employees: Record<string, string> };

export default function AEncaisserPage() {
  const router = useRouter();
  const [rows, setRows] = useState<Intervention[]>([]);
  const [refs, setRefs] = useState<RefMaps>({ clients: {}, vehicles: {}, employees: {} });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    setLoading(true);
    try {
      const all = await listInterventionsForEstablishment();
      const pending = all.filter(r => r.status === 'a_encaisser');
      setRows(pending);
      // resolve names (best-effort, establishment-scoped by RLS)
      if (supabase && pending.length > 0) {
        const clientIds = Array.from(new Set(pending.map(r => r.client_id).filter(Boolean))) as string[];
        const vehicleIds = Array.from(new Set(pending.map(r => r.vehicle_id).filter(Boolean))) as string[];
        const employeeIds = Array.from(new Set(pending.map(r => r.employee_id).filter(Boolean))) as string[];
        const [cRes, vRes, eRes] = await Promise.all([
          clientIds.length ? supabase.from('clients').select('id,full_name,phone').in('id', clientIds) : Promise.resolve({ data: [] as any[] }),
          vehicleIds.length ? supabase.from('vehicles').select('id,plate,brand,model').in('id', vehicleIds) : Promise.resolve({ data: [] as any[] }),
          employeeIds.length ? supabase.from('employees').select('id,full_name,code').in('id', employeeIds) : Promise.resolve({ data: [] as any[] }),
        ]);
        const clients: Record<string,string> = {};
        for (const c of (cRes.data ?? []) as any[]) clients[c.id] = `${c.full_name}${c.phone ? ` (${c.phone})` : ''}`;
        const vehicles: Record<string,string> = {};
        for (const v of (vRes.data ?? []) as any[]) vehicles[v.id] = `${v.plate ?? ''}${v.brand || v.model ? ` — ${[v.brand, v.model].filter(Boolean).join(' ')}` : ''}`.trim();
        const employees: Record<string,string> = {};
        for (const e of (eRes.data ?? []) as any[]) employees[e.id] = e.full_name || e.code || e.id;
        setRefs({ clients, vehicles, employees });
      }
      setError(null);
    } catch (e:any) { setError(e?.message ?? 'Erreur'); }
    finally { setLoading(false); }
  }
  useEffect(() => { refresh(); }, []);

  function ouvrirDansPos(id: string) {
    router.push(`/tableau-de-bord/point-de-vente/?interventionId=${encodeURIComponent(id)}`);
  }

  return (
    <ShellApp actif="Interventions" salutation="À encaisser" sousTitre="Interventions prêtes pour encaissement">
    <main style={{ minHeight:'100vh', background:'#0f1a17', color:'#eef3ee', padding:16, borderRadius:16 }}>
      <div style={{ maxWidth:1100, margin:'0 auto' }}>
        <div style={{ display:'flex', justifyContent:'space-between', gap:12, alignItems:'center', flexWrap:'wrap' }}>
          <div>
            <Link href="/tableau-de-bord/interventions/" style={{ color:'#9fb3a5', textDecoration:'none' }}>← Interventions</Link>
            <h1 style={{ margin:'8px 0 0', fontSize:28 }}>Interventions à encaisser</h1>
            <p style={{ color:'#9fb3a5', marginTop:6 }}>Transfert automatique après validation de l’intervention par l’employé. Aucune ressaisie.</p>
          </div>
          <button onClick={refresh} style={{ background:'#22352f', color:'#eef3ee', border:'1px solid #355147', padding:'10px 14px', borderRadius:10 }}>Actualiser</button>
        </div>
        {loading && <p style={{ marginTop:16 }}>Chargement…</p>}
        {error && <p style={{ marginTop:16, color:'#fca5a5' }}>{error}</p>}
        <div style={{ marginTop:16, display:'grid', gap:12 }}>
          {rows.map(it => (
            <div key={it.id} style={{ background:'#16231f', border:'1px solid #294038', borderRadius:14, padding:16 }}>
              <div style={{ display:'flex', justifyContent:'space-between', gap:12, flexWrap:'wrap', alignItems:'center' }}>
                <div style={{ minWidth:260, flex:'1 1 320px' }}>
                  <div style={{ fontWeight:800, fontSize:20 }}>{it.reference_code}</div>
                  <div style={{ color:'#9fb3a5', marginTop:4 }}>{it.type_intervention} · Durée {formatSeconds(it.active_seconds)}</div>
                  <div style={{ marginTop:8, fontSize:14 }}>
                    <div><span style={{ color:'#9fb3a5' }}>Client:</span> {it.client_id ? (refs.clients[it.client_id] ?? it.client_id.slice(0,8)+'…') : '—'}</div>
                    <div><span style={{ color:'#9fb3a5' }}>Véhicule:</span> {it.vehicle_id ? (refs.vehicles[it.vehicle_id] ?? it.vehicle_id.slice(0,8)+'…') : '—'}</div>
                    <div><span style={{ color:'#9fb3a5' }}>Employé:</span> {it.employee_id ? (refs.employees[it.employee_id] ?? it.employee_id.slice(0,8)+'…') : '—'}</div>
                  </div>
                  <div style={{ marginTop:8 }}>Pièces {Number(it.parts_total).toFixed(2)} DH · MO {Number(it.labor_total).toFixed(2)} DH · TVA {Number(it.tax_total).toFixed(2)} DH</div>
                  <div style={{ marginTop:4, fontWeight:800, fontSize:18 }}>Total {Number(it.grand_total).toFixed(2)} DH</div>
                </div>
                <button onClick={() => ouvrirDansPos(it.id)} style={{ background:'#c8a96a', color:'#122018', border:0, padding:'14px 18px', borderRadius:10, fontWeight:800, cursor:'pointer', minWidth:200 }}>
                  Ouvrir dans AUTO POS
                </button>
              </div>
            </div>
          ))}
          {!loading && rows.length === 0 && <p style={{ color:'#9fb3a5' }}>Aucune intervention à encaisser.</p>}
        </div>
        <p style={{ marginTop:16, color:'#9fb3a5', fontSize:13 }}>Le POS charge automatiquement le dossier (client, véhicule, pièces, main-d’œuvre, total). Aucune ressaisie.</p>
      </div>
    </main>
    </ShellApp>
  );
}
