/**
 * AUTO DYALI — Refonte mégapro des menus latéraux.
 *
 * Source de vérité unique pour les trois espaces :
 *   • Pro (manager / caissier / saas_admin) — 29 entrées historiques conservées,
 *     organisées par domaines métier ;
 *   • Employé — parcours atelier réel (missions, outils), distinct du menu Manager ;
 *   • Super Admin — pilotage SaaS, regroupé par domaines d'administration.
 *
 * Aucune règle métier ici : la configuration décrit uniquement libellés, icônes,
 * destinations et préfixes d'activation. Le filtrage par forfait / permissions
 * reste piloté par le shell appelant (`useFeatures` / `droitAllows`).
 */

import type { NomIcone } from "@/components/icones";
import type { FeatureKey } from "@/lib/features";

export type EntreePourActivation = {
  id?: string;
  label?: string;
  href: string;
  /** Autres libellés `actif` historiques désignant cette entrée. */
  aliasActifs?: string[];
  /** Préfixes d'URL supplémentaires qui activent l'entrée (sous-routes). */
  prefixes?: string[];
  /** `false` pour une entrée à query/hash (activée seulement par `actif`). */
  correspondanceParChemin?: boolean;
};

export type EntreeNavigation = EntreePourActivation & {
  id: string;
  label: string;
  href: string;
  icone: NomIcone;
  feature: FeatureKey;
  description?: string;
};

export type GroupeNavigation = {
  id: string;
  label: string;
  entrees: EntreeNavigation[];
};

export type EntreeNavigationSuperAdmin = {
  id: string;
  label: string;
  href: string;
  icone: string;
  description?: string;
  ariaLabel?: string;
  prefixes?: string[];
  correspondanceParChemin?: boolean;
};

export type GroupeNavigationSuperAdmin = {
  id: string;
  label: string;
  entrees: EntreeNavigationSuperAdmin[];
};

export type EntreeNavigationEmploye = {
  id: string;
  label: string;
  href: string;
  icone: NomIcone;
  aliasActifs?: string[];
  prefixes?: string[];
  correspondanceParChemin?: boolean;
};

export type GroupeNavigationEmploye = {
  id: string;
  label: string;
  entrees: EntreeNavigationEmploye[];
};

/* ------------------------------------------------------------------ */
/* Espace Pro — 29 entrées historiques, regroupées par domaines        */
/* ------------------------------------------------------------------ */

