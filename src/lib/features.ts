"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase-browser";
import {
  can as permissionAllows,
  normalizePermission,
  type PermissionAction,
  type TenantPermission,
} from "@/lib/permissions";

/**
 * Moteur central de droits AUTO DYALI.
 *
 * Source de vérité = Supabase :
 *   - le forfait effectif est LU côté serveur via la RPC `my_plan()`
 *     (source unique : `plan_effectif()` = abonnement courant en vigueur
 *     sinon STANDARD après rétrogradation 0106). Il n'est JAMAIS déduit
 *     des fonctionnalités actives.
 *   - les fonctionnalités sont lues via `my_features()` = matrice
 *     `plan_features` du forfait EFFECTIF (migration 0103 : plus d'intersection
 *     avec `public.permissions` — c'est elle qui bloquait la propagation PSR).
 *     Le contrôle serveur reste assuré par `has_feature()` / les RLS.
 *   - les ACTIONS par rôle (voir/créer/éditer/supprimer) restent pilotées par
 *     `my_permissions()` (granularité distincte de l'ouverture d'un module).
 *
 * Politique en cas d'échec (hors ligne, RPC indisponible) : on n'ouvre JAMAIS
 * les fonctions premium à l'aveugle, et on n'invente JAMAIS un forfait « standard »
 * confirmé : `plan` reste `null` et `error` est renseigné (l'UI affiche un état
 * de chargement / d'erreur, pas un forfait fictif).
 */

export type FeatureKey =
  | "dashboard"
  | "clients"
  | "vehicles"
  | "catalogue"
  | "stock"
  | "pos"
  | "invoices"
  | "quotes"
  | "suppliers"
  | "reports_basic"
  | "stock_advanced"
  | "purchasing"
  | "employees"
  | "workshop"
  | "appointments"
  | "tires"
  | "barcode"
  | "excel"
  | "reports_finance"
  | "cheques"
  | "alerts"
  | "crm"
  | "ai"
  | "automation"
  | "analytics"
  | "multisite"
  | "whatsapp"
  | "custom_reports"
  | "advanced_permissions"
  | "advanced_suppliers"
  | "support";

export type PlanCode = "standard" | "silver" | "gold";

/** Ordre commercial croissant (pour comparer « forfait requis » vs « forfait actuel »). */
export const PLAN_ORDER: Record<PlanCode, number> = {
  standard: 0,
  silver: 1,
  gold: 2,
};

/** Matrice forfaits : feature → forfaits l'activant (lu depuis `plan_features`). */
export type MatriceForfaits = Record<string, PlanCode[]>;

/** Fonctions ouvertes même sans droits (repli hors ligne / offre d'entrée). */
const BASE_FEATURES: FeatureKey[] = [
  "dashboard",
  "clients",
  "vehicles",
  "catalogue",
  "stock",
  "pos",
  "invoices",
  "quotes",
  "suppliers",
  "reports_basic",
  "support",
];

export type FeaturesState = {
  /** Forfait effectif réel (LU serveur via my_plan) — null si inconnu/erreur. */
  plan: PlanCode | null;
  /** Vrai si la fonctionnalité est autorisée pour le forfait courant. */
  allows: (feature: FeatureKey) => boolean;
  /** Permissions granulaires réellement attribuées (table `permissions`). */
  permissions: TenantPermission[];
  /** Vrai si les permissions granulaires ont pu être chargées. */
  permissionsLoaded: boolean;
  /**
   * Vrai si le module est ouvert ET que l'action est autorisée.
   * Sans permissions chargées, seule l'ouverture du module est vérifiée.
   */
  can: (module: FeatureKey, action: PermissionAction) => boolean;
  /** true pendant le chargement des droits. */
  loading: boolean;
  /** Message si les droits n'ont pas pu être chargés. */
  error: string | null;
  /** Recharger les droits (après upgrade, changement de forfait). */
  reload: () => void;
  /**
   * Forfait minimal (le plus bas) incluant la fonctionnalité demandée, d'après
   * la matrice `plan_features`. null si la fonction est inconnue du serveur.
   */
  planRequisPour: (feature: FeatureKey) => PlanCode | null;
  /** Matrice complète lue depuis `plan_features` (vide si non chargée). */
  matrice: MatriceForfaits;
};

