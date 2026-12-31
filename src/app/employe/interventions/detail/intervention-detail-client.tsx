/* eslint-disable @typescript-eslint/no-explicit-any, react/no-unescaped-entities, react-hooks/exhaustive-deps, react-hooks/purity, react-hooks/set-state-in-effect */
"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { Intervention, InterventionItem } from "@/modules/interventions/types/intervention.types";
import { getIntervention, listInterventionItems, timerStart, timerPause, timerResume, timerFinish, finalizeIntervention, setInterventionLabor, addInterventionItem, removeInterventionItem, updateInterventionItem, updateIntervention } from "@/modules/interventions/services/intervention.service";
import { formatInterventionStatus, interventionStatusColor, formatSeconds, finalizeErrorMessage } from "@/modules/interventions/utils/intervention-format";
import { Icone } from "@/components/icones";
import { PageNavPremium } from "@/components/page-nav-premium";
import { EmployeShell } from "@/components/employe-shell";
import "../employe-interventions.css";
import { chargerCatalogue } from "@/modules/new-pos/services/products.service";
import { listerClients, listerVehicules } from "@/modules/new-pos/services/customers.service";
import { AjoutProduitIntervention } from "@/modules/interventions/components/ajout-produit-intervention";
import type { Client, Produit, Vehicule } from "@/modules/new-pos/types";

