/* eslint-disable @typescript-eslint/no-explicit-any, react-hooks/purity, react-hooks/refs, react/no-unescaped-entities */
"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase-browser";
import { listMyInterventions, finalizeIntervention } from "@/modules/interventions/services/intervention.service";
import type { Intervention } from "@/modules/interventions/types/intervention.types";
import { formatInterventionStatus, interventionStatusColor, formatSeconds, finalizeErrorMessage } from "@/modules/interventions/utils/intervention-format";
import { Icone, type NomIcone } from "@/components/icones";

type IvfFilter = "toutes" | "aujourdhui" | "en_cours" | "en_pause" | "attente" | "terminee" | "transmise";

import "./employe-interventions.css";

export default function EmployeInterventionsPage() {
  const router = useRouter();
  const [rows, setRows] = useState<Intervention[]>([]);
  const [refs, setRefs] = useState<{ vehicles: Record<string, string> }>({ vehicles: {} });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState<string>("");
  const [filter, setFilter] = useState<IvfFilter>("toutes");
  const [q, setQ] = useState("");
  const [tick, setTick] = useState(Date.now());
  const [newIds, setNewIds] = useState<Set<string>>(new Set());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const mountedIds = useRef<Set<string>>(new Set());

  useEffect(() => { const t = setInterval(() => setTick(Date.now()), 1000); return () => clearInterval(t); }, []);

  // G1 : « Historique » pointe vers /employe/interventions/?filter=transmise — le filtre est lu ici.
  useEffect(() => {
    const f = new URLSearchParams(window.location.search).get("filter");
    if (f && ["toutes","aujourdhui","en_cours","en_pause","attente","terminee","transmise"].includes(f)) setFilter(f as IvfFilter);
  }, []);

  const reload = useCallback(async (): Promise<Intervention[]> => {
    if (!supabase) throw new Error("Supabase non configuré");
    const list = await listMyInterventions();
    setRows(list);
    const vehicleIds = Array.from(new Set(list.map(r => r.vehicle_id).filter(Boolean))) as string[];
    const vRes = vehicleIds.length ? await supabase.from('vehicles').select('id,plate,make,model').in('id', vehicleIds) : { data: [] as any[] };
    const vehicles: Record<string,string> = {};
    for (const v of (vRes.data ?? []) as any[]) vehicles[v.id] = `${v.plate ?? ''}${v.make || v.model ? ` — ${[v.make, v.model].filter(Boolean).join(' ')}` : ''}`.trim();
    setRefs({ vehicles });
    return list;
  }, []);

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
        const list = await reload();
        setNewIds(new Set(list.map(r => r.id)));
      }
      catch (e: any) { setError(e?.message ?? "Erreur de chargement"); }
      finally { setLoading(false); }
    })();
  }, [router, reload]);

  // Validation finale depuis le dashboard : confirmation puis transfert
  // automatique vers l'AUTO POS existant (fiche conservée en cas d'échec,
  // nouvelle tentative possible — RPC idempotents, aucun doublon).
  async function onValidate(it: Intervention) {
    const ok = window.confirm(
      `Valider et terminer ${it.reference_code} ?\n\n` +
      `Total : ${Number(it.grand_total).toFixed(2)} DH\n\n` +
      `La fiche sera enregistrée définitivement puis transférée automatiquement à l'AUTO POS existant, prête pour le caissier.\n` +
      `Aucune vente ni débit de stock n'est créé à cette étape.`
    );
    if (!ok) return;
    setBusyId(it.id); setActionError(null);
    try {
      await finalizeIntervention(it.id);
      await reload();
    } catch (e: any) {
      setActionError(finalizeErrorMessage(e?.message));
    } finally { setBusyId(null); }
  }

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
    if (filter === 'aujourdhui') {
      if (r.day_date !== today) return false;
    } else {
      if (filter === 'toutes' && terminalOrTransmitted.includes(r.status)) return false;
      if (filter === 'en_cours' && r.status !== 'en_cours') return false;
      if (filter === 'en_pause' && r.status !== 'en_pause') return false;
      if (filter === 'attente' && !actionable.includes(r.status)) return false;
      if (filter === 'terminee' && r.status !== 'terminee') return false;
      if (filter === 'transmise' && !terminalOrTransmitted.includes(r.status)) return false;
    }
    if (q.trim()) {
      const hay = `${r.reference_code} ${r.type_intervention} ${r.description ?? ''} ${r.vehicle_id ? (refs.vehicles[r.vehicle_id] ?? '') : ''}`.toLowerCase();
      if (!hay.includes(q.trim().toLowerCase())) return false;
    }
    return true;
  }), [rows, filter, q, refs, today]);

  const active = rows.find(r => r.status === 'en_cours');

  const markMounted = useCallback((id: string) => {
    mountedIds.current.add(id);
    setNewIds(prev => { const next = new Set(prev); next.delete(id); return next; });
  }, []);

  // G5 : un clic sur un KPI filtre réellement les cartes ; re-clic = retour vue complète.
  function toggleKpi(f: IvfFilter) { setFilter(prev => (prev === f ? "toutes" : f)); }

  async function onLogout() {
    await supabase?.auth.signOut();
    router.replace("/connexion/");
  }

  return (
    <main className="iv-page">
      <div className="iv-shell">
        <nav className="iv-nav" aria-label="Navigation Employé">
          <NavLink href="/employe/" icon="dashboard" label="Accueil" />
          <NavLink href="/employe/interventions/" icon="rapport" label="Interventions" active />
          <NavLink href="/employe/interventions/nouvelle/" icon="plus" label="Nouvelle intervention" />
          <NavLink href="/employe/interventions/?filter=transmise" icon="historique" label="Historique" />
          <NavLink href="/employe/" icon="profil" label="Profil" />
          <button type="button" className="iv-navlink" onClick={() => void onLogout()}>
            <Icone nom="deconnexion" taille={18} /> Déconnexion
          </button>
        </nav>

        <header className="iv-hero">
          <div className="iv-hero-main">
            <Link href="/employe/" className="iv-backlink">← Espace employé</Link>
            <p className="iv-eyebrow">Atelier Auto Dyali</p>
            <h1 className="iv-title">Bonjour {name || '…'}</h1>
            <p className="iv-subtitle">Pilotez vos interventions : réception, chronomètre serveur, pièces STOCK et validation finale vers l'AUTO POS.</p>
          </div>
          <Link href="/employe/interventions/nouvelle/" className="iv-btn iv-btn-primary iv-btn-lg">
            <Icone nom="plus" taille={20} couleur="#122018" /> Nouvelle intervention
          </Link>
        </header>

        {active && (
          <button className="iv-active-banner" onClick={() => router.push(`/employe/interventions/detail/?id=${active.id}`)}>
            <span className="iv-live-dot" aria-hidden />
            <strong>En cours : {active.reference_code}</strong>
            <span>{formatSeconds(elapsed(active))}</span>
          </button>
        )}

        <div className="iv-kpis">
          <Kpi label="Aujourd'hui" value={stats.today} tone="#d7b76f" onClick={() => toggleKpi('aujourdhui')} active={filter === 'aujourdhui'} />
          <Kpi label="En cours" value={stats.enCours} tone="#61d99b" onClick={() => toggleKpi('en_cours')} active={filter === 'en_cours'} />
          <Kpi label="En pause" value={stats.enPause} tone="#f0b65b" onClick={() => toggleKpi('en_pause')} active={filter === 'en_pause'} />
          <Kpi label="À traiter" value={stats.attente} tone="#83b6ff" onClick={() => toggleKpi('attente')} active={filter === 'attente'} />
          <Kpi label="Transmises caisse" value={stats.transmises} tone="#b6a0f5" onClick={() => toggleKpi('transmise')} active={filter === 'transmise'} />
        </div>

        <div className="iv-filters">
          <input className="iv-input" value={q} onChange={e=>setQ(e.target.value)} placeholder="Recherche ticket / immatriculation / type..." aria-label="Recherche d'intervention" />
          <select className="iv-input" value={filter} onChange={e=>setFilter(e.target.value as IvfFilter)} aria-label="Filtrer les interventions">
            <option value="toutes">Toutes les interventions</option>
            <option value="aujourdhui">Aujourd'hui</option>
            <option value="en_cours">En cours</option>
            <option value="en_pause">En pause</option>
            <option value="attente">À traiter / terminées</option>
            <option value="terminee">Terminées</option>
            <option value="transmise">Transmises caisse</option>
          </select>
          {filter !== 'toutes' && (
            <button type="button" className="iv-btn" onClick={() => setFilter('toutes')}>Tout afficher</button>
          )}
        </div>

        {loading && <p className="iv-meta" style={{ marginTop: 16 }}>Chargement…</p>}
        {error && <div className="iv-alert iv-alert-error">{error}</div>}
        {actionError && (
          <div className="iv-alert iv-alert-error">
            <span style={{ flex: '1 1 240px' }}>{actionError}</span>
            <button type="button" className="iv-btn iv-btn-sm iv-btn-danger" onClick={() => setActionError(null)}>Fermer</button>
          </div>
        )}
        {!loading && !error && filtered.length === 0 && (
          <div className="iv-empty">
            <div className="iv-empty-title">Aucune intervention</div>
            <p>Créez une intervention pour démarrer votre suivi atelier.</p>
          </div>
        )}

        <div className="iv-grid">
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
                className="iv-card"
                onClick={(e) => {
                  const t = e.target as HTMLElement;
                  if (t.closest('button') || t.closest('a')) return;
                  router.push(`/employe/interventions/detail/?id=${it.id}`);
                }}
                style={{ borderLeft: isNew ? '4px solid var(--iv-gold)' : undefined }}
                onAnimationEnd={() => { markMounted(it.id); }}
              >
                <div className="iv-card-top">
                  <div className="iv-card-main">
                    <div className="iv-ref">{it.reference_code}</div>
                    <div className="iv-type">{it.type_intervention}</div>
                    <div className="iv-meta">{vehicle || 'Véhicule non renseigné'}</div>
                    {it.description && <div className="iv-summary">{it.description}</div>}
                  </div>
                  <span className="iv-badge" style={{ background: statusColor + '22', color: statusColor, borderColor: statusColor + '55' }}>
                    {statusLabel}
                  </span>
                </div>
                <div className="iv-card-metrics">
                  <div className="iv-metric">
                    <div className="iv-metric-label">Chronomètre</div>
                    <div className={`iv-metric-value ${status === 'en_cours' ? 'green' : ''}`}>{formatSeconds(elapsed(it))}</div>
                  </div>
                  <div className="iv-metric">
                    <div className="iv-metric-label">Total</div>
                    <div className="iv-metric-value gold">{Number(it.grand_total).toFixed(2)} DH</div>
                  </div>
                  <div className="iv-metric iv-metric-wide">
                    <span className="iv-metric-label">{it.day_date}</span>
                    <span className="iv-meta">N° {it.daily_number}</span>
                  </div>
                </div>
                <div className="iv-fin-line">
                  Pièces {Number(it.parts_total).toFixed(2)} DH · Main-d'œuvre {Number(it.labor_total).toFixed(2)} DH · TVA {Number(it.tax_total).toFixed(2)} DH
                </div>
                <div className="iv-card-actions">
                  <Link href={`/employe/interventions/detail/?id=${it.id}`} className="iv-btn iv-btn-primary">
                    {canResume ? 'Ouvrir / Reprendre' : 'Voir'}
                  </Link>
                  {['en_cours','en_pause','terminee'].includes(status) && (
                    <button
                      type="button"
                      className="iv-btn iv-btn-violet"
                      disabled={busyId === it.id}
                      onClick={() => onValidate(it)}
                    >
                      {busyId === it.id ? <><span className="iv-spin" aria-hidden /> Transfert…</> : 'Valider et terminer'}
                    </button>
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

function Kpi({ label, value, tone, onClick, active }: { label: string; value: number; tone: string; onClick?: () => void; active?: boolean }) {
  return (
    <button
      type="button"
      className={`iv-kpi${active ? ' is-active' : ''}`}
      onClick={onClick}
      aria-pressed={!!active}
      aria-label={`Filtrer : ${label}`}
      style={{ '--tone': tone } as React.CSSProperties}
    >
      <span className="iv-kpi-label">{label}</span>
      <span className="iv-kpi-value">{value}</span>
    </button>
  );
}

function NavLink({ href, icon, label, active }: { href: string; icon: NomIcone; label: string; active?: boolean }) {
  return (
    <Link href={href} className={`iv-navlink${active ? ' is-active' : ''}`}>
      <Icone nom={icon} taille={18} couleur={active ? '#edcf88' : undefined} /> {label}
    </Link>
  );
}
