import type { FixtureRole } from './responsive-fixtures';

export type GlobalRoute = {
  path: string;
  role: FixtureRole;
  label: string;
  expectedText?: string;
};

export const GLOBAL_WIDTHS = [
  { name: 'mobile-320', width: 320, height: 568, dir: 'mobile' },
  { name: 'mobile-360', width: 360, height: 800, dir: 'mobile' },
  { name: 'mobile-375', width: 375, height: 812, dir: 'mobile' },
  { name: 'mobile-390', width: 390, height: 844, dir: 'mobile' },
  { name: 'mobile-414', width: 414, height: 896, dir: 'mobile' },
  { name: 'tablette-768', width: 768, height: 1024, dir: 'tablette' },
  { name: 'tablette-1024', width: 1024, height: 768, dir: 'tablette' },
  { name: 'ordinateur-1440', width: 1440, height: 900, dir: 'ordinateur' },
] as const;

export const GLOBAL_ROUTES: GlobalRoute[] = [
  // ---------------- Manager ----------------
  { path: '/tableau-de-bord/', role: 'manager', label: 'manager-dashboard', expectedText: 'Évolution Financière' },
  { path: '/tableau-de-bord/achats/', role: 'manager', label: 'manager-achats', expectedText: 'Commandes, réceptions et dettes' },
  { path: '/tableau-de-bord/assistant/', role: 'manager', label: 'manager-assistant', expectedText: 'Module non inclus' },
  { path: '/tableau-de-bord/atelier/', role: 'manager', label: 'manager-atelier', expectedText: 'Atelier' },
  { path: '/tableau-de-bord/caisse/', role: 'manager', label: 'manager-caisse', expectedText: 'Caisse' },
  { path: '/tableau-de-bord/catalogue/', role: 'manager', label: 'manager-catalogue', expectedText: 'Catalogue' },
  { path: '/tableau-de-bord/cheques/', role: 'manager', label: 'manager-cheques', expectedText: 'Chèques' },
  { path: '/tableau-de-bord/clients/', role: 'manager', label: 'manager-clients', expectedText: 'Youssef El Amrani' },
  { path: '/tableau-de-bord/comptes/', role: 'manager', label: 'manager-comptes', expectedText: 'Créer un compte collaborateur' },
  { path: '/tableau-de-bord/creances/', role: 'manager', label: 'manager-creances', expectedText: 'Créances' },
  { path: '/tableau-de-bord/demandes-achat/', role: 'manager', label: 'manager-demandes-achat', expectedText: 'Demandes' },
  { path: '/tableau-de-bord/devis/', role: 'manager', label: 'manager-devis', expectedText: 'Devis' },
  { path: '/tableau-de-bord/employes/', role: 'manager', label: 'manager-employes', expectedText: 'Employés' },
  { path: '/tableau-de-bord/facturation/', role: 'manager', label: 'manager-facturation', expectedText: 'Facturation' },
  { path: '/tableau-de-bord/fournisseurs/', role: 'manager', label: 'manager-fournisseurs', expectedText: 'Fournisseurs' },
  { path: '/tableau-de-bord/historique-ventes/', role: 'manager', label: 'manager-historique-ventes', expectedText: 'Historique' },
  { path: '/tableau-de-bord/import-export/', role: 'manager', label: 'manager-import-export', expectedText: 'Import' },
  { path: '/tableau-de-bord/interventions/', role: 'manager', label: 'manager-interventions', expectedText: 'Interventions' },
  { path: '/tableau-de-bord/interventions/a-encaisser/', role: 'manager', label: 'manager-a-encaisser', expectedText: 'Interventions à encaisser' },
  { path: '/tableau-de-bord/interventions/detail/?id=00000000-0000-0000-0000-000000000001', role: 'manager', label: 'manager-intervention-detail', expectedText: 'INT-2026-0001' },
  { path: '/tableau-de-bord/notifications/', role: 'manager', label: 'manager-notifications', expectedText: 'Notifications' },
  { path: '/tableau-de-bord/parametres/', role: 'manager', label: 'manager-parametres', expectedText: 'Paramètres' },
  { path: '/tableau-de-bord/parametres/compte/', role: 'manager', label: 'manager-compte', expectedText: 'Centre de personnalisation' },
  { path: '/tableau-de-bord/permissions/', role: 'manager', label: 'manager-permissions', expectedText: 'Permissions' },
  { path: '/tableau-de-bord/planning/', role: 'manager', label: 'manager-planning', expectedText: 'Planning' },
  { path: '/tableau-de-bord/pneumatiques/', role: 'manager', label: 'manager-pneumatiques', expectedText: 'Pneumatiques' },
  { path: '/tableau-de-bord/point-de-vente/', role: 'manager', label: 'manager-point-de-vente', expectedText: 'AUTO POS' },
  { path: '/tableau-de-bord/print-pro/', role: 'manager', label: 'manager-print-pro', expectedText: 'Print Pro' },
  { path: '/tableau-de-bord/rapports/', role: 'manager', label: 'manager-rapports', expectedText: 'Rapports' },
  { path: '/tableau-de-bord/scan-pro/', role: 'manager', label: 'manager-scan-pro', expectedText: 'Scan Pro' },
  { path: '/tableau-de-bord/souscription/', role: 'manager', label: 'manager-souscription', expectedText: 'Or' },
  { path: '/tableau-de-bord/stock/', role: 'manager', label: 'manager-stock', expectedText: 'Filtre à huile MANN' },
  { path: '/tableau-de-bord/stockage/', role: 'manager', label: 'manager-stockage', expectedText: 'facture-test.pdf' },
  { path: '/tableau-de-bord/support/', role: 'manager', label: 'manager-support', expectedText: 'Support' },
  { path: '/tableau-de-bord/vehicules/', role: 'manager', label: 'manager-vehicules', expectedText: '12345-A-1' },
  { path: '/tableau-de-bord/whatsapp/', role: 'manager', label: 'manager-whatsapp', expectedText: 'WhatsApp' },

  // ---------------- Employé ----------------
  { path: '/employe/', role: 'employee', label: 'employe-accueil', expectedText: 'INT-2026-0001' },
  { path: '/employe/interventions/', role: 'employee', label: 'employe-interventions', expectedText: 'INT-2026-0001' },
  { path: '/employe/interventions/nouvelle/', role: 'employee', label: 'employe-nouvelle-intervention', expectedText: 'Fiche de prise en charge structurée' },
  { path: '/employe/interventions/detail/?id=00000000-0000-0000-0000-000000000001', role: 'employee', label: 'employe-intervention-detail', expectedText: 'INT-2026-0001' },
  { path: '/employe/scanner/', role: 'employee', label: 'employe-scanner', expectedText: 'Scanner produit' },
  { path: '/employe/plus/', role: 'employee', label: 'employe-plus', expectedText: 'Sessions du jour' },
  { path: '/employe/demandes-achat/', role: 'employee', label: 'employe-demandes-achat', expectedText: 'Demandes' },

  // ---------------- Super Admin ----------------
  { path: '/super-admin/', role: 'saas_admin', label: 'sa-dashboard', expectedText: 'Répartition des forfaits' },
  { path: '/super-admin/abonnements/', role: 'saas_admin', label: 'sa-abonnements', expectedText: 'Liste réelle des abonnements' },
  { path: '/super-admin/audit/', role: 'saas_admin', label: 'sa-audit', expectedText: 'update_subscription' },
  { path: '/super-admin/chatbot/', role: 'saas_admin', label: 'sa-chatbot', expectedText: 'Chatbot IA' },
  { path: '/super-admin/communications/', role: 'saas_admin', label: 'sa-communications', expectedText: 'Prévisualisez les modèles d\'e-mail' },
  { path: '/super-admin/crm/', role: 'saas_admin', label: 'sa-crm', expectedText: 'CRM commercial' },
  { path: '/super-admin/employes/', role: 'saas_admin', label: 'sa-employes', expectedText: 'Ahmed Tazi' },
  { path: '/super-admin/entreprises/', role: 'saas_admin', label: 'sa-entreprises', expectedText: 'Atelier Centre' },
  { path: '/super-admin/garages/', role: 'saas_admin', label: 'sa-garages', expectedText: 'Garages & établissements' },
  { path: '/super-admin/integrations/', role: 'saas_admin', label: 'sa-integrations', expectedText: 'WhatsApp' },
  { path: '/super-admin/invitations/', role: 'saas_admin', label: 'sa-invitations', expectedText: 'Invitations' },
  { path: '/super-admin/managers/', role: 'saas_admin', label: 'sa-managers', expectedText: 'Manager Test' },
  { path: '/super-admin/onboarding/', role: 'saas_admin', label: 'sa-onboarding', expectedText: 'Identification' },
  { path: '/super-admin/paiements/', role: 'saas_admin', label: 'sa-paiements', expectedText: 'Paiements SaaS' },
  { path: '/super-admin/parametres/', role: 'saas_admin', label: 'sa-parametres', expectedText: 'Paramètres système' },
  { path: '/super-admin/parametres/themes/', role: 'saas_admin', label: 'sa-themes', expectedText: 'Personnalisation des thèmes' },
  { path: '/super-admin/plans/', role: 'saas_admin', label: 'sa-plans', expectedText: 'Plans & fonctionnalités' },
  { path: '/super-admin/pre-achats/', role: 'saas_admin', label: 'sa-pre-achats', expectedText: 'Pré-achats' },
  { path: '/super-admin/rapports/', role: 'saas_admin', label: 'sa-rapports', expectedText: 'Rapports & analyses' },
  { path: '/super-admin/roles/', role: 'saas_admin', label: 'sa-roles', expectedText: 'Stock avancé' },
  { path: '/super-admin/sauvegarde/', role: 'saas_admin', label: 'sa-sauvegarde', expectedText: 'Sauvegarde & export' },
  { path: '/super-admin/souscription/', role: 'saas_admin', label: 'sa-souscription', expectedText: 'Souscription de forfait' },
  { path: '/super-admin/support/', role: 'saas_admin', label: 'sa-support', expectedText: 'Support & assistance' },
  { path: '/super-admin/whatsapp/', role: 'saas_admin', label: 'sa-whatsapp', expectedText: 'WhatsApp Business' },
];

export function routesParRole(role: FixtureRole) {
  return GLOBAL_ROUTES.filter((r) => r.role === role);
}

export const ROLE_DIR: Record<FixtureRole, string> = {
  manager: 'manager',
  employee: 'employe',
  saas_admin: 'super-admin',
};