export default function InterventionDetailPage() {
  // Route statique (output: export) : l'identifiant voyage dans ?id=<uuid>.
  // Lu côté navigateur (pas de useParams : impossible avec output: export).
  const [id, setId] = useState<string | null>(null);
  const [idReady, setIdReady] = useState(false);

  useEffect(() => {
    const p = new URLSearchParams(window.location.search).get("id");
    setId(p);
    setIdReady(true);
  }, []);

  const [it, setIt] = useState<Intervention | null>(null);
  const [items, setItems] = useState<InterventionItem[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [vehicules, setVehicules] = useState<Vehicule[]>([]);
  const [produits, setProduits] = useState<Produit[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [laborLabel, setLaborLabel] = useState("Main-d'œuvre");
  const [laborAmount, setLaborAmount] = useState("0");
  const [clientId, setClientId] = useState("");
  const [vehicleId, setVehicleId] = useState("");
  const [typeIntervention, setTypeIntervention] = useState("");
  const [description, setDescription] = useState("");

  const [tick, setTick] = useState(Date.now());
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [finalizing, setFinalizing] = useState(false);
  const [finalizeError, setFinalizeError] = useState<string | null>(null);
  const [qtyDrafts, setQtyDrafts] = useState<Record<string, string>>({});

  async function refresh() {
    if (!id) return;
    const [a, b] = await Promise.all([getIntervention(id), listInterventionItems(id)]);
    setIt(a); setItems(b);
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
      // Jamais de liste silencieusement vide : remonter la vraie erreur.
      if ((c.clients ?? []).length === 0 && c.erreur) setError(`Clients indisponibles : ${c.erreur}`);
      if ((cat.produits ?? []).length === 0 && cat.erreur) setError(`Catalogue indisponible : ${cat.erreur}`);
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

  async function run(fn: () => Promise<any>) {
    setBusy(true); setError(null);
    try {
      const res = await fn();
      if (res && res.ok === false) setError(res.message || res.error || 'Action refusée');
      await refresh();
    } catch (e:any) { setError(e?.message ?? 'Erreur'); }
    finally { setBusy(false); }
  }

  // Validation finale : enregistrement définitif + transfert automatique
  // vers l'AUTO POS existant (file « À encaisser » du caissier).
  // En cas d'échec : la fiche est conservée, l'erreur est affichée et une
  // nouvelle tentative est possible (RPC idempotents, aucun doublon).
  async function onConfirmFinalize() {
    if (!it || finalizing) return;
    setFinalizing(true); setFinalizeError(null);
    try {
      await finalizeIntervention(it.id);
      setConfirmOpen(false);
      setError(null);
      await refresh();
    } catch (e:any) {
      setFinalizeError(finalizeErrorMessage(e?.message));
    } finally { setFinalizing(false); }
  }

  // G4 : modification de la quantité d'une ligne pièce via la RPC existante
  // intervention_update_item ; les totaux sont recalculés côté serveur puis
  // rafraîchis (refresh()), permissions/statuts contrôlés par la RPC.
  async function updateQty(l: InterventionItem) {
    const draft = qtyDrafts[l.id];
    const q = Number(String(draft ?? '').replace(',', '.'));
    if (!Number.isFinite(q) || q <= 0) { setError('Quantité invalide : saisissez un nombre supérieur à 0.'); return; }
    await run(() => updateInterventionItem(l.id, q));
    setQtyDrafts(prev => { const next = { ...prev }; delete next[l.id]; return next; });
  }

  if (loading || !idReady) return <main className="iv-page"><p>Chargement…</p></main>;
  if (!id) return <main className="iv-page"><p>Identifiant d'intervention manquant dans l'URL (?id=…).</p><Link href="/employe/interventions/" className="ad-nav-btn ad-nav-btn--retour">Retour</Link></main>;
  if (!it) return <main className="iv-page"><p>Intervention introuvable.</p><Link href="/employe/interventions/" className="ad-nav-btn ad-nav-btn--retour">Retour</Link></main>;

  const canEdit = ['brouillon','en_cours','en_pause','terminee'].includes(it.status);
  const canStart = ['brouillon','en_pause'].includes(it.status);
  const canPause = it.status === 'en_cours';
  const canResume = it.status === 'en_pause';
  const canFinish = ['en_cours','en_pause'].includes(it.status);
  const canFinalize = ['en_cours','en_pause','terminee'].includes(it.status);
  const transferred = it.status === 'a_encaisser' || it.status === 'payee';
  // G13 : informations réellement disponibles pour le récapitulatif (rien d'inventé).
  const clientNom = it.client_id ? (clients.find(c => c.id === it.client_id)?.nomComplet ?? '—') : '—';
  const vehiculeLabel = (() => {
    if (!it.vehicle_id) return '—';
    const v = vehicules.find(x => x.id === it.vehicle_id);
    return v ? `${v.plaque} — ${[v.marque, v.modele].filter(Boolean).join(' ')}` : '—';
  })();
  const vehiculePlate = it.vehicle_id ? (vehicules.find(v => v.id === it.vehicle_id)?.plaque ?? '—') : '—';

  return (
    <EmployeShell actif="Interventions" etroit>
        <PageNavPremium espace="employe" />
        <Link href="/employe/interventions/" className="ad-nav-btn ad-nav-btn--retour">← Retour</Link>
        <header className="iv-hero">
          <div className="iv-hero-main">
            <p className="iv-eyebrow">Fiche intervention atelier</p>
            <h1 className="iv-title">{it.reference_code}</h1>
            <p className="iv-subtitle">{it.type_intervention} · N° {it.daily_number} · {it.day_date}</p>
          </div>
          <span className="iv-badge" style={{ background: interventionStatusColor(it.status)+'22', color: interventionStatusColor(it.status), borderColor: interventionStatusColor(it.status)+'55' }}>
            {formatInterventionStatus(it.status)}
          </span>
        </header>

        <div className="iv-detail-hero">
          <div className="iv-hero-fact"><div className="iv-hero-fact-label">Client</div><div className="iv-hero-fact-value">{clientNom}</div></div>
          <div className="iv-hero-fact"><div className="iv-hero-fact-label">Véhicule</div><div className="iv-hero-fact-value">{vehiculeLabel}</div></div>
          <div className="iv-hero-fact"><div className="iv-hero-fact-label">Immatriculation</div><div className="iv-hero-fact-value">{vehiculePlate}</div></div>
          <div className="iv-hero-fact"><div className="iv-hero-fact-label">Créée le</div><div className="iv-hero-fact-value">{it.day_date}</div></div>
        </div>

        {error && <div className="iv-alert iv-alert-error">{error}</div>}

        <section className="iv-section">
          <div className="iv-section-head">
            <div><h2 className="iv-section-title">Véhicule & client</h2><p className="iv-section-subtitle">Identification de prise en charge.</p></div>
          </div>
          <div className="iv-form-grid">
            <label className="iv-field"><span>Client</span>
              <select className="iv-input" value={clientId} onChange={(e)=>{ setClientId(e.target.value); setVehicleId(""); }} disabled={!canEdit||busy}>
                <option value="">— Sélectionner —</option>
                {clients.map(c => <option key={c.id} value={c.id}>{c.nomComplet}</option>)}
              </select>
            </label>
            <label className="iv-field"><span>Véhicule</span>
              <select className="iv-input" value={vehicleId} onChange={(e)=>setVehicleId(e.target.value)} disabled={!canEdit||busy || !clientId}>
                <option value="">— Sélectionner —</option>
                {vehicules.map(v => <option key={v.id} value={v.id}>{v.plaque} — {v.marque} {v.modele}</option>)}
              </select>
            </label>
            <label className="iv-field"><span>Type d'intervention</span>
              <input className="iv-input" value={typeIntervention} onChange={(e)=>setTypeIntervention(e.target.value)} disabled={!canEdit||busy} />
            </label>
          </div>
          <label className="iv-field" style={{ marginTop: 12 }}><span>Motif de visite</span>
            <input className="iv-input" value={description} maxLength={160} onChange={(e)=>setDescription(e.target.value)} disabled={!canEdit||busy} />
          </label>
          <div className="iv-form-actions" style={{ marginTop: 12 }}>
            <button className="iv-btn" disabled={!canEdit||busy} onClick={() => run(() => updateIntervention(it.id, { client_id: clientId || null, vehicle_id: vehicleId || null, type_intervention: typeIntervention, description }))}>Enregistrer</button>
          </div>
          {(it.customer_complaint || it.symptoms || it.diagnosis_text || it.requested_work || it.employee_observations) && (
            <div className="iv-alert iv-alert-info" style={{ marginTop: 12 }}>
              <div>
                <strong>Informations de réception historiques (lecture seule)</strong>
                <div className="iv-small" style={{ marginTop: 6, display: 'grid', gap: 4 }}>
                  {it.customer_complaint && <div><span className="iv-muted">Problème signalé : </span>{it.customer_complaint}</div>}
                  {it.symptoms && <div><span className="iv-muted">Symptômes / constat : </span>{it.symptoms}</div>}
                  {it.diagnosis_text && <div><span className="iv-muted">Diagnostic : </span>{it.diagnosis_text}</div>}
                  {it.requested_work && <div><span className="iv-muted">Travaux demandés : </span>{it.requested_work}</div>}
                  {it.employee_observations && <div><span className="iv-muted">Observations : </span>{it.employee_observations}</div>}
                </div>
              </div>
            </div>
          )}
        </section>

        <section className="iv-section">
          <div className="iv-chrono">
            <div>
              <div className="iv-metric-label">Chronomètre serveur</div>
              <div className={`iv-chrono-time ${it.status === 'en_cours' ? 'is-running' : ''}`}>{formatSeconds(elapsed)}</div>
            </div>
            <div className="iv-chrono-actions">
              <button className="iv-btn iv-btn-primary" disabled={busy || !canStart} onClick={() => run(() => timerStart(it.id))}><Icone nom="play" taille={16} couleur={canStart ? '#122018' : '#6b7c76'} /> Démarrer</button>
              <button className="iv-btn" disabled={busy || !canPause} onClick={() => run(() => timerPause(it.id))}><Icone nom="pause" taille={16} couleur={canPause ? '#eef3ee' : '#6b7c76'} /> Pause</button>
              <button className="iv-btn iv-btn-ghost" disabled={busy || !canResume} onClick={() => run(() => timerResume(it.id))}><Icone nom="reprendre" taille={16} couleur={canResume ? '#edcf88' : '#6b7c76'} /> Reprendre</button>
              <button className="iv-btn iv-btn-success" disabled={busy || !canFinish} onClick={() => run(() => timerFinish(it.id))}><Icone nom="valider" taille={16} couleur={canFinish ? '#0c2418' : '#6b7c76'} /> Terminer</button>
            </div>
          </div>
          <p className="iv-chrono-note">Chaque fiche possède son propre chronomètre serveur, persistant après rechargement et reconnexion.</p>
        </section>

        <section className="iv-section">
          <div className="iv-section-head">
            <div><h2 className="iv-section-title">Pièces & fournitures</h2><p className="iv-section-subtitle">Catalogue STOCK unique · prix catalogue · aucune sortie de stock avant encaissement.</p></div>
          </div>
          <AjoutProduitIntervention
            produits={produits}
            items={items}
            busy={busy}
            disabled={!canEdit}
            onAdd={(id, q) => run(() => addInterventionItem(it.id, id, q))}
            onIncrease={(itemId, q) => run(() => updateInterventionItem(itemId, q))}
          />
        </section>

        <section className="iv-section">
          <div className="iv-section-head">
            <div><h2 className="iv-section-title">Main-d'œuvre</h2><p className="iv-section-subtitle">Ligne distincte des pièces, jamais une remise.</p></div>
          </div>
          <div className="iv-form-grid" style={{ alignItems: 'end' }}>
            <label className="iv-field"><span>Libellé</span>
              <input className="iv-input" value={laborLabel} onChange={(e)=>setLaborLabel(e.target.value)} placeholder="Libellé" disabled={!canEdit || busy} />
            </label>
            <label className="iv-field"><span>Montant (DH)</span>
              <input className="iv-input" value={laborAmount} onChange={(e)=>setLaborAmount(e.target.value)} placeholder="Montant DH" type="number" min="0" step="0.01" disabled={!canEdit || busy} />
            </label>
            <button className="iv-btn" disabled={!canEdit || busy} onClick={() => run(() => setInterventionLabor(it.id, laborLabel, Number(laborAmount || 0), 0))}>Enregistrer MO</button>
          </div>
        </section>

        <section className="iv-section">
          <div className="iv-section-head">
            <div><h2 className="iv-section-title">Lignes & résumé financier</h2><p className="iv-section-subtitle">Quantités modifiables avant validation finale ; totaux recalculés côté serveur.</p></div>
          </div>
          {items.length === 0 ? <p className="iv-meta">Aucune ligne.</p> : (
            <div className="iv-lines">
              {items.map((l) => (
                <div key={l.id} className={`iv-line ${l.kind === 'main_oeuvre' ? 'iv-line-mo' : ''}`}>
                  <div>
                    <div className="iv-line-title">{l.label}</div>
                    <div className="iv-line-meta">{l.kind === 'main_oeuvre' ? "Main-d'œuvre" : 'Pièce'} · Qté {Number(l.quantity)} · PU {Number(l.unit_price).toFixed(2)} DH</div>
                  </div>
                  <div className="iv-line-side">
                    {l.kind === 'piece' && canEdit && (
                      <>
                        <input
                          className="iv-input iv-qty"
                          type="number" min="1" step="1"
                          value={qtyDrafts[l.id] ?? String(Number(l.quantity))}
                          onChange={(e) => setQtyDrafts(prev => ({ ...prev, [l.id]: e.target.value }))}
                          aria-label={`Quantité de ${l.label}`}
                        />
                        <button className="iv-btn iv-btn-sm" disabled={busy} onClick={() => updateQty(l)}><Icone nom="crayon" taille={14} /> OK</button>
                      </>
                    )}
                    <div className="iv-line-amount">{Number(l.line_total).toFixed(2)} DH</div>
                    {canEdit && <button className="iv-btn iv-btn-sm iv-btn-danger" disabled={busy} onClick={() => run(() => removeInterventionItem(l.id))}><Icone nom="corbeille" taille={14} couleur="#fca5a5" /> Retirer</button>}
                  </div>
                </div>
              ))}
            </div>
          )}
          <div className="iv-fin-summary">
            <Row label="Pièces" value={it.parts_total} />
            <Row label="Main-d'œuvre" value={it.labor_total} />
            <Row label="TVA" value={it.tax_total} />
            <Row label="Total" value={it.grand_total} bold />
          </div>
        </section>

        <section className="iv-section">
          <div className="iv-section-head">
            <div><h2 className="iv-section-title">Validation finale → AUTO POS</h2></div>
          </div>
          {transferred ? (
            <div className={`iv-alert ${it.status === 'payee' ? 'iv-alert-success' : 'iv-alert-info'}`}>
              <div>
                <strong>{it.status === 'payee' ? 'Intervention encaissée — vente AUTO POS enregistrée.' : 'Transférée à AUTO POS — en attente d’encaissement par le caissier.'}</strong>
                <div style={{ marginTop: 6 }}>
                  {it.status === 'payee'
                    ? 'La fiche est verrouillée. Le stock n’a été débité qu’au moment de l’encaissement en caisse, une seule fois.'
                    : 'Le caissier retrouve cette intervention dans la caisse existante (AUTO POS). La main-d’œuvre peut y être ajoutée par le caissier via la fonctionnalité existante.'}
                </div>
              </div>
            </div>
          ) : (
            <div className="iv-form-grid">
              <p className="iv-meta iv-small">
                La validation enregistre définitivement la fiche, arrête le chronomètre, puis déclenche son
                transfert automatique vers l'AUTO POS existant, prête pour le caissier.
                Aucune vente et aucun débit de stock ne sont créés à cette étape.
              </p>
              {it.status === 'brouillon' && (
                <p className="iv-meta iv-small" style={{ color:'#f0b65b' }}>
                  Démarrez le chronomètre de l'intervention avant de pouvoir la valider.
                </p>
              )}
              <div className="iv-form-actions">
                <button
                  className="iv-btn iv-btn-primary iv-btn-lg"
                  disabled={busy || finalizing || !canFinalize}
                  onClick={() => { setFinalizeError(null); setConfirmOpen(true); }}
                >
                  <Icone nom="valider" taille={18} couleur={canFinalize ? '#122018' : '#6b7c76'} />
                  Valider et terminer l'intervention
                </button>
              </div>
            </div>
          )}
        </section>

      {confirmOpen && it && (
        <div className="iv-modal-backdrop" role="dialog" aria-modal="true" aria-label="Confirmation de validation finale">
          <div className="iv-modal">
            <div className="iv-modal-head">
              <h3 className="iv-modal-title">Valider et terminer l'intervention ?</h3>
              <p className="iv-modal-subtitle">{it.reference_code} — {it.type_intervention} · Vérifiez le récapitulatif avant le transfert automatique vers l'AUTO POS.</p>
            </div>
            <div className="iv-modal-body">
              <div className="iv-recap-grid">
                <div className="iv-recap-item"><div className="iv-recap-label">Client</div><div className="iv-recap-value">{clientNom}</div></div>
                <div className="iv-recap-item"><div className="iv-recap-label">Véhicule / immatriculation</div><div className="iv-recap-value">{vehiculeLabel}</div></div>
                <div className="iv-recap-item"><div className="iv-recap-label">Durée serveur</div><div className="iv-recap-value">{formatSeconds(elapsed)}</div></div>
                <div className="iv-recap-item"><div className="iv-recap-label">Lignes enregistrées</div><div className="iv-recap-value">{items.length}</div></div>
              </div>
              {it.description && (
                <div>
                  <div className="iv-recap-label" style={{ marginBottom: 6 }}>Motif de visite</div>
                  <div className="iv-recap-text">{it.description}</div>
                </div>
              )}
              {(it.customer_complaint || it.symptoms || it.diagnosis_text || it.requested_work || it.employee_observations) && (
                <div>
                  <div className="iv-recap-label" style={{ marginBottom: 6 }}>Informations historiques de réception</div>
                  <div className="iv-recap-text" style={{ display: 'grid', gap: 3 }}>
                    {it.customer_complaint && <span>Problème signalé : {it.customer_complaint}</span>}
                    {it.symptoms && <span>Symptômes / constat : {it.symptoms}</span>}
                    {it.diagnosis_text && <span>Diagnostic : {it.diagnosis_text}</span>}
                    {it.requested_work && <span>Travaux demandés : {it.requested_work}</span>}
                    {it.employee_observations && <span>Observations : {it.employee_observations}</span>}
                  </div>
                </div>
              )}
              <div>
                <div className="iv-recap-label" style={{ marginBottom: 6 }}>Pièces, quantités et main-d'œuvre</div>
                <div className="iv-recap-lines">
                  {items.map(l => (
                    <div key={l.id} className="iv-recap-line">
                      <span>{l.kind === 'main_oeuvre' ? "Main-d'œuvre" : 'Pièce'} · {l.label}</span>
                      <span>Qté {Number(l.quantity)} × {Number(l.unit_price).toFixed(2)} = {Number(l.line_total).toFixed(2)} DH</span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="iv-fin-summary">
                <Row label="Pièces" value={it.parts_total} />
                <Row label="Main-d'œuvre" value={it.labor_total} />
                <Row label="TVA" value={it.tax_total} />
                <Row label="Total final" value={it.grand_total} bold />
              </div>
              <p className="iv-meta iv-small">
                Les données sont enregistrées définitivement, puis la fiche est transférée automatiquement
                à l'AUTO POS existant pour vérification et encaissement par le caissier. Le chronomètre est
                arrêté. Aucune vente ni débit de stock n'est créé à cette étape. En cas d'échec du transfert,
                la fiche reste disponible pour une nouvelle tentative.
              </p>
              {finalizeError && <div className="iv-alert iv-alert-error">{finalizeError}</div>}
            </div>
            <div className="iv-modal-actions">
              <button className="iv-btn iv-btn-primary iv-btn-lg" disabled={finalizing} onClick={onConfirmFinalize}>
                {finalizing ? <><span className="iv-spin" aria-hidden /> Transfert…</> : 'Confirmer la validation et le transfert'}
              </button>
              <button className="iv-btn iv-btn-ghost iv-btn-lg" disabled={finalizing} onClick={() => setConfirmOpen(false)}>Annuler</button>
            </div>
          </div>
        </div>
      )}
    </EmployeShell>
  );
}

function Row({ label, value, bold }: { label: string; value: number; bold?: boolean }) {
  return <div className={`iv-fin-row${bold ? ' iv-fin-total' : ''}`}><span>{label}</span><strong>{Number(value).toFixed(2)} DH</strong></div>;
}
