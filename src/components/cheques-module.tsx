"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { supabase } from "@/lib/supabase-browser";
import Link from "next/link";
import { BANQUES_MAROC, banquePourSelect } from "@/lib/banques-maroc";
import { ChampDateFr } from "@/components/ui/champ-date-fr";
import { ajouterJoursIso, dateLocaleIso } from "@/lib/date-locale";
import {
  assertChequePhotoFile,
  deleteChequePhoto,
  estDataUrl,
  signedUrlForChequePhoto,
  uploadChequePhoto,
} from "@/lib/cheque-photo";

/**
 * Gestion des chèques MEGA PRO — Phase B.
 *
 * - Liaison POS ↔ module central conservée (sale_id / client_id / source).
 * - Fiche complète, délai supplémentaire manuel (date initiale conservée),
 *   statuts métier + historique, message client après validation (distinct),
 *   alertes calculées sur l'échéance EFFECTIVE.
 *
 * Les écritures d'historique / messages / nouveaux champs reposent sur la
 * migration PREPARED_NOT_APPLIED 0052_cheques_mega_pro_PREPARED_NOT_APPLIED.sql.
 * Tant qu'elle n'est pas appliquée, les actions dépendantes affichent l'erreur
 * Supabase réelle (aucune simulation).
 */

type VenteRef = {
  id: string;
  reference: string;
  status: string;
  total: number | null;
  payments: { method: string; amount: number }[];
};

type ClientRef = { id: string; full_name: string; phone?: string | null };

type Cheque = {
  id: string;
  bank: string;
  number: string;
  holder: string | null;
  beneficiary: string;
  amount: number;
  issue_date: string | null;
  received_date: string | null;
  due_date: string | null; // date d'échéance INITIALe (jamais modifiée automatiquement)
  deposit_planned_date: string | null;
  deposit_actual_date: string | null;
  extra_delay_days: number | null;
  effective_due_date: string | null;
  status: string;
  image_url: string | null;
  direction?: string | null;
  supplier_id?: string | null;
  series?: string | null;
  photo_storage_bucket?: string | null;
  photo_storage_path?: string | null;
  photo_captured_at?: string | null;
  notes: string | null;
  validated_at: string | null;
  client_id: string | null;
  sale_id: string | null;
  created_at?: string | null;
  sale?: VenteRef | null;
  client?: ClientRef | null;
};

type ChequeEvent = {
  id: string;
  kind: string;
  old_status: string | null;
  new_status: string | null;
  old_delay_days: number | null;
  new_delay_days: number | null;
  old_effective_due_date: string | null;
  new_effective_due_date: string | null;
  motif: string | null;
  meta: Record<string, unknown> | null;
  created_at: string;
};

type ChequeMessage = {
  id: string;
  channel: "whatsapp" | "sms";
  body: string;
  status: "a_envoyer" | "envoye" | "echec";
  provider: string | null;
  error_message: string | null;
  sent_at: string | null;
  created_at: string;
};

type InternalNotif = {
  id: string;
  cheque_id: string;
  recipient_role: string;
  event_type: string;
  title: string;
  body: string;
  severity: string;
  status: string;
  created_at: string;
};

type Alerte = { cheque_id: string; bank: string; number: string; beneficiary: string; amount: number; due_date: string; jours_restants: number; urgence: string };

const STATUTS: Record<string, { label: string; classe: string }> = {
  recu: { label: "Reçu", classe: "bg-[#8DA298]/15 text-[#DFE7E2]" },
  en_attente: { label: "En attente", classe: "bg-[#8FB59B]/15 text-[#DFE7E2]" },
  a_deposer: { label: "À déposer", classe: "bg-[#D6A34D]/15 text-[#F2D58A]" },
  depose: { label: "Déposé", classe: "bg-[#5BA3D6]/15 text-[#A8D4F0]" },
  encaisse: { label: "Encaissé", classe: "bg-[#8DA298]/25 text-[#8DA298]" },
  rejete: { label: "Rejeté", classe: "bg-[#C5716B]/15 text-[#C5716B]" },
  remis_fournisseur: { label: "Remis au fournisseur", classe: "bg-[#B89BD6]/15 text-[#D7C2EA]" },
  annule: { label: "Annulé", classe: "bg-[#344440] text-[#A7B7A8]" },
  prepare: { label: "Préparé", classe: "bg-[#8FB59B]/15 text-[#DFE7E2]" },
  emis: { label: "Émis", classe: "bg-[#D6A34D]/15 text-[#F2D58A]" },
  remis: { label: "Remis", classe: "bg-[#B89BD6]/15 text-[#D7C2EA]" },
  en_attente_debit: { label: "En attente de débit", classe: "bg-[#5BA3D6]/15 text-[#A8D4F0]" },
  debite: { label: "Débité", classe: "bg-[#8DA298]/25 text-[#8DA298]" },
};

const STATUT_OPTIONS = [
  "recu", "en_attente", "a_deposer", "depose", "encaisse", "rejete",
  "remis_fournisseur", "annule", "prepare", "emis", "remis", "en_attente_debit", "debite",
] as const;

const URGENCES: Record<string, string> = {
  "EN RETARD": "bg-[#C5716B]/20 text-[#C5716B]",
  J0: "bg-[#C5716B]/15 text-[#F0A8A4]",
  "J-1": "bg-[#C79A6B]/25 text-[#C79A6B]",
  "J-3": "bg-[#C79A6B]/15 text-[#C79A6B]",
  "J-5": "bg-[#D6A34D]/15 text-[#F2D58A]",
  "J-7": "bg-[#8FB59B]/15 text-[#DFE7E2]",
  OK: "bg-[#8DA298]/15 text-[#8DA298]",
};

const money = (v: unknown) => `${Number(v ?? 0).toLocaleString("fr-FR", { minimumFractionDigits: 2 })} MAD`;
const dateFr = (v: string | null | undefined) => (v ? new Date(v + (v.length === 10 ? "T00:00:00" : "")).toLocaleDateString("fr-FR") : "—");
/* Arithmétique de jours en UTC pur : l'ancienne implementation
   (minuit local → toISOString) décalait l'échéance effective d'un jour
   en UTC+1 entre 00h00 et 00h59 locales (bug corrigé, mission Phase 3). */
const addDays = (dateStr: string, days: number) => ajouterJoursIso(dateStr, days);
const calcEffective = (due: string | null, delay: number | null | undefined) => {
  if (!due) return null;
  const n = Number(delay ?? 0);
  if (!Number.isFinite(n)) return due;
  return addDays(due, Math.max(0, Math.trunc(n)));
};
const joursRestants = (due: string | null) => {
  if (!due) return null;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const d = new Date(due + "T00:00:00");
  return Math.round((d.getTime() - today.getTime()) / 86400000);
};
const urgencePour = (due: string | null) => {
  const j = joursRestants(due);
  if (j === null) return "OK";
  if (j < 0) return "EN RETARD";
  if (j === 0) return "J0";
  if (j <= 1) return "J-1";
  if (j <= 3) return "J-3";
  if (j <= 5) return "J-5";
  if (j <= 7) return "J-7";
  return "OK";
};

const emptyForm = () => ({ direction: "recu_client" as "recu_client" | "emis_fournisseur", bank: "", number: "", series: "", holder: "", beneficiary: "", amount: "", issue_date: "", received_date: "", due_date: "", deposit_planned_date: "", deposit_actual_date: "", extra_delay_days: "0", image_url: "", notes: "" });

function labelStatut(s: string) { return STATUTS[s]?.label ?? s; }

