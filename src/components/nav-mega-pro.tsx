"use client";

/**
 * AUTO DYALI — Navigation latérale Pro mégapro.
 *
 * Groupes métier repliables (persistés), entrées filtrées par forfait /
 * permissions côté shell, mode réduit (icônes seules + infobulles natives
 * `title`/`aria-label`), page active (`aria-current="page"`), focus clavier
 * visible et zones tactiles ≥ 44 px.
 */

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icone } from "@/components/icones";
import { cn } from "@/lib/utils";
import {
  estEntreeActive,
  type GroupeNavigation,
} from "@/lib/navigation-mega-pro";
import { useGroupesReplies } from "@/components/navigation/use-menu-mega-pro";

export function NavPro({
  groupes,
  reduite,
  actif,
  onSelect,
}: {
  groupes: GroupeNavigation[];
  reduite: boolean;
  actif?: string;
  onSelect?: () => void;
}) {
  const pathname = usePathname() ?? "";
  const { estOuvert, basculer } = useGroupesReplies("auto-dyali-nav-groupes");

  return (
    <nav aria-label="Navigation principale" className="ad-nav-mega flex flex-col gap-1">
      {groupes.map((groupe, index) => {
        const contientActif = groupe.entrees.some((entree) =>
          estEntreeActive(entree, pathname, actif),
        );
        const ouvert = reduite ? true : estOuvert(groupe.id, contientActif);
        const idPanneau = `nav-pro-groupe-${groupe.id}`;

        return (
          <div
            key={groupe.id}
            className={cn(
              "ad-nav-groupe",
              reduite && index > 0 && "mt-1 border-t border-[#46524d]/50 pt-1",
            )}
          >
            {!reduite &&
              (contientActif ? (
                <div className="ad-nav-groupe__titre ad-nav-groupe__titre--actif">
                  <span className="truncate">{groupe.label}</span>
                  <svg
                    viewBox="0 0 20 20"
                    width="12"
                    height="12"
                    aria-hidden
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M5 8l5 5 5-5" />
                  </svg>
                </div>
              ) : (
                <button
                  type="button"
                  className="ad-nav-groupe__btn"
                  aria-expanded={ouvert}
                  aria-controls={idPanneau}
                  onClick={() => basculer(groupe.id)}
                  title={ouvert ? `Replier ${groupe.label}` : `Déplier ${groupe.label}`}
                >
                  <span className="truncate">{groupe.label}</span>
                  <svg
                    viewBox="0 0 20 20"
                    width="12"
                    height="12"
                    aria-hidden
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className={cn("shrink-0 transition-transform", !ouvert && "-rotate-90")}
                  >
                    <path d="M5 8l5 5 5-5" />
                  </svg>
                </button>
              ))}

            {ouvert && (
              <div id={idPanneau} className="flex flex-col gap-1">
                {groupe.entrees.map((entree) => {
                  const active = estEntreeActive(entree, pathname, actif);
                  return (
                    <Link
                      key={entree.id}
                      href={entree.href}
                      onClick={onSelect}
                      aria-current={active ? "page" : undefined}
                      title={entree.label}
                      aria-label={entree.label}
                      className={cn(
                        "maquette-nav-link ad-nav-lien flex min-h-11 touch-manipulation items-center gap-3 rounded-xl py-2.5 text-sm transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8FB59B]",
                        reduite ? "justify-center px-2" : "px-3.5",
                        active
                          ? "bg-[#8FB59B] font-bold text-[#252D2D]"
                          : "text-[#E8ECE8]/80 hover:bg-[#344440] hover:text-[#E8ECE8]",
                      )}
                    >
                      <Icone nom={entree.icone} taille={18} />
                      {!reduite && (
                        <span className="menu-label min-w-0 truncate">{entree.label}</span>
                      )}
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );
}
