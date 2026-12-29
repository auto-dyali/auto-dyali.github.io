"use client";

/**
 * AUTO DYALI — Session 3 (UX globale) — Navigation premium de page.
 *
 * Barre de navigation cohérente ajoutée en haut des pages secondaires :
 *   • icône Retour (historique réel, avec destination de secours lorsque
 *     l'historique de l'onglet n'existe pas — ouverture directe d'URL) ;
 *   • icône Dashboard de l'espace concerné (Manager / Super Admin / Employé) ;
 *   • fil d'Ariane lisible indiquant la position actuelle ;
 *   • aucune redirection vers un espace auquel l'utilisateur n'a pas accès :
 *     la destination de retour reste dans l'espace courant de la page.
 *
 * Le composant est volontairement « bête » : il lit l'URL courante et ne
 * touche à aucune règle métier, permission ou donnée.
 */

import { useCallback, useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

/** Libellés français des segments d'URL connus de l'application. */
const LIBELLES_SEGMENTS: Record<string, string> = {
  "tableau-de-bord": "Tableau de bord",
  "super-admin": "Super Admin",
  employe: "Espace Employé",
  // Espace Manager
  atelier: "Atelier & Interventions",
  interventions: "Interventions",
  "a-encaisser": "À encaisser",
  clients: "Clients & Véhicules",
  vehicules: "Véhicules",
  "point-de-vente": "Point de vente",
  "historique-ventes": "Historique des ventes",
  catalogue: "Catalogue",
  stock: "Stock",
  stockage: "Stockage fichiers",
  pneumatiques: "Pneumatiques",
  achats: "Achats",
  fournisseurs: "Fournisseurs & Achats",
  caisse: "Caisse & Trésorerie",
  cheques: "Chèques",
  creances: "Créances",
  devis: "Devis",
  facturation: "Facturation",
  employes: "Employés & RH",
  planning: "Planning & Rendez-vous",
  rapports: "Rapports & Analyses",
  assistant: "Communication IA",
  permissions: "Permissions",
  "import-export": "Import / Export",
  support: "Support",
  notifications: "Notifications",
  souscription: "Mon abonnement",
  parametres: "Paramètres",
  compte: "Mon compte",
  comptes: "Comptes & utilisateurs",
  "scan-pro": "Scan PRO",
  "print-pro": "Print PRO",
  // Espace Super Admin
  entreprises: "Entreprises",
  managers: "Managers",
  plans: "Plans & formules",
  abonnements: "Abonnements",
  crm: "CRM",
  paiements: "Paiements",
  integrations: "Intégrations",
  communications: "Communications",
  roles: "Sécurité & rôles",
  audit: "Journal d'activité",
  invitations: "Invitations",
  whatsapp: "WhatsApp Business",
  chatbot: "Chatbot IA",
  garages: "Garages",
  onboarding: "Onboarding",
  "pre-achats": "Pré-achats",
  sauvegarde: "Sauvegarde",
  themes: "Thèmes",
  // Espace Employé
  nouvelles: "Nouvelle intervention",
  scanner: "Scanner",
  plus: "Plus",
  // Segments génériques
  nouveau: "Nouveau",
  detail: "Détail",
};

/** Espace auquel appartient une route : détermine le dashboard et le secours. */
type Espace = "manager" | "super-admin" | "employe";

function espaceDePathname(pathname: string): Espace {
  if (pathname.startsWith("/super-admin")) return "super-admin";
  if (pathname.startsWith("/employe")) return "employe";
  return "manager";
}

const DASHBOARD_PAR_ESPACE: Record<Espace, string> = {
  manager: "/tableau-de-bord",
  "super-admin": "/super-admin/",
  employe: "/employe",
};

const LIBELLE_DASHBOARD: Record<Espace, string> = {
  manager: "Tableau de bord",
  "super-admin": "Vue générale",
  employe: "Accueil",
};

/** Construit le fil d'Ariane à partir du chemin (segments concrets uniquement). */
function construireFil(pathname: string): { href: string; label: string; actif: boolean }[] {
  const segments = pathname.split("/").filter(Boolean);
  const fil: { href: string; label: string; actif: boolean }[] = [];
  let cumul = "";
  segments.forEach((segment, index) => {
    cumul += `/${segment}`;
    const estDernier = index === segments.length - 1;
    // Les segments dynamiques [id] sont représentés par « Détail » (ou l'id tronqué).
    const estUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(segment);
    const label = estUuid ? "Détail" : LIBELLES_SEGMENTS[segment] ?? segment.replace(/-/g, " ");
    fil.push({
      href: cumul,
      label: label.charAt(0).toUpperCase() + label.slice(1),
      actif: estDernier,
    });
  });
  return fil;
}

export function PageNavPremium({
  espace,
  masquerFil = false,
}: {
  /** Force l'espace ; par défaut il est déduit de l'URL. */
  espace?: Espace;
  masquerFil?: boolean;
}) {
  const pathname = usePathname() ?? "";
  const router = useRouter();
  const espaceCourant = espace ?? espaceDePathname(pathname);
  const dashboard = DASHBOARD_PAR_ESPACE[espaceCourant];
  const fil = construireFil(pathname);
  const estRacineEspace =
    pathname === dashboard ||
    pathname === dashboard.replace(/\/$/, "") ||
    pathname === `${dashboard}/`;

  /**
   * Retour intelligent : `router.back()` si l'historique de l'onglet contient
   * une entrée précédente ; sinon destination de secours dans le même espace.
   * La détection repose sur `history.state` (index Next) plutôt que sur
   * `history.length`, trompeur quand l'onglet a navigué hors de l'application.
   */
  const prefixeEspace =
    espaceCourant === "super-admin" ? "/super-admin" : espaceCourant === "employe" ? "/employe" : "/tableau-de-bord";

  // Pile de navigation interne (par onglet) : permet de garantir que le retour
  // reste toujours dans l'espace courant, même si l'onglet a été ouvert depuis
  // un site externe ou si l'historique contient une page hors application.
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const cle = `ad_nav_pile_${espaceCourant}`;
      const brut = window.sessionStorage.getItem(cle);
      const pile: string[] = brut ? JSON.parse(brut) : [];
      if (!Array.isArray(pile)) return;
      if (pile[pile.length - 1] !== pathname) {
        pile.push(pathname);
        window.sessionStorage.setItem(cle, JSON.stringify(pile.slice(-30)));
      }
    } catch {
      /* stockage indisponible : le retour utilisera la destination de secours */
    }
  }, [pathname, espaceCourant]);

  const retour = useCallback(() => {
    if (typeof window === "undefined") return;
    let precedentInterne: string | null = null;
    try {
      const brut = window.sessionStorage.getItem(`ad_nav_pile_${espaceCourant}`);
      const pile: string[] = brut ? JSON.parse(brut) : [];
      if (Array.isArray(pile)) {
        let index = pile.lastIndexOf(pathname);
        if (index < 0) index = pile.length - 1;
        if (index > 0) {
          const precedent = pile[index - 1];
          if (typeof precedent === "string" && precedent.startsWith(prefixeEspace)) {
            precedentInterne = precedent;
            window.sessionStorage.setItem(
              `ad_nav_pile_${espaceCourant}`,
              JSON.stringify(pile.slice(0, index)),
            );
          }
        }
      }
    } catch {
      precedentInterne = null;
    }
    if (precedentInterne) {
      router.back();
    } else {
      router.replace(dashboard);
    }
  }, [router, dashboard, pathname, espaceCourant, prefixeEspace]);

  if (estRacineEspace) return null;

  return (
    <nav className="ad-nav-premium" aria-label="Navigation de page">
      <button
        type="button"
        onClick={retour}
        className="ad-nav-btn ad-nav-btn--retour"
        aria-label="Retour à la page précédente"
        title="Retour"
      >
        <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12.5 4L6.5 10l6 6" />
        </svg>
          <span className="ad-nav-btn-label">Retour</span>
      </button>

      <Link
        href={dashboard}
        className={`ad-nav-btn ${espaceCourant === "manager" ? "ad-nav-btn--dashboard" : espaceCourant === "employe" ? "ad-nav-btn--home" : "ad-nav-btn--vue-generale"}`}
        aria-label={LIBELLE_DASHBOARD[espaceCourant]}
        title={LIBELLE_DASHBOARD[espaceCourant]}
      >
        <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="3" width="6" height="6" rx="1" />
          <rect x="11" y="3" width="6" height="6" rx="1" />
          <rect x="3" y="11" width="6" height="6" rx="1" />
          <rect x="11" y="11" width="6" height="6" rx="1" />
        </svg>
        <span className="ad-nav-btn-label">{LIBELLE_DASHBOARD[espaceCourant]}</span>
      </Link>

      {!masquerFil && fil.length > 0 && (
        <span className="ad-nav-fil basis-full" aria-label="Fil d'Ariane">
          {fil.map((part, index) => (
            <span key={`${part.href}-${index}`} className="flex min-w-0 items-center gap-1.5">
              {index > 0 && <span className="ad-nav-fil-sep" aria-hidden>/</span>}
              {part.actif ? (
                <span className="ad-nav-fil-actif" aria-current="page">{part.label}</span>
              ) : (
                <Link href={part.href} className="inline-flex min-h-11 items-center transition hover:text-[#E8ECE8]">{part.label}</Link>
              )}
            </span>
          ))}
        </span>
      )}
    </nav>
  );
}