export const PRO_NAV_GROUPES: GroupeNavigation[] = [
  {
    id: "pilotage",
    label: "Pilotage",
    entrees: [
      {
        id: "tableau-de-bord",
        label: "Tableau de bord",
        icone: "pos",
        href: "/tableau-de-bord",
        feature: "dashboard",
      },
      {
        id: "mini-pos",
        label: "Mini-POS",
        icone: "pos",
        href: "/tableau-de-bord#mini-pos",
        feature: "dashboard",
        correspondanceParChemin: false,
      },
    ],
  },
  {
    id: "ventes",
    label: "Ventes & facturation",
    entrees: [
      {
        id: "point-de-vente",
        label: "Point de vente",
        icone: "pos",
        href: "/tableau-de-bord/point-de-vente",
        feature: "pos",
      },
      {
        id: "historique-ventes",
        label: "Historique des ventes",
        icone: "historique",
        href: "/tableau-de-bord/historique-ventes",
        feature: "pos",
      },
      {
        id: "devis",
        label: "Devis",
        icone: "rapport",
        href: "/tableau-de-bord/devis",
        feature: "quotes",
      },
      {
        id: "facturation",
        label: "Facturation",
        icone: "rapport",
        href: "/tableau-de-bord/facturation",
        feature: "invoices",
        aliasActifs: ["Comptabilité"],
      },
    ],
  },
  {
    id: "stock-achats",
    label: "Stock & achats",
    entrees: [
      {
        id: "stock",
        label: "Stock",
        icone: "carton",
        href: "/tableau-de-bord/stock",
        feature: "stock",
      },
      {
        id: "catalogue",
        label: "Catalogue",
        icone: "carton",
        href: "/tableau-de-bord/catalogue",
        feature: "catalogue",
      },
      {
        id: "pneumatiques",
        label: "Pneumatiques",
        icone: "resistance",
        href: "/tableau-de-bord/pneumatiques",
        feature: "tires",
      },
      {
        id: "fournisseurs",
        label: "Fournisseurs & Achats",
        icone: "client",
        href: "/tableau-de-bord/fournisseurs",
        feature: "suppliers",
        prefixes: ["/tableau-de-bord/achats"],
      },
      {
        id: "demandes-achat",
        label: "Demandes d’achat",
        icone: "carton",
        href: "/tableau-de-bord/demandes-achat",
        feature: "suppliers",
      },
    ],
  },
  {
    id: "clients-atelier",
    label: "Clients & atelier",
    entrees: [
      {
        id: "clients",
        label: "Clients & Véhicules",
        icone: "client",
        href: "/tableau-de-bord/clients",
        feature: "clients",
      },
      {
        id: "vehicules",
        label: "Véhicules",
        icone: "voiture",
        href: "/tableau-de-bord/vehicules",
        feature: "vehicles",
      },
      {
        id: "atelier",
        label: "Atelier & Interventions",
        icone: "cle",
        href: "/tableau-de-bord/atelier",
        feature: "workshop",
        aliasActifs: ["Interventions"],
        prefixes: ["/tableau-de-bord/interventions"],
      },
      {
        id: "planning",
        label: "Planning & Rendez-vous",
        icone: "planning",
        href: "/tableau-de-bord/planning",
        feature: "appointments",
      },
    ],
  },
  {
    id: "cheques-caisse",
    label: "Chèques & caisse",
    entrees: [
      {
        id: "cheques",
        label: "Chèques",
        icone: "ca",
        href: "/tableau-de-bord/cheques",
        feature: "cheques",
      },
      {
        id: "caisse",
        label: "Caisse & Trésorerie",
        icone: "ca",
        href: "/tableau-de-bord/caisse",
        feature: "dashboard",
      },
      {
        id: "creances",
        label: "Créances",
        icone: "benefice",
        href: "/tableau-de-bord/creances",
        feature: "reports_finance",
      },
    ],
  },
  {
    id: "rapports-pilotage",
    label: "Rapports & pilotage",
    entrees: [
      {
        id: "rapports",
        label: "Rapports & Analyses",
        icone: "rapport",
        href: "/tableau-de-bord/rapports",
        feature: "reports_basic",
      },
      {
        id: "assistant",
        label: "Communication IA",
        icone: "plus",
        href: "/tableau-de-bord/assistant",
        feature: "ai",
      },
      {
        id: "support",
        label: "Support",
        icone: "cloche",
        href: "/tableau-de-bord/support",
        feature: "support",
      },
      {
        id: "notifications",
        label: "Notifications",
        icone: "cloche",
        href: "/tableau-de-bord/notifications",
        feature: "alerts",
      },
    ],
  },
  {
    id: "equipe-permissions",
    label: "Équipe & permissions",
    entrees: [
      {
        id: "employes",
        label: "Employés & RH",
        icone: "profil",
        href: "/tableau-de-bord/employes",
        feature: "employees",
      },
      {
        id: "permissions",
        label: "Permissions",
        icone: "cle",
        href: "/tableau-de-bord/permissions",
        feature: "advanced_permissions",
      },
      {
        id: "comptes",
        label: "Comptes & utilisateurs",
        icone: "users",
        href: "/tableau-de-bord/comptes",
        feature: "dashboard",
      },
      {
        id: "import-export",
        label: "Import / Export",
        icone: "scanner",
        href: "/tableau-de-bord/import-export",
        feature: "excel",
      },
      {
        id: "stockage",
        label: "Stockage fichiers",
        icone: "carton",
        href: "/tableau-de-bord/stockage",
        feature: "dashboard",
      },
    ],
  },
  {
    id: "abonnement-parametres",
    label: "Abonnement & paramètres",
    entrees: [
      {
        id: "mon-abonnement",
        label: "Mon abonnement",
        icone: "ca",
        href: "/tableau-de-bord/souscription",
        feature: "dashboard",
      },
      {
        id: "parametres",
        label: "Paramètres",
        icone: "plus",
        href: "/tableau-de-bord/parametres",
        feature: "dashboard",
      },
    ],
  },
];

/* ------------------------------------------------------------------ */
/* Espace Employé — missions réelles de l'atelier                      */
/* ------------------------------------------------------------------ */

