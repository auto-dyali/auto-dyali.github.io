/* eslint-disable react-hooks/set-state-in-effect */
"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
} from "react";
import Link from "next/link";
import type { Intervention, InterventionItem } from "../types/intervention.types";
import type { InterventionRefs } from "../hooks/use-interventions-dashboard-data";
import {
  addInterventionItem,
  cancelIntervention,
  finalizeIntervention,
  listInterventionItems,
  managerRefuseIntervention,
  managerValidateIntervention,
  removeInterventionItem,
  setInterventionLabor,
  submitToCashier,
  timerPause,
  timerResume,
  timerStart,
  updateIntervention,
  updateInterventionItem,
} from "../services/intervention.service";
import {
  finalizeErrorMessage,
  formatInterventionStatus,
  formatSeconds,
  interventionStatusColor,
} from "../utils/intervention-format";
import { chargerCatalogue } from "@/modules/new-pos/services/products.service";
import { listerClients, listerVehicules } from "@/modules/new-pos/services/customers.service";
import { libelleCategorie } from "@/modules/new-pos/core/categories";
import type { Client, Produit, Vehicule } from "@/modules/new-pos/types";
import "./interventions-dashboard.css";

export type DashboardFilter =
  | "actives"
  | "all"
  | "today"
  | "brouillon"
  | "en_cours"
  | "en_pause"
  | "terminee"
  | "a_encaisser"
  | "payee"
  | "annulee"
  | "transmise"
  | "chronometrees"
  | "finalisees"
  | "valides";

const FILTER_LABELS: Record<DashboardFilter, string> = {
  actives: "Dossiers actifs",
  all: "Toutes les interventions",
  today: "Interventions du jour",
  brouillon: "En attente",
  en_cours: "En cours",
  en_pause: "En pause",
  terminee: "Terminées",
  a_encaisser: "À encaisser",
  payee: "Encaissées",
  annulee: "Annulées",
  transmise: "Transmises à la caisse",
  chronometrees: "Temps enregistré",
  finalisees: "Dossiers finalisés",
  valides: "Interventions valides (hors annulées)",
};

const FILTER_OPTIONS: { value: DashboardFilter; label: string }[] = [
  { value: "actives", label: "Dossiers actifs" },
  { value: "all", label: "Toutes les interventions" },
  { value: "today", label: "Aujourd'hui" },
  { value: "brouillon", label: "En attente (brouillon)" },
  { value: "en_cours", label: "En cours" },
  { value: "en_pause", label: "En pause" },
  { value: "terminee", label: "Terminées" },
  { value: "a_encaisser", label: "À encaisser" },
  { value: "payee", label: "Encaissées" },
  { value: "annulee", label: "Annulées" },
  { value: "transmise", label: "Transmises à la caisse" },
  { value: "chronometrees", label: "Temps enregistré" },
  { value: "finalisees", label: "Dossiers finalisés" },
  { value: "valides", label: "Hors annulées" },
];

const EDITABLE_STATUSES = ["brouillon", "en_cours", "en_pause", "terminee"];
const FINALIZED_STATUSES = ["terminee", "a_encaisser", "payee"];
const TRANSMITTED_STATUSES = ["soumise_manager", "validee", "a_encaisser", "payee", "terminee"];

export function normalizeDashboardFilter(raw?: string | null): DashboardFilter {
  if (!raw) return "actives";
  const map: Record<string, DashboardFilter> = {
    toutes: "actives",
    actives: "actives",
    all: "all",
    aujourdhui: "today",
    today: "today",
    brouillon: "brouillon",
    attente: "brouillon",
    en_cours: "en_cours",
    en_pause: "en_pause",
    terminee: "terminee",
    a_encaisser: "a_encaisser",
    payee: "payee",
    annulee: "annulee",
    transmise: "transmise",
    chronometrees: "chronometrees",
    finalisees: "finalisees",
    valides: "valides",
  };
  return map[raw] ?? "actives";
}

export type InterventionsDashboardProps = {
  mode: "employe" | "manager";
  rows: Intervention[];
  refs: InterventionRefs;
  loading: boolean;
  error: string | null;
  reload: () => Promise<void>;
  onOpen: (intervention: Intervention) => void;
  initialFilter?: DashboardFilter;
  newHref?: string;
  onNew?: () => void;
};

type KpiKind = "int" | "duration" | "money" | "percent";

type KpiDef = {
  key: string;
  label: string;
  value: number;
  empty: boolean;
  kind: KpiKind;
  filter: DashboardFilter;
  tone: string;
  icon: string;
  foot: string;
  /** Part réelle (0–100) utilisée uniquement pour la barre visuelle. */
  bar: number;
};

type CompactKpi = {
  key: string;
  label: string;
  display: string;
  value: number;
  filter: DashboardFilter;
  tone: string;
  icon: string;
};

type TechStat = {
  id: string;
  name: string;
  total: number;
  done: number;
  seconds: number;
  active: number;
};

function money(value: unknown): string {
  return `${Number(value ?? 0).toFixed(2)} DH`;
}

function friendlyDashboardError(message?: string | null): string {
  const m = (message ?? "").toLowerCase();
  if (m.includes("insufficient_stock")) return "Stock insuffisant : la quantité demandée dépasse la disponibilité réelle du catalogue STOCK.";
  if (m.includes("product_not_found")) return "Produit introuvable ou inactif dans le catalogue STOCK de l'établissement.";
  if (m.includes("invalid_quantity")) return "Quantité invalide : saisissez un nombre strictement supérieur à 0.";
  if (m.includes("invalid_amount")) return "Montant de main-d'œuvre invalide : saisissez une valeur positive ou nulle.";
  if (m.includes("intervention_not_editable") || m.includes("intervention_locked")) return "Cette intervention n'est plus modifiable dans son statut actuel.";
  if (m.includes("invalid_status_for_start")) return "Le chronomètre ne peut démarrer que depuis une fiche en attente ou en pause.";
  if (m.includes("invalid_status_for_resume")) return "La reprise du chronomètre n'est possible que depuis une fiche en pause.";
  if (m.includes("invalid_status_for_pause")) return "La mise en pause n'est possible que sur une fiche en cours.";
  if (m.includes("invalid_status_for_finish")) return "Le chronomètre ne peut être terminé que sur une fiche en cours ou en pause.";
  if (m.includes("invalid_status_for_submit") || m.includes("invalid_status_for_cashier")) return "Statut incompatible avec le transfert vers AUTO POS : rechargez la page.";
  if (m.includes("forbidden_owner") || m.includes("forbidden_establishment") || m.includes("not_allowed") || m.includes("permission")) {
    return "Action refusée : votre rôle ou votre établissement ne dispose pas de cette permission.";
  }
  if (m.includes("intervention_not_found") || m.includes("item_not_found")) return "Élément introuvable : rechargez la page.";
  if (m.includes("invalid_status_for_checkout")) return "Cette intervention a déjà été encaissée ou n'est plus dans la file de caisse.";
  if (m.includes("intervention_empty")) return "Ajoutez au moins une pièce ou une ligne de main-d'œuvre avant la validation.";
  if (m.includes("intervention_not_started")) return "Démarrez le chronomètre de l'intervention avant la validation finale.";
  if (m.includes("employee_record_missing")) return "Votre fiche employé n'est pas rattachée à l'établissement.";
  if (m.includes("daily_limit")) return "Limite quotidienne d'interventions atteinte.";
  return message || "Une erreur est survenue.";
}

function assertOk(result: unknown) {
  if (result && typeof result === "object" && "ok" in result) {
    const r = result as { ok?: boolean; error?: string; message?: string };
    if (r.ok === false) throw new Error(r.message || r.error || "Action refusée");
  }
}

/**
 * Avancement visuel déterministe : 5 étapes réelles du parcours
 * (fiche créée → chrono démarré → travaux terminés → transférée caisse →
 * encaissée). Aucune pondération arbitraire sur des champs saisis.
 */
