import { Icone, type NomIcone } from "@/components/icones";

/** Carte KPI de la maquette : titre, grande valeur dorée, variation colorée. */
export function CarteKpi({
  titre,
  valeur,
  variation,
  positif,
  icone,
  image,
}: {
  titre: string;
  valeur: string;
  variation: string;
  positif: boolean;
  icone: NomIcone;
  image?: string;
}) {
  return (
    <article className="neon-kpi relative flex min-h-44 min-w-0 flex-col justify-between gap-4 overflow-hidden p-5 transition hover:border-[#31ffb0]/50">
      {image && <div aria-hidden className="absolute inset-0 bg-cover bg-center opacity-20" style={{ backgroundImage: `url('${image}')` }} />}
      <div aria-hidden className="absolute inset-0 bg-gradient-to-br from-[#07180f]/40 via-[#07180f]/30 to-[#07180f]/80" />
      <div className="relative z-10 flex h-full min-w-0 flex-col justify-between gap-4">
        <div className="flex min-w-0 items-start justify-between gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#31ffb0]/25 bg-black/30 text-[#F2D58A]">
            <Icone nom={icone} taille={20} />
          </span>
          <h3 className="min-w-0 break-words text-right text-sm font-semibold leading-snug text-[#D9F4E7]/90 sm:text-base">{titre}</h3>
        </div>
        <div className="min-w-0">
          <p className="neon-kpi__value break-words text-2xl font-extrabold leading-tight tracking-tight text-[#F0DCae] tabular-nums sm:text-3xl">{valeur}</p>
          <p className={`neon-kpi__up mt-1 text-xs font-bold ${positif ? "text-[#7fbf9e]" : "text-[#F0A8A4]"}`}>
            {variation}
          </p>
        </div>
      </div>
    </article>
  );
}