export const EMPLOYE_NAV_GROUPES: GroupeNavigationEmploye[] = [
  {
    id: "atelier",
    label: "Mon atelier",
    entrees: [
      {
        id: "employe-accueil",
        label: "Accueil",
        href: "/employe/",
        icone: "dashboard",
      },
      {
        id: "employe-interventions",
        label: "Interventions",
        href: "/employe/interventions/",
        icone: "rapport",
        prefixes: ["/employe/interventions/detail"],
      },
      {
        id: "employe-nouvelle",
        label: "Nouvelle intervention",
        href: "/employe/interventions/nouvelle/",
        icone: "plus",
      },
      {
        id: "employe-historique",
        label: "Historique",
        href: "/employe/interventions/?filter=transmise",
        icone: "historique",
        aliasActifs: ["Historique"],
        correspondanceParChemin: false,
      },
    ],
  },
  {
    id: "outils",
    label: "Outils atelier",
    entrees: [
      {
        id: "employe-scanner",
        label: "Scanner",
        href: "/employe/scanner/",
        icone: "barcode",
      },
      {
        id: "employe-demandes",
        label: "Demandes d'achat",
        href: "/employe/demandes-achat/",
        icone: "carton",
        aliasActifs: ["Demandes d’achat"],
      },
      {
        id: "employe-pointage",
        label: "Pointage",
        href: "/employe/plus/",
        icone: "pointage",
      },
      {
        id: "employe-profil",
        label: "Profil",
        href: "/employe/#profil",
        icone: "profil",
        aliasActifs: ["Profil"],
        correspondanceParChemin: false,
      },
    ],
  },
];

/* ------------------------------------------------------------------ */
/* Espace Super Admin — pilotage SaaS, identité dédiée                 */
/* ------------------------------------------------------------------ */

export const SUPER_ADMIN_NAV_GROUPES: GroupeNavigationSuperAdmin[] = [
  {
    id: "dashboard-global",
    label: "Dashboard global",
    entrees: [
      {
        id: "vue-generale",
        label: "Vue générale",
        href: "/super-admin/",
        icone: "dashboard",
        description: "Tableau de bord global du SaaS : abonnés, abonnements, alertes, santé.",
      },
    ],
  },
  {
    id: "etablissements",
    label: "Établissements",
    entrees: [
      {
        id: "abonnes",
        label: "Abonnés professionnels",
        href: "/super-admin/entreprises/",
        icone: "building",
        description: "Garages abonnés, fiches détaillées, création, activation, suspension.",
        prefixes: [
          "/super-admin/garages",
          "/super-admin/onboarding",
          "/super-admin/pre-achats",
        ],
      },
      {
        id: "crm",
        label: "CRM commercial",
        href: "/super-admin/crm/",
        icone: "target",
        description: "Prospects, suivi commercial, opportunités, historique et conversion.",
      },
    ],
  },
  {
    id: "abonnements-forfaits",
    label: "Abonnements & forfaits",
    entrees: [
      {
        id: "plans",
        label: "Abonnements & formules",
        href: "/super-admin/plans/",
        icone: "layers",
        description: "Formules, prix, durées, modules, limites, cycle de vie des abonnements.",
        prefixes: ["/super-admin/abonnements"],
      },
      {
        id: "souscription",
        label: "Souscription de forfait",
        href: "/super-admin/souscription/",
        icone: "sub",
        description: "Création et modification d'abonnements, durée payante, essai et personnalisation des packs.",
      },
    ],
  },
  {
    id: "utilisateurs-permissions",
    label: "Utilisateurs & permissions",
    entrees: [
      {
        id: "utilisateurs",
        label: "Utilisateurs",
        href: "/super-admin/managers/",
        icone: "users",
        description: "Managers et utilisateurs professionnels, rôles, accès, activation.",
        prefixes: ["/super-admin/employes", "/super-admin/invitations"],
      },
      {
        id: "securite",
        label: "Sécurité & permissions",
        href: "/super-admin/roles/",
        icone: "shield",
        description: "Rôles, permissions, RLS, isolation multi-tenant et opérations sensibles.",
      },
    ],
  },
  {
    id: "administration-supervision",
    label: "Administration & supervision",
    entrees: [
      {
        id: "finance",
        label: "Finance & facturation",
        href: "/super-admin/paiements/",
        icone: "card",
        description: "Facturation SaaS, estimations, montants dus et état réel des paiements.",
      },
      {
        id: "support",
        label: "Support & assistance",
        href: "/super-admin/support/",
        icone: "life",
        description: "Tickets, priorités, statuts, attribution, échanges et suivi.",
      },
      {
        id: "integrations",
        label: "Intégrations & API",
        href: "/super-admin/integrations/",
        icone: "chat",
        description: "Inventaire des services, état réel, WhatsApp, Chatbot, webhooks et journaux.",
      },
      {
        id: "communications",
        label: "Communications",
        href: "/super-admin/communications/",
        icone: "whatsapp",
        description: "Modèles d'e-mail et WhatsApp, prévisualisation, suivi des envois.",
      },
      {
        id: "audit",
        label: "Journal d'activité",
        href: "/super-admin/audit/",
        icone: "scroll",
        description: "Actions, acteurs, établissements, horodatage, recherche et export.",
      },
    ],
  },
  {
    id: "parametres-globaux",
    label: "Paramètres globaux",
    entrees: [
      {
        id: "parametres",
        label: "Système & paramètres",
        href: "/super-admin/parametres/",
        icone: "gear",
        description: "Paramètres plateforme, santé, sauvegardes, rapports et configuration.",
        prefixes: ["/super-admin/sauvegarde", "/super-admin/rapports"],
      },
    ],
  },
  {
    id: "acces-directs",
    label: "Accès directs",
    entrees: [
      {
        id: "whatsapp",
        label: "WhatsApp Business",
        href: "/super-admin/whatsapp/",
        icone: "whatsapp",
        description: "Configuration, envois, historique",
        ariaLabel: "WhatsApp Business",
      },
      {
        id: "chatbot",
        label: "Chatbot IA",
        href: "/super-admin/chatbot/",
        icone: "ia",
        description: "Etat du service, suivi",
        ariaLabel: "Chatbot IA",
      },
    ],
  },
];