function progressFor(it: Intervention): number {
  switch (it.status) {
    case "brouillon": return 20;
    case "en_cours":
    case "en_pause": return 40;
    case "terminee":
    case "soumise_manager": return 60;
    case "validee": return 75;
    case "a_encaisser": return 80;
    case "payee": return 100;
    default: return 0;
  }
}

function reducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function formatKpiValue(kind: KpiKind, value: number, empty: boolean): string {
  if (empty) return "—";
  if (kind === "duration") return formatSeconds(Math.round(value));
  if (kind === "money") return `${Math.round(value).toLocaleString("fr-FR")} DH`;
  if (kind === "percent") return `${Math.round(value)}%`;
  return String(Math.round(value));
}

function AnimatedMetric({
  def,
  onClick,
}: {
  def: KpiDef;
  onClick: () => void;
}) {
  const [display, setDisplay] = useState(0);

  useEffect(() => {
    if (def.empty) {
      setDisplay(0);
      return;
    }
    if (reducedMotion()) {
      setDisplay(def.value);
      return;
    }
    let raf = 0;
    const startedAt = performance.now();
    const duration = 900;
    const step = (now: number) => {
      const p = Math.min((now - startedAt) / duration, 1);
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplay(def.value * eased);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [def.value, def.empty, def.key]);

  const text = formatKpiValue(def.kind, display, def.empty);

  return (
    <button
      type="button"
      className="ivd-metric ivd-kpi-card"
      style={{ "--tone": def.tone } as CSSProperties}
      onClick={onClick}
      data-kpi-key={def.key}
      data-kpi-label={def.label}
      data-kpi-value={String(def.value)}
      data-kpi-filter={def.filter}
      aria-label={`Ouvrir la liste KPI : ${def.label} (${text})`}
    >
      <span className="ivd-metric-top ivd-kpi-top">
        <span className="ivd-metric-icon ivd-kpi-icon" aria-hidden>{def.icon}</span>
        <span className="ivd-metric-label ivd-kpi-label">{def.label}</span>
      </span>
      <span className="ivd-metric-value ivd-kpi-value">{text}</span>
      <span className="ivd-metric-bar ivd-kpi-bar" aria-hidden>
        <span style={{ width: `${def.empty ? 0 : Math.max(0, Math.min(100, def.bar))}%` }} />
      </span>
    </button>
  );
}

export function InterventionsDashboard({
  mode,
  rows,
  refs,
  loading,
  error,
  reload,
  onOpen,
  initialFilter,
  newHref,
  onNew,
}: InterventionsDashboardProps) {
  const [view, setView] = useState<"ops" | "kpi">("ops");
  const [filter, setFilter] = useState<DashboardFilter>(() =>
    normalizeDashboardFilter(initialFilter ?? "actives"),
  );
  const [q, setQ] = useState("");
  const [tick, setTick] = useState(() => Date.now());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const [quickId, setQuickId] = useState<string | null>(null);
  const [quickItems, setQuickItems] = useState<InterventionItem[]>([]);
  const [quickProducts, setQuickProducts] = useState<Produit[]>([]);
  const [quickLoading, setQuickLoading] = useState(false);
  const [quickBusy, setQuickBusy] = useState(false);
  const [quickError, setQuickError] = useState<string | null>(null);
  const [quickProductId, setQuickProductId] = useState("");
  const [quickQty, setQuickQty] = useState("1");
  const [quickLaborLabel, setQuickLaborLabel] = useState("Main-d'œuvre");
  const [quickLaborAmount, setQuickLaborAmount] = useState("");
  const [quickQtyDrafts, setQuickQtyDrafts] = useState<Record<string, string>>({});

  const [editId, setEditId] = useState<string | null>(null);
  const [editClients, setEditClients] = useState<Client[]>([]);
  const [editVehicles, setEditVehicles] = useState<Vehicule[]>([]);
  const [editClientId, setEditClientId] = useState("");
  const [editVehicleId, setEditVehicleId] = useState("");
  const [editType, setEditType] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editLoading, setEditLoading] = useState(false);
  const [editBusy, setEditBusy] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  useEffect(() => {
    if (initialFilter) setFilter(normalizeDashboardFilter(initialFilter));
  }, [initialFilter]);

  useEffect(() => {
    const timer = window.setInterval(() => setTick(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 6000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!quickId && !editId) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        if (quickId && !quickBusy) setQuickId(null);
        if (editId && !editBusy) setEditId(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [quickId, editId, quickBusy, editBusy]);

  const today = useMemo(
    () => new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Casablanca" }),
    [],
  );

  const elapsed = useCallback(
    (it: Intervention) => {
      let s = Number(it.active_seconds || 0);
      if (it.status === "en_cours" && it.last_started_at) {
        s += Math.max(0, Math.floor((tick - new Date(it.last_started_at).getTime()) / 1000));
      }
      return s;
    },
    [tick],
  );

  const stats = useMemo(() => {
    const count = (status: Intervention["status"]) => rows.filter((r) => r.status === status).length;
    const nonCancelled = rows.filter((r) => r.status !== "annulee" && r.status !== "refusee");
    const finalized = rows.filter((r) => FINALIZED_STATUSES.includes(r.status));
    const timed = rows.filter((r) => Number(r.active_seconds || 0) > 0 || r.status === "en_cours");
    const totalTimedSeconds = timed.reduce(
      (sum, r) => sum + (Number(r.active_seconds || 0) + (r.status === "en_cours" ? elapsed(r) : 0)),
      0,
    );
    const avgSeconds = timed.length ? totalTimedSeconds / timed.length : null;
    const activeTechIds = new Set(
      rows
        .filter((r) => r.status === "en_cours" || r.status === "en_pause")
        .map((r) => r.employee_id)
        .filter(Boolean),
    );
    const totalAmount = nonCancelled.reduce((sum, r) => sum + Number(r.grand_total || 0), 0);
    const completionRate = nonCancelled.length
      ? Math.round((finalized.length / nonCancelled.length) * 100)
      : 0;
    return {
      total: rows.length,
      brouillon: count("brouillon"),
      enCours: count("en_cours"),
      enPause: count("en_pause"),
      terminees: count("terminee"),
      aEncaisser: count("a_encaisser"),
      payees: count("payee"),
      annulees: count("annulee"),
      today: rows.filter((r) => r.day_date === today).length,
      nonCancelled: nonCancelled.length,
      finalized: finalized.length,
      timedCount: timed.length,
      avgSeconds,
      activeTechCount: activeTechIds.size,
      totalAmount,
      completionRate,
    };
  }, [rows, today, elapsed]);

  const techStats = useMemo<TechStat[]>(() => {
    const map = new Map<string, TechStat>();
    for (const r of rows) {
      if (r.status === "annulee" || r.status === "refusee") continue;
      const id = r.employee_id || "inconnu";
      const name = refs.employees[id] || "Technicien non renseigné";
      let line = map.get(id);
      if (!line) {
        line = { id, name, total: 0, done: 0, seconds: 0, active: 0 };
        map.set(id, line);
      }
      line.total += 1;
      if (FINALIZED_STATUSES.includes(r.status)) line.done += 1;
      line.seconds += Number(r.active_seconds || 0) + (r.status === "en_cours" ? elapsed(r) : 0);
      if (r.status === "en_cours" || r.status === "en_pause") line.active += 1;
    }
    return Array.from(map.values()).sort(
      (a, b) => b.done / Math.max(1, b.total) - a.done / Math.max(1, a.total) || b.total - a.total,
    );
  }, [rows, refs.employees, elapsed]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return rows.filter((r) => {
      switch (filter) {
        case "actives":
          if (!["brouillon", "en_cours", "en_pause", "terminee"].includes(r.status)) return false;
          break;
        case "today":
          if (r.day_date !== today) return false;
          break;
        case "brouillon":
          if (r.status !== "brouillon") return false;
          break;
        case "en_cours":
          if (r.status !== "en_cours") return false;
          break;
        case "en_pause":
          if (r.status !== "en_pause") return false;
          break;
        case "terminee":
          if (r.status !== "terminee") return false;
          break;
        case "a_encaisser":
          if (r.status !== "a_encaisser") return false;
          break;
        case "payee":
          if (r.status !== "payee") return false;
          break;
        case "annulee":
          if (r.status !== "annulee") return false;
          break;
        case "transmise":
          if (!TRANSMITTED_STATUSES.includes(r.status)) return false;
          break;
        case "chronometrees":
          if (!(Number(r.active_seconds || 0) > 0 || r.status === "en_cours")) return false;
          break;
        case "finalisees":
          if (!FINALIZED_STATUSES.includes(r.status)) return false;
          break;
        case "valides":
          if (r.status === "annulee" || r.status === "refusee") return false;
          break;
        case "all":
        default:
          break;
      }
      if (!needle) return true;
      const client = r.client_id ? refs.clients[r.client_id]?.name : "";
      const vehicle = r.vehicle_id ? refs.vehicles[r.vehicle_id]?.label : "";
      const technician = refs.employees[r.employee_id] ?? "";
      const haystack = [
        r.reference_code,
        r.type_intervention,
        r.description,
        r.status,
        formatInterventionStatus(r.status),
        r.day_date,
        client,
        vehicle,
        technician,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(needle);
    });
  }, [rows, filter, q, refs, today]);

  const kpiDefs: KpiDef[] = useMemo(() => {
    const share = (count: number) =>
      stats.total > 0 ? (count / stats.total) * 100 : 0;
    return [
      {
        key: "total",
        label: "Total",
        value: stats.total,
        empty: false,
        kind: "int",
        filter: "all",
        tone: "#4e8cff",
        icon: "▦",
        foot: `${stats.nonCancelled} dossier(s) hors annulées`,
        bar: 100,
      },
      {
        key: "brouillon",
        label: "En attente",
        value: stats.brouillon,
        empty: false,
        kind: "int",
        filter: "brouillon",
        tone: "#9fb3a5",
        icon: "◷",
        foot: "Fiches créées non démarrées",
        bar: share(stats.brouillon),
      },
      {
        key: "en_cours",
        label: "En cours",
        value: stats.enCours,
        empty: false,
        kind: "int",
        filter: "en_cours",
        tone: "#a7f3d0",
        icon: "▶",
        foot: `${stats.activeTechCount} technicien(s) actif(s)`,
        bar: share(stats.enCours),
      },
      {
        key: "en_pause",
        label: "En pause",
        value: stats.enPause,
        empty: false,
        kind: "int",
        filter: "en_pause",
        tone: "#f0b65b",
        icon: "Ⅱ",
        foot: "Chronomètre suspendu",
        bar: share(stats.enPause),
      },
      {
        key: "terminee",
        label: "Terminées",
        value: stats.terminees,
        empty: false,
        kind: "int",
        filter: "terminee",
        tone: "#83b6ff",
        icon: "✓",
        foot: "Prêtes pour validation finale",
        bar: share(stats.terminees),
      },
      {
        key: "a_encaisser",
        label: "À encaisser",
        value: stats.aEncaisser,
        empty: false,
        kind: "int",
        filter: "a_encaisser",
        tone: "#b6a0f5",
        icon: "▤",
        foot: "Transférées vers AUTO POS",
        bar: share(stats.aEncaisser),
      },
      {
        key: "payee",
        label: "Encaissées",
        value: stats.payees,
        empty: false,
        kind: "int",
        filter: "payee",
        tone: "#39c98a",
        icon: "▣",
        foot: "Ventes AUTO POS clôturées",
        bar: share(stats.payees),
      },
      {
        key: "temps_moyen",
        label: "Temps moyen",
        value: stats.avgSeconds ?? 0,
        empty: stats.avgSeconds === null,
        kind: "duration",
        filter: "chronometrees",
        tone: "#edcf88",
        icon: "◔",
        foot: stats.timedCount
          ? `Sur ${stats.timedCount} fiche(s) chronométrée(s)`
          : "Aucun temps enregistré",
        bar: share(stats.timedCount),
      },
      {
        key: "productivite",
        label: "Productivité",
        value: stats.completionRate,
        empty: false,
        kind: "percent",
        filter: "finalisees",
        tone: "#a7f3d0",
        icon: "▲",
        foot: `${stats.finalized}/${stats.nonCancelled} dossier(s) finalisé(s)`,
        bar: stats.completionRate,
      },
      {
        key: "montant",
        label: "Montant total",
        value: stats.totalAmount,
        empty: stats.nonCancelled === 0,
        kind: "money",
        filter: "valides",
        tone: "#d7b76f",
        icon: "◆",
        foot: "Pièces + main-d'œuvre hors annulées",
        bar: share(stats.nonCancelled),
      },
    ];
  }, [stats]);

  const compactKpis: CompactKpi[] = useMemo(
    () => [
      {
        key: "total",
        label: "Total",
        display: String(stats.total),
        value: stats.total,
        filter: "all",
        tone: "#4e8cff",
        icon: "▦",
      },
      {
        key: "brouillon",
        label: "En attente",
        display: String(stats.brouillon),
        value: stats.brouillon,
        filter: "brouillon",
        tone: "#9fb3a5",
        icon: "◷",
      },
      {
        key: "en_cours",
        label: "En cours",
        display: String(stats.enCours),
        value: stats.enCours,
        filter: "en_cours",
        tone: "#a7f3d0",
        icon: "▶",
      },
      {
        key: "en_pause",
        label: "En pause",
        display: String(stats.enPause),
        value: stats.enPause,
        filter: "en_pause",
        tone: "#f0b65b",
        icon: "Ⅱ",
      },
      {
        key: "terminee",
        label: "Terminées",
        display: String(stats.terminees),
        value: stats.terminees,
        filter: "terminee",
        tone: "#83b6ff",
        icon: "✓",
      },
      {
        key: "a_encaisser",
        label: "À encaisser",
        display: String(stats.aEncaisser),
        value: stats.aEncaisser,
        filter: "a_encaisser",
        tone: "#b6a0f5",
        icon: "▤",
      },
      {
        key: "payee",
        label: "Encaissées",
        display: String(stats.payees),
        value: stats.payees,
        filter: "payee",
        tone: "#39c98a",
        icon: "▣",
      },
      {
        key: "temps_moyen",
        label: "Temps moyen",
        display: formatKpiValue("duration", stats.avgSeconds ?? 0, stats.avgSeconds === null),
        value: stats.avgSeconds ?? 0,
        filter: "chronometrees",
        tone: "#edcf88",
        icon: "◔",
      },
    ],
    [stats],
  );

  async function refreshAll() {
    setRefreshing(true);
    setActionError(null);
    try {
      await reload();
    } catch (e: unknown) {
      setActionError(friendlyDashboardError(e instanceof Error ? e.message : undefined));
    } finally {
      setRefreshing(false);
    }
  }

  async function runAction(
    id: string,
    action: string,
    fn: () => Promise<unknown>,
    successMessage?: string,
    finalize?: boolean,
  ): Promise<boolean> {
    setBusyId(id);
    setBusyAction(action);
    setActionError(null);
    setNotice(null);
    try {
      const res = await fn();
      assertOk(res);
      await reload();
      if (successMessage) setNotice(successMessage);
      return true;
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : undefined;
      setActionError(
        finalize ? finalizeErrorMessage(message) : friendlyDashboardError(message),
      );
      return false;
    } finally {
      setBusyId(null);
      setBusyAction(null);
    }
  }

  function toggleKpiFilter(next: DashboardFilter) {
    setFilter((prev) => (prev === next ? "actives" : next));
  }

  function openKpiList(next: DashboardFilter) {
    setFilter(next);
    setView("ops");
  }

  async function handleFinalize(it: Intervention) {
    if (busyId) return;
    if (mode === "manager") {
      const ok = window.confirm(
        `Valider ${it.reference_code} et l'envoyer à l'encaissement ?\n\n` +
          `La fiche sera transmise à l'AUTO POS existant pour encaissement par le caissier.`,
      );
      if (!ok) return;
      await runAction(
        it.id,
        "validate",
        () =>
          it.status === "soumise_manager"
            ? managerValidateIntervention(it.id)
            : submitToCashier(it.id),
        `${it.reference_code} transférée à la caisse.`,
      );
      return;
    }
    const ok = window.confirm(
      `Valider et terminer ${it.reference_code} ?\n\n` +
        `Total : ${money(it.grand_total)}\n\n` +
        `La fiche sera enregistrée définitivement puis transférée automatiquement à l'AUTO POS existant, prête pour le caissier.\n` +
        `Aucune vente ni débit de stock n'est créé à cette étape.`,
    );
    if (!ok) return;
    await runAction(
      it.id,
      "finalize",
      () => finalizeIntervention(it.id),
      `${it.reference_code} transférée à AUTO POS.`,
      true,
    );
  }

  async function handleCancel(it: Intervention) {
    const isManagerValidate = mode === "manager" && (it.status === "soumise_manager" || it.status === "terminee");
    const label = isManagerValidate ? "Motif de refus (obligatoire) :" : "Motif d'annulation (obligatoire) :";
    const reason = window.prompt(label);
    if (!reason || !reason.trim()) return;
    await runAction(
      it.id,
      "cancel",
      () => {
        if (mode === "manager" && it.status === "soumise_manager") {
          return managerRefuseIntervention(it.id, reason.trim());
        }
        return cancelIntervention(it.id, reason.trim());
      },
      `${it.reference_code} annulée.`,
    );
  }

  async function openQuick(it: Intervention) {
    setQuickId(it.id);
    setQuickItems([]);
    setQuickProducts([]);
    setQuickError(null);
    setQuickBusy(false);
    setQuickLoading(true);
    setQuickProductId("");
    setQuickQty("1");
    setQuickQtyDrafts({});
    setQuickLaborLabel("Main-d'œuvre");
    setQuickLaborAmount("");
    try {
      const [items, catalogue] = await Promise.all([
        listInterventionItems(it.id),
        chargerCatalogue(),
      ]);
      setQuickItems(items);
      setQuickProducts((catalogue.produits ?? []).filter((p) => p.source === "bdd"));
      const mo = items.find((item) => item.kind === "main_oeuvre");
      if (mo) {
        setQuickLaborLabel(mo.label || "Main-d'œuvre");
        setQuickLaborAmount(String(Number(mo.unit_price)));
      }
      if (catalogue.mode !== "bdd") {
        setQuickError("Catalogue STOCK réel indisponible : l'ajout de pièce est désactivé.");
      }
    } catch (e: unknown) {
      setQuickError(friendlyDashboardError(e instanceof Error ? e.message : undefined));
    } finally {
      setQuickLoading(false);
    }
  }

  async function quickRun(fn: () => Promise<unknown>, successMessage: string): Promise<boolean> {
    if (!quickId) return false;
    setQuickBusy(true);
    setQuickError(null);
    try {
      const res = await fn();
      assertOk(res);
      const [items] = await Promise.all([listInterventionItems(quickId), reload()]);
      setQuickItems(items);
      const mo = items.find((item) => item.kind === "main_oeuvre");
      if (mo) {
        setQuickLaborLabel(mo.label || "Main-d'œuvre");
        setQuickLaborAmount(String(Number(mo.unit_price)));
      }
      setQuickQtyDrafts({});
      setNotice(successMessage);
      return true;
    } catch (e: unknown) {
      setQuickError(friendlyDashboardError(e instanceof Error ? e.message : undefined));
      return false;
    } finally {
      setQuickBusy(false);
    }
  }

  async function openEdit(it: Intervention) {
    setEditId(it.id);
    setEditError(null);
    setEditBusy(false);
    setEditType(it.type_intervention ?? "");
    setEditDescription(it.description ?? "");
    setEditClientId(it.client_id ?? "");
    setEditVehicleId(it.vehicle_id ?? "");
    setEditVehicles([]);
    setEditLoading(true);
    try {
      const [clientsRes, vehiclesRes] = await Promise.all([
        listerClients(""),
        it.client_id
          ? listerVehicules(it.client_id)
          : Promise.resolve({ vehicules: [] as Vehicule[], erreur: null as string | null }),
      ]);
      setEditClients(clientsRes.clients ?? []);
      setEditVehicles(vehiclesRes.vehicules ?? []);
      if (clientsRes.erreur) setEditError(clientsRes.erreur);
      else if (vehiclesRes.erreur) setEditError(vehiclesRes.erreur);
    } catch (e: unknown) {
      setEditError(friendlyDashboardError(e instanceof Error ? e.message : undefined));
    } finally {
      setEditLoading(false);
    }
  }

  async function onEditClientChange(nextClientId: string) {
    setEditClientId(nextClientId);
    setEditVehicleId("");
    setEditVehicles([]);
    if (!nextClientId) return;
    try {
      const res = await listerVehicules(nextClientId);
      setEditVehicles(res.vehicules ?? []);
      if (res.erreur) setEditError(res.erreur);
    } catch (e: unknown) {
      setEditError(friendlyDashboardError(e instanceof Error ? e.message : undefined));
    }
  }

  async function saveEdit() {
    if (!editId) return;
    setEditBusy(true);
    setEditError(null);
    try {
      const res = await updateIntervention(editId, {
        client_id: editClientId || null,
        vehicle_id: editVehicleId || null,
        type_intervention: editType,
        description: editDescription,
      });
      assertOk(res);
      const current = rows.find((r) => r.id === editId);
      setEditId(null);
      await reload();
      setNotice(`${current?.reference_code ?? "Intervention"} enregistrée.`);
    } catch (e: unknown) {
      setEditError(friendlyDashboardError(e instanceof Error ? e.message : undefined));
    } finally {
      setEditBusy(false);
    }
  }

  const quickIt = quickId ? rows.find((r) => r.id === quickId) ?? null : null;
  const editIt = editId ? rows.find((r) => r.id === editId) ?? null : null;

  const selectedProduct = quickProducts.find((p) => p.id === quickProductId) ?? null;
  const quickQtyNumber = Number(quickQty.replace(",", "."));
  const quickQtyValid =
    !!selectedProduct &&
    Number.isFinite(quickQtyNumber) &&
    quickQtyNumber > 0 &&
    quickQtyNumber <= Number(selectedProduct.stock || 0);
  const quickProductTotal = selectedProduct && Number.isFinite(quickQtyNumber)
    ? (Number(selectedProduct.prixUnitaireCent) / 100) * quickQtyNumber
    : 0;

  const ringCircumference = 2 * Math.PI * 46;
  const ringOffset = ringCircumference * (1 - Math.max(0, Math.min(100, stats.completionRate)) / 100);

  return (
    <section
      className="ivd-root"
      aria-label="Centre des interventions"
      data-view={view}
      data-active-filter={filter}
    >
      <div className="ivd-views" role="tablist" aria-label="Affichage des interventions">
        <button
          type="button"
          role="tab"
          id="ivd-tab-ops"
          aria-selected={view === "ops"}
          aria-controls="ivd-view-ops"
          className={`ivd-tab${view === "ops" ? " is-active" : ""}`}
          onClick={() => setView("ops")}
        >
          ▦ Vue interventions
        </button>
        <button
          type="button"
          role="tab"
          id="ivd-tab-kpi"
          aria-selected={view === "kpi"}
          aria-controls="ivd-view-kpi"
          className={`ivd-tab${view === "kpi" ? " is-active" : ""}`}
          onClick={() => setView("kpi")}
        >
          ✦ Vue KPI animés
        </button>
        <div className="ivd-views-spacer" />
        {newHref && (
          <Link href={newHref} className="iv-btn iv-btn-primary ivd-new-link">
            ＋ Nouvelle intervention
          </Link>
        )}
        {onNew && !newHref && (
          <button type="button" className="iv-btn iv-btn-primary ivd-new-link" onClick={onNew}>
            ＋ Nouvelle intervention
          </button>
        )}
      </div>

      {notice && (
        <div className="ivd-alert ivd-alert-success" role="status">
          <span>{notice}</span>
          <button type="button" className="iv-btn iv-btn-sm" onClick={() => setNotice(null)}>
            Fermer
          </button>
        </div>
      )}
      {actionError && (
        <div className="ivd-alert ivd-alert-error" role="alert">
          <span>{actionError}</span>
          <button type="button" className="iv-btn iv-btn-sm iv-btn-danger" onClick={() => setActionError(null)}>
            Fermer
          </button>
        </div>
      )}
      {error && (
        <div className="ivd-alert ivd-alert-error" role="alert">
          <span>{friendlyDashboardError(error)}</span>
          <button type="button" className="iv-btn iv-btn-sm" onClick={() => void refreshAll()}>
            Réessayer
          </button>
        </div>
      )}

      {view === "ops" && (
        <div id="ivd-view-ops" className="ivd-view" role="tabpanel" aria-labelledby="ivd-tab-ops">
          <div className="ivd-kpi-wrap">
            <div
              className="ivd-compact-kpis"
              role="group"
              aria-label="Indicateurs clés des interventions"
            >
              {compactKpis.map((kpi) => (
                <button
                  key={kpi.key}
                  type="button"
                  className={`ivd-mini-kpi ivd-kpi-card${filter === kpi.filter ? " is-active" : ""}`}
                  style={{ "--tone": kpi.tone } as CSSProperties}
                  aria-label={`Filtrer : ${kpi.label}`}
                  aria-pressed={filter === kpi.filter}
                  data-kpi-key={kpi.key}
                  data-kpi-value={String(kpi.value)}
                  data-kpi-filter={kpi.filter}
                  onClick={() => toggleKpiFilter(kpi.filter)}
                >
                  <span className="ivd-kpi-top">
                    <span className="ivd-mini-icon ivd-kpi-icon" aria-hidden>{kpi.icon}</span>
                    <span className="ivd-mini-label ivd-kpi-label">{kpi.label}</span>
                  </span>
                  <span className="ivd-mini-value ivd-kpi-value">{kpi.display}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="ivd-toolbar">
            <input
              className="iv-input ivd-search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Recherche référence, client, véhicule, technicien…"
              aria-label="Recherche d'intervention"
            />
            <select
              className="iv-input ivd-select"
              value={filter}
              onChange={(e) => setFilter(e.target.value as DashboardFilter)}
              aria-label="Filtrer les interventions"
            >
              {FILTER_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            {(filter !== "actives" || q) && (
              <button
                type="button"
                className="iv-btn"
                onClick={() => {
                  setFilter("actives");
                  setQ("");
                }}
              >
                Tout afficher
              </button>
            )}
            <button type="button" className="iv-btn" disabled={refreshing} onClick={() => void refreshAll()}>
              {refreshing ? "Actualisation…" : "Actualiser"}
            </button>
          </div>

          {filter !== "actives" && (
            <div className="ivd-filter-banner" role="status">
              <div>
                <strong>Filtre : {FILTER_LABELS[filter]}</strong>
                <span>{filtered.length} intervention(s)</span>
              </div>
              <div className="ivd-filter-actions">
                <button type="button" className="iv-btn iv-btn-sm" onClick={() => setView("kpi")}>
                  ← Tableau de bord KPI
                </button>
                <button type="button" className="iv-btn iv-btn-sm" onClick={() => setFilter("actives")}>
                  Dossiers actifs
                </button>
              </div>
            </div>
          )}

          {loading && rows.length === 0 && (
            <p className="ivd-loading" role="status">Chargement des interventions…</p>
          )}

          {!loading && filtered.length === 0 && (
            <div className="ivd-empty">
              <strong>Aucune intervention pour ce filtre</strong>
              <p>
                {q
                  ? "Aucun dossier ne correspond à la recherche."
                  : filter === "actives"
                    ? "Créez une intervention pour démarrer le suivi atelier."
                    : `Aucun dossier dans « ${FILTER_LABELS[filter]} ».`}
              </p>
              {(filter !== "actives" || q) && (
                <button type="button" className="iv-btn" onClick={() => { setFilter("actives"); setQ(""); }}>
                  Afficher les dossiers actifs
                </button>
              )}
            </div>
          )}

          <div className="ivd-cards">
            {filtered.map((it) => {
              const client = it.client_id ? refs.clients[it.client_id] : undefined;
              const vehicle = it.vehicle_id ? refs.vehicles[it.vehicle_id] : undefined;
              const technician = refs.employees[it.employee_id] || "Technicien non renseigné";
              const statusColor = interventionStatusColor(it.status);
              const editable = EDITABLE_STATUSES.includes(it.status);
              const isBusy = busyId === it.id;
              const canEmployeeFinalize =
                mode === "employe" && ["en_cours", "en_pause", "terminee"].includes(it.status);
              const canManagerValidate =
                mode === "manager" && ["terminee", "soumise_manager"].includes(it.status);
              const canManagerCancel =
                mode === "manager" &&
                ["brouillon", "en_cours", "en_pause", "terminee", "soumise_manager"].includes(it.status);
              const progress = progressFor(it);
              const detailHref =
                mode === "employe"
                  ? `/employe/interventions/detail/?id=${encodeURIComponent(it.id)}`
                  : `/tableau-de-bord/interventions/detail/?id=${encodeURIComponent(it.id)}`;

              return (
                <article
                  key={it.id}
                  className="iv-card ivd-card"
                  data-status={it.status}
                  data-reference={it.reference_code}
                  data-grand-total={Number(it.grand_total || 0).toFixed(2)}
                  onClick={(event) => {
                    const target = event.target as HTMLElement;
                    if (target.closest("button, a, input, select, textarea")) return;
                    onOpen(it);
                  }}
                >
                  <div className="ivd-card-top">
                    <div className="ivd-card-main">
                      <div className="iv-ref ivd-ref">{it.reference_code}</div>
                      <h3 className="ivd-card-title">{it.type_intervention || "Intervention atelier"}</h3>
                    </div>
                    <span
                      className="iv-badge ivd-badge"
                      style={{
                        background: `${statusColor}22`,
                        color: statusColor,
                        borderColor: `${statusColor}66`,
                      }}
                    >
                      {formatInterventionStatus(it.status)}
                    </span>
                  </div>

                  <div className="ivd-identity">
                    <div className="ivd-id-block">
                      <span className="ivd-label">Titulaire</span>
                      <strong>{client?.name || "Non renseigné"}</strong>
                      {client?.phone && <span className="ivd-contact">☎ {client.phone}</span>}
                      {!client?.phone && client?.email && (
                        <span className="ivd-contact">✉ {client.email}</span>
                      )}
                    </div>
                    <div className="ivd-id-block">
                      <span className="ivd-label">Véhicule</span>
                      <strong>{vehicle?.label || "Véhicule non renseigné"}</strong>
                    </div>
                  </div>

                  <div className="ivd-card-meta">
                    <span>👨‍🔧 {technician}</span>
                    <span>📅 {it.day_date}</span>
                    <span className={it.status === "en_cours" ? "is-running" : ""}>
                      ⏱ {formatSeconds(elapsed(it))}
                    </span>
                  </div>

                  {it.description && <p className="ivd-summary">{it.description}</p>}

                  <div className="ivd-progress-wrap">
                    <div className="ivd-progress-label">
                      <span>Étape du dossier</span>
                      <strong>{progress}%</strong>
                    </div>
                    <div
                      className="ivd-progress"
                      role="progressbar"
                      aria-label={`Avancement du dossier ${it.reference_code}`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={progress}
                    >
                      <span style={{ width: `${progress}%` }} />
                    </div>
                  </div>

                  <div className="ivd-fin">
                    <div>
                      <span>Pièces</span>
                      <strong>{money(it.parts_total)}</strong>
                    </div>
                    <div>
                      <span>Main-d&apos;œuvre</span>
                      <strong>{money(it.labor_total)}</strong>
                    </div>
                    <div className="is-total">
                      <span>Total</span>
                      <strong>{money(it.grand_total)}</strong>
                    </div>
                  </div>

                  <div className="ivd-card-actions">
                    <Link
                      href={detailHref}
                      className="iv-btn iv-btn-primary ivd-btn"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {editable ? "Ouvrir / Reprendre" : "Voir"}
                    </Link>
                    {editable && (
                      <button
                        type="button"
                        className="iv-btn ivd-btn"
                        disabled={isBusy}
                        onClick={(e) => {
                          e.stopPropagation();
                          void openEdit(it);
                        }}
                      >
                        Modifier
                      </button>
                    )}
                    {editable && (
                      <button
                        type="button"
                        className="iv-btn ivd-btn"
                        disabled={isBusy}
                        onClick={(e) => {
                          e.stopPropagation();
                          void openQuick(it);
                        }}
                      >
                        Pièces & MO
                      </button>
                    )}
                    {mode === "employe" && it.status === "brouillon" && (
                      <button
                        type="button"
                        className="iv-btn iv-btn-primary ivd-btn"
                        disabled={isBusy}
                        onClick={(e) => {
                          e.stopPropagation();
                          void runAction(
                            it.id,
                            "timer-start",
                            () => timerStart(it.id),
                            `Chronomètre démarré pour ${it.reference_code}.`,
                          );
                        }}
                      >
                        {isBusy && busyAction === "timer-start" ? "Démarrage…" : "Démarrer"}
                      </button>
                    )}
                    {mode === "employe" && it.status === "en_cours" && (
                      <button
                        type="button"
                        className="iv-btn ivd-btn"
                        disabled={isBusy}
                        onClick={(e) => {
                          e.stopPropagation();
                          void runAction(
                            it.id,
                            "timer-pause",
                            () => timerPause(it.id),
                            `Chronomètre mis en pause pour ${it.reference_code}.`,
                          );
                        }}
                      >
                        {isBusy && busyAction === "timer-pause" ? "Pause…" : "Pause"}
                      </button>
                    )}
                    {mode === "employe" && it.status === "en_pause" && (
                      <button
                        type="button"
                        className="iv-btn iv-btn-primary ivd-btn"
                        disabled={isBusy}
                        onClick={(e) => {
                          e.stopPropagation();
                          void runAction(
                            it.id,
                            "timer-resume",
                            () => timerResume(it.id),
                            `Chronomètre repris pour ${it.reference_code}.`,
                          );
                        }}
                      >
                        {isBusy && busyAction === "timer-resume" ? "Reprise…" : "Reprendre"}
                      </button>
                    )}
                    {canEmployeeFinalize && (
                      <button
                        type="button"
                        className="iv-btn iv-btn-violet ivd-btn"
                        disabled={isBusy}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleFinalize(it);
                        }}
                      >
                        {isBusy && busyAction === "finalize" ? "Transfert…" : "Valider et terminer"}
                      </button>
                    )}
                    {canManagerValidate && (
                      <button
                        type="button"
                        className="iv-btn iv-btn-violet ivd-btn"
                        disabled={isBusy}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleFinalize(it);
                        }}
                      >
                        {isBusy && busyAction === "validate" ? "Validation…" : "Valider → caisse"}
                      </button>
                    )}
                    {canManagerCancel && (
                      <button
                        type="button"
                        className="iv-btn iv-btn-danger ivd-btn"
                        disabled={isBusy}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleCancel(it);
                        }}
                      >
                        {it.status === "terminee" || it.status === "soumise_manager" ? "Refuser" : "Annuler"}
                      </button>
                    )}
                    {mode === "manager" && it.status === "a_encaisser" && (
                      <Link
                        href="/tableau-de-bord/interventions/a-encaisser/"
                        className="iv-btn iv-btn-primary ivd-btn"
                        onClick={(e) => e.stopPropagation()}
                      >
                        Encaisser
                      </Link>
                    )}
                  </div>
                  {it.status === "a_encaisser" && mode === "employe" && (
                    <p className="ivd-card-note">✓ Transférée à AUTO POS — en attente d&apos;encaissement par le caissier.</p>
                  )}
                  {it.status === "payee" && (
                    <p className="ivd-card-note is-paid">✓ Encaissée — vente AUTO POS enregistrée, stock débité une seule fois.</p>
                  )}
                </article>
              );
            })}
          </div>

          <div className="ivd-bottom-grid">
            <article className="ivd-panel ivd-flow">
              <div>
                <p className="ivd-eyebrow">Flux caisse</p>
                <h3>Transfert vers AUTO POS</h3>
                <p className="ivd-muted">
                  Les interventions validées arrivent préremplies dans la file du caissier, sans ressaisie.
                </p>
              </div>
              <button
                type="button"
                className="ivd-pill-btn"
                onClick={() => openKpiList("a_encaisser")}
              >
                {stats.aEncaisser} dossier(s) à encaisser
              </button>
            </article>
            <article className="ivd-panel ivd-flow">
              <div>
                <p className="ivd-eyebrow">Performance atelier</p>
                <h3>Productivité équipe · {stats.completionRate}%</h3>
                <p className="ivd-muted">
                  {stats.finalized} dossier(s) finalisé(s) sur {stats.nonCancelled} · {stats.activeTechCount} technicien(s) actif(s).
                </p>
              </div>
              <button
                type="button"
                className="ivd-big-pct"
                onClick={() => openKpiList("finalisees")}
                aria-label="Voir les dossiers finalisés"
              >
                {stats.completionRate}%
              </button>
            </article>
          </div>
        </div>
      )}

      {view === "kpi" && (
        <div id="ivd-view-kpi" className="ivd-view" role="tabpanel" aria-labelledby="ivd-tab-kpi">
          <div className="ivd-section-head">
            <div>
              <p className="ivd-eyebrow">Tableau de bord — indicateurs atelier</p>
              <h2 className="ivd-section-title">Pilotage des interventions</h2>
              <p className="ivd-muted">
                Compteurs, graphiques et progressions calculés sur les données réelles Supabase.
                Cliquez sur une carte pour ouvrir les interventions correspondantes.
              </p>
            </div>
            <button type="button" className="iv-btn iv-btn-sm" onClick={() => setView("ops")}>
              ← Vue interventions
            </button>
          </div>

          <div className="ivd-kpi-wrap">
            <div
              className="ivd-metric-grid"
              role="group"
              aria-label="Indicateurs KPI détaillés"
            >
              {kpiDefs.map((def) => (
                <AnimatedMetric key={def.key} def={def} onClick={() => openKpiList(def.filter)} />
              ))}
            </div>
          </div>

          <div className="ivd-lower">
            <article className="ivd-panel">
              <div className="ivd-panel-head">
                <h3>Répartition des interventions</h3>
                <span className="ivd-muted">{rows.length} dossier(s)</span>
              </div>
              <div className="ivd-status-list">
                {[
                  { label: "En attente", value: stats.brouillon, filter: "brouillon" as DashboardFilter, tone: "#9fb3a5" },
                  { label: "En cours", value: stats.enCours, filter: "en_cours" as DashboardFilter, tone: "#a7f3d0" },
                  { label: "En pause", value: stats.enPause, filter: "en_pause" as DashboardFilter, tone: "#f0b65b" },
                  { label: "Terminées", value: stats.terminees, filter: "terminee" as DashboardFilter, tone: "#83b6ff" },
                  { label: "À encaisser", value: stats.aEncaisser, filter: "a_encaisser" as DashboardFilter, tone: "#b6a0f5" },
                  { label: "Encaissées", value: stats.payees, filter: "payee" as DashboardFilter, tone: "#39c98a" },
                ].map((row) => {
                  const pct = stats.total > 0 ? Math.round((row.value / stats.total) * 100) : 0;
                  return (
                    <button
                      key={row.filter}
                      type="button"
                      className="ivd-status-row"
                      onClick={() => openKpiList(row.filter)}
                      aria-label={`Voir ${row.label}`}
                    >
                      <span className="ivd-status-label">{row.label}</span>
                      <span className="ivd-status-track">
                        <span
                          style={{
                            "--w": `${pct}%`,
                            "--tone": row.tone,
                          } as CSSProperties}
                        />
                      </span>
                      <strong>{row.value}</strong>
                    </button>
                  );
                })}
              </div>
            </article>

            <article className="ivd-panel">
              <div className="ivd-panel-head">
                <h3>État global de l&apos;atelier</h3>
                <span className="ivd-muted">Dossiers finalisés</span>
              </div>
              <div className="ivd-ring-wrap">
                <div className="ivd-ring" role="img" aria-label={`Taux de finalisation ${stats.completionRate}%`}>
                  <svg viewBox="0 0 120 120" width="132" height="132" aria-hidden>
                    <circle cx="60" cy="60" r="46" className="ivd-ring-track" />
                    <circle
                      cx="60"
                      cy="60"
                      r="46"
                      className="ivd-ring-fill"
                      strokeDasharray={ringCircumference}
                      strokeDashoffset={ringOffset}
                    />
                  </svg>
                  <strong>{stats.completionRate}%</strong>
                </div>
                <div className="ivd-legend">
                  <span><i style={{ background: "#a7f3d0" }} /> {stats.finalized} finalisé(s)</span>
                  <span><i style={{ background: "#f0b65b" }} /> {stats.enPause + stats.brouillon} en attente / pause</span>
                  <span><i style={{ background: "#4e8cff" }} /> {stats.enCours} en cours</span>
                  <span><i style={{ background: "#b6a0f5" }} /> {stats.aEncaisser} à encaisser</span>
                </div>
              </div>
            </article>
          </div>

          <article className="ivd-panel ivd-tech-panel">
            <div className="ivd-panel-head">
              <h3>Productivité des techniciens</h3>
              <span className="ivd-muted">Dossiers finalisés / dossiers affectés</span>
            </div>
            {techStats.length === 0 ? (
              <p className="ivd-muted">Aucune intervention technicien enregistrée.</p>
            ) : (
              <div className="ivd-tech-list">
                {techStats.slice(0, 8).map((tech) => {
                  const pct = tech.total > 0 ? Math.round((tech.done / tech.total) * 100) : 0;
                  return (
                    <div key={tech.id} className="ivd-tech-row">
                      <span className="ivd-tech-name">{tech.name}</span>
                      <span className="ivd-tech-track">
                        <span style={{ "--w": `${pct}%` } as CSSProperties} />
                      </span>
                      <strong>{tech.done}/{tech.total}</strong>
                      <span className="ivd-tech-time">{formatSeconds(tech.seconds)}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </article>
        </div>
      )}

      {quickId && quickIt && (
        <div
          className="ivd-modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !quickBusy) setQuickId(null);
          }}
        >
          <div
            className="ivd-modal"
            role="dialog"
            aria-modal="true"
            aria-label={`Pièces et main-d'œuvre — ${quickIt.reference_code}`}
          >
            <div className="ivd-modal-head">
              <div>
                <p className="ivd-eyebrow">Pièces STOCK &amp; main-d&apos;œuvre</p>
                <h3 className="ivd-modal-title">{quickIt.reference_code}</h3>
                <p className="ivd-muted">
                  {quickIt.type_intervention} · {formatInterventionStatus(quickIt.status)} · Total actuel {money(quickIt.grand_total)}
                </p>
              </div>
              <button
                type="button"
                className="iv-btn iv-btn-sm"
                disabled={quickBusy}
                onClick={() => setQuickId(null)}
              >
                Fermer
              </button>
            </div>

            <div className="ivd-modal-body">
              {quickError && <div className="ivd-alert ivd-alert-error" role="alert">{quickError}</div>}
              {!EDITABLE_STATUSES.includes(quickIt.status) && (
                <div className="ivd-alert ivd-alert-info" role="status">
                  Fiche verrouillée dans son statut actuel : consultation uniquement.
                </div>
              )}
              {quickLoading ? (
                <p className="ivd-muted">Chargement du catalogue STOCK et des lignes…</p>
              ) : (
                <>
                  <section className="ivd-modal-section">
                    <div className="ivd-panel-head">
                      <h4>Lignes enregistrées</h4>
                      <span className="ivd-muted">{quickItems.length} ligne(s)</span>
                    </div>
                    {quickItems.length === 0 ? (
                      <p className="ivd-muted">Aucune pièce ni main-d&apos;œuvre enregistrée.</p>
                    ) : (
                      <div className="ivd-qitems">
                        {quickItems.map((line) => (
                          <div
                            key={line.id}
                            className={`ivd-qitem${line.kind === "main_oeuvre" ? " is-mo" : ""}`}
                          >
                            <div className="ivd-qitem-main">
                              <strong>{line.label}</strong>
                              <small>
                                {line.kind === "main_oeuvre" ? "Main-d'œuvre (ligne distincte)" : "Pièce STOCK"}
                                {" · "}Qté {Number(line.quantity)} · PU {money(line.unit_price)}
                              </small>
                            </div>
                            <div className="ivd-qitem-side">
                              {line.kind === "piece" && EDITABLE_STATUSES.includes(quickIt.status) && (
                                <>
                                  <input
                                    className="iv-input ivd-qty-input"
                                    type="number"
                                    min="1"
                                    step="1"
                                    value={quickQtyDrafts[line.id] ?? String(Number(line.quantity))}
                                    disabled={quickBusy}
                                    aria-label={`Quantité de ${line.label}`}
                                    onChange={(e) =>
                                      setQuickQtyDrafts((prev) => ({ ...prev, [line.id]: e.target.value }))
                                    }
                                  />
                                  <button
                                    type="button"
                                    className="iv-btn iv-btn-sm"
                                    disabled={quickBusy}
                                    onClick={() => {
                                      const draft = Number(String(quickQtyDrafts[line.id] ?? line.quantity).replace(",", "."));
                                      if (!Number.isFinite(draft) || draft <= 0) {
                                        setQuickError("Quantité invalide : saisissez un nombre supérieur à 0.");
                                        return;
                                      }
                                      void quickRun(
                                        () => updateInterventionItem(line.id, draft),
                                        "Quantité mise à jour.",
                                      );
                                    }}
                                  >
                                    OK
                                  </button>
                                </>
                              )}
                              <strong className="ivd-qitem-total">{money(line.line_total)}</strong>
                              {EDITABLE_STATUSES.includes(quickIt.status) && (
                                <button
                                  type="button"
                                  className="iv-btn iv-btn-sm iv-btn-danger"
                                  disabled={quickBusy}
                                  onClick={() =>
                                    void quickRun(
                                      () => removeInterventionItem(line.id),
                                      "Ligne retirée.",
                                    )
                                  }
                                >
                                  Retirer
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>

                  {EDITABLE_STATUSES.includes(quickIt.status) && (
                    <>
                      <section className="ivd-modal-section">
                        <div className="ivd-panel-head">
                          <h4>Ajouter une pièce STOCK</h4>
                          <span className="ivd-muted">Catalogue unique de l&apos;établissement</span>
                        </div>
                        <div className="ivd-form-grid">
                          <label className="ivd-field">
                            <span>Produit catalogue</span>
                            <select
                              className="iv-input"
                              value={quickProductId}
                              disabled={quickBusy}
                              onChange={(e) => {
                                setQuickProductId(e.target.value);
                                setQuickQty("1");
                              }}
                            >
                              <option value="">— Sélectionner un produit —</option>
                              {quickProducts.map((p) => (
                                <option key={p.id} value={p.id} disabled={Number(p.stock || 0) <= 0}>
                                  {p.nom} · stock {Number(p.stock || 0)} · {(Number(p.prixUnitaireCent) / 100).toFixed(2)} DH · {libelleCategorie(p.categorie)}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="ivd-field">
                            <span>Quantité</span>
                            <input
                              className="iv-input"
                              type="number"
                              min="1"
                              max={selectedProduct ? Number(selectedProduct.stock || 0) : undefined}
                              step="1"
                              value={quickQty}
                              disabled={quickBusy || !selectedProduct}
                              onChange={(e) => setQuickQty(e.target.value)}
                            />
                          </label>
                          <button
                            type="button"
                            className="iv-btn iv-btn-primary ivd-add-piece"
                            disabled={quickBusy || !quickQtyValid}
                            onClick={() => {
                              if (!selectedProduct || !quickQtyValid) return;
                              const productName = selectedProduct.nom;
                              void quickRun(
                                () => addInterventionItem(quickIt.id, selectedProduct.id, quickQtyNumber),
                                `Pièce « ${productName} » ajoutée.`,
                              ).then((ok) => {
                                if (ok) {
                                  setQuickProductId("");
                                  setQuickQty("1");
                                }
                              });
                            }}
                          >
                            Ajouter pièce
                          </button>
                        </div>
                        {selectedProduct && (
                          <div className="ivd-product-info">
                            <div>
                              <span>Désignation</span>
                              <strong>{selectedProduct.nom}</strong>
                            </div>
                            <div>
                              <span>Disponibilité réelle</span>
                              <strong>{Number(selectedProduct.stock || 0)} {selectedProduct.unite || "u"}</strong>
                            </div>
                            <div>
                              <span>Prix unitaire</span>
                              <strong>{money(Number(selectedProduct.prixUnitaireCent) / 100)}</strong>
                            </div>
                            <div>
                              <span>Total ligne</span>
                              <strong>{money(quickProductTotal)}</strong>
                            </div>
                            {quickQtyNumber > Number(selectedProduct.stock || 0) && (
                              <p className="ivd-inline-warning" role="alert">
                                Quantité supérieure au stock disponible ({Number(selectedProduct.stock || 0)}).
                              </p>
                            )}
                          </div>
                        )}
                      </section>

                      <section className="ivd-modal-section">
                        <div className="ivd-panel-head">
                          <h4>Main-d&apos;œuvre</h4>
                          <span className="ivd-muted">Ligne distincte des pièces, jamais une remise</span>
                        </div>
                        <div className="ivd-form-grid ivd-labor-grid">
                          <label className="ivd-field">
                            <span>Libellé</span>
                            <input
                              className="iv-input"
                              value={quickLaborLabel}
                              disabled={quickBusy}
                              placeholder="Libellé"
                              onChange={(e) => setQuickLaborLabel(e.target.value)}
                            />
                          </label>
                          <label className="ivd-field">
                            <span>Montant (DH)</span>
                            <input
                              className="iv-input"
                              type="number"
                              min="0"
                              step="0.01"
                              value={quickLaborAmount}
                              disabled={quickBusy}
                              placeholder="Montant DH"
                              onChange={(e) => setQuickLaborAmount(e.target.value)}
                            />
                          </label>
                          <button
                            type="button"
                            className="iv-btn iv-btn-primary"
                            disabled={quickBusy || Number(quickLaborAmount) < 0 || quickLaborAmount === ""}
                            onClick={() =>
                              void quickRun(
                                () =>
                                  setInterventionLabor(
                                    quickIt.id,
                                    quickLaborLabel.trim() || "Main-d'œuvre",
                                    Number(quickLaborAmount || 0),
                                    0,
                                  ),
                                "Main-d'œuvre enregistrée (ligne distincte).",
                              )
                            }
                          >
                            Enregistrer MO
                          </button>
                        </div>
                      </section>
                    </>
                  )}

                  <div className="ivd-modal-summary">
                    <div><span>Pièces</span><strong>{money(quickIt.parts_total)}</strong></div>
                    <div><span>Main-d&apos;œuvre</span><strong>{money(quickIt.labor_total)}</strong></div>
                    <div><span>TVA</span><strong>{money(quickIt.tax_total)}</strong></div>
                    <div className="is-total"><span>Total</span><strong>{money(quickIt.grand_total)}</strong></div>
                  </div>

                  <p className="ivd-modal-note">
                    Les contrôles de stock, quantités et totaux sont recalculés côté serveur par les RPC existantes.
                    Aucun débit de stock avant l&apos;encaissement dans AUTO POS.
                  </p>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {editId && editIt && (
        <div
          className="ivd-modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !editBusy) setEditId(null);
          }}
        >
          <div
            className="ivd-modal ivd-modal-sm"
            role="dialog"
            aria-modal="true"
            aria-label={`Modifier ${editIt.reference_code}`}
          >
            <div className="ivd-modal-head">
              <div>
                <p className="ivd-eyebrow">Modification de la fiche</p>
                <h3 className="ivd-modal-title">{editIt.reference_code}</h3>
                <p className="ivd-muted">Enregistrement réel via la RPC existante — aucune vente ni transfert déclenché.</p>
              </div>
              <button
                type="button"
                className="iv-btn iv-btn-sm"
                disabled={editBusy}
                onClick={() => setEditId(null)}
              >
                Fermer
              </button>
            </div>
            <form
              className="ivd-modal-body"
              onSubmit={(event) => {
                event.preventDefault();
                void saveEdit();
              }}
            >
              {editError && <div className="ivd-alert ivd-alert-error" role="alert">{editError}</div>}
              {!EDITABLE_STATUSES.includes(editIt.status) && (
                <div className="ivd-alert ivd-alert-info" role="status">
                  fiche verrouillée : consultation uniquement.
                </div>
              )}
              {editLoading ? (
                <p className="ivd-muted">Chargement des clients et véhicules…</p>
              ) : (
                <>
                  <div className="ivd-form-grid">
                    <label className="ivd-field">
                      <span>Client</span>
                      <select
                        className="iv-input"
                        value={editClientId}
                        disabled={editBusy || !EDITABLE_STATUSES.includes(editIt.status)}
                        onChange={(e) => void onEditClientChange(e.target.value)}
                      >
                        <option value="">— Client non renseigné —</option>
                        {editClients.map((c) => (
                          <option key={c.id} value={c.id}>{c.nomComplet}</option>
                        ))}
                      </select>
                    </label>
                    <label className="ivd-field">
                      <span>Véhicule</span>
                      <select
                        className="iv-input"
                        value={editVehicleId}
                        disabled={editBusy || !EDITABLE_STATUSES.includes(editIt.status) || !editClientId}
                        onChange={(e) => setEditVehicleId(e.target.value)}
                      >
                        <option value="">— Véhicule non renseigné —</option>
                        {editVehicles.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.plaque} — {v.marque} {v.modele}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <label className="ivd-field">
                    <span>Type d&apos;intervention</span>
                    <input
                      className="iv-input"
                      value={editType}
                      disabled={editBusy || !EDITABLE_STATUSES.includes(editIt.status)}
                      onChange={(e) => setEditType(e.target.value)}
                    />
                  </label>
                  <label className="ivd-field">
                    <span>Description / diagnostic / travaux</span>
                    <textarea
                      className="iv-input"
                      rows={4}
                      value={editDescription}
                      disabled={editBusy || !EDITABLE_STATUSES.includes(editIt.status)}
                      onChange={(e) => setEditDescription(e.target.value)}
                    />
                  </label>
                  <div className="ivd-modal-actions">
                    <button
                      type="submit"
                      className="iv-btn iv-btn-primary"
                      disabled={editBusy || !EDITABLE_STATUSES.includes(editIt.status)}
                    >
                      {editBusy ? "Enregistrement…" : "Enregistrer"}
                    </button>
                    <button
                      type="button"
                      className="iv-btn"
                      disabled={editBusy}
                      onClick={() => setEditId(null)}
                    >
                      Annuler
                    </button>
                  </div>
                </>
              )}
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
