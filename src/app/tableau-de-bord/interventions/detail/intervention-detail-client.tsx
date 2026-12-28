/* eslint-disable @typescript-eslint/no-explicit-any, react-hooks/set-state-in-effect, react-hooks/exhaustive-deps */
"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { getIntervention, listInterventionItems, listInterventionEvents, cancelIntervention, managerValidateIntervention, managerRefuseIntervention, submitToCashier } from "@/modules/interventions/services/intervention.service";
import type { Intervention, InterventionItem, InterventionEvent } from "@/modules/interventions/types/intervention.types";
import { formatInterventionStatus, interventionStatusColor, formatSeconds } from "@/modules/interventions/utils/intervention-format";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function ManagerInterventionDetailClient() {
  // Route statique (output: export) : l'identifiant voyage dans ?id=<uuid>.
  // Lu côté navigateur après montage : aucune requête avant la garde ShellApp.
  const [id, setId] = useState<string | null>(null);
  const [idReady, setIdReady] = useState(false);
  const [it, setIt] = useState<Intervention | null>(null);
  const [items, setItems] = useState<InterventionItem[]>([]);
  const [events, setEvents] = useState<InterventionEvent[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const validId = id && UUID_RE.test(id) ? id : null;

  useEffect(() => {
    const p = new URLSearchParams(window.location.search).get("id")?.trim() ?? "";
    setId(p);
    setIdReady(true);
  }, []);

  async function refresh() {
    if (!validId) return;
    const [a, b, c] = await Promise.all([
      getIntervention(validId),
      listInterventionItems(validId),
      listInterventionEvents(validId),
    ]);
    setIt(a);
    setItems(b);
    setEvents(c);
  }

  useEffect(() => {
    if (!idReady) return;
    if (!validId) {
      setIt(null);
      setItems([]);
      setEvents([]);
      setError(null);
      setLoaded(true);
      return;
    }
    setLoaded(false);
    setError(null);
    refresh()
      .catch((e: any) => setError(e?.message ?? "Erreur"))
      .finally(() => setLoaded(true));
  }, [idReady, validId]);

  async function onCancel() {
    if (!it) return;
    const reason = window.prompt("Motif d'annulation (obligatoire) :");
    if (!reason?.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await cancelIntervention(it.id, reason.trim());
      await refresh();
    } catch (e: any) {
      setError(e?.message ?? "Erreur");
    } finally {
      setBusy(false);
    }
  }

  async function onValidate() {
    if (!it) return;
    if (!confirm("Valider cette intervention et l'envoyer à l'encaissement ?")) return;
    setBusy(true);
    setError(null);
    try {
      if (it.status === "soumise_manager") {
        await managerValidateIntervention(it.id);
      } else {
        // Compat PROD actuelle (avant 0065): manager peut soumettre/valider directement.
        await submitToCashier(it.id);
      }
      await refresh();
    } catch (e: any) {
      setError(e?.message ?? "Erreur validation");
    } finally {
      setBusy(false);
    }
  }

  async function onRefuse() {
    if (!it) return;
    const reason = window.prompt("Motif de refus (obligatoire) :");
    if (!reason?.trim()) return;
    setBusy(true);
    setError(null);
    try {
      if (it.status === "soumise_manager") {
        await managerRefuseIntervention(it.id, reason.trim());
      } else {
        // Compat PROD actuelle (avant 0065): annulation avec motif.
        await cancelIntervention(it.id, reason.trim());
      }
      await refresh();
    } catch (e: any) {
      setError(e?.message ?? "Erreur refus");
    } finally {
      setBusy(false);
    }
  }

  if (!idReady) {
    return <main style={{ minHeight: "100vh", background: "#0f1a17", color: "#eef3ee", padding: 16, borderRadius: 16 }}><p>Chargement…</p></main>;
  }

  if (!id) {
    return (
      <main style={{ minHeight: "100vh", background: "#0f1a17", color: "#eef3ee", padding: 16, borderRadius: 16 }}>
        <div style={{ maxWidth: 1000, margin: "0 auto", display: "grid", gap: 12 }}>
          <p>Identifiant d&apos;intervention manquant dans l&apos;URL (?id=…).</p>
          <Link href="/tableau-de-bord/interventions/" className="ad-nav-btn ad-nav-btn--retour"><span aria-hidden>←</span><span className="ad-nav-btn-label">Retour</span></Link>
        </div>
      </main>
    );
  }

  if (!validId) {
    return (
      <main style={{ minHeight: "100vh", background: "#0f1a17", color: "#eef3ee", padding: 16, borderRadius: 16 }}>
        <div style={{ maxWidth: 1000, margin: "0 auto", display: "grid", gap: 12 }}>
          <p>Identifiant d&apos;intervention invalide.</p>
          <Link href="/tableau-de-bord/interventions/" className="ad-nav-btn ad-nav-btn--retour"><span aria-hidden>←</span><span className="ad-nav-btn-label">Retour</span></Link>
        </div>
      </main>
    );
  }

  return (
    <main style={{ minHeight: "100vh", background: "#0f1a17", color: "#eef3ee", padding: 16, borderRadius: 16 }}>
      <div style={{ maxWidth: 1000, margin: "0 auto", display: "grid", gap: 16 }}>
        <Link href="/tableau-de-bord/interventions/" className="ad-nav-btn ad-nav-btn--retour"><span aria-hidden>←</span><span className="ad-nav-btn-label">Retour</span></Link>
        {error && <div role="alert" style={{ background: "#3a1d1d", border: "1px solid #7f1d1d", color: "#fecaca", padding: 12, borderRadius: 10 }}>{error}</div>}
        {!it ? (
          <p>{loaded ? "Intervention introuvable." : "Chargement…"}</p>
        ) : (
          <>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
              <div>
                <h1 style={{ margin: 0 }}>{it.reference_code}</h1>
                <div style={{ color: "#9fb3a5", marginTop: 4 }}>{it.day_date} · N° {it.daily_number} · {it.type_intervention}</div>
              </div>
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <span style={{ background: interventionStatusColor(it.status) + "22", color: interventionStatusColor(it.status), border: `1px solid ${interventionStatusColor(it.status)}55`, padding: "8px 12px", borderRadius: 999, fontWeight: 700 }}>{formatInterventionStatus(it.status)}</span>
                {(it.status === "soumise_manager" || it.status === "terminee") && <button disabled={busy} onClick={onValidate} style={{ background: "#1f6f4a", color: "#fff", border: 0, borderRadius: 8, padding: "10px 12px", fontWeight: 700 }}>Valider → À encaisser</button>}
                {(it.status === "soumise_manager" || it.status === "terminee") && <button disabled={busy} onClick={onRefuse} style={{ background: "transparent", color: "#fca5a5", border: "1px solid #7f1d1d", borderRadius: 8, padding: "10px 12px" }}>Refuser</button>}
                {it.status !== "payee" && it.status !== "annulee" && it.status !== "refusee" && it.status !== "soumise_manager" && it.status !== "terminee" && <button disabled={busy} onClick={onCancel} style={{ background: "transparent", color: "#fca5a5", border: "1px solid #7f1d1d", borderRadius: 8, padding: "10px 12px" }}>Annuler</button>}
              </div>
            </div>

            <section style={card}>
              <h2 style={h2}>Informations</h2>
              <div style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))" }}>
                <Info label="Client ID" value={it.client_id ?? "—"} />
                <Info label="Véhicule ID" value={it.vehicle_id ?? "—"} />
                <Info label="Durée active" value={formatSeconds(it.active_seconds)} />
                <Info label="Total" value={`${Number(it.grand_total).toFixed(2)} DH`} />
              </div>
              <div style={{ marginTop: 10 }}><div style={{ color: "#9fb3a5", fontSize: 12 }}>Description</div><div style={{ whiteSpace: "pre-wrap" }}>{it.description || "—"}</div></div>
            </section>

            <section style={card}>
              <h2 style={h2}>Pièces / Main-d&apos;œuvre</h2>
              {items.length === 0 ? <p style={{ color: "#9fb3a5" }}>Aucune ligne.</p> : items.map((l) => (
                <div key={l.id} style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "10px 0", borderBottom: "1px solid #294038" }}>
                  <div><div style={{ fontWeight: 600 }}>{l.label}</div><div style={{ color: "#9fb3a5", fontSize: 12 }}>{l.kind} · Qté {Number(l.quantity)} · PU {Number(l.unit_price).toFixed(2)}</div></div>
                  <div style={{ fontWeight: 700 }}>{Number(l.line_total).toFixed(2)} DH</div>
                </div>
              ))}
              <div style={{ marginTop: 12, display: "grid", gap: 6 }}>
                <Row label="Pièces" value={it.parts_total} /><Row label="Main-d'œuvre" value={it.labor_total} /><Row label="Total" value={it.grand_total} bold />
              </div>
            </section>

            <section style={card}>
              <h2 style={h2}>Historique des événements</h2>
              {events.length === 0 ? <p style={{ color: "#9fb3a5" }}>Aucun événement.</p> : events.map((ev) => (
                <div key={ev.id} style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "8px 0", borderBottom: "1px solid #294038", flexWrap: "wrap" }}>
                  <div style={{ fontWeight: 600 }}>{ev.event_type}</div>
                  <div style={{ color: "#9fb3a5", fontSize: 13 }}>{new Date(ev.occurred_at).toLocaleString("fr-MA")}</div>
                </div>
              ))}
            </section>
          </>
        )}
      </div>
    </main>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return <div><div style={{ color: "#9fb3a5", fontSize: 12 }}>{label}</div><div style={{ fontWeight: 600 }}>{value}</div></div>;
}
function Row({ label, value, bold }: { label: string; value: number; bold?: boolean }) {
  return <div style={{ display: "flex", justifyContent: "space-between", fontWeight: bold ? 800 : 500 }}><span>{label}</span><span>{Number(value).toFixed(2)} DH</span></div>;
}
const card: React.CSSProperties = { background: "#16231f", border: "1px solid #294038", borderRadius: 14, padding: 16 };
const h2: React.CSSProperties = { margin: "0 0 12px", fontSize: 20 };
