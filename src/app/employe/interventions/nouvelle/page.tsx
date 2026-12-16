"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createIntervention } from "@/modules/interventions/services/intervention.service";

export default function NouvelleInterventionPage() {
  const router = useRouter();
  const [typeIntervention, setTypeIntervention] = useState("Diagnostic");
  const [description, setDescription] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true); setError(null);
    try {
      const res = await createIntervention({ type_intervention: typeIntervention, description });
      router.push(`/employe/interventions/${res.id}/`);
    } catch (err: any) {
      setError(err?.message ?? "Erreur lors de la création");
    } finally { setLoading(false); }
  }

  return (
    <main style={{ minHeight: '100vh', background: '#0f1a17', color: '#eef3ee', padding: 16 }}>
      <div style={{ maxWidth: 760, margin: '0 auto' }}>
        <Link href="/employe/interventions/" style={{ color: '#9fb3a5', textDecoration: 'none' }}>← Mes interventions</Link>
        <h1 style={{ margin: '8px 0 16px', fontSize: 28 }}>Nouvelle intervention</h1>
        <form onSubmit={onSubmit} style={{ background: '#16231f', border: '1px solid #294038', borderRadius: 14, padding: 16, display: 'grid', gap: 14 }}>
          <label style={{ display: 'grid', gap: 6 }}>
            <span>Type d'intervention</span>
            <input value={typeIntervention} onChange={(e) => setTypeIntervention(e.target.value)} required style={inputStyle} />
          </label>
          <label style={{ display: 'grid', gap: 6 }}>
            <span>Description</span>
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={4} style={inputStyle} />
          </label>
          {error && <div style={{ color: '#fca5a5' }}>{error}</div>}
          <button disabled={loading} type="submit" style={{ background: '#c8a96a', color: '#122018', padding: '14px 16px', borderRadius: 10, border: 0, fontWeight: 700, cursor: 'pointer' }}>
            {loading ? 'Création…' : 'Créer l’intervention'}
          </button>
        </form>
        <p style={{ marginTop: 12, color: '#9fb3a5', fontSize: 13 }}>
          Le numéro journalier est attribué automatiquement par le serveur. Si votre fiche employé n’est pas rattachée, la création sera refusée.
        </p>
      </div>
    </main>
  );
}

const inputStyle: React.CSSProperties = { background: '#0f1a17', color: '#eef3ee', border: '1px solid #355147', borderRadius: 10, padding: '12px 14px', fontSize: 16 };
