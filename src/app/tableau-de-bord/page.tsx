"use client";

import { ShellApp } from "@/components/shell-app";
import { DashboardKpis } from "@/components/dashboard-kpis";
import { CourbeCAReelle, DonutCAReel } from "@/components/dashboard-graphiques";
import { DashboardHero, DashboardAlertes, DashboardActivite, DashboardAccesRapide } from "@/components/dashboard/dashboard-maquette";

/**
 * Tableau de bord Manager (Admin) — pilotage compact AUTO DYALI.
 *
 * Organisation : bandeau véhicule compact → 8 KPI (réels Supabase) →
 * analyses (évolution financière, répartition des activités, alertes) →
 * activités récentes + actions rapides.
 *
 * Le bloc visuel « Mini-POS Rapide » n'est plus affiché sur le dashboard ;
 * le composant métier, le Point de vente et le moteur POS restent intacts et
 * accessibles depuis le menu latéral (`/tableau-de-bord/point-de-vente`).
 */
export default function TableauDeBordPage() {
  return (
    <ShellApp
      actif="Tableau de bord" feature="dashboard"
      salutation="Bonjour, Administrateur"
      sousTitre="Vue d’ensemble de votre activité"
    >
      <div className="maquette-dashboard dash-manager">
        <DashboardHero titre="Tableau de bord" sousTitre="Vue d’ensemble de votre activité" />

        {/* Zone C — KPI : les 8 cartes réelles Supabase (grille portée par
            DashboardKpis, ne pas l'imbriquer dans une seconde grille). */}
        <section aria-label="Indicateurs clés">
          <DashboardKpis />
        </section>

        {/* Zone D — Analyses : évolution financière, répartition, alertes. */}
        <section aria-label="Graphiques et alertes" className="mt-2.5 grid grid-cols-1 gap-2.5 xl:grid-cols-12">
          <div className="dash-panel neon-panel ad-panel-satin p-3 xl:col-span-4">
            <h2 className="mb-1.5 text-[12.5px] font-extrabold tracking-tight text-[#F2F7F3]">Évolution Financière</h2>
            <CourbeCAReelle />
          </div>

          <div className="dash-panel neon-panel ad-panel-satin p-3 xl:col-span-4">
            <h2 className="mb-1.5 text-[12.5px] font-extrabold tracking-tight text-[#F2F7F3]">Répartition des Activités</h2>
            <div className="dash-donut"><DonutCAReel /></div>
          </div>

          <div className="min-w-0 xl:col-span-4">
            <DashboardAlertes />
          </div>
        </section>

        {/* Zone E — Activité opérationnelle : activités récentes + actions rapides.
            Mini-POS volontairement retiré du dashboard (le Point de vente reste
            accessible via le menu latéral et fonctionne inchangé). */}
        <section aria-label="Activité et actions rapides" className="mt-2.5 grid grid-cols-1 gap-2.5 xl:grid-cols-12">
          <div className="min-w-0 xl:col-span-8">
            <DashboardActivite />
          </div>
          <div className="min-w-0 xl:col-span-4">
            <DashboardAccesRapide />
          </div>
        </section>
      </div>
    </ShellApp>
  );
}
