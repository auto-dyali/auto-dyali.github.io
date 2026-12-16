import InterventionDetailClient from "./intervention-detail-client";

export function generateStaticParams() {
  return [{ id: "placeholder" }];
}

export default function ManagerInterventionDetailPage() {
  return <InterventionDetailClient />;
}
