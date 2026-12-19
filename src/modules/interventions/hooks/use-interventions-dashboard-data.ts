"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase-browser";
import {
  listInterventionsForEstablishment,
  listMyInterventions,
} from "../services/intervention.service";
import type { Intervention } from "../types/intervention.types";

export type InterventionClientRef = {
  name: string;
  phone: string | null;
  email: string | null;
};

export type InterventionVehicleRef = {
  label: string;
  plate: string;
};

export type InterventionRefs = {
  clients: Record<string, InterventionClientRef>;
  vehicles: Record<string, InterventionVehicleRef>;
  employees: Record<string, string>;
};

export const EMPTY_INTERVENTION_REFS: InterventionRefs = {
  clients: {},
  vehicles: {},
  employees: {},
};

export type InterventionDataScope = "mine" | "establishment";

function uniqueIds(values: Array<string | null | undefined>): string[] {
  return Array.from(new Set(values.filter((v): v is string => Boolean(v))));
}

/**
 * Charge les interventions réelles (RLS Supabase) et les référentiels
 * d'affichage (client, véhicule, technicien) sans jamais fabriquer de données.
 * Aucune écriture ici : uniquement des SELECT filtrés par le RLS existant.
 */
export function useInterventionsDashboardData(scope: InterventionDataScope, enabled = true) {
  const [rows, setRows] = useState<Intervention[]>([]);
  const [refs, setRefs] = useState<InterventionRefs>(EMPTY_INTERVENTION_REFS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!enabled) return;
    if (!supabase) {
      setError("Supabase non configuré.");
      setLoading(false);
      return;
    }
    try {
      const list =
        scope === "mine"
          ? await listMyInterventions()
          : await listInterventionsForEstablishment();
      setRows(list);
      setError(null);

      const clientIds = uniqueIds(list.map((r) => r.client_id));
      const vehicleIds = uniqueIds(list.map((r) => r.vehicle_id));
      const employeeIds = uniqueIds(list.map((r) => r.employee_id));

      const [clientsRes, vehiclesRes, employeesRes] = await Promise.all([
        clientIds.length
          ? supabase
              .from("clients")
              .select("id, full_name, phone, email")
              .in("id", clientIds)
          : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
        vehicleIds.length
          ? supabase
              .from("vehicles")
              .select("id, plate, brand, model, year")
              .in("id", vehicleIds)
          : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
        employeeIds.length
          ? supabase
              .from("employees")
              .select("id, full_name, code")
              .in("id", employeeIds)
          : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
      ]);

      const clients: InterventionRefs["clients"] = {};
      for (const c of (clientsRes.data ?? []) as Array<Record<string, unknown>>) {
        clients[String(c.id)] = {
          name: String(c.full_name ?? ""),
          phone: (c.phone as string | null) ?? null,
          email: (c.email as string | null) ?? null,
        };
      }

      const vehicles: InterventionRefs["vehicles"] = {};
      for (const v of (vehiclesRes.data ?? []) as Array<Record<string, unknown>>) {
        const plate = String(v.plate ?? "").trim();
        const makeModel = [v.brand, v.model].filter(Boolean).join(" ");
        const year = v.year ? ` (${v.year})` : "";
        vehicles[String(v.id)] = {
          plate,
          label:
            [plate, makeModel].filter(Boolean).join(" — ") + (makeModel ? year : ""),
        };
      }

      const employees: InterventionRefs["employees"] = {};
      for (const e of (employeesRes.data ?? []) as Array<Record<string, unknown>>) {
        employees[String(e.id)] = String(e.full_name ?? e.code ?? "");
      }

      setRefs({ clients, vehicles, employees });
    } catch (e: unknown) {
      const message =
        e instanceof Error ? e.message : "Erreur de chargement des interventions.";
      setError(message);
    } finally {
      setLoading(false);
    }
  }, [scope, enabled]);

  useEffect(() => {
    if (!enabled) return;
    const timer = window.setTimeout(() => {
      void reload();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [reload, enabled]);

  return { rows, refs, loading, error, reload };
}