/* ------------------------------------------------------------------ */
/* Helpers purs (testables sans navigateur)                            */
/* ------------------------------------------------------------------ */

function normaliserChemin(url: string): string {
  const sansQuery = url.split(/[?#]/)[0] ?? "";
  if (sansQuery.length > 1) return sansQuery.replace(/\/+$/, "");
  return sansQuery;
}

const RACINES_EXACTES = new Set([
  "/tableau-de-bord",
  "/super-admin",
  "/employe",
  "/",
]);

/**
 * Détermine si une entrée est la page active.
 * `actif` (libellé passé historiquement par les pages) reste prioritaire pour
 * les entrées à hash/query, puis le chemin d'URL est comparé aux préfixes.
 */
export function estEntreeActive(
  entree: EntreePourActivation,
  pathname: string,
  actif?: string,
): boolean {
  const alias = entree.aliasActifs ?? [];
  const label = entree.label;
  const correspondActif =
    Boolean(actif) &&
    ((label !== undefined && actif === label) || alias.includes(actif as string));

  if (entree.href.includes("#") || entree.correspondanceParChemin === false) {
    return correspondActif;
  }
  if (correspondActif) return true;

  const ici = normaliserChemin(pathname || "");
  const chemin = normaliserChemin(entree.href);
  if (ici === chemin) return true;
  if (RACINES_EXACTES.has(chemin)) return false;
  if (ici.startsWith(`${chemin}/`)) return true;

  return (entree.prefixes ?? []).some((prefixe) => {
    const p = normaliserChemin(prefixe);
    return ici === p || ici.startsWith(`${p}/`);
  });
}

/** Filtre les groupes Pro selon les droits effectifs (forfait + permissions). */
export function filtrerGroupesNavigation(
  groupes: GroupeNavigation[],
  autorise: (feature: FeatureKey) => boolean,
): GroupeNavigation[] {
  return groupes
    .map((groupe) => ({
      ...groupe,
      entrees: groupe.entrees.filter((entree) => autorise(entree.feature)),
    }))
    .filter((groupe) => groupe.entrees.length > 0);
}

/** Toutes les entrées Pro à plat (utilitaire de tests / diagnostics). */
export function entreesPro(): EntreeNavigation[] {
  return PRO_NAV_GROUPES.flatMap((groupe) => groupe.entrees);
}
