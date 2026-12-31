import { describe, expect, it } from "vitest";
import {
  EMPLOYE_NAV_GROUPES,
  PRO_NAV_GROUPES,
  SUPER_ADMIN_NAV_GROUPES,
  entreesPro,
  estEntreeActive,
  filtrerGroupesNavigation,
} from "./navigation-mega-pro";
import type { FeatureKey } from "./features";

describe("Navigation mégapro — Pro", () => {
  it("conserve les 29 entrées historiques, uniques, avec des libellés et destinations exacts", () => {
    const entrees = entreesPro();
    expect(entrees).toHaveLength(29);
    expect(new Set(entrees.map((e) => e.id)).size).toBe(29);
    expect(new Set(entrees.map((e) => e.href)).size).toBe(29);

    const libelles = entrees.map((e) => e.label).sort();
    for (const attendu of [
      "Tableau de bord",
      "Mini-POS",
      "Atelier & Interventions",
      "Clients & Véhicules",
      "Point de vente",
      "Véhicules",
      "Historique des ventes",
      "Catalogue",
      "Stock",
      "Stockage fichiers",
      "Pneumatiques",
      "Fournisseurs & Achats",
      "Demandes d’achat",
      "Caisse & Trésorerie",
      "Chèques",
      "Créances",
      "Devis",
      "Facturation",
      "Employés & RH",
      "Planning & Rendez-vous",
      "Rapports & Analyses",
      "Communication IA",
      "Permissions",
      "Import / Export",
      "Support",
      "Notifications",
      "Mon abonnement",
      "Paramètres",
      "Comptes & utilisateurs",
    ]) {
      expect(libelles).toContain(attendu);
    }
  });

  it("regroupe les entrées dans les 6 groupes prescrits, sans liste vide", () => {
    expect(PRO_NAV_GROUPES.length).toBe(6);
    expect(PRO_NAV_GROUPES.map((g) => g.id)).toEqual([
      "pilotage",
      "activite",
      "organisation",
      "finances",
      "analyse",
      "configuration",
    ]);
    const ids = PRO_NAV_GROUPES.flatMap((g) => g.entrees.map((e) => e.id));
    expect(ids).toHaveLength(29);
    expect(new Set(PRO_NAV_GROUPES.map((g) => g.id)).size).toBe(PRO_NAV_GROUPES.length);
  });

  it("place Tableau de bord en 1er et Point de vente en 2e position", () => {
    const ids = PRO_NAV_GROUPES.flatMap((g) => g.entrees.map((e) => e.id));
    expect(ids[0]).toBe("tableau-de-bord");
    expect(ids[1]).toBe("point-de-vente");
  });

  it("filtre par forfait / permissions et supprime les groupes devenus vides", () => {
    const aucun: FeatureKey[] = [];
    expect(filtrerGroupesNavigation(PRO_NAV_GROUPES, (f) => aucun.includes(f))).toEqual([]);

    const base: FeatureKey[] = ["dashboard", "clients", "stock"];
    const groupes = filtrerGroupesNavigation(PRO_NAV_GROUPES, (f) => base.includes(f));
    expect(groupes.every((g) => g.entrees.length > 0)).toBe(true);
    expect(groupes.flatMap((g) => g.entrees.map((e) => e.label))).toEqual([
      "Tableau de bord",
      "Mini-POS",
      "Stock",
      "Clients & Véhicules",
      "Caisse & Trésorerie",
      "Paramètres",
      "Comptes & utilisateurs",
      "Mon abonnement",
      "Stockage fichiers",
    ]);
  });

  it("détermine l'entrée active par libellé, alias, chemin et préfixes", () => {
    const parLabel = PRO_NAV_GROUPES.flatMap((g) => g.entrees);
    const stock = parLabel.find((e) => e.label === "Stock")!;
    const pos = parLabel.find((e) => e.label === "Point de vente")!;
    const dashboard = parLabel.find((e) => e.label === "Tableau de bord")!;
    const facturation = parLabel.find((e) => e.label === "Facturation")!;
    const achats = parLabel.find((e) => e.label === "Fournisseurs & Achats")!;
    const miniPos = parLabel.find((e) => e.label === "Mini-POS")!;

    expect(estEntreeActive(stock, "/tableau-de-bord/stock", "Stock")).toBe(true);
    expect(estEntreeActive(stock, "/tableau-de-bord/stock/sous-page", undefined)).toBe(true);
    expect(estEntreeActive(pos, "/tableau-de-bord/point-de-vente", "Point de vente")).toBe(true);
    expect(estEntreeActive(dashboard, "/tableau-de-bord", "Tableau de bord")).toBe(true);
    // Le tableau de bord ne s'active pas sur ses sous-pages.
    expect(estEntreeActive(dashboard, "/tableau-de-bord/stock", undefined)).toBe(false);
    expect(estEntreeActive(facturation, "/tableau-de-bord/facturation", "Comptabilité")).toBe(true);
    expect(estEntreeActive(achats, "/tableau-de-bord/achats", undefined)).toBe(true);
    expect(estEntreeActive(miniPos, "/tableau-de-bord", "Tableau de bord")).toBe(false);
    expect(estEntreeActive(miniPos, "/tableau-de-bord", "Mini-POS")).toBe(true);
  });
});

