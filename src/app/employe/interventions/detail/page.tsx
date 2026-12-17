import InterventionDetailClient from "./intervention-detail-client";

/**
 * Détail d'une intervention — route STATIQUE (l'app est en `output: export`,
 * GitHub Pages : aucun segment dynamique n'est possible). L'identifiant de
 * l'intervention voyage dans la query string : /employe/interventions/detail/?id=<uuid>.
 * Le client lit cet identifiant côté navigateur (aucun generateStaticParams factice).
 */
export default function InterventionDetailPage() {
  return <InterventionDetailClient />;
}
