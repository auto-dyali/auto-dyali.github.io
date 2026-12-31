"use client";

/**
 * AUTO DYALI — Coquille partagée de l'espace Employé.
 *
 * Remplace les barres `iv-nav` dupliquées (et non harmonisées) par une
 * navigation unique adaptée aux missions réelles de l'atelier :
 * Accueil, Interventions, Nouvelle intervention, Historique, Scanner,
 * Demandes d'achat, Pointage, Profil, Déconnexion.
 *
 * Desktop : barre latérale premium réductible (icônes seules + infobulles),
 * réduction automatique après sélection, commande explicite développer/réduire,
 * groupes repliables persistés. Tablette / mobile : en-tête + tiroir.
 * Le design system `iv-page` / `iv-navlink` est conservé (cibles ≥ 44 px).
 */

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { Icone } from "@/components/icones";
import { cn } from "@/lib/utils";
import { supabase } from "@/lib/supabase-browser";
import {
  EMPLOYE_NAV_GROUPES,
  estEntreeActive,
} from "@/lib/navigation-mega-pro";
import {
  useBarreLaterale,
  useGroupesReplies,
} from "@/components/navigation/use-menu-mega-pro";
import "@/app/employe/interventions/employe-interventions.css";

export function EmployeShell({
  actif,
  children,
  etroit = false,
}: {
  actif: string;
  children: ReactNode;
  etroit?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname() ?? "";
  const [ouvert, setOuvert] = useState(false);
  const {
    reduite,
    basculer: basculerBarre,
    reduireApresSelection,
    autoReduction,
    choisirAutoReduction,
  } = useBarreLaterale({
    cleStockage: "auto-dyali-employe-sidebar",
    mediaDesktop: "(min-width: 1024px)",
  });
  const { estOuvert, basculer: basculerGroupe } = useGroupesReplies(
    "auto-dyali-employe-groupes",
  );

  useEffect(() => {
    if (!ouvert) return;
    const fermer = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOuvert(false);
    };
    window.addEventListener("keydown", fermer);
    return () => window.removeEventListener("keydown", fermer);
  }, [ouvert]);

  async function seDeconnecter() {
    await supabase?.auth.signOut();
    router.replace("/connexion/");
  }

  function apresSelection() {
    setOuvert(false);
    reduireApresSelection();
  }

  const nav = (reduiteVue: boolean) => (
    <nav aria-label="Navigation Employé" className="ad-emp-nav">
      {EMPLOYE_NAV_GROUPES.map((groupe) => {
        const contientActif = groupe.entrees.some((entree) =>
          estEntreeActive(entree, pathname, actif),
        );
        const groupeOuvert = reduiteVue
          ? true
          : estOuvert(groupe.id, contientActif);
        const idPanneau = `emp-groupe-${groupe.id}`;

        return (
          <div key={groupe.id} className="ad-emp-groupe">
            {!reduiteVue &&
              (contientActif ? (
                <div className="ad-emp-groupe__titre ad-emp-groupe__titre--actif">
                  <span className="truncate">{groupe.label}</span>
                  <svg viewBox="0 0 20 20" width="12" height="12" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M5 8l5 5 5-5" />
                  </svg>
                </div>
              ) : (
                <button
                  type="button"
                  className="ad-emp-groupe__btn"
                  aria-expanded={groupeOuvert}
                  aria-controls={idPanneau}
                  onClick={() => basculerGroupe(groupe.id)}
                  title={groupeOuvert ? `Replier ${groupe.label}` : `Déplier ${groupe.label}`}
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
                    className={cn("shrink-0 transition-transform", !groupeOuvert && "-rotate-90")}
                  >
                    <path d="M5 8l5 5 5-5" />
                  </svg>
                </button>
              ))}

            {groupeOuvert && (
              <div id={idPanneau} className="ad-emp-groupe__contenu">
                {groupe.entrees.map((entree) => {
                  const active = estEntreeActive(entree, pathname, actif);
                  return (
                    <Link
                      key={entree.id}
                      href={entree.href}
                      onClick={apresSelection}
                      aria-current={active ? "page" : undefined}
                      title={entree.label}
                      aria-label={entree.label}
                      className={cn(
                        "iv-navlink ad-emp-lien",
                        active && "is-active",
                        reduiteVue && "justify-center px-2",
                      )}
                    >
                      <Icone nom={entree.icone} taille={18} couleur={active ? "#edcf88" : undefined} />
                      {!reduiteVue && (
                        <span className="ad-emp-label min-w-0 truncate">{entree.label}</span>
                      )}
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}

      <button
        type="button"
        className={cn(
          "iv-navlink ad-emp-lien ad-emp-deconnexion",
          reduiteVue && "justify-center px-2",
        )}
        onClick={() => void seDeconnecter()}
        title="Déconnexion"
        aria-label="Déconnexion"
      >
        <Icone nom="deconnexion" taille={18} />
        {!reduiteVue && <span className="ad-emp-label">Déconnexion</span>}
      </button>
    </nav>
  );

  return (
    <main className="iv-page ad-emp-page">
      <div className="ad-emp-coque">
        <aside
          className={cn("ad-emp-sidebar", reduite && "is-collapsed")}
          aria-label="Menu Employé"
        >
          <div className="ad-emp-marque">
            {!reduite && (
              <div className="min-w-0 flex-1">
                <p className="ad-emp-eyebrow">Espace Employé</p>
                <p className="ad-emp-marque-titre">Atelier Auto Dyali</p>
              </div>
            )}
            <button
              type="button"
              onClick={basculerBarre}
              aria-label={reduite ? "Développer le menu" : "Réduire le menu"}
              title={reduite ? "Développer le menu" : "Réduire le menu"}
              className="ad-drawer__close ad-sidebar-toggle shrink-0"
            >
              <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                {reduite ? <path d="M7 4l6 6-6 6M4 4v12" /> : <path d="M13 4l-6 6 6 6M16 4v12" />}
              </svg>
              {!reduite && <span className="ad-sidebar-toggle__label">Réduire</span>}
            </button>
          </div>
          {!reduite && (
            <div
              className="mx-3 mb-2 flex items-center gap-0.5 rounded-lg border border-[#3c5c4d] p-0.5"
              role="group"
              aria-label="Comportement du menu en réduction"
            >
              <button
                type="button"
                onClick={() => choisirAutoReduction(false)}
                aria-pressed={!autoReduction}
                title="Mode du menu : Toujours développé"
                aria-label="Mode du menu : Toujours développé"
                className={cn(
                  "flex-1 rounded-md px-2 py-1.5 text-[10px] font-bold transition",
                  !autoReduction ? "bg-[#d7b76f] text-[#0d1a15]" : "text-[#9fb3a5] hover:bg-[#1c3026]"
                )}
              >
                Toujours développé
              </button>
              <button
                type="button"
                onClick={() => choisirAutoReduction(true)}
                aria-pressed={autoReduction}
                title="Mode du menu : Réduire après sélection"
                aria-label="Mode du menu : Réduire après sélection"
                className={cn(
                  "flex-1 rounded-md px-2 py-1.5 text-[10px] font-bold transition",
                  autoReduction ? "bg-[#d7b76f] text-[#0d1a15]" : "text-[#9fb3a5] hover:bg-[#1c3026]"
                )}
              >
                Réduire après sélection
              </button>
            </div>
          )}
          <div className="ad-emp-sidebar-scroll">{nav(reduite)}</div>
        </aside>

        <div className="ad-emp-colonne">
          <header className="ad-emp-topbar">
            <button
              type="button"
              onClick={() => setOuvert(true)}
              aria-label="Ouvrir le menu"
              aria-expanded={ouvert}
              className="ad-drawer__close shrink-0 lg:hidden"
            >
              <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden>
                <path d="M3 5h14M3 10h11M3 15h14" stroke="#D7B76F" strokeWidth="2" strokeLinecap="round" />
              </svg>
            </button>
            <div className="min-w-0 flex-1">
              <p className="ad-emp-eyebrow">Atelier Auto Dyali</p>
              <p className="ad-emp-topbar-titre">{actif}</p>
            </div>
            <span className="ad-emp-pill">Espace Employé</span>
          </header>

          <div className="ad-emp-contenu">
            <div className={cn("iv-shell", etroit && "iv-shell-narrow")}>{children}</div>
          </div>
        </div>
      </div>

      {ouvert && (
        <div className="ad-emp-drawer" role="dialog" aria-modal="true" aria-label="Menu Employé">
          <div className="ad-emp-drawer-fond" onClick={() => setOuvert(false)} aria-hidden />
          <aside className="ad-emp-drawer-panneau">
            <div className="ad-emp-drawer-entete">
              <div className="min-w-0 flex-1">
                <p className="ad-emp-eyebrow">Espace Employé</p>
                <p className="ad-emp-marque-titre">Atelier Auto Dyali</p>
              </div>
              <button
                type="button"
                onClick={() => setOuvert(false)}
                aria-label="Fermer le menu"
                className="ad-drawer__close shrink-0"
              >
                <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <path d="M5 5l10 10M15 5 5 15" />
                </svg>
              </button>
            </div>
            <div className="ad-emp-sidebar-scroll">{nav(false)}</div>
          </aside>
        </div>
      )}
    </main>
  );
}
