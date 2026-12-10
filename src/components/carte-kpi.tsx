import Link from "next/link";
import { Icone, type NomIcone } from "@/components/icones";

/**
 * Carte KPI premium : illustration 3D dédiée, valeur, variation et lien
 * vers la page métier correspondante. Le lien matérialise la relation
 * logique tableau de bord → module (rapports, stock, atelier, caisse…).
 */
export function CarteKpi({
  titre,
  valeur,
  variation,
  positif,
  icone,
  image,
  href,
}: {
  titre: string;
  valeur: string;
  variation: string;
  positif: boolean;
  icone: NomIcone;
  image?: string;
  href?: string;
}) {
  const contenu = (
    <>
      <span aria-hidden className="kpi-card__sheen" />
      <div className="kpi-card__body">
        <div className="kpi-card__copy">
          <div className="kpi-card__head">
            <span className="kpi-card__icon">
              <Icone nom={icone} taille={18} />
            </span>
            <h3 className="kpi-card__label">{titre}</h3>
          </div>
          <p className="kpi-card__value">{valeur}</p>
        </div>
        {image && (
          <span
            role="img"
            aria-label={titre}
            className="kpi-card__visual"
            style={{ backgroundImage: `url('${image}')` }}
          />
        )}
      </div>
      <div className="kpi-card__foot">
        <span className={`kpi-card__trend ${positif ? "" : "is-down"}`}>{variation}</span>
        {href && <span className="kpi-card__go">Détail →</span>}
      </div>
    </>
  );

  if (href) {
    return (
      <Link href={href} className="neon-kpi kpi-card" aria-label={`${titre} — ouvrir le détail`}>
        {contenu}
      </Link>
    );
  }

  return <article className="neon-kpi kpi-card">{contenu}</article>;
}
