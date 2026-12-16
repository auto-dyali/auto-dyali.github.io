"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase-browser";
import { listMyInterventions } from "@/modules/interventions/services/intervention.service";
import type { Intervention } from "@/modules/interventions/types/intervention.types";
import { formatInterventionStatus, interventionStatusColor, formatSeconds } from "@/modules/interventions/utils/intervention-format";

export default function EmployeInterventionsPage() {
  const router = useRouter();
  const [rows, setRows] = useState<Intervention[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      if (!supabase) { setError("Supabase non configuré"); setLoading(false); return; }
      const { data } = await supabase.auth.getSession();
      if (!data.session) { router.replace("/connexion/"); return; }
      try { setRows(await listMyInterventions()); }
      catch (e: any) { setError(e?.message ?? "Erreur de chargement"); }
      finally { setLoading(false); }
    })();
  }, [router]);

  return (
    <main style={{ minHeight: '100vh', background: '#0f1a17', color: '#eef3ee', padding: 16 }}>
      <div style={{ maxWidth: 900, margin: '0 auto' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          <div>
            <Link href="/employe/" style={{ color: '#9fb3a5', textDecoration: 'none' }}>← Espace employé</Link>
            <h1 style={{ margin: '8px 0 0', fontSize: 28 }}>Mes interventions</h1>
          </div>
          <Link href="/employe/interventions/nouvelle/" style={{ background: '#c8a96a', color: '#122018', padding: '12px 16px', borderRadius: 10, textDecoration: 'none', fontWeight: 700 }}>
            + Nouvelle intervention
          </Link>
        </div>
        {loading && <p style={{ marginTop: 20 }}>Chargement…</p>}
        {error && <p style={{ marginTop: 20, color: '#fca5a5' }}>{error}</p>}
        {!loading && !error && rows.length === 0 && <p style={{ marginTop: 20, color: '#9fb3a5' }}>Aucune intervention.</p>}
        <div style={{ marginTop: 20, display: 'grid', gap: 12 }}>
          {rows.map((it) => (
            <Link key={it.id} href={`/employe/interventions/${it.id}/`} style={{ textDecoration: 'none', color: 'inherit' }}>
              <div style={{ background: '#16231f', border: '1px solid #294038', borderRadius: 14, padding: 16 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 18 }}>{it.reference_code}</div>
                    <div style={{ color: '#9fb3a5', marginTop: 4 }}>{it.type_intervention}</div>
                  </div>
                  <span style={{ alignSelf: 'flex-start', background: interventionStatusColor(it.status) + '22', color: interventionStatusColor(it.status), border: `1px solid ${interventionStatusColor(it.status)}55`, padding: '6px 10px', borderRadius: 999, fontSize: 13, fontWeight: 700 }}>
                    {formatInterventionStatus(it.status)}
                  </span>
                </div>
                <div style={{ marginTop: 10, color: '#cfdad3', fontSize: 14 }}>
                  Durée: {formatSeconds(it.active_seconds)} · Total: {Number(it.grand_total).toFixed(2)} DH
                </div>
              </div>
            </Link>
          ))}
        </div>
      </div>
    </main>
  );
}
