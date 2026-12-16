import { ShellApp } from "@/components/shell-app";
import InterventionDetailClient from "./intervention-detail-client";

export function generateStaticParams() {
  return [{ id: "placeholder" }];
}

export default function ManagerInterventionDetailPage() {
  return (
    <ShellApp actif="Interventions" salutation="Détail intervention" sousTitre="Consultation manager">
      <InterventionDetailClient />
    </ShellApp>
  );
}
