/* eslint-disable @typescript-eslint/no-explicit-any, react-hooks/purity, react-hooks/refs, react/no-unescaped-entities */
"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase-browser";
import { listMyInterventions } from "@/modules/interventions/services/intervention.service";
import type { Intervention } from "@/modules/interventions/types/intervention.types";
import { formatInterventionStatus, interventionStatusColor, formatSeconds } from "@/modules/interventions/utils/intervention-format";

type RefMaps = { vehicles: Record<string, string> };

const prefersReducedMotion =
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const cardStyle = (status: string, isNew: boolean) => ({
  background: '#16231f',
  border: '1px solid #294038',
  borderRadius: 14,
  padding: 14,
  minWidth: 0,
  opacity: isNew ? 0 : 1,
  transform: isNew ? 'translateY(12px)' : 'translateY(0)',
  transition: prefersReducedMotion
    ? 'opacity 150ms ease, transform 150ms ease'
    : 'opacity 400ms cubic-bezier(0.16,1,0.3,1), transform 400ms cubic-bezier(0.16,1,0.3,1), box-shadow 200ms ease',
  willChange: 'opacity, transform',
});

export default function EmployeInterventionsPage() {
  const router = useRouter();
  const [rows, setRows] = useState<Intervention[]>([]);
  const [refs, setRefs] = useState<RefMaps>({ vehicles: {} });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState<string>("");
  const [filter, setFilter] = useState<"toutes" | "en_cours" | "en_pause" | "attente" | "terminee" | "transmise">("toutes");
  const [q, setQ] = useState("");
  const [tick, setTick] = useState(Date.now());
  const [newIds, setNewIds] = useState<Set<string>>(new Set());
  const mountedIds = useRef<Set<string>>(new Set());

  useEffect(() => { const t = setInterval(() => setTick(Date.now()), 1000); return () => clearInterval(t); }, []);

  useEffect(() => {
    (async () => {
      if (!supabase) { setError("Supabase non configuré"); setLoading(false); return; }
      const { data } = await supabase.auth.getSession();
      if (!data.session) { router.replace("/connexion/"); return; }
      try {
        const uid = data.session.user.id;
        const { data: p } = await supabase.from("profiles").select("full_name").eq("id", uid).maybeSingle();
        setName((p as any)?.full_name || data.session.user.email?.split("@")[0] || "Employé");
      } catch { setName("Employé"); }

      try {
        const list = await listMyInterventions();
        setRows(list);
        setNewIds(new Set(list.map(r => r.id)));
        const vehicleIds = Array.from(new Set(list.map(r => r.vehicle_id).filter(Boolean))) as string[];
        const vRes = vehicleIds.length ? await supabase.from('vehicles').select('id,plate,make,model').in('id', vehicleIds) : { data: [] as any[] };
        const vehicles: Record<string,string> = {};
        for (const v of (vRes.data ?? []) as any[]) vehicles[v.id] = `${v.plate ?? ''}${v.make || v.model ? ` — ${[v.make, v.model].filter(Boolean).join(' ')}` : ''}`.trim();
        setRefs({ vehicles });
      }
      catch (e: any) { setError(e?.message ?? "Erreur de chargement"); }
      finally { setLoading(false); }
    })();
  }, [router]);

  function elapsed(it: Intervention) {
    let s = Number(it.active_seconds || 0);
    if (it.status === 'en_cours' && it.last_started_at) s += Math.max(0, Math.floor((tick - new Date(it.last_started_at).getTime()) / 1000));
    return s;
  }

  const today = useMemo(() => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Casablanca' }), []);
  const stats = useMemo(() => ({
    today: rows.filter(r => r.day_date === today).length,
    enCours: rows.filter(r => r.status === 'en_cours').length,
    enPause: rows.filter(r => r.status === 'en_pause').length,
    attente: rows.filter(r => ['brouillon','terminee'].includes(r.status)).length,
    terminees: rows.filter(r => r.status === 'terminee').length,
    transmises: rows.filter(r => ['soumise_manager','a_encaisser','payee','validee'].includes(r.status)).length,
  }), [rows, today]);

  const terminalOrTransmitted = ['soumise_manager','a_encaisser','payee','validee','refusee','annulee'];
  const actionable = ['brouillon','en_cours','en_pause','terminee'];
  const filtered = useMemo(() => rows.filter(r => {
    if (filter === 'toutes' && terminalOrTransmitted.includes(r.status)) return false;
    if (filter === 'en_cours' && r.status !== 'en_cours') return false;
    if (filter === 'en_pause' && r.status !== 'en_pause') return false;
    if (filter === 'attente' && !actionable.includes(r.status)) return false;
    if (filter === 'terminee' && r.status !== 'terminee') return false;
    if (filter === 'transmise' && !terminalOrTransmitted.includes(r.status)) return false;
    if (q.trim()) {
      const hay = `${r.reference_code} ${r.type_intervention} ${r.description ?? ''} ${r.vehicle_id ? (refs.vehicles[r.vehicle_id] ?? '') : ''}`.toLowerCase();
      if (!hay.includes(q.trim().toLowerCase())) return false;
    }
    return true;
  }), [rows, filter, q, refs]);

  const active = rows.find(r => r.status === 'en_cours');

  const markMounted = useCallback((id: string) => {
    mountedIds.current.add(id);
    setNewIds(prev => { const next = new Set(prev); next.delete(id); return next; });
  }, []);

  return (
    <main style={{ minHeight: '100vh', background: '#0f1a17', color: '#eef3ee', padding: 12, position: 'relative', overflow: 'hidden' }}>
      <div aria-hidden style={{ position:'absolute', inset:0, backgroundImage:`url(${process.env.NEXT_PUBLIC_SITE_BASE_PATH ?? ""}/images/backgrounds/connexion.webp)`, backgroundSize:'cover', backgroundPosition:'center top', opacity:0.22 }} />
      <div aria-hidden style={{ position:'absolute', inset:0, background:'linear-gradient(180deg, rgba(10,22,18,.72) 0%, rgba(10,22,18,.88) 45%, rgba(8,18,14,.96) 100%)' }} />
      <div style={{ maxWidth: 1240, margin: '0 auto', position:'relative', zIndex:1 }}>
        <div style={{ display:'flex', justifyContent:'space-between', gap:12, alignItems:'flex-start', flexWrap:'wrap' }}>
          <div>
            <p style={{ margin:'0', color:'#c8a96a', fontWeight:700, letterSpacing:0.4, fontSize:12 }}>ATELIER AUTO DYALI</p>
            <h1 style={{ margin: '4px 0 0', fontSize: 28, lineHeight:1.15 }}>Bonjour {name || '…'}</h1>
            <p style={{ margin:'6px 0 0', color:'#9fb3a5' }}>Tickets d'intervention — plusieurs véhicules en parallèle, un suivi par ticket.</p>
          </div>
          <Link href="/employe/interventions/nouvelle/" style={{ background: '#c8a96a', color: '#122018', padding: '14px 18px', borderRadius: 12, textDecoration: 'none', fontWeight: 800, fontSize:16, minHeight:48, display:'inline-flex', alignItems:'center' }}>+ Nouvelle intervention</Link>
        </div>

        {active && (
          <button onClick={() => router.push(`/employe/interventions/${active.id}/`)} style={{ marginTop:12, width:'100%', textAlign:'left', background:'#123a2d', border:'1px solid #2f7a57', color:'#eafff5', padding:'12px 14px', borderRadius:12, cursor:'pointer' }}>
            <strong>En cours: {active.reference_code}</strong> <span style={{ color:'#bde7cd' }}>· {active.type_intervention} · {formatSeconds(elapsed(active))} · Toucher pour ouvrir</span>
          </button>
        )}

        <div style={{ marginTop:14, display:'grid', gap:10, gridTemplateColumns:'repeat(auto-fit,minmax(140px,1fr))' }}>
          <Kpi label="Aujourd'hui" value={stats.today} tone="#c8a96a" />
          <Kpi label="En cours" value={stats.enCours} tone="#34d399" />
          <Kpi label="En pause" value={stats.enPause} tone="#f59e0b" />
          <Kpi label="À traiter" value={stats.attente} tone="#60a5fa" />
          <Kpi label="Transmises caisse" value={stats.transmises} tone="#a78bfa" />
        </div>

        <div style={{ marginTop:14, display:'grid', gap:10, gridTemplateColumns:'repeat(auto-fit,minmax(180px,1fr))' }}>
          <input value={q} onChange={e=>setQ(e.target.value)} placeholder="Recherche ticket / immat / type..." style={input} />
          <select value={filter} onChange={e=>setFilter(e.target.value as any)} style={input}>
            <option value="toutes">Tous les tickets</option>
            <option value="en_cours">En cours</option>
            <option value="en_pause">En pause</option>
            <option value="attente">À traiter / terminées</option>
            <option value="terminee">Terminées</option>
            <option value="transmise">Transmises caisse</option>
          </select>
        </div>

        {loading && <p style={{ marginTop: 16, color:'#9fb3a5' }}>Chargement…</p>}
        {error && <p style={{ marginTop: 16, color: '#fca5a5', background:'#3a1d1d', padding:12, borderRadius:10 }}>{error}</p>}
        {!loading && !error && filtered.length === 0 && (
          <div style={{ marginTop: 16, background:'#16231f', border:'1px dashed #355147', borderRadius:14, padding:20 }}>
            <div style={{ fontSize:17, fontWeight:700 }}>Aucun ticket</div>
            <p style={{ color:'#9fb3a5', marginBottom:0 }}>Créez une intervention; elle restera ici jusqu’à validation/envoi caisse.</p>
          </div>
        )}

        <div style={{ marginTop: 14, display: 'grid', gap: 10, gridTemplateColumns:'repeat(auto-fit,minmax(280px,1fr))' }}>
          {filtered.map((it) => {
            const vehicle = it.vehicle_id ? refs.vehicles[it.vehicle_id] : null;
            const isNew = newIds.has(it.id);
            const status = it.status;
            const canResume = ['en_cours','en_pause','brouillon','terminee'].includes(status);
            const statusLabel = formatInterventionStatus(status);
            const statusColor = interventionStatusColor(status);

            if (!mountedIds.current.has(it.id)) {
              markMounted(it.id);
            }

            return (
              <div
                key={it.id}
                style={{
                  ...cardStyle(status, isNew),
                  borderLeft: isNew ? '4px solid #c8a96a' : 'none',
                }}
                onAnimationEnd={() => { markMounted(it.id); }}
              >
                <div style={{ display:'flex', justifyContent:'space-between', gap:10, alignItems:'center', flexWrap:'wrap' }}>
                  <div style={{ minWidth:0, display:'flex', flexDirection:'column', gap:4 }}>
                    <div style={{ fontWeight:900, fontSize:19, letterSpacing:0.1 }}>{it.reference_code}</div>
                    <div style={{ color:'#d6e3d8', fontSize:13, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{it.type_intervention}</div>
                    <div style={{ color:'#9fb3a5', fontSize:12, marginTop:2, overflow:'hidden', textOverflow:'ellipsis' }}>{vehicle || 'Véhicule non renseigné'}</div>
                  </div>
                  <span style={{ background: statusColor + '22', color: statusColor, border: `1px solid ${statusColor}55`, padding: '7px 12px', borderRadius: 999, fontSize: 12, fontWeight: 800, whiteSpace:'nowrap' }}>
                    {statusLabel}
                  </span>
                </div>
                <div style={{ marginTop:10, display:'grid', gap:8, gridTemplateColumns:'1fr 1fr 1fr' }}>
                  <div style={{ background:'#101b18', border:'1px solid #223732', borderRadius:10, padding:'10px 12px' }}>
                    <div style={{ color:'#9fb3a5', fontSize:11, textTransform:'uppercase', letterSpacing:'0.05em' }}>Chronomètre</div>
                    <div style={{ fontSize:17, fontWeight:800, color: status==='en_cours' ? '#86efac' : '#eef3ee', transition: prefersReducedMotion ? 'none' : 'color 300ms ease' }}>{formatSeconds(elapsed(it))}</div>
                  </div>
                  <div style={{ background:'#101b18', border:'1px solid #223732', borderRadius:10, padding:'10px 12px' }}>
                    <div style={{ color:'#9fb3a5', fontSize:11, textTransform:'uppercase', letterSpacing:'0.05em' }}>Total</div>
                    <div style={{ fontSize:17, fontWeight:800, color:'#c8a96a' }}>{Number(it.grand_total).toFixed(2)} DH</div>
                  </div>
                  <div style={{ background:'#101b18', border:'1px solid #223732', borderRadius:10, padding:'10px 12px', display:'flex', flexDirection:'column', justifyContent:'center' }}>
                    <div style={{ color:'#9fb3a5', fontSize:11, textTransform:'uppercase', letterSpacing:'0.05em', marginBottom:6 }}>{it.day_date}</div>
                    <div style={{ fontSize:13, fontWeight:700 }}>N° {it.daily_number}</div>
                  </div>
                </div>
                <div style={{ marginTop:12, display:'flex', gap:8, flexWrap:'wrap' }}>
                  <Link href={`/employe/interventions/${it.id}/`} style={{ background:'#c8a96a', color:'#122018', padding:'14px 16px', borderRadius:12, textDecoration:'none', fontWeight:800, minHeight:52, display:'inline-flex', alignItems:'center', flex:'1 1 150px', justifyContent:'center', fontSize:15 }}>
                    {canResume ? 'Ouvrir / Reprendre' : 'Voir'}
                  </Link>
                  {status === 'terminee' && (
                    <Link href={`/employe/interventions/${it.id}/`} style={{ background:'transparent', color:'#a78bfa', border:'1px solid #5b7a6f', borderRadius:10, padding:'14px 16px', minHeight:52, cursor:'pointer', flex:'0 0 auto', fontSize:15 }}>Envoyer à la caisse</Link>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </main>
  );
}

function Kpi({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div style={{ background:'#16231f', border:'1px solid #294038', borderRadius:12, padding:12, minHeight:76 }}>
      <div style={{ color:'#9fb3a5', fontSize:12, fontWeight:600 }}>{label}</div>
      <div style={{ marginTop:6, fontSize:26, fontWeight:900, color:tone, lineHeight:1 }}>{value}</div>
    </div>
  );
}

const input: React.CSSProperties = { background:'#16231f', color:'#eef3ee', border:'1px solid #355147', borderRadius:10, padding:'12px 12px', width:'100%', minHeight:48, fontSize:16, boxSizing:'border-box' };