export function ChequesModule() {
  const [cheques, setCheques] = useState<Cheque[]>([]);
  const [, setAlertes] = useState<Alerte[]>([]);
  const [loading, setLoading] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Filtres
  const [filtreStatut, setFiltreStatut] = useState("tous");
  const [filtreDirection, setFiltreDirection] = useState("tous");
  const [filtreSource, setFiltreSource] = useState("tous");
  const [filtreBanque, setFiltreBanque] = useState("");
  const [filtreClient, setFiltreClient] = useState("");
  const [filtreRecherche, setFiltreRecherche] = useState("");
  const [filtrePeriodeDu, setFiltrePeriodeDu] = useState("");
  const [filtrePeriodeAu, setFiltrePeriodeAu] = useState("");
  const [filtreEcheance, setFiltreEcheance] = useState("tous"); // tous | depassees | proches | delai

  // Formulaire création
  const [form, setForm] = useState(emptyForm());
  const [formPhotoFile, setFormPhotoFile] = useState<File | null>(null);
  const [formPhotoPreview, setFormPhotoPreview] = useState<string | null>(null);
  const [formPhotoErreur, setFormPhotoErreur] = useState<string | null>(null);

  // Fiche détaillée (drawer)
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [fichePhotoFile, setFichePhotoFile] = useState<File | null>(null);
  const [fichePhotoPreview, setFichePhotoPreview] = useState<string | null>(null);
  const [fichePhotoUrl, setFichePhotoUrl] = useState<string | null>(null);
  const [fichePhotoErreur, setFichePhotoErreur] = useState<string | null>(null);
  const [fichePhotoRemove, setFichePhotoRemove] = useState(false);
  const [events, setEvents] = useState<ChequeEvent[]>([]);
  const [messagesLog, setMessagesLog] = useState<ChequeMessage[]>([]);
  const [internalNotifs, setInternalNotifs] = useState<InternalNotif[]>([]);
  const [allMessages, setAllMessages] = useState<{ status: string }[]>([]);
  const [loadingFiche, setLoadingFiche] = useState(false);

  // Edition délai/statut dans la fiche
  const [delayDraft, setDelayDraft] = useState("0");
  const [motifStatut, setMotifStatut] = useState("");
  const [statutDraft, setStatutDraft] = useState<string>("en_attente");

  // Message client (action distincte)
  const [msgOpen, setMsgOpen] = useState(false);
  const [msgChannel, setMsgChannel] = useState<"whatsapp" | "sms">("whatsapp");
  const [msgBody, setMsgBody] = useState("");
  const [msgSending, setMsgSending] = useState(false);

  // Validation (action distincte)
  const [validationOpen, setValidationOpen] = useState(false);

  const [focus] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    return new URLSearchParams(window.location.search).get("open");
  });
  async function charger() {
    if (!supabase) { setErreur("Supabase n’est pas configuré."); setLoading(false); return; }
    const [resCheques, resAlertes, resNotifs, resMsgs] = await Promise.all([
      supabase
        .from("cheques")
        .select("*, clients(id, full_name, phone), sales(id, reference, status, total, payments(method, amount))")
        .order("due_date", { ascending: true, nullsFirst: false })
        .limit(300),
      supabase.rpc("cheques_echeances_proches"),
      supabase.from("cheque_notifications").select("id, cheque_id, recipient_role, event_type, title, body, severity, status, created_at").order("created_at", { ascending: false }).limit(200),
      supabase.from("cheque_messages").select("status").limit(500),
    ]);
    // PostgREST renvoie les ressources imbriquées sous `clients` / `sales` :
    // on les normalise vers `client` / `sale` attendus par l'UI.
    const rows = ((resCheques.data ?? []) as unknown as (Cheque & { clients?: ClientRef | null; sales?: VenteRef | null })[]).map((r) => ({
      ...r,
      client: r.clients ?? r.client ?? null,
      sale: r.sales ?? r.sale ?? null,
    }));
    if (resCheques.error) setErreur(resCheques.error.message);
    else {
      setCheques(rows);
      // Alertes internes idempotentes (best-effort)
      void syncAlertNotifications(rows);
    }
    if (!resAlertes.error && resAlertes.data) setAlertes(resAlertes.data as unknown as Alerte[]);
    if (!resNotifs.error) setInternalNotifs((resNotifs.data ?? []) as unknown as InternalNotif[]);
    else setInternalNotifs([]);
    if (!resMsgs.error) setAllMessages((resMsgs.data ?? []) as { status: string }[]);
    else setAllMessages([]);
    setLoading(false);
  }

  async function syncAlertNotifications(rows: Cheque[]) {
    // Best-effort, idempotent (event_key unique). Pas de scheduler serveur ici :
    // la génération se fait à l'ouverture du module (et peut être complétée par un cron serveur).
    for (const c of rows) {
      // Arrêt des rappels dès que le chèque est déposé (exigence 2.7) : seuls les
      // statuts « avant dépôt » déclenchent un rappel. Encaissé/rejeté/annulé/déposé exclus.
      if (!['en_attente','recu','a_deposer'].includes(c.status)) continue;
      const eff = c.effective_due_date ?? calcEffective(c.due_date, c.extra_delay_days);
      const j = joursRestants(eff);
      if (j === null) continue;
      let eventType: string | null = null;
      let title = "";
      let severity: "info"|"warning"|"critical" = "warning";
      if (j < 0) { eventType = "cheque_overdue"; title = `Chèque en retard — ${c.number}`; severity = "critical"; }
      else if (j === 0) { eventType = "cheque_due_today"; title = `Échéance du jour — ${c.number}`; severity = "critical"; }
      else if (j === 1) { eventType = "cheque_due_j1"; title = `Échéance J-1 — ${c.number}`; severity = "warning"; }
      else if (j <= 5) { eventType = "cheque_due_j5"; title = `Échéance J-5 — ${c.number}`; severity = "warning"; }
      if (!eventType) continue;
      const body = `Chèque ${c.number} (${c.bank}) — ${c.client?.full_name ?? c.beneficiary} — ${money(c.amount)}. Échéance effective: ${dateFr(eff)}. Statut: ${labelStatut(c.status)}. Ouvrir: /tableau-de-bord/cheques?open=${encodeURIComponent(c.number)}`;
      await notifyInternal(c, { eventType, title, body, severity, roles: ["manager","caissier"], bucket: `${eventType}:${eff}` });
    }
  }

  useEffect(() => {
    const t = window.setTimeout(() => {
      void (async () => {
        await charger();
      })();
    }, 0);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Deep link ?open= (appliqué une fois au chargement)
  const [focusApplied, setFocusApplied] = useState(false);
  useEffect(() => {
    if (focusApplied || !focus || cheques.length === 0) return;
    const found = cheques.find((c) => c.id === focus || c.number === focus);
    if (found) {
      const t = window.setTimeout(() => { setSelectedId(found.id); setFocusApplied(true); }, 0);
      return () => window.clearTimeout(t);
    }
    const t = window.setTimeout(() => setFocusApplied(true), 0);
    return () => window.clearTimeout(t);
  }, [focus, cheques, focusApplied]);

  const selected = useMemo(() => cheques.find((c) => c.id === selectedId) ?? null, [cheques, selectedId]);

  async function chargerFiche(chequeId: string) {
    if (!supabase) return;
    setLoadingFiche(true);
    const [ev, msg, notif] = await Promise.all([
      supabase.from("cheque_events").select("*").eq("cheque_id", chequeId).order("created_at", { ascending: false }).limit(100),
      supabase.from("cheque_messages").select("id, channel, body, status, provider, error_message, sent_at, created_at").eq("cheque_id", chequeId).order("created_at", { ascending: false }).limit(50),
      supabase.from("cheque_notifications").select("id, cheque_id, recipient_role, event_type, title, body, severity, status, created_at").eq("cheque_id", chequeId).order("created_at", { ascending: false }).limit(50),
    ]);
    // Si les tables n'existent pas encore (migration non appliquée), on n'écrase pas l'erreur globale : on affiche vide.
    if (!ev.error) setEvents((ev.data ?? []) as unknown as ChequeEvent[]);
    else setEvents([]);
    if (!msg.error) setMessagesLog((msg.data ?? []) as unknown as ChequeMessage[]);
    else setMessagesLog([]);
    if (!notif.error) setInternalNotifs((prev) => {
      const others = prev.filter((n) => n.cheque_id !== chequeId);
      return [...(notif.data as unknown as InternalNotif[]), ...others];
    });
    setLoadingFiche(false);
  }

  function ouvrirFiche(c: Cheque) {
    setSelectedId(c.id);
    setDelayDraft(String(c.extra_delay_days ?? 0));
    setStatutDraft(c.status ?? "en_attente");
    setMotifStatut("");
    setFichePhotoFile(null);
    setFichePhotoPreview(null);
    setFichePhotoUrl(null);
    setFichePhotoErreur(null);
    setFichePhotoRemove(false);
    if (c.photo_storage_path) {
      void signedUrlForChequePhoto(c.photo_storage_path, c.photo_storage_bucket || undefined)
        .then((u) => { if (u) setFichePhotoUrl(u); });
    } else if (c.image_url && !estDataUrl(c.image_url) && /^https?:\/\//i.test(c.image_url.trim())) {
      setFichePhotoUrl(c.image_url.trim());
    }
    void chargerFiche(c.id);
  }

  function fermerFiche() {
    if (fichePhotoPreview) URL.revokeObjectURL(fichePhotoPreview);
    setSelectedId(null);
    setEvents([]);
    setMessagesLog([]);
    setFichePhotoFile(null);
    setFichePhotoPreview(null);
    setFichePhotoUrl(null);
    setFichePhotoRemove(false);
  }

  async function actorId() {
    if (!supabase) return null;
    const { data } = await supabase.auth.getSession();
    return data?.session?.user?.id ?? null;
  }

  async function resolveRecipients(establishmentId: string, roles: ("manager" | "caissier")[]) {
    if (!supabase) return [] as { id: string; role: string }[];
    // Résolution des destinataires internes du même établissement (RLS tenant).
    // Si la lecture des profils est restreinte, on retombe sur l'utilisateur courant.
    const { data: me } = await supabase.rpc("get_my_profile");
    const myId = (await supabase.auth.getSession()).data?.session?.user?.id ?? null;
    const myRole = String(me?.[0]?.role ?? "");
    const out: { id: string; role: string }[] = [];
    const { data: profs } = await supabase
      .from("profiles")
      .select("id, role, establishment_id")
      .eq("establishment_id", establishmentId)
      .in("role", roles);
    for (const p of (profs ?? []) as { id: string; role: string }[]) out.push({ id: p.id, role: p.role });
    // Garantir au moins le manager courant (expéditeur) s'il est cible.
    if (myId && roles.includes(myRole as "manager" | "caissier") && !out.some((o) => o.id === myId)) {
      out.push({ id: myId, role: myRole });
    }
    // Dédupliquer
    const seen = new Set<string>();
    return out.filter((o) => { if (seen.has(o.id)) return false; seen.add(o.id); return true; });
  }

  async function notifyInternal(cheque: Cheque, opts: { eventType: string; title: string; body: string; severity?: "info" | "warning" | "critical" | "success"; roles: ("manager" | "caissier")[]; bucket?: string }) {
    if (!supabase) return;
    const { data: profile } = await supabase.rpc("get_my_profile");
    const establishmentId = profile?.[0]?.establishment_id;
    if (!establishmentId) return;
    const recipients = await resolveRecipients(establishmentId, opts.roles);
    if (recipients.length === 0) return;
    const bucket = opts.bucket ?? dateLocaleIso();
    const rows = recipients.map((r) => ({
      establishment_id: establishmentId,
      cheque_id: cheque.id,
      recipient_user_id: r.id,
      recipient_role: r.role,
      event_type: opts.eventType,
      event_key: `${cheque.id}:${opts.eventType}:${r.id}:${bucket}`,
      title: opts.title,
      body: opts.body,
      severity: opts.severity ?? "info",
      status: "pending",
      meta: { numero: cheque.number, bank: cheque.bank, amount: cheque.amount },
    }));
    // upsert-like: ignore duplicates (idempotent via unique event_key)
    try {
      await supabase.from("cheque_notifications").upsert(rows, { onConflict: "event_key", ignoreDuplicates: true });
    } catch {
      // best-effort (migration non appliquée / RLS) — ne bloque pas l'action métier
    }
  }

  async function logEvent(cheque: Cheque, payload: Partial<ChequeEvent> & { kind: string }) {
    if (!supabase) return { error: new Error("Supabase non configuré") };
    const { data: profile } = await supabase.rpc("get_my_profile");
    const establishmentId = profile?.[0]?.establishment_id;
    if (!establishmentId) return { error: new Error("Établissement introuvable.") };
    return await supabase.from("cheque_events").insert({
      establishment_id: establishmentId,
      cheque_id: cheque.id,
      actor_id: await actorId(),
      kind: payload.kind,
      old_status: payload.old_status ?? null,
      new_status: payload.new_status ?? null,
      old_delay_days: payload.old_delay_days ?? null,
      new_delay_days: payload.new_delay_days ?? null,
      old_effective_due_date: payload.old_effective_due_date ?? null,
      new_effective_due_date: payload.new_effective_due_date ?? null,
      motif: payload.motif ?? null,
      meta: payload.meta ?? {},
    });
  }
  async function ajouter(event: FormEvent) {
    event.preventDefault();
    if (!supabase || saving) return;
    setSaving(true); setErreur(null); setMessage(null);
    try {
      const { data: profile } = await supabase.rpc("get_my_profile");
      const establishmentId = profile?.[0]?.establishment_id;
      if (!establishmentId) throw new Error("Établissement introuvable.");
      const delay = Math.max(0, Math.trunc(Number(form.extra_delay_days || 0)));
      const due = form.due_date || null;
      const effective = calcEffective(due, delay);
      if (!form.bank.trim() || !form.number.trim() || !form.beneficiary.trim() || !(Number(form.amount) > 0)) {
        throw new Error("Banque, numéro, bénéficiaire et montant (> 0) sont obligatoires.");
      }
      // Photo privée : upload AVANT insertion ; supprimée si l'insertion échoue.
      let uploaded: Awaited<ReturnType<typeof uploadChequePhoto>> | null = null;
      let enregistreSansPhoto = false;
      try {
        if (formPhotoFile) {
          assertChequePhotoFile(formPhotoFile);
          uploaded = await uploadChequePhoto(formPhotoFile, establishmentId);
        }
        const basePayload = {
          establishment_id: establishmentId,
          bank: form.bank.trim(),
          number: form.number.trim(),
          beneficiary: form.beneficiary.trim(),
          amount: Number(form.amount),
          issue_date: form.issue_date || null,
          received_date: form.received_date || null,
          due_date: due,
          image_url: null,
          notes: form.notes.trim() || null,
          status: "en_attente" as const,
        };
        const extendedPayload = {
          ...basePayload,
          direction: form.direction,
          series: form.series.trim() || null,
          holder: form.holder.trim() || null,
          deposit_planned_date: form.deposit_planned_date || null,
          deposit_actual_date: form.deposit_actual_date || null,
          extra_delay_days: delay,
          effective_due_date: effective,
          photo_storage_bucket: uploaded?.bucket ?? null,
          photo_storage_path: uploaded?.storagePath ?? null,
          photo_captured_at: uploaded?.capturedAt ?? null,
        };
        // Compatibilité : si la migration 0052 n'est pas appliquée, retomber sur le schéma 0019.
        let inserted: { id: string } | null = null;
        const first = await supabase.from("cheques").insert(extendedPayload).select("id").single();
        if (first.error) {
          const msg = first.error.message || "";
          const missingColumn = /column|schema cache|Could not find/i.test(msg);
          if (!missingColumn) throw new Error(msg);
          if (uploaded) {
            await deleteChequePhoto(uploaded.storagePath, uploaded.bucket);
            uploaded = null;
            enregistreSansPhoto = true;
          }
          const fallback = await supabase.from("cheques").insert(basePayload).select("id").single();
          if (fallback.error) throw new Error(fallback.error.message);
          inserted = fallback.data as { id: string } | null;
          setMessage("Chèque enregistré (schéma de base). Appliquer la migration 0052 pour activer délai/photo privée/historique/messages.");
        } else {
          inserted = first.data as { id: string } | null;
          setMessage(enregistreSansPhoto ? "Chèque enregistré sans photo (migration 0052 manquante)." : "Chèque enregistré (statut : en attente).");
        }
        if (uploaded) uploaded = null; // rattaché au chèque
        setForm(emptyForm());
        setFormPhotoFile(null);
        setFormPhotoErreur(null);
        if (formPhotoPreview) URL.revokeObjectURL(formPhotoPreview);
        setFormPhotoPreview(null);
        // Historique initial (best effort — table peut ne pas exister avant migration)
        if (inserted?.id) {
          const createdCheque = { id: String(inserted.id), number: basePayload.number, bank: basePayload.bank, amount: basePayload.amount, beneficiary: basePayload.beneficiary, status: "en_attente", due_date: basePayload.due_date, effective_due_date: effective, client: null } as unknown as Cheque;
          await logEvent(createdCheque, { kind: "status_change", old_status: null, new_status: "en_attente", motif: "Création manuelle" });
          await notifyInternal(createdCheque, {
            eventType: "cheque_created",
            title: `Nouveau chèque reçu — ${basePayload.number}`,
            body: `Chèque ${basePayload.number} (${basePayload.bank}) de ${money(basePayload.amount)} pour ${basePayload.beneficiary}. Statut: en attente.`,
            severity: "info",
            roles: ["manager", "caissier"],
            bucket: String(inserted.id),
          });
        }
      } catch (e) {
        if (uploaded) await deleteChequePhoto(uploaded.storagePath, uploaded.bucket);
        throw e;
      }
      await charger();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Enregistrement impossible.");
    } finally { setSaving(false); }
  }

  async function enregistrerFiche(event: FormEvent) {
    event.preventDefault();
    if (!supabase || !selected || saving) return;
    setSaving(true); setErreur(null); setMessage(null);
    try {
      const delay = Math.max(0, Math.trunc(Number(delayDraft || 0)));
      const effective = calcEffective(selected.due_date, delay);
      const oldDelay = Number(selected.extra_delay_days ?? 0);
      const oldEffective = selected.effective_due_date ?? calcEffective(selected.due_date, oldDelay);
      const baseUpdate = {
        bank: selected.bank,
        number: selected.number,
        beneficiary: selected.beneficiary,
        amount: selected.amount,
        issue_date: selected.issue_date,
        received_date: selected.received_date,
        due_date: selected.due_date,
        image_url: selected.image_url,
        notes: selected.notes,
      };
      const oldPhotoPath = selected.photo_storage_path ?? null;
      const oldPhotoBucket = selected.photo_storage_bucket ?? null;
      let uploaded: Awaited<ReturnType<typeof uploadChequePhoto>> | null = null;
      let photoPatch: Record<string, unknown> = {};
      let supprimerAnciennePhotoApresSucces = false;
      try {
        if (fichePhotoRemove && oldPhotoPath) {
          photoPatch = { photo_storage_bucket: null, photo_storage_path: null, photo_captured_at: null };
          supprimerAnciennePhotoApresSucces = true;
        } else if (fichePhotoFile) {
          assertChequePhotoFile(fichePhotoFile);
          const { data: profileRows } = await supabase.rpc("get_my_profile");
          const establishmentId = (profileRows as { establishment_id?: string }[] | null)?.[0]?.establishment_id;
          if (!establishmentId) throw new Error("Établissement introuvable pour la photo du chèque.");
          uploaded = await uploadChequePhoto(fichePhotoFile, establishmentId);
          photoPatch = {
            photo_storage_bucket: uploaded.bucket,
            photo_storage_path: uploaded.storagePath,
            photo_captured_at: uploaded.capturedAt,
          };
          if (oldPhotoPath) supprimerAnciennePhotoApresSucces = true;
        }
        const extUpdate = {
          ...baseUpdate,
          holder: selected.holder,
          deposit_planned_date: selected.deposit_planned_date,
          deposit_actual_date: selected.deposit_actual_date,
          extra_delay_days: delay,
          effective_due_date: effective,
          series: selected.series ?? null,
          direction: selected.direction ?? "recu_client",
          ...photoPatch,
        };
        let updErr = (await supabase.from("cheques").update(extUpdate).eq("id", selected.id)).error;
        if (updErr && /column|schema cache|Could not find/i.test(updErr.message || "")) {
          if (uploaded) {
            await deleteChequePhoto(uploaded.storagePath, uploaded.bucket);
            uploaded = null;
            photoPatch = {};
          }
          const sansPhoto = { ...baseUpdate, holder: selected.holder, deposit_planned_date: selected.deposit_planned_date, deposit_actual_date: selected.deposit_actual_date, extra_delay_days: delay, effective_due_date: effective };
          updErr = (await supabase.from("cheques").update(sansPhoto).eq("id", selected.id)).error;
          if (updErr) throw new Error(updErr.message);
          setMessage("Fiche enregistrée (champs de base). Appliquer la migration 0052 pour délai/photo privée/dépôt/titulaire.");
        } else if (updErr) {
          throw new Error(updErr.message);
        } else {
          if (uploaded) uploaded = null; // rattaché au chèque
          setMessage("Fiche chèque enregistrée.");
        }
        if (supprimerAnciennePhotoApresSucces && oldPhotoPath && (fichePhotoRemove || photoPatch.photo_storage_path !== undefined)) {
          await deleteChequePhoto(oldPhotoPath, oldPhotoBucket || undefined);
        }
        setFichePhotoRemove(false);
        setFichePhotoFile(null);
        setFichePhotoErreur(null);
        if (fichePhotoPreview) URL.revokeObjectURL(fichePhotoPreview);
        setFichePhotoPreview(null);
        if (photoPatch.photo_storage_path) {
          const signed = await signedUrlForChequePhoto(String(photoPatch.photo_storage_path), String(photoPatch.photo_storage_bucket || ""));
          setFichePhotoUrl(signed);
        } else if (fichePhotoRemove) {
          setFichePhotoUrl(null);
        }
      } catch (e) {
        if (uploaded) await deleteChequePhoto(uploaded.storagePath, uploaded.bucket);
        throw e;
      }
      if (delay !== oldDelay) {
        const ev = await logEvent(selected, {
          kind: "delay_change",
          old_delay_days: oldDelay,
          new_delay_days: delay,
          old_effective_due_date: oldEffective,
          new_effective_due_date: effective,
          motif: "Délai supplémentaire modifié",
        });
        if (ev.error) throw new Error(`Délai enregistré, mais historique non consigné : ${ev.error.message} (appliquer la migration 0052).`);
        const body = `Délai chèque ${selected.number} (${selected.bank}) modifié: ${oldDelay} j → ${delay} j. Échéance effective: ${dateFr(oldEffective)} → ${dateFr(effective)}. Client: ${selected.client?.full_name ?? selected.beneficiary}.`;
        await notifyInternal({ ...selected, extra_delay_days: delay, effective_due_date: effective }, {
          eventType: "cheque_delay_changed",
          title: `Délai modifié — ${selected.number}`,
          body: body + " Ouvrir: /tableau-de-bord/cheques?open=" + encodeURIComponent(selected.number),
          severity: "warning",
          roles: ["manager", "caissier"],
          bucket: `${delay}:${effective ?? "none"}`,
        });
      }
      await charger();
      await chargerFiche(selected.id);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Enregistrement impossible.");
    } finally { setSaving(false); }
  }
  async function changerStatut(cheque: Cheque, statut: string, motif?: string) {
    if (!supabase || saving) return;
    // Garde métier : "Encaissé" uniquement sur confirmation effective.
    if (statut === "encaisse") {
      const ok = window.confirm("Confirmer l'encaissement effectif de ce chèque ? (action comptable)");
      if (!ok) return;
    }
    if (statut === "rejete" || statut === "annule") {
      const ok = window.confirm(`Confirmer le passage au statut « ${labelStatut(statut)} » ?`);
      if (!ok) return;
    }
    setSaving(true); setErreur(null); setMessage(null);
    try {
      const old = cheque.status;
      // B.2 : encaissement effectif d'un chèque rattaché à une vente → RPC
      // transactionnelle `cheques_confirmer_encaissement` (solde la vente, recalcule
      // le solde client via pos_synchroniser_solde_client, trace l'événement
      // comptable ; idempotente, réservée manager/saas_admin). En cas d'échec RPC,
      // repli sur la mise à jour directe (comportement existant) : l'encaissement
      // n'est jamais bloqué ; la vente ne sera alors pas soldée automatiquement.
      let viaRpc = false;
      if (statut === "encaisse") {
        // B.2/C : encaissement effectif → RPC transactionnelle (solde la ou les
        // ventes couvertes via allocations, recalcule le solde client, trace
        // l'événement ; idempotente, réservée manager). Repli direct si le chèque
        // n'est rattaché à aucune vente (chèque manuel) ou en cas d'échec.
        const { error: rpcErr } = await supabase.rpc("cheques_confirmer_encaissement", { p_cheque_id: cheque.id });
        viaRpc = !rpcErr;
      } else if (statut === "rejete" && old === "encaisse") {
        // B : rejet APRÈS encaissement → contre-écriture comptable transactionnelle
        // et idempotente (dé-compte les ventes, recalcule le solde, conserve
        // l'historique). Repli mise à jour directe si la RPC échoue.
        const { error: rpcErr } = await supabase.rpc("cheques_rejeter_apres_encaissement", { p_cheque_id: cheque.id, p_motif: motif || null });
        viaRpc = !rpcErr;
      }
      if (!viaRpc) {
        const { error } = await supabase.from("cheques").update({ status: statut }).eq("id", cheque.id);
        if (error) throw new Error(error.message);
        const ev = await logEvent(cheque, { kind: "status_change", old_status: old, new_status: statut, motif: motif || null });
        if (ev.error) throw new Error(`Statut mis à jour, mais historique non consigné : ${ev.error.message} (appliquer la migration 0052).`);
      }
      const eff = cheque.effective_due_date ?? calcEffective(cheque.due_date, cheque.extra_delay_days);
      const baseBody = `Chèque ${cheque.number} (${cheque.bank}) — ${cheque.client?.full_name ?? cheque.beneficiary} — ${money(cheque.amount)}. Échéance effective: ${dateFr(eff)}. Statut: ${labelStatut(statut)}.`;
      const eventMap: Record<string, { type: string; title: string; severity: "info"|"warning"|"critical"|"success"; roles: ("manager"|"caissier")[] }> = {
        a_deposer: { type: "cheque_to_deposit", title: `Chèque à déposer — ${cheque.number}`, severity: "warning", roles: ["manager", "caissier"] },
        depose: { type: "cheque_deposited", title: `Chèque déposé — ${cheque.number}`, severity: "info", roles: ["manager", "caissier"] },
        encaisse: { type: "cheque_cashed", title: `Chèque encaissé — ${cheque.number}`, severity: "success", roles: ["manager", "caissier"] },
        rejete: { type: "cheque_rejected", title: `Chèque rejeté — ${cheque.number}`, severity: "critical", roles: ["manager", "caissier"] },
        remis_fournisseur: { type: "cheque_remitted_supplier", title: `Chèque remis au fournisseur — ${cheque.number}`, severity: "info", roles: ["manager", "caissier"] },
        annule: { type: "cheque_cancelled", title: `Chèque annulé — ${cheque.number}`, severity: "warning", roles: ["manager"] },
      };
      const evt = eventMap[statut];
      if (evt) await notifyInternal({ ...cheque, status: statut }, { eventType: evt.type, title: evt.title, body: baseBody + " Ouvrir: /tableau-de-bord/cheques?open=" + encodeURIComponent(cheque.number), severity: evt.severity, roles: evt.roles, bucket: `${statut}:${dateLocaleIso()}` });
      setMessage(`Chèque ${cheque.number} : ${labelStatut(old)} → ${labelStatut(statut)}.`);
      await charger();
      if (selectedId === cheque.id) await chargerFiche(cheque.id);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Changement de statut impossible.");
    } finally { setSaving(false); }
  }

  async function validerCheque() {
    if (!supabase || !selected || saving) return;
    setSaving(true); setErreur(null); setMessage(null);
    try {
      const now = new Date().toISOString();
      const actor = await actorId();
      const { error } = await supabase.from("cheques").update({ validated_at: now, validated_by: actor }).eq("id", selected.id);
      if (error) throw new Error(error.message);
      const ev = await logEvent(selected, { kind: "validation", motif: "Validation du chèque par un utilisateur autorisé" });
      if (ev.error) throw new Error(`Validation enregistrée, mais historique non consigné : ${ev.error.message} (appliquer la migration 0052).`);
      const eff = selected.effective_due_date ?? calcEffective(selected.due_date, selected.extra_delay_days);
      await notifyInternal(selected, {
        eventType: "cheque_validated",
        title: `Chèque validé — ${selected.number}`,
        body: `Chèque ${selected.number} (${selected.bank}) — ${selected.client?.full_name ?? selected.beneficiary} — ${money(selected.amount)}. Échéance effective: ${dateFr(eff)}. Statut: ${labelStatut(selected.status)}. Ouvrir: /tableau-de-bord/cheques?open=${encodeURIComponent(selected.number)}`,
        severity: "success",
        roles: ["manager", "caissier"],
        bucket: String(selected.id),
      });
      setValidationOpen(false);
      setMessage("Chèque validé. Vous pouvez maintenant envoyer un message au client (action distincte).");
      // Préparer le message proposé (sans l'envoyer)
      setMsgChannel("whatsapp");
      setMsgBody(buildMessage(selected));
      setMsgOpen(true);
      await charger();
      await chargerFiche(selected.id);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Validation impossible.");
    } finally { setSaving(false); }
  }

  function buildMessage(c: Cheque) {
    return buildMessageFor(c, "validation");
  }

  function buildMessageFor(c: Cheque, kind: "validation" | "delai" | "depot" | "encaissement" | "rejet") {
    const nom = c.client?.full_name || c.beneficiary || "client";
    const ref = c.number || c.id.slice(0, 8);
    const montant = money(c.amount);
    const depot = c.deposit_planned_date ? dateFr(c.deposit_planned_date) : "à confirmer";
    const initiale = dateFr(c.due_date);
    const effective = dateFr(c.effective_due_date ?? calcEffective(c.due_date, c.extra_delay_days));
    const delai = Number(c.extra_delay_days ?? 0);
    const etab = "AUTO DYALI";
    if (kind === "delai") {
      return `Bonjour ${nom},\n\nNous vous confirmons qu'un délai supplémentaire de ${delai} jour${delai > 1 ? "s" : ""} a été accordé pour votre chèque n° ${ref}.\n\nNouvelle échéance : ${effective}.\n\nMerci pour votre confiance.\n\n${etab}`;
    }
    if (kind === "depot") {
      return `Bonjour ${nom},\n\nNous vous informons que votre chèque n° ${ref}, d'un montant de ${montant}, a été déposé.\n\n${etab}`;
    }
    if (kind === "encaissement") {
      return `Bonjour ${nom},\n\nNous vous confirmons l'encaissement effectif de votre chèque n° ${ref}, d'un montant de ${montant}.\n\nMerci pour votre confiance.\n\n${etab}`;
    }
    if (kind === "rejet") {
      return `Bonjour ${nom},\n\nNous vous informons qu'une anomalie a été constatée lors du traitement de votre chèque n° ${ref} (montant ${montant}).\n\nMerci de prendre contact avec ${etab} afin de convenir de la suite.\n\n${etab}`;
    }
    return `Bonjour ${nom},\n\nNous vous confirmons la réception et la validation de votre chèque n° ${ref}, d'un montant de ${montant}.\n\nBanque : ${c.bank || "—"}.\nDate prévue de dépôt : ${depot}.\nÉchéance initiale : ${initiale}.\nÉchéance actualisée : ${effective}.\n\nMerci pour votre confiance.\n\n${etab}`;
  }

  async function envoyerMessageClient() {
    if (!supabase || !selected || msgSending) return;
    setMsgSending(true); setErreur(null); setMessage(null);
    try {
      const { data: profile } = await supabase.rpc("get_my_profile");
      const establishmentId = profile?.[0]?.establishment_id;
      if (!establishmentId) throw new Error("Établissement introuvable.");
      const body = msgBody.trim();
      if (!body) throw new Error("Le message est vide.");
      // 1) Créer la trace "à envoyer" (jamais "envoyé" sans confirmation fournisseur)
      const { data: inserted, error: insErr } = await supabase.from("cheque_messages").insert({
        establishment_id: establishmentId,
        cheque_id: selected.id,
        client_id: selected.client_id,
        actor_id: await actorId(),
        channel: msgChannel,
        body,
        status: "a_envoyer",
      }).select("id").single();
      if (insErr) throw new Error(insErr.message);
      const msgId = String(inserted?.id ?? "");

      // 2) Tentative d'envoi réel — AUCUN fournisseur WhatsApp/SMS configuré dans l'app
      // (le token WhatsApp Business ne doit pas être exposé au navigateur). On ne déclare
      // JAMAIS "envoyé" sans confirmation fournisseur.
      const reason = msgChannel === "whatsapp"
        ? "Aucun fournisseur WhatsApp Business configuré côté serveur. Message consigné (non envoyé). Utilisez le lien wa.me pour un envoi manuel, sans confirmation automatique."
        : "Aucun fournisseur SMS configuré. Message consigné (non envoyé).";
      const { error: upErr } = await supabase.from("cheque_messages").update({
        status: "echec",
        error_message: reason,
        provider: null,
        provider_response: { reason: "no_provider_configured" },
      }).eq("id", msgId);
      if (upErr) throw new Error(upErr.message);

      await logEvent(selected, { kind: "message", motif: `Message ${msgChannel} consigné (${reason})`, meta: { channel: msgChannel, message_id: msgId, status: "echec" } });
      await notifyInternal(selected, {
        eventType: "cheque_message_failed",
        title: `Échec envoi message client — ${selected.number}`,
        body: `Message ${msgChannel} pour ${selected.client?.full_name ?? selected.beneficiary} (chèque ${selected.number}) : ${reason} Ouvrir: /tableau-de-bord/cheques?open=${encodeURIComponent(selected.number)}`,
        severity: "critical",
        roles: ["manager"],
        bucket: msgId || new Date().toISOString(),
      });
      setMessage(reason);
      await chargerFiche(selected.id);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Envoi impossible.");
    } finally { setMsgSending(false); }
  }

  async function reessayerMessage(m: ChequeMessage) {
    if (!supabase || !selected) return;
    setMsgChannel(m.channel);
    setMsgBody(m.body);
    setMsgOpen(true);
  }
  function updateSelected(patch: Partial<Cheque>) {
    if (!selectedId) return;
    setCheques((prev) => prev.map((c) => (c.id === selectedId ? { ...c, ...patch } : c)));
  }

  const alertesCalculees = useMemo(() => {
    // Alertes calculées côté UI sur la date EFFECTIVE (respecte le délai manuel).
    return cheques
      .filter((c) => ["en_attente", "recu", "a_deposer", "depose"].includes(c.status))
      .map((c) => {
        const eff = c.effective_due_date ?? calcEffective(c.due_date, c.extra_delay_days);
        const j = joursRestants(eff);
        const urgence = urgencePour(eff);
        return { cheque: c, eff, j, urgence };
      })
      .filter((a) => a.j !== null && a.j <= 7)
      .sort((a, b) => (a.j ?? 999) - (b.j ?? 999));
  }, [cheques]);

  const kpis = useMemo(() => {
    const sum = (arr: Cheque[]) => arr.reduce((s, c) => s + Number(c.amount || 0), 0);
    const by = (st: string) => cheques.filter((c) => c.status === st);
    const enAttente = cheques.filter((c) => ["en_attente", "recu", "a_deposer"].includes(c.status));
    const msgPending = allMessages.filter((m) => m.status === "a_envoyer").length;
    const msgSent = allMessages.filter((m) => m.status === "envoye").length;
    const msgFailed = allMessages.filter((m) => m.status === "echec").length;
    const notifPending = internalNotifs.filter((n) => n.status === "pending").length;
    return {
      recus: { n: cheques.length, m: sum(cheques) },
      enAttente: { n: enAttente.length, m: sum(enAttente) },
      aDeposer: { n: by("a_deposer").length, m: sum(by("a_deposer")) },
      deposes: { n: by("depose").length, m: sum(by("depose")) },
      encaisses: { n: by("encaisse").length, m: sum(by("encaisse")) },
      rejetes: { n: by("rejete").length, m: sum(by("rejete")) },
      proches: alertesCalculees.filter((a) => (a.j ?? 0) >= 0).length,
      depasses: alertesCalculees.filter((a) => (a.j ?? 0) < 0).length,
      avecDelai: cheques.filter((c) => Number(c.extra_delay_days ?? 0) > 0).length,
      msgPending, msgSent, msgFailed, notifPending,
    };
  }, [cheques, alertesCalculees, allMessages, internalNotifs]);

  const visibles = useMemo(() => {
    return cheques.filter((c) => {
      if (filtreStatut !== "tous" && c.status !== filtreStatut) return false;
      if (filtreDirection !== "tous" && (c.direction ?? "recu_client") !== filtreDirection) return false;
      if (filtreSource === "pos" && !c.sale_id) return false;
      if (filtreSource === "manuel" && c.sale_id) return false;
      if (filtreBanque && !c.bank.toLowerCase().includes(filtreBanque.toLowerCase())) return false;
      const nomClient = (c.client?.full_name ?? c.beneficiary ?? "").toLowerCase();
      if (filtreClient && !nomClient.includes(filtreClient.toLowerCase())) return false;
      const q = filtreRecherche.trim().toLowerCase();
      if (q) {
        const hay = `${c.number} ${c.bank} ${c.beneficiary} ${c.holder ?? ""} ${c.sale?.reference ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      const eff = c.effective_due_date ?? calcEffective(c.due_date, c.extra_delay_days);
      if (filtrePeriodeDu && (c.received_date ?? c.issue_date ?? "") < filtrePeriodeDu) return false;
      if (filtrePeriodeAu && (c.received_date ?? c.issue_date ?? "") > filtrePeriodeAu) return false;
      if (filtreEcheance === "depassees") { const j = joursRestants(eff); if (j === null || j >= 0) return false; }
      if (filtreEcheance === "proches") { const j = joursRestants(eff); if (j === null || j < 0 || j > 7) return false; }
      if (filtreEcheance === "delai") { if (Number(c.extra_delay_days ?? 0) <= 0) return false; }
      return true;
    });
  }, [cheques, filtreStatut, filtreDirection, filtreSource, filtreBanque, filtreClient, filtreRecherche, filtrePeriodeDu, filtrePeriodeAu, filtreEcheance]);
  const whatsappHref = (phone: string | null | undefined, body: string) => {
    const p = (phone ?? "").replace(/[^\d+]/g, "");
    const digits = p.replace(/\+/g, "");
    if (!digits) return null;
    return `https://wa.me/${digits}?text=${encodeURIComponent(body)}`;
  };

  return (
    <div className="min-w-0 w-full max-w-full overflow-x-clip">
      <div className="mb-6">
        <p className="text-xs uppercase tracking-[0.2em] text-[#A7B7A8]">Finance</p>
        <h1 className="titre-or mt-1 text-2xl font-extrabold">Chèques</h1>
        <p className="mt-1 text-sm text-[#A7B7A8]">Gestion centralisée POS + manuel — validation, délai, historique et message client traçables.</p>
      </div>

      {erreur && <p role="alert" className="mb-4 rounded-lg bg-[#C5716B]/15 px-4 py-3 text-sm text-[#C5716B]">{erreur}</p>}
      {message && <p role="status" className="mb-4 rounded-lg bg-[#8DA298]/10 px-4 py-3 text-sm text-[#8DA298]">{message}</p>}

      {/* B8 — Tableau de bord */}
      <section className="mb-5 grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {[
          { l: "Reçus (total)", v: kpis.recus.n, s: money(kpis.recus.m) },
          { l: "En attente", v: kpis.enAttente.n, s: money(kpis.enAttente.m) },
          { l: "À déposer", v: kpis.aDeposer.n, s: money(kpis.aDeposer.m) },
          { l: "Déposés", v: kpis.deposes.n, s: money(kpis.deposes.m) },
          { l: "Encaissés", v: kpis.encaisses.n, s: money(kpis.encaisses.m) },
          { l: "Rejetés", v: kpis.rejetes.n, s: money(kpis.rejetes.m) },
          { l: "Échéances proches", v: kpis.proches, s: "J-7 à J0" },
          { l: "Échéances dépassées", v: kpis.depasses, s: "à traiter" },
          { l: "Délai supplémentaire", v: kpis.avecDelai, s: "chèques reportés" },
          { l: "Msgs client en attente", v: kpis.msgPending, s: "à envoyer" },
          { l: "Msgs client envoyés", v: kpis.msgSent, s: "confirmés fournisseur" },
          { l: "Échecs messagerie", v: kpis.msgFailed, s: "à réessayer" },
          { l: "Notifs internes", v: kpis.notifPending, s: "en attente de lecture" },
        ].map((k) => (
          <div key={k.l} className="carte min-w-0 p-4">
            <p className="text-[11px] uppercase tracking-wide text-[#A7B7A8]">{k.l}</p>
            <p className="mt-1 text-2xl font-extrabold text-[#DFE7E2] break-words">{k.v}</p>
            <p className="mt-1 text-xs text-[#8DA298] break-words">{k.s}</p>
          </div>
        ))}
      </section>

      {/* Alertes (date effective) */}
      {alertesCalculees.length > 0 && (
        <section className="carte mb-5 overflow-hidden">
          <h2 className="border-b border-[#8FB59B]/10 p-5 font-bold">Échéances (date effective, délai inclus)</h2>
          <ul className="divide-y divide-[#8FB59B]/10">
            {alertesCalculees.map((a) => (
              <li key={a.cheque.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-sm">
                <button type="button" onClick={() => ouvrirFiche(a.cheque)} className="text-left font-semibold text-[#E8ECE8] underline-offset-2 hover:underline">{a.cheque.bank} · {a.cheque.number}</button>
                <span className="text-[#A7B7A8]">{a.cheque.beneficiary} — échéance effective {dateFr(a.eff)}</span>
                <span className="font-bold text-[#DFE7E2]">{money(a.cheque.amount)}</span>
                <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${URGENCES[a.urgence] ?? URGENCES.OK}`}>{a.urgence}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {/* Création manuelle */}
      <form onSubmit={ajouter} className="carte mb-5 p-5">
        <h2 className="font-bold text-[#E8ECE8]">Nouveau chèque (saisie manuelle)</h2>
        <p className="mt-1 text-xs text-[#A7B7A8]">Les chèques issus du POS sont créés automatiquement. Utilisez ce formulaire pour une saisie manuelle.</p>
        <fieldset className="form-section mt-4">
          <legend>Identification</legend>
          <div className="form-grid">
            <label className="form-field"><span>Sens du chèque *</span>
              <select className="champ" value={form.direction} onChange={(e) => setForm({ ...form, direction: e.target.value as "recu_client" | "emis_fournisseur" })}>
                <option value="recu_client">Reçu d’un client</option>
                <option value="emis_fournisseur">Émis à un fournisseur</option>
              </select>
            </label>
            <label className="form-field"><span>Banque *</span>
              <select required className="champ" value={form.bank} onChange={(e) => setForm({ ...form, bank: e.target.value })}>
                <option value="">Sélectionner une banque</option>
                {!BANQUES_MAROC.some((b) => b.nom === form.bank) && form.bank ? <option value={form.bank}>{form.bank} (valeur existante)</option> : null}
                {banquePourSelect().map((g) => (
                  <optgroup key={g.categorie} label={g.label}>
                    {g.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </optgroup>
                ))}
              </select>
            </label>
            <label className="form-field"><span>Numéro / référence *</span><input required className="champ" value={form.number} onChange={(e) => setForm({ ...form, number: e.target.value })} /></label>
            <label className="form-field"><span>Série</span><input className="champ" value={form.series} onChange={(e) => setForm({ ...form, series: e.target.value })} placeholder="Série (optionnel)" /></label>
            <label className="form-field"><span>Titulaire du chèque</span><input className="champ" value={form.holder} onChange={(e) => setForm({ ...form, holder: e.target.value })} /></label>
            <label className="form-field"><span>Bénéficiaire *</span><input required className="champ" value={form.beneficiary} onChange={(e) => setForm({ ...form, beneficiary: e.target.value })} /></label>
            <label className="form-field"><span>Montant (MAD) *</span><input required type="number" min="0.01" step="0.01" inputMode="decimal" className="champ" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></label>
            <label className="form-field"><span>Délai supplémentaire (jours)</span><input type="number" min="0" step="1" className="champ" value={form.extra_delay_days} onChange={(e) => setForm({ ...form, extra_delay_days: e.target.value })} /></label>
          </div>
        </fieldset>
        <fieldset className="form-section">
          <legend>Dates &amp; justificatif</legend>
          <div className="form-grid form-grid--3">
            <ChampDateFr label="Date d’émission" value={form.issue_date} onChange={(iso) => setForm({ ...form, issue_date: iso })} />
            <ChampDateFr label="Date de réception" value={form.received_date} onChange={(iso) => setForm({ ...form, received_date: iso })} />
            {/* Cohérence : une échéance antérieure à l'émission est impossible. */}
            <ChampDateFr label="Date d’échéance initiale" value={form.due_date} onChange={(iso) => setForm({ ...form, due_date: iso })} min={form.issue_date || undefined} />
            <ChampDateFr label="Date prévue de dépôt" value={form.deposit_planned_date} onChange={(iso) => setForm({ ...form, deposit_planned_date: iso })} />
            <ChampDateFr label="Date réelle de dépôt" value={form.deposit_actual_date} onChange={(iso) => setForm({ ...form, deposit_actual_date: iso })} />
            <label className="form-field"><span>Échéance effective (calculée)</span><input className="champ" readOnly value={calcEffective(form.due_date, Number(form.extra_delay_days || 0)) ?? ""} placeholder="Auto" /></label>
            <div className="form-field sm:col-span-2">
              <span>Photo du chèque (stockage privé)</span>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <label className="btn-sec inline-flex min-h-11 cursor-pointer items-center px-3 text-xs font-bold">
                  Photographier / Importer
                  <input type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" capture="environment" className="sr-only" onChange={(e) => {
                    const file = e.target.files?.[0]; e.target.value = "";
                    if (!file) return;
                    setFormPhotoErreur(null);
                    try {
                      assertChequePhotoFile(file);
                      if (formPhotoPreview) URL.revokeObjectURL(formPhotoPreview);
                      setFormPhotoFile(file);
                      setFormPhotoPreview(URL.createObjectURL(file));
                    } catch (err) {
                      setFormPhotoFile(null);
                      if (formPhotoPreview) URL.revokeObjectURL(formPhotoPreview);
                      setFormPhotoPreview(null);
                      setFormPhotoErreur(err instanceof Error ? err.message : "Photo invalide.");
                    }
                  }} />
                </label>
                {formPhotoPreview ? <button type="button" className="btn-sec min-h-11 px-3 text-xs font-bold" onClick={() => { if (formPhotoPreview) URL.revokeObjectURL(formPhotoPreview); setFormPhotoFile(null); setFormPhotoPreview(null); }}>Retirer la photo</button> : null}
              </div>
              {formPhotoErreur ? <p role="alert" className="mt-2 text-xs text-[#F0A8A4]">{formPhotoErreur}</p> : null}
              {formPhotoPreview ? <img src={formPhotoPreview} alt="Aperçu photo chèque" className="mt-2 max-h-40 w-full rounded-xl border border-[#8FB59B]/15 object-contain" /> : <p className="mt-1 text-[11px] text-[#8DA298]">JPG, PNG, WEBP ou HEIC — 8 Mo max. Envoyée dans le bucket privé cheque-docs à l’enregistrement.</p>}
            </div>
            <label className="form-field sm:col-span-3"><span>Observations</span><input className="champ" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></label>
          </div>
        </fieldset>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <p className="text-[0.65rem] text-[#8DA298]">* Obligatoire. La date d&apos;échéance initiale n&apos;est jamais modifiée automatiquement.</p>
          <div className="flex gap-2">
            <button type="button" onClick={() => setForm(emptyForm())} disabled={saving} className="btn-sec min-h-11 px-4 py-2 text-sm">Annuler</button>
            <button type="submit" disabled={saving} className="btn-or min-h-11 px-4 py-2 text-sm">{saving ? "Enregistrement…" : "Enregistrer le chèque"}</button>
          </div>
        </div>
      </form>
      {/* Filtres */}
      <section className="carte mb-5 p-5">
        <h2 className="font-bold text-[#E8ECE8]">Filtres</h2>
        <div className="mt-3 grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <label className="form-field"><span>Recherche (n°, référence, banque)</span><input className="champ" value={filtreRecherche} onChange={(e) => setFiltreRecherche(e.target.value)} placeholder="N° chèque, banque, référence vente…" /></label>
          <label className="form-field"><span>Client / bénéficiaire</span><input className="champ" value={filtreClient} onChange={(e) => setFiltreClient(e.target.value)} placeholder="Nom client" /></label>
          <label className="form-field"><span>Banque</span><input className="champ" value={filtreBanque} onChange={(e) => setFiltreBanque(e.target.value)} placeholder="Banque" /></label>
          <label className="form-field"><span>Statut</span>
            <select className="champ" value={filtreStatut} onChange={(e) => setFiltreStatut(e.target.value)}>
              <option value="tous">Tous</option>
              {STATUT_OPTIONS.map((s) => <option key={s} value={s}>{labelStatut(s)}</option>)}
            </select>
          </label>
          <label className="form-field"><span>Sens</span>
            <select className="champ" value={filtreDirection} onChange={(e) => setFiltreDirection(e.target.value)}>
              <option value="tous">Clients + fournisseurs</option>
              <option value="recu_client">Reçus clients</option>
              <option value="emis_fournisseur">Émis fournisseurs</option>
            </select>
          </label>
          <label className="form-field"><span>Source</span>
            <select className="champ" value={filtreSource} onChange={(e) => setFiltreSource(e.target.value)}>
              <option value="tous">POS + manuel</option>
              <option value="pos">POS</option>
              <option value="manuel">Saisie manuelle</option>
            </select>
          </label>
          <label className="form-field"><span>Échéance</span>
            <select className="champ" value={filtreEcheance} onChange={(e) => setFiltreEcheance(e.target.value)}>
              <option value="tous">Toutes</option>
              <option value="proches">Proches (J-7 à J0)</option>
              <option value="depassees">Dépassées</option>
              <option value="delai">Avec délai supplémentaire</option>
            </select>
          </label>
          <ChampDateFr label="Période du" value={filtrePeriodeDu} onChange={(iso) => setFiltrePeriodeDu(iso)} inputClassName="champ min-h-11 w-full pr-10" />
          <ChampDateFr label="Période au" value={filtrePeriodeAu} onChange={(iso) => setFiltrePeriodeAu(iso)} inputClassName="champ min-h-11 w-full pr-10" />
        </div>
      </section>

      {/* Liste */}
      <section className="carte overflow-hidden" style={{ overflowX: "hidden" }}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#8FB59B]/10 p-5">
          <h2 className="font-bold">{visibles.length} chèque{visibles.length > 1 ? "s" : ""}</h2>
          <p className="text-xs text-[#A7B7A8]">Cliquez une ligne pour ouvrir la fiche détaillée.</p>
        </div>
        <div className="overflow-x-auto" style={{ overflowX: "auto", WebkitOverflowScrolling: "touch" }}>
          <table className="w-full min-w-[980px] text-left text-sm" style={{ minWidth: 980 }}>
            <thead className="bg-[#344440]/50 text-xs uppercase text-[#A7B7A8]">
              <tr>
                <th className="px-4 py-3">Banque / N°</th>
                <th className="px-4 py-3">Sens</th>
                <th className="px-4 py-3">Client / Bénéficiaire</th>
                <th className="px-4 py-3">Montant</th>
                <th className="px-4 py-3">Échéance initiale</th>
                <th className="px-4 py-3">Échéance effective</th>
                <th className="px-4 py-3">Statut</th>
                <th className="px-4 py-3">Source</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#8FB59B]/10">
              {visibles.map((c) => {
                const eff = c.effective_due_date ?? calcEffective(c.due_date, c.extra_delay_days);
                const urg = urgencePour(eff);
                const isFocus = focus && (c.id === focus || c.number === focus);
                return (
                  <tr key={c.id} className={`cursor-pointer hover:bg-[#8FB59B]/5 ${isFocus ? "bg-[#31ffb0]/10" : ""}`} onClick={() => ouvrirFiche(c)}>
                    <td className="px-4 py-4 font-semibold text-[#DFE7E2]">
                      {c.bank}<p className="text-xs font-normal text-[#A7B8A8]">{c.number}</p>
                      {Number(c.extra_delay_days ?? 0) > 0 && <p className="mt-1 text-[10px] text-[#F2D58A]">+{c.extra_delay_days} j délai</p>}
                    </td>
                    <td className="px-4 py-4">
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${(c.direction ?? "recu_client") === "emis_fournisseur" ? "bg-[#B89BD6]/15 text-[#D7C2EA]" : "bg-[#8FB59B]/15 text-[#DFE7E2]"}`}>{(c.direction ?? "recu_client") === "emis_fournisseur" ? "Émis fournisseur" : "Reçu client"}</span>
                    </td>
                    <td className="px-4 py-4">
                      <p>{c.client?.full_name ?? c.beneficiary}</p>
                      {c.client?.full_name && c.beneficiary && c.client.full_name !== c.beneficiary && <p className="text-xs text-[#A7B8A8]">Bénéf. : {c.beneficiary}</p>}
                    </td>
                    <td className="px-4 py-4 font-bold text-[#DFE7E2]">{money(c.amount)}</td>
                    <td className="px-4 py-4 text-[#A7B7A8]">{dateFr(c.due_date)}</td>
                    <td className="px-4 py-4">
                      <span className="text-[#DFE7E2]">{dateFr(eff)}</span>
                      {eff && <span className={`ml-2 rounded-full px-2 py-0.5 text-[10px] font-bold ${URGENCES[urg] ?? URGENCES.OK}`}>{urg}</span>}
                    </td>
                    <td className="px-4 py-4"><span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${STATUTS[c.status]?.classe ?? "bg-[#344440] text-[#A7B7A8]"}`}>{labelStatut(c.status)}</span></td>
                    <td className="px-4 py-4">
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${c.sale_id ? "bg-[#31ffb0]/15 text-[#31ffb0]" : "bg-[#8DA298]/15 text-[#8DA298]"}`}>{c.sale_id ? "POS" : "Manuel"}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!loading && !visibles.length && <p className="p-8 text-center text-sm text-[#A7B7A8]">Aucun chèque trouvé.</p>}
          {loading && <p className="p-8 text-center text-sm text-[#A7B7A8]">Chargement…</p>}
        </div>
      </section>
      {/* B3 — Fiche détaillée (drawer) */}
      {selected && (
        <div className="fixed inset-0 z-50 flex items-start justify-end overflow-y-auto overscroll-contain bg-black/70 p-0 sm:p-4" role="dialog" aria-modal="true" aria-label={`Chèque ${selected.number}`}>
          <div className="carte form-pro my-0 min-h-full w-full max-w-3xl overflow-y-auto sm:my-auto sm:max-h-[calc(100dvh-2rem)] sm:rounded-2xl">
            <header className="form-pro__head">
              <div className="min-w-0">
                <p className="form-pro__eyebrow">Fiche chèque · {selected.sale_id ? "Source POS" : "Saisie manuelle"}</p>
                <h2 className="titre-or text-xl font-extrabold">Chèque {selected.number || "—"}</h2>
                <p className="mt-1 text-xs text-[#A7B7A8]">{selected.bank} · {money(selected.amount)} · <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${STATUTS[selected.status]?.classe ?? ""}`}>{labelStatut(selected.status)}</span></p>
              </div>
              <button type="button" onClick={fermerFiche} className="text-2xl text-[#A7B7A8]" aria-label="Fermer">×</button>
            </header>

            <form onSubmit={enregistrerFiche} className="p-5">
              <fieldset className="form-section">
                <legend>Identité du chèque</legend>
                <div className="form-grid">
                  <label className="form-field"><span>Sens</span>
                    <select className="champ" value={selected.direction ?? "recu_client"} onChange={(e) => updateSelected({ direction: e.target.value })}>
                      <option value="recu_client">Reçu d’un client</option>
                      <option value="emis_fournisseur">Émis à un fournisseur</option>
                    </select>
                  </label>
                  <label className="form-field"><span>Banque *</span>
                    <select className="champ" value={selected.bank} onChange={(e) => updateSelected({ bank: e.target.value })}>
                      <option value="">Sélectionner une banque</option>
                      {!BANQUES_MAROC.some((b) => b.nom === selected.bank) && selected.bank ? <option value={selected.bank}>{selected.bank} (valeur existante)</option> : null}
                      {banquePourSelect().map((g) => (
                        <optgroup key={g.categorie} label={g.label}>
                          {g.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                        </optgroup>
                      ))}
                    </select>
                  </label>
                  <label className="form-field"><span>Numéro / référence *</span><input className="champ" value={selected.number} onChange={(e) => updateSelected({ number: e.target.value })} /></label>
                  <label className="form-field"><span>Série</span><input className="champ" value={selected.series ?? ""} onChange={(e) => updateSelected({ series: e.target.value || null })} /></label>
                  <label className="form-field"><span>Titulaire (émetteur)</span><input className="champ" value={selected.holder ?? ""} onChange={(e) => updateSelected({ holder: e.target.value })} /></label>
                  <label className="form-field"><span>Bénéficiaire *</span><input className="champ" value={selected.beneficiary} onChange={(e) => updateSelected({ beneficiary: e.target.value })} /></label>
                  <label className="form-field"><span>Montant (MAD) *</span><input type="number" min="0.01" step="0.01" className="champ" value={selected.amount} onChange={(e) => updateSelected({ amount: Number(e.target.value) })} /></label>
                  <label className="form-field"><span>Client associé</span><input className="champ" readOnly value={selected.client?.full_name ?? (selected.client_id ? selected.client_id : "—")} /></label>
                </div>
              </fieldset>

              <fieldset className="form-section">
                <legend>Dates</legend>
                <div className="form-grid form-grid--3">
                  <ChampDateFr label="Date d’émission" value={selected.issue_date ?? ""} onChange={(iso) => updateSelected({ issue_date: iso || null })} />
                  <ChampDateFr label="Date de réception" value={selected.received_date ?? ""} onChange={(iso) => updateSelected({ received_date: iso || null })} />
                  <ChampDateFr label="Date d’échéance initiale" value={selected.due_date ?? ""} onChange={(iso) => updateSelected({ due_date: iso || null })} min={selected.issue_date ?? undefined} />
                  <ChampDateFr label="Date prévue de dépôt" value={selected.deposit_planned_date ?? ""} onChange={(iso) => updateSelected({ deposit_planned_date: iso || null })} />
                  <ChampDateFr label="Date réelle de dépôt" value={selected.deposit_actual_date ?? ""} onChange={(iso) => updateSelected({ deposit_actual_date: iso || null })} />
                  <div className="form-field">
                    <span>Photo du chèque (stockage privé)</span>
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      <label className="btn-sec inline-flex min-h-11 cursor-pointer items-center px-3 text-xs font-bold">
                        Photographier / Importer
                        <input type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" capture="environment" className="sr-only" onChange={(e) => {
                          const file = e.target.files?.[0]; e.target.value = "";
                          if (!file) return;
                          setFichePhotoErreur(null);
                          try {
                            assertChequePhotoFile(file);
                            if (fichePhotoPreview) URL.revokeObjectURL(fichePhotoPreview);
                            setFichePhotoFile(file);
                            setFichePhotoPreview(URL.createObjectURL(file));
                            setFichePhotoRemove(false);
                          } catch (err) {
                            setFichePhotoFile(null);
                            if (fichePhotoPreview) URL.revokeObjectURL(fichePhotoPreview);
                            setFichePhotoPreview(null);
                            setFichePhotoErreur(err instanceof Error ? err.message : "Photo invalide.");
                          }
                        }} />
                      </label>
                      {(fichePhotoPreview || fichePhotoUrl || selected.photo_storage_path) && !fichePhotoRemove ? (
                        <button type="button" className="btn-sec min-h-11 px-3 text-xs font-bold" onClick={() => {
                          if (fichePhotoPreview) URL.revokeObjectURL(fichePhotoPreview);
                          setFichePhotoFile(null);
                          setFichePhotoPreview(null);
                          setFichePhotoUrl(null);
                          setFichePhotoRemove(true);
                        }}>Retirer la photo</button>
                      ) : null}
                    </div>
                    {fichePhotoErreur ? <p role="alert" className="mt-2 text-xs text-[#F0A8A4]">{fichePhotoErreur}</p> : null}
                    {fichePhotoPreview ? <img src={fichePhotoPreview} alt="Nouvelle photo du chèque" className="mt-2 max-h-48 w-full rounded-xl border border-[#8FB59B]/15 object-contain" /> : fichePhotoUrl && !fichePhotoRemove ? <img src={fichePhotoUrl} alt="Photo privée du chèque (URL signée temporaire)" className="mt-2 max-h-48 w-full rounded-xl border border-[#8FB59B]/15 object-contain" /> : <p className="mt-1 text-[11px] text-[#8DA298]">{fichePhotoRemove ? "Photo retirée — enregistrez la fiche pour confirmer la suppression." : "Aucune photo privée. JPG/PNG/WEBP/HEIC, 8 Mo max."}</p>}
                  </div>
                </div>
              </fieldset>

              <fieldset className="form-section">
                <legend>Délai supplémentaire (manuel)</legend>
                <div className="form-grid form-grid--3">
                  <label className="form-field"><span>Délai supplémentaire (jours)</span><input type="number" min="0" step="1" className="champ" value={delayDraft} onChange={(e) => setDelayDraft(e.target.value)} /></label>
                  <label className="form-field"><span>Date d’échéance initiale (conservée)</span><input className="champ" readOnly value={dateFr(selected.due_date)} /></label>
                  <label className="form-field"><span>Date d’échéance effective</span><input className="champ" readOnly value={dateFr(calcEffective(selected.due_date, Number(delayDraft || 0)))} /></label>
                </div>
                <p className="mt-2 text-xs text-[#A7B7A8]">Formule : <span className="font-semibold text-[#DFE7E2]">Date effective = date initiale + délai supplémentaire</span>. La date d’origine n’est jamais modifiée. Les rappels utilisent la date effective.</p>
              </fieldset>

              <fieldset className="form-section">
                <legend>Observations</legend>
                <label className="form-field"><span>Observations</span><textarea className="champ min-h-[90px]" value={selected.notes ?? ""} onChange={(e) => updateSelected({ notes: e.target.value })} /></label>
              </fieldset>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#8FB59B]/10 pt-3">
                <p className="text-[0.65rem] text-[#8DA298]">Enregistrer applique les infos + le délai (historisé si modifié).</p>
                <div className="flex gap-2">
                  <button type="button" onClick={fermerFiche} className="btn-sec px-4 py-2 text-sm">Fermer</button>
                  <button type="submit" disabled={saving} className="btn-or px-4 py-2 text-sm">{saving ? "Enregistrement…" : "Enregistrer la fiche"}</button>
                </div>
              </div>
            </form>
            {/* Statut & actions sensibles */}
            <section className="border-t border-[#8FB59B]/10 p-5">
              <h3 className="font-bold text-[#E8ECE8]">Statut & actions</h3>
              <p className="mt-1 text-xs text-[#A7B7A8]">Chaque changement de statut est historisé (ancien/nouveau, date/heure, utilisateur, motif). Un chèque déposé n’est pas encaissé tant que l’encaissement n’est pas confirmé.</p>
              <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
                <label className="form-field"><span>Nouveau statut</span>
                  <select className="champ" value={statutDraft} onChange={(e) => setStatutDraft(e.target.value)}>
                    {STATUT_OPTIONS.map((s) => <option key={s} value={s}>{labelStatut(s)}</option>)}
                  </select>
                </label>
                <label className="form-field"><span>Motif (optionnel, recommandé)</span><input className="champ" value={motifStatut} onChange={(e) => setMotifStatut(e.target.value)} placeholder="Motif du changement" /></label>
                <div className="flex items-end">
                  <button type="button" disabled={saving} onClick={() => void changerStatut(selected, statutDraft, motifStatut)} className="btn-sec min-h-11 px-4 py-2 text-sm">Appliquer le statut</button>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" disabled={saving} onClick={() => setValidationOpen(true)} className="rounded-lg border border-[#8FB59B]/30 px-3 py-2 text-xs text-[#DFE7E2]">Valider le chèque (distinct)</button>
                <button type="button" disabled={saving} onClick={() => { setMsgChannel("whatsapp"); setMsgBody(buildMessageFor(selected, "validation")); setMsgOpen(true); }} className="rounded-lg border border-[#D6A34D]/40 px-3 py-2 text-xs text-[#F2D58A]">Message validation</button>
                <button type="button" disabled={saving} onClick={() => { setMsgChannel("whatsapp"); setMsgBody(buildMessageFor(selected, "delai")); setMsgOpen(true); }} className="rounded-lg border border-[#D6A34D]/25 px-3 py-2 text-xs text-[#F2D58A]">Message délai</button>
                <button type="button" disabled={saving} onClick={() => { setMsgChannel("whatsapp"); setMsgBody(buildMessageFor(selected, "depot")); setMsgOpen(true); }} className="rounded-lg border border-[#8FB59B]/20 px-3 py-2 text-xs text-[#DFE7E2]">Message dépôt</button>
                <button type="button" disabled={saving} onClick={() => { setMsgChannel("whatsapp"); setMsgBody(buildMessageFor(selected, "encaissement")); setMsgOpen(true); }} className="rounded-lg border border-[#8FB59B]/20 px-3 py-2 text-xs text-[#DFE7E2]">Message encaissement</button>
                <button type="button" disabled={saving} onClick={() => { setMsgChannel("whatsapp"); setMsgBody(buildMessageFor(selected, "rejet")); setMsgOpen(true); }} className="rounded-lg border border-[#C5716B]/30 px-3 py-2 text-xs text-[#C5716B]">Message rejet</button>
                {selected.sale_id && <Link href={`/tableau-de-bord/historique-ventes`} className="rounded-lg border border-[#8FB59B]/20 px-3 py-2 text-xs text-[#A7B7A8]">Voir l’historique ventes (POS)</Link>}
                {selected.client_id && <Link href="/tableau-de-bord/clients" className="rounded-lg border border-[#8FB59B]/20 px-3 py-2 text-xs text-[#A7B7A8]">Fiche client</Link>}
              </div>
              {selected.validated_at && <p className="mt-2 text-xs text-[#8DA298]">Validé le {new Date(selected.validated_at).toLocaleString("fr-FR")}.</p>}
            </section>

            {/* Notifications internes (Manager / Caisse) */}
            <section className="border-t border-[#8FB59B]/10 p-5">
              <h3 className="font-bold text-[#E8ECE8]">Notifications internes (manager / caisse)</h3>
              <p className="mt-1 text-xs text-[#A7B7A8]">Notifications in-app idempotentes (même événement + même destinataire = une seule). Visibles selon le rôle.</p>
              {(() => {
                const notifs = internalNotifs.filter((n) => n.cheque_id === selected.id);
                if (notifs.length === 0) return <p className="mt-2 text-sm text-[#A7B7A8]">Aucune notification interne (ou migration 0052 non appliquée).</p>;
                return (
                  <ul className="mt-3 space-y-2">
                    {notifs.map((n) => (
                      <li key={n.id} className="rounded-lg border border-[#8FB59B]/10 bg-black/10 px-3 py-2 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-[#DFE7E2]">{n.title} <span className="font-normal text-[#A7B7A8]">({n.recipient_role})</span></span>
                          <span className="text-[#A7B7A8]">{new Date(n.created_at).toLocaleString("fr-FR")}</span>
                        </div>
                        <p className="mt-1 text-[#A7B7A8]">{n.body}</p>
                      </li>
                    ))}
                  </ul>
                );
              })()}
            </section>

            {/* Historique */}
            <section className="border-t border-[#8FB59B]/10 p-5">
              <h3 className="font-bold text-[#E8ECE8]">Historique</h3>
              {loadingFiche ? <p className="mt-2 text-sm text-[#A7B7A8]">Chargement…</p> : events.length === 0 ? (
                <p className="mt-2 text-sm text-[#A7B7A8]">Aucun événement (ou migration 0052 non appliquée).</p>
              ) : (
                <ul className="mt-3 space-y-2">
                  {events.map((ev) => (
                    <li key={ev.id} className="rounded-lg border border-[#8FB59B]/10 bg-black/10 px-3 py-2 text-xs text-[#DFE7E2]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold">{ev.kind === "status_change" ? "Statut" : ev.kind === "delay_change" ? "Délai" : ev.kind === "message" ? "Message" : ev.kind === "validation" ? "Validation" : "Note"}</span>
                        <span className="text-[#A7B7A8]">{new Date(ev.created_at).toLocaleString("fr-FR")}</span>
                      </div>
                      {ev.kind === "status_change" && <p className="mt-1 text-[#A7B7A8]">{labelStatut(ev.old_status ?? "—")} → <span className="text-[#DFE7E2]">{labelStatut(ev.new_status ?? "—")}</span>{ev.motif ? ` — ${ev.motif}` : ""}</p>}
                      {ev.kind === "delay_change" && <p className="mt-1 text-[#A7B7A8]">Délai : {ev.old_delay_days ?? 0} j → <span className="text-[#DFE7E2]">{ev.new_delay_days ?? 0} j</span> · Échéance effective : {dateFr(ev.old_effective_due_date)} → <span className="text-[#DFE7E2]">{dateFr(ev.new_effective_due_date)}</span></p>}
                      {ev.kind !== "status_change" && ev.kind !== "delay_change" && <p className="mt-1 text-[#A7B7A8]">{ev.motif ?? "—"}</p>}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Historique messages */}
            <section className="border-t border-[#8FB59B]/10 p-5">
              <h3 className="font-bold text-[#E8ECE8]">Messages client</h3>
              <p className="mt-1 text-xs text-[#A7B7A8]">Aucun message n’est marqué « envoyé » sans confirmation du fournisseur.</p>
              {messagesLog.length === 0 ? <p className="mt-2 text-sm text-[#A7B7A8]">Aucun message (ou migration 0052 non appliquée).</p> : (
                <ul className="mt-3 space-y-2">
                  {messagesLog.map((m) => (
                    <li key={m.id} className="rounded-lg border border-[#8FB59B]/10 bg-black/10 px-3 py-2 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-[#DFE7E2]">{m.channel.toUpperCase()} · <span className={m.status === "envoye" ? "text-[#8DA298]" : m.status === "echec" ? "text-[#C5716B]" : "text-[#F2D58A]"}>{m.status}</span></span>
                        <span className="text-[#A7B7A8]">{new Date(m.created_at).toLocaleString("fr-FR")}</span>
                      </div>
                      <p className="mt-1 whitespace-pre-wrap text-[#A7B7A8]">{m.body}</p>
                      {m.error_message && <p className="mt-1 text-[#C5716B]">{m.error_message}</p>}
                      {m.status === "echec" && <button type="button" onClick={() => reessayerMessage(m)} className="mt-2 rounded border border-[#8FB59B]/30 px-2 py-1 text-[11px] text-[#DFE7E2]">Réessayer / modifier</button>}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
      )}
      {/* Modale validation (action distincte) */}
      {validationOpen && selected && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-4" role="dialog" aria-modal="true" aria-label="Valider le chèque">
          <div className="carte w-full max-w-md p-6">
            <h3 className="titre-or text-lg font-extrabold">Valider le chèque</h3>
            <p className="mt-2 text-sm text-[#A7B7A8]">Cette action enregistre la validation du chèque (traçable, distincte de l’envoi du message). Après validation, vous pourrez proposer un message au client.</p>
            <p className="mt-3 text-sm text-[#DFE7E2]">Chèque {selected.number} · {money(selected.amount)}</p>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setValidationOpen(false)} className="btn-sec px-4 py-2 text-sm">Annuler</button>
              <button type="button" disabled={saving} onClick={() => void validerCheque()} className="btn-or px-4 py-2 text-sm">{saving ? "Validation…" : "Confirmer la validation"}</button>
            </div>
          </div>
        </div>
      )}

      {/* Modale message client (action distincte) */}
      {msgOpen && selected && (
        <div className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-black/75 p-4" role="dialog" aria-modal="true" aria-label="Message client">
          <div className="carte form-pro my-auto w-full max-w-2xl max-h-[calc(100dvh-2rem)] overflow-y-auto">
            <header className="form-pro__head">
              <div className="min-w-0">
                <p className="form-pro__eyebrow">Message client · action distincte</p>
                <h3 className="titre-or text-lg font-extrabold">Confirmer au client</h3>
                <p className="mt-1 text-xs text-[#A7B7A8]">Aperçu modifiable. Aucun envoi n’est marqué « envoyé » sans confirmation du fournisseur.</p>
              </div>
              <button type="button" onClick={() => setMsgOpen(false)} className="text-2xl text-[#A7B7A8]" aria-label="Fermer">×</button>
            </header>
            <div className="p-5 space-y-4">
              <div className="form-grid">
                <label className="form-field"><span>Canal</span>
                  <select className="champ" value={msgChannel} onChange={(e) => setMsgChannel(e.target.value as "whatsapp" | "sms")}>
                    <option value="whatsapp">WhatsApp</option>
                    <option value="sms">SMS</option>
                  </select>
                </label>
                <div className="form-field"><span>Destinataire</span><input className="champ" readOnly value={selected.client?.full_name ?? selected.beneficiary ?? "—"} /></div>
              </div>
              <label className="form-field"><span>Message (modifiable avant envoi)</span>
                <textarea className="champ min-h-[220px] font-[inherit]" value={msgBody} onChange={(e) => setMsgBody(e.target.value)} />
              </label>

              <div className="rounded-lg border border-[#D6A34D]/30 bg-[#D6A34D]/5 p-3 text-xs text-[#F2D58A]">
                <p className="font-semibold">Prérequis envoi automatique</p>
                <p className="mt-1">WhatsApp : fournisseur WhatsApp Business (token + phone_id) configuré côté serveur (jamais exposé au navigateur) + consentement client. SMS : fournisseur SMS configuré. Sans fournisseur configuré, l’envoi est consigné en échec (non envoyé).</p>
              </div>

              <div className="flex flex-wrap gap-2">
                {msgChannel === "whatsapp" && whatsappHref(selected.client?.phone, msgBody) && (
                  <a href={whatsappHref(selected.client?.phone, msgBody)!} target="_blank" rel="noreferrer" className="rounded-lg border border-[#8FB59B]/30 px-3 py-2 text-xs text-[#DFE7E2]">
                    Ouvrir WhatsApp (envoi manuel, non confirmé)
                  </a>
                )}
                {msgChannel === "whatsapp" && !whatsappHref(selected.client?.phone, msgBody) && (
                  <p className="text-xs text-[#C5716B]">Téléphone client manquant — lien WhatsApp indisponible.</p>
                )}
                <button type="button" onClick={() => { void navigator.clipboard?.writeText(msgBody); setMessage("Message copié (envoi manuel non confirmé)."); }} className="rounded-lg border border-[#8FB59B]/20 px-3 py-2 text-xs text-[#A7B7A8]">Copier le message</button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#8FB59B]/10 pt-3">
                <p className="text-[0.65rem] text-[#8DA298]">« Envoyer » enregistre la tentative. Statut « envoyé » uniquement sur confirmation fournisseur.</p>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setMsgOpen(false)} className="btn-sec px-4 py-2 text-sm">Fermer</button>
                  <button type="button" disabled={msgSending} onClick={() => void envoyerMessageClient()} className="btn-or px-4 py-2 text-sm">{msgSending ? "Traitement…" : "Enregistrer la tentative d’envoi"}</button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
