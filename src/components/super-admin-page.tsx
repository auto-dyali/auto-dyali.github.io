/**
 * Éléments d'interface partagés des modules Super Admin.
 * Aucune donnée inventée : uniquement de la mise en page.
 */

export function ModuleHeader({
  surtitre,
  titre,
  description,
  action,
}: {
  surtitre: string;
  titre: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="ad-module-header flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <p className="ad-mh-surtitre text-[11px] uppercase tracking-[0.25em] text-[#D0C6AE]">{surtitre}</p>
        <h1 className="ad-mh-titre titre-or mt-1 text-2xl font-extrabold">{titre}</h1>
        <p className="ad-mh-desc mt-1 line-clamp-2 max-w-2xl text-[13px] leading-snug text-[#A7B7A8]">{description}</p>
      </div>
      {action && <div className="flex flex-wrap gap-2 [&>a]:inline-flex [&>a]:min-h-11 [&>a]:items-center [&>button]:inline-flex [&>button]:min-h-11 [&>button]:items-center">{action}</div>}
    </div>
  );
}

export function Chargement({ label = "Chargement des données…" }: { label?: string }) {
  return <p className="carte-premium p-4 text-sm text-[#A7B7A8]">{label}</p>;
}

export function Vide({ titre, detail }: { titre: string; detail: string }) {
  return (
    <div className="carte-premium p-5 text-center">
      <p className="font-semibold text-[#E8ECE8]">{titre}</p>
      <p className="mt-2 text-sm text-[#A7B7A8]">{detail}</p>
    </div>
  );
}

export function Erreur({ message }: { message: string }) {
  return (
    <p role="alert" className="rounded-lg bg-[#C5716B]/15 px-4 py-3 text-sm text-[#C5716B]">
      {message}
    </p>
  );
}