/** Construit la matrice feature → forfaits activés à partir de plan_features. */
function construireMatrice(
  rows: { plan_code: string; feature_key: string; enabled: boolean }[],
): MatriceForfaits {
  const ordre: PlanCode[] = ["standard", "silver", "gold"];
  const acc: MatriceForfaits = {};
  for (const plan of ordre) acc[plan] = [];
  for (const r of rows) {
    if (!r.enabled) continue;
    const code = r.plan_code as PlanCode;
    if (!ordre.includes(code)) continue;
    (acc[r.feature_key] ||= []).push(code);
  }
  // Pour chaque fonction, ne garder que le forfait minimal (les supérieurs sont
  // héréditaires : silver ⊃ standard, gold ⊃ silver).
  const matrice: MatriceForfaits = {};
  for (const [feature, plans] of Object.entries(acc)) {
    const presents = ordre.filter((p) => plans.includes(p));
    if (presents.length) matrice[feature] = [presents[0]];
  }
  return matrice;
}

export function useFeatures(): FeaturesState {
  const [enabled, setEnabled] = useState<Set<string>>(
    new Set<string>(BASE_FEATURES),
  );
  const [plan, setPlan] = useState<PlanCode | null>(null);
  const [permissions, setPermissions] = useState<TenantPermission[]>([]);
  const [permissionsLoaded, setPermissionsLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [matrice, setMatrice] = useState<MatriceForfaits>({});
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let vivant = true;
    const charger = async () => {
      if (!supabase) {
        // Pas de backend : repli sur les seules fonctions de base, forfait inconnu.
        setError("Supabase non configuré — droits limités aux fonctions standard.");
        setPlan(null);
        setLoading(false);
        return;
      }
      try {
        const [featuresResult, planResult, permissionsResult, matriceResult] =
          await Promise.all([
            supabase.rpc("my_features"),
            supabase.rpc("my_plan"),
            supabase.rpc("my_permissions"),
            supabase
              .from("plan_features")
              .select("plan_code, feature_key, enabled"),
          ]);
        if (!vivant) return;

        let erreurMessage: string | null = null;

        // --- Forfait effectif : LU serveur (my_plan), jamais déduit. ---
        const { data: planData, error: planError } = planResult;
        if (planError) {
          erreurMessage = planError.message;
          setPlan(null);
        } else {
          const code = (planData as string | null) ?? null;
          setPlan(code === "standard" || code === "silver" || code === "gold" ? code : null);
        }

        // --- Fonctionnalités actives (forfait effectif ∩ permissions). ---
        const { data, error: rpcError } = featuresResult;
        if (rpcError) {
          // Ne jamais ouvrir les fonctions premium à l'aveugle.
          erreurMessage = erreurMessage ?? rpcError.message;
          setEnabled(new Set<string>(BASE_FEATURES));
        } else if (data) {
          const actives = new Set<string>();
          for (const ligne of data as { feature_key: string; enabled: boolean }[]) {
            if (ligne.enabled) actives.add(ligne.feature_key);
          }
          setEnabled(actives.size ? actives : new Set<string>(BASE_FEATURES));
        }

        // --- Matrice plan_features (pour le forfait requis / motifs). ---
        if (!matriceResult.error && Array.isArray(matriceResult.data)) {
          setMatrice(
            construireMatrice(
              matriceResult.data as { plan_code: string; feature_key: string; enabled: boolean }[],
            ),
          );
        }

        // Permissions granulaires : leur absence ne doit pas ouvrir de droits
        // supplémentaires ni bloquer l'application.
        if (!permissionsResult.error && Array.isArray(permissionsResult.data)) {
          setPermissions(
            (permissionsResult.data as Partial<TenantPermission>[]).map(normalizePermission),
          );
          setPermissionsLoaded(true);
        } else {
          setPermissions([]);
          setPermissionsLoaded(false);
        }

        setError(erreurMessage);
      } catch (e) {
        // Échec réseau : ne jamais rester bloqué sur le chargement des droits.
        setError(e instanceof Error ? e.message : "Chargement des droits impossible.");
      } finally {
        if (vivant) setLoading(false);
      }
    };
    const timer = window.setTimeout(() => void charger(), 0);
    // Recharger les droits au retour sur l'onglet : un changement de forfait
    // effectué par le Super Admin devient visible côté Manager SANS déconnexion
    // (exigence mission forfaits §3). Repli silencieux (pas de flash de
    // chargement) ; la source de vérité reste `my_plan()` côté serveur.
    const surVisibilite = () => {
      if (document.visibilityState === "visible") void charger();
    };
    document.addEventListener("visibilitychange", surVisibilite);
    return () => {
      vivant = false;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", surVisibilite);
    };
  }, [tick]);

  const allows = useCallback(
    (feature: FeatureKey) => enabled.has(feature),
    [enabled],
  );
  const can = useCallback(
    (module: FeatureKey, action: PermissionAction) => {
      if (!enabled.has(module)) return false;
      if (!permissionsLoaded) return true;
      return permissionAllows(permissions, module, action);
    },
    [enabled, permissions, permissionsLoaded],
  );
  const reload = useCallback(() => {
    setLoading(true);
    setTick((t) => t + 1);
  }, []);
  const planRequisPour = useCallback(
    (feature: FeatureKey): PlanCode | null => {
      const plans = matrice[feature];
      return plans && plans.length ? plans[0] : null;
    },
    [matrice],
  );

  return {
    plan,
    allows,
    permissions,
    permissionsLoaded,
    can,
    loading,
    error,
    reload,
    planRequisPour,
    matrice,
  };
}

