import { ShellApp } from "@/components/shell-app";
import InterventionDetailClient from "./intervention-detail-client";

/**
 * Détail d'une intervention — route STATIQUE (l'app est en `output: export`,
 * GitHub Pages : aucun segment dynamique n'est possible). L'identifiant
 * voyage dans la query string : /tableau-de-bord/interventions/detail/?id=<uuid>.
 * Le composant client lit cet identifiant uniquement après montage, donc
 * derrière la garde d'authentification et de rôle de `ShellApp`.
 */
export default function ManagerInterventionDetailPage() {
  return (
    <ShellApp actif="Interventions" salutation="Détail intervention" sousTitre="Consultation manager">
      <InterventionDetailClient />
    </ShellApp>
  );
}