describe("Navigation mégapro — Employé", () => {
  it("couvre les missions réelles de l'atelier sans recopier le menu Manager", () => {
    const entrees = EMPLOYE_NAV_GROUPES.flatMap((g) => g.entrees);
    expect(entrees.map((e) => e.label)).toEqual([
      "Accueil",
      "Interventions",
      "Nouvelle intervention",
      "Historique",
      "Scanner",
      "Demandes d'achat",
      "Pointage",
      "Profil",
    ]);
    expect(entrees.some((e) => e.href.startsWith("/tableau-de-bord"))).toBe(false);
    expect(entrees.every((e) => e.href.startsWith("/employe/"))).toBe(true);
  });

  it("active les entrées Employé correctement", () => {
    const entrees = EMPLOYE_NAV_GROUPES.flatMap((g) => g.entrees);
    const accueil = entrees.find((e) => e.label === "Accueil")!;
    const interventions = entrees.find((e) => e.label === "Interventions")!;
    const historique = entrees.find((e) => e.label === "Historique")!;
    expect(estEntreeActive(accueil, "/employe/", "Accueil")).toBe(true);
    expect(estEntreeActive(accueil, "/employe/interventions/", "Interventions")).toBe(false);
    expect(estEntreeActive(interventions, "/employe/interventions/", "Interventions")).toBe(true);
    expect(
      estEntreeActive(interventions, "/employe/interventions/detail/", undefined),
    ).toBe(true);
    expect(estEntreeActive(historique, "/employe/interventions/", "Historique")).toBe(true);
    expect(estEntreeActive(historique, "/employe/interventions/", "Interventions")).toBe(false);
  });
});

describe("Navigation mégapro — Super Admin", () => {
  it("conserve les 13 rubriques + 2 accès directs dans des groupes dédiés", () => {
    const entrees = SUPER_ADMIN_NAV_GROUPES.flatMap((g) => g.entrees);
    expect(entrees).toHaveLength(15);
    for (const label of [
      "Vue générale",
      "Abonnés professionnels",
      "Utilisateurs",
      "Abonnements & formules",
      "Souscription de forfait",
      "CRM commercial",
      "Finance & facturation",
      "Support & assistance",
      "Intégrations & API",
      "Communications",
      "Sécurité & permissions",
      "Journal d'activité",
      "Système & paramètres",
      "WhatsApp Business",
      "Chatbot IA",
    ]) {
      expect(entrees.map((e) => e.label)).toContain(label);
    }
    expect(new Set(entrees.map((e) => e.id)).size).toBe(15);
    expect(SUPER_ADMIN_NAV_GROUPES.map((g) => g.label)).toEqual([
      "Supervision",
      "Gestion de la plateforme",
      "Développement commercial",
      "Finance",
      "Services",
      "Sécurité et administration",
    ]);
  });

  it("active les rubriques Super Admin sur leurs routes et sous-routes", () => {
    const entrees = SUPER_ADMIN_NAV_GROUPES.flatMap((g) => g.entrees);
    const vue = entrees.find((e) => e.id === "vue-generale")!;
    const abonnes = entrees.find((e) => e.id === "abonnes")!;
    const plans = entrees.find((e) => e.id === "plans")!;
    const utilisateurs = entrees.find((e) => e.id === "utilisateurs")!;
    const parametres = entrees.find((e) => e.id === "parametres")!;
    const whatsapp = entrees.find((e) => e.id === "whatsapp")!;
    const chatbot = entrees.find((e) => e.id === "chatbot")!;

    expect(estEntreeActive(vue, "/super-admin/")).toBe(true);
    expect(estEntreeActive(vue, "/super-admin/entreprises/")).toBe(false);
    expect(estEntreeActive(abonnes, "/super-admin/entreprises/")).toBe(true);
    expect(estEntreeActive(abonnes, "/super-admin/garages/")).toBe(true);
    expect(estEntreeActive(plans, "/super-admin/abonnements/")).toBe(true);
    expect(estEntreeActive(utilisateurs, "/super-admin/employes/")).toBe(true);
    expect(estEntreeActive(utilisateurs, "/super-admin/invitations/")).toBe(true);
    expect(estEntreeActive(parametres, "/super-admin/sauvegarde/")).toBe(true);
    expect(estEntreeActive(parametres, "/super-admin/rapports/")).toBe(true);
    expect(estEntreeActive(whatsapp, "/super-admin/whatsapp/")).toBe(true);
    expect(estEntreeActive(chatbot, "/super-admin/chatbot/")).toBe(true);
  });
});
