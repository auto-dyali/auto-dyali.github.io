/* eslint-disable @typescript-eslint/no-explicit-any, react-hooks/set-state-in-effect */
"use client";

import { useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ShellApp } from "@/components/shell-app";
import { useInterventionsDashboardData } from "@/modules/interventions/hooks/use-interventions-dashboard-data";
import { InterventionsDashboard } from "@/modules/interventions/components/interventions-dashboard";

export default function ManagerInterventionsPage() {
  const router = useRouter();
  const { rows, refs, loading, error, reload } =
    useInterventionsDashboardData("establishment");

  const onOpen = useCallback(
    (it: { id: string }) => {
      router.push(`/tableau-de-bord/interventions/${encodeURIComponent(it.id)}/`);
    },
    [router],
  );

  return (
    <ShellApp
      actif="Interventions"
      salutation="Interventions"
      sousTitre="Supervision et pilotage de l'atelier"
    >
      <main
        style={{
          minHeight: "100vh",
          background:
            "radial-gradient(900px 480px at 90% -10%, rgba(215,183,111,0.10), transparent 62%), linear-gradient(180deg, #0b1712 0%, #08110e 70%)",
          color: "#eef5ef",
          padding: 16,
          borderRadius: 16,
        }}
      >
        <div style={{ maxWidth: 1400, margin: "0 auto", display: "grid", gap: 16 }}>
          <header
            style={{
              display: "flex",
              alignItems: "flex-start",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: 12,
            }}
          >
            <div>
              <p
                style={{
                  margin: "0 0 6px",
                  color: "#d7b76f",
                  fontSize: 11,
                  fontWeight: 850,
                  letterSpacing: "0.15em",
                  textTransform: "uppercase",
                }}
              >
                Atelier Auto Dyali
              </p>
              <h1 style={{ margin: 0, fontSize: "clamp(26px, 3.4vw, 36px)", fontWeight: 900, letterSpacing: "-0.03em" }}>
                Interventions
              </h1>
              <p style={{ margin: "6px 0 0", color: "#9fb3a5", fontSize: 14 }}>
                Supervision manager — cartes d&apos;interventions, KPI réels et transfert AUTO POS.
              </p>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              <Link
                href="/tableau-de-bord/interventions/a-encaisser/"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  minHeight: 46,
                  padding: "10px 16px",
                  borderRadius: 12,
                  background: "#d7b76f",
                  color: "#122018",
                  fontWeight: 800,
                  textDecoration: "none",
                }}
              >
                File caisse — À encaisser
              </Link>
            </div>
          </header>

          <InterventionsDashboard
            mode="manager"
            rows={rows}
            refs={refs}
            loading={loading}
            error={error}
            reload={reload}
            onOpen={onOpen}
          />
        </div>
      </main>
    </ShellApp>
  );
}