export type Role = "saas_admin" | "manager" | "employee" | "caissier" | "client";

export type ProfilState = {
  role: Role | null;
  fullName: string;
  loading: boolean;
  /** Vérifie le rôle attendu ; renvoie false si l'accès est refusé. */
  is: (roles: Role | Role[]) => boolean;
  reload: () => void;
};

/**
 * Rôle courant (profiles.role) — utilisé pour empêcher un client d'accéder
 * au tableau de bord manager et inversement, même en tapant l'URL.
 */
export function useProfil(): ProfilState {
  const [role, setRole] = useState<Role | null>(null);
  const [fullName, setFullName] = useState("");
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let vivant = true;
    const charger = async () => {
      if (!supabase) {
        setLoading(false);
        return;
      }
      try {
        const { data, error } = await supabase.rpc("get_my_profile");
        if (!vivant) return;
        if (!error && data?.[0]) {
          setRole((data[0].role as Role) ?? null);
          setFullName(String(data[0].full_name ?? ""));
        }
      } catch {
        // Échec réseau : sortir du chargement plutôt que bloquer l'écran.
      } finally {
        if (vivant) setLoading(false);
      }
    };
    const timer = window.setTimeout(() => void charger(), 0);
    return () => {
      vivant = false;
      window.clearTimeout(timer);
    };
  }, [tick]);

  const is = useCallback(
    (roles: Role | Role[]) => {
      if (!role) return false;
      return Array.isArray(roles) ? roles.includes(role) : role === roles;
    },
    [role],
  );
  const reload = useCallback(() => setTick((t) => t + 1), []);

  return { role, fullName, loading, is, reload };
}

/** Libellés commerciaux des forfaits (page de garde « module non inclus »). */
export const PLAN_LABEL: Record<PlanCode, string> = {
  standard: "STANDARD",
  silver: "SILVER",
  gold: "GOLD",
};

/** Libellé humain d'une fonctionnalité (messages d'accès refusé). */
export const FEATURE_LABEL: Record<string, string> = {
  stock_advanced: "Stock avancé",
  purchasing: "Achats & commandes fournisseurs",
  employees: "Gestion des employés",
  workshop: "Atelier & interventions",
  appointments: "Rendez-vous",
  tires: "Module pneumatiques",
  barcode: "Scanner code-barres",
  excel: "Import / export Excel",
  reports_finance: "Rapports financiers avancés",
  cheques: "Gestion des chèques & échéances",
  alerts: "Alertes automatiques",
  crm: "CRM avancé",
  ai: "AUTO DYALI AI",
  automation: "Automatisations intelligentes",
  analytics: "Analyses avancées",
  multisite: "Gestion multi-sites",
  whatsapp: "Intégrations WhatsApp",
  custom_reports: "Rapports personnalisables",
  advanced_permissions: "Permissions avancées",
  advanced_suppliers: "Gestion fournisseurs avancée",
  support: "Support & tickets",
};
