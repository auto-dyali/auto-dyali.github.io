import { test, expect, type Page } from '@playwright/test';
import { installSupabaseMocks, type MockRole } from './mock-supabase';

/**
 * AUTO DYALI — Menus latéraux mégapro (Pro / Employé / Super Admin).
 *
 * 100 % LOCAL et MOCKÉ : aucune requête réelle Supabase, aucune écriture
 * distante. Vérifie modes développé/réduit, préférence « Réduire après
 * sélection » (opt-in, desktop uniquement), persistance, groupes repliables,
 * infobulles, clavier, page active, responsive desktop/tablette/mobile et
 * non-régression POS.
 */

const FEATURES_COMPLETES = [
  'dashboard', 'clients', 'vehicles', 'catalogue', 'stock', 'pos', 'invoices',
  'quotes', 'suppliers', 'reports_basic', 'stock_advanced', 'purchasing',
  'employees', 'workshop', 'appointments', 'tires', 'barcode', 'excel',
  'reports_finance', 'cheques', 'alerts', 'crm', 'ai', 'automation',
  'analytics', 'multisite', 'whatsapp', 'custom_reports',
  'advanced_permissions', 'advanced_suppliers', 'support',
];

const EVIDENCE = 'tests/e2e/evidence/menus-mega-pro';

async function connecter(page: Page, role: MockRole, opts?: { complet?: boolean }) {
  await installSupabaseMocks(page, { role, loginOk: true, profileRole: role });
  if (opts?.complet) {
    await page.route('**/rest/v1/rpc/my_features**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(FEATURES_COMPLETES.map((feature_key) => ({ feature_key, enabled: true }))),
      }));
    await page.route('**/rest/v1/rpc/my_plan**', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify('gold') }));
  }
  await page.goto('/connexion/');
  await page.getByPlaceholder(/email/i).fill(
    role === 'saas_admin' ? 'admin@autodyali.test' : 'user@test.local',
  );
  await page.getByPlaceholder(/mot de passe/i).fill('password123');
  await page.getByRole('button', { name: /se connecter|connexion/i }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/connexion'), { timeout: 20_000 });
}

test.describe('Menu Pro (Manager)', () => {
  test('desktop : 28 entrées accessibles, groupe, actif, clavier, infobulles', async ({ page }) => {
    // Sous charge (reload + vérification de session) : timeout large.
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await connecter(page, 'manager', { complet: true });
    await page.goto('/tableau-de-bord/');
    await page.waitForTimeout(600);

    const aside = page.locator('aside').first();
    const nav = aside.locator('nav[aria-label="Navigation principale"]');
    await expect(nav).toBeVisible({ timeout: 10_000 });

    for (const libelle of [
      'Tableau de bord', 'Point de vente', 'Historique des ventes',
      'Devis', 'Facturation', 'Stock', 'Catalogue', 'Pneumatiques',
      'Fournisseurs & Achats', 'Demandes d’achat', 'Clients & Véhicules',
      'Véhicules', 'Atelier & Interventions', 'Planning & Rendez-vous',
      'Chèques', 'Caisse & Trésorerie', 'Créances', 'Rapports & Analyses',
      'Communication IA', 'Support', 'Notifications', 'Employés & RH',
      'Permissions', 'Comptes & utilisateurs', 'Import / Export',
      'Stockage fichiers', 'Mon abonnement', 'Paramètres',
    ]) {
      await expect(nav.getByRole('link', { name: libelle, exact: true }), libelle).toBeVisible();
    }
    await expect(nav.getByRole('link', { name: 'Tableau de bord', exact: true }))
      .toHaveAttribute('aria-current', 'page');
    await expect(nav.getByRole('link', { name: 'Stock', exact: true }))
      .toHaveAttribute('title', 'Stock');
    await page.screenshot({ path: `${EVIDENCE}/pro-desktop-developpe.png`, fullPage: false });

    // Groupe repliable : repli + persistance après rechargement.
    const boutonVentes = nav.getByRole('button', { name: 'Activité quotidienne' });
    await expect(boutonVentes).toHaveAttribute('aria-expanded', 'true');
    await boutonVentes.click();
    await expect(boutonVentes).toHaveAttribute('aria-expanded', 'false');
    await expect(nav.getByRole('link', { name: 'Point de vente', exact: true })).toBeHidden();
    await page.reload();
    await page.waitForTimeout(600);
    await expect(page.locator('aside').first()).toBeVisible({ timeout: 20_000 });
    const navApres = page.locator('aside').first().locator('nav[aria-label="Navigation principale"]');
    await expect(navApres.getByRole('button', { name: 'Activité quotidienne' }))
      .toHaveAttribute('aria-expanded', 'false');
    // Réouvrir pour la suite.
    await navApres.getByRole('button', { name: 'Activité quotidienne' }).click();

    // Clavier : focus + Entrée sur une entrée.
    const lienStock = navApres.getByRole('link', { name: 'Stock', exact: true });
    await lienStock.focus();
    await expect(lienStock).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/tableau-de-bord\/stock/);
    await expect(page.locator('aside').first()).toBeVisible({ timeout: 20_000 });
    await expect(navApres.getByRole('link', { name: 'Stock', exact: true }))
      .toHaveAttribute('aria-current', 'page');
  });

  test('ordre des rubriques PRO (desktop)', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await connecter(page, 'manager', { complet: true });
    await page.goto('/tableau-de-bord/');
    await page.waitForTimeout(600);

    const nav = page.locator('aside').first().locator('nav[aria-label="Navigation principale"]');
    await expect(nav).toBeVisible({ timeout: 10_000 });
    const textes = await nav.locator('a').allInnerTexts();
    const attendues = [
      'Tableau de bord', 'Point de vente', 'Atelier & Interventions', 'Stock',
      'Catalogue', 'Pneumatiques', 'Clients & Véhicules', 'Véhicules',
      'Fournisseurs & Achats', 'Demandes d’achat', 'Planning & Rendez-vous',
      'Employés & RH', 'Caisse & Trésorerie', 'Chèques', 'Créances',
      'Devis', 'Facturation', 'Rapports & Analyses', 'Historique des ventes',
      'Notifications', 'Communication IA', 'Paramètres', 'Comptes & utilisateurs',
      'Permissions', 'Mon abonnement', 'Stockage fichiers', 'Import / Export',
      'Support',
    ];
    expect(textes.map((t) => t.trim())).toEqual(attendues);
  });

  test('desktop : commande réduire/développer, réduction auto après sélection, persistance', async ({ page }) => {
    // Sous charge (reload + vérification de session) : timeout large.
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await connecter(page, 'manager', { complet: true });
    await page.goto('/tableau-de-bord/');
    await page.waitForTimeout(600);

    const aside = page.locator('aside').first();
    const nav = aside.locator('nav[aria-label="Navigation principale"]');

    // Commande explicite Réduire.
    await aside.getByRole('button', { name: 'Réduire le menu' }).click();
    await expect(aside).toHaveClass(/is-collapsed/);
    // Mode réduit : libellés masqués, infobulles (title + aria-label) présentes.
    const lienStock = nav.getByRole('link', { name: 'Stock', exact: true });
    await expect(lienStock).toHaveAttribute('title', 'Stock');
    await expect(lienStock).toHaveAttribute('aria-label', 'Stock');
    await expect(lienStock.locator('.menu-label')).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem('auto-dyali-sidebar'))).toBe('collapsed');

    // Persistance après rechargement.
    await page.reload();
    await page.waitForTimeout(600);
    await expect(page.locator('aside').first()).toBeVisible({ timeout: 20_000 });
    const asideReload = page.locator('aside').first();
    await expect(asideReload).toHaveClass(/is-collapsed/);
    await page.screenshot({ path: `${EVIDENCE}/pro-desktop-reduit.png`, fullPage: false });

    // Commande explicite Développer.
    await asideReload.getByRole('button', { name: 'Développer le menu' }).click();
    await expect(asideReload).not.toHaveClass(/is-collapsed/);
    expect(await page.evaluate(() => localStorage.getItem('auto-dyali-sidebar'))).toBe('expanded');

    // Par défaut (Toujours développé) : la sélection ne réduit pas le menu.
    await asideReload.locator('nav[aria-label="Navigation principale"]')
      .getByRole('link', { name: 'Stock', exact: true }).click();
    await expect(page).toHaveURL(/\/tableau-de-bord\/stock/);
    await expect(page.locator('aside').first()).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('aside').first()).not.toHaveClass(/is-collapsed/);

    // Avec l'option « Réduire après sélection » activée : la sélection réduit.
    await page.locator('aside').first()
      .getByRole('button', { name: /Réduire après sélection/ }).click();
    expect(await page.evaluate(() => localStorage.getItem('auto-dyali-sidebar-auto-reduce'))).toBe('1');
    await page.locator('aside').first()
      .getByRole('link', { name: 'Stock', exact: true }).click();
    await expect(page).toHaveURL(/\/tableau-de-bord\/stock/);
    await expect(page.locator('aside').first()).toHaveClass(/is-collapsed/);
    expect(await page.evaluate(() => localStorage.getItem('auto-dyali-sidebar'))).toBe('collapsed');
  });

  test('tablette / mobile : tiroir accessible, sélection referme sans casser la navigation', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await connecter(page, 'manager', { complet: true });
    await page.goto('/tableau-de-bord/');
    await page.waitForTimeout(600);

    const asideBureau = page.locator('aside').first();
    await expect(asideBureau).toBeHidden();

    // Liste mobile fixe préservée.
    await expect(page.locator('nav[aria-label="Navigation mobile"]')).toBeVisible();
    await page.getByRole('button', { name: 'Ouvrir le menu complet' }).click();
    const dialog = page.getByRole('dialog', { name: 'Menu' });
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('nav[aria-label="Navigation principale"]')).toBeVisible();
    await page.screenshot({ path: `${EVIDENCE}/pro-mobile-tiroir.png`, fullPage: false });

    // Sélection : navigation + fermeture du tiroir, pas de réduction persistée mobile.
    await dialog.getByRole('link', { name: 'Stock', exact: true }).click();
    await expect(page).toHaveURL(/\/tableau-de-bord\/stock/);
    await expect(page.getByRole('dialog', { name: 'Menu' })).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem('auto-dyali-sidebar'))).toBeNull();
  });

  test('tablette 768 : barre latérale masquée, tiroir utilisable', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 1024 });
    await connecter(page, 'manager', { complet: true });
    await page.goto('/tableau-de-bord/');
    await page.waitForTimeout(600);
    await expect(page.locator('aside').first()).toBeHidden();
    await page.getByRole('button', { name: 'Ouvrir le menu', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Menu' })).toBeVisible();
    await page.screenshot({ path: `${EVIDENCE}/pro-tablette-tiroir.png`, fullPage: false });
  });

  test('non-régression POS : le point de vente conserve son écran sans PageNavPremium', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await connecter(page, 'manager', { complet: true });
    await page.goto('/tableau-de-bord/point-de-vente/');
    await page.waitForTimeout(800);
    await expect(page.locator('.ad-nav-premium')).toHaveCount(0);
    // Le menu latéral principal reste présent avec l'entrée POS active.
    const nav = page.locator('aside').first().locator('nav[aria-label="Navigation principale"]');
    await expect(nav.getByRole('link', { name: 'Point de vente', exact: true }))
      .toHaveAttribute('aria-current', 'page');
  });

  test('permissions : un forfait limité masque les modules non autorisés', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await connecter(page, 'manager', { complet: false });
    await page.goto('/tableau-de-bord/');
    await page.waitForTimeout(700);
    const nav = page.locator('aside').first().locator('nav[aria-label="Navigation principale"]');
    await expect(nav.getByRole('link', { name: 'Tableau de bord', exact: true })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Clients & Véhicules', exact: true })).toBeVisible();
    // Base du forfait (fallback sans RPC) : modules premium/gold absents.
    await expect(nav.getByRole('link', { name: 'Chèques', exact: true })).toHaveCount(0);
    await expect(nav.getByRole('link', { name: 'Permissions', exact: true })).toHaveCount(0);
    await expect(nav.getByRole('link', { name: 'Employés & RH', exact: true })).toHaveCount(0);
    await expect(nav.getByRole('link', { name: 'Pneumatiques', exact: true })).toHaveCount(0);
    await expect(nav.getByRole('link', { name: 'Communication IA', exact: true })).toHaveCount(0);
  });
});

test.describe('Menu Employé', () => {
  test('desktop : navigation unique, groupes, réduction persistée, clavier', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await connecter(page, 'employee');
    await page.goto('/employe/');
    await page.waitForTimeout(900);

    const nav = page.locator('nav[aria-label="Navigation Employé"]');
    await expect(nav).toBeVisible({ timeout: 10_000 });
    for (const libelle of [
      'Accueil', 'Interventions', 'Nouvelle intervention', 'Historique',
      'Scanner', "Demandes d'achat", 'Pointage', 'Profil',
    ]) {
      await expect(nav.getByRole('link', { name: libelle, exact: true }), libelle).toBeVisible();
    }
    await expect(nav.getByRole('button', { name: 'Déconnexion' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Accueil', exact: true }))
      .toHaveAttribute('aria-current', 'page');

    // Aucune recopie du menu Manager.
    await expect(nav.getByRole('link', { name: 'Point de vente', exact: true })).toHaveCount(0);

    // Groupe repliable + persistance.
    const groupeOutils = nav.getByRole('button', { name: 'Activité quotidienne' });
    await groupeOutils.click();
    await expect(nav.getByRole('link', { name: 'Scanner', exact: true })).toBeHidden();
    // Cible tactile ≥ 44 px sur les liens visibles.
    const hauteurs = await page.locator('.iv-navlink').evaluateAll(
      (els) => els.map((el) => el.getBoundingClientRect().height),
    );
    expect(Math.min(...hauteurs)).toBeGreaterThanOrEqual(44);

    // Réduction + persistance.
    const aside = page.locator('aside[aria-label="Menu Employé"]');
    await aside.getByRole('button', { name: 'Réduire le menu' }).click();
    await expect(aside).toHaveClass(/is-collapsed/);
    expect(await page.evaluate(() => localStorage.getItem('auto-dyali-employe-sidebar'))).toBe('collapsed');
    await page.reload();
    await page.waitForTimeout(700);
    const asideReload = page.locator('aside[aria-label="Menu Employé"]');
    await expect(asideReload).toHaveClass(/is-collapsed/);
    await page.screenshot({ path: `${EVIDENCE}/employe-desktop.png`, fullPage: false });

    await asideReload.getByRole('button', { name: 'Développer le menu' }).click();
    await expect(asideReload).not.toHaveClass(/is-collapsed/);

    // Clavier : Entrée sur Scanner.
    await nav.getByRole('button', { name: 'Activité quotidienne' }).click();
    const lienScanner = nav.getByRole('link', { name: 'Scanner', exact: true });
    await lienScanner.focus();
    await expect(lienScanner).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/employe\/scanner/);
  });

  test('mobile : tiroir Employé avec toutes les missions, sélection referme', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await connecter(page, 'employee');
    await page.goto('/employe/interventions/');
    await page.waitForTimeout(800);

    await expect(page.locator('aside[aria-label="Menu Employé"]')).toBeHidden();
    await page.getByRole('button', { name: 'Ouvrir le menu', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Menu Employé' });
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('nav[aria-label="Navigation Employé"]')).toBeVisible();
    await page.screenshot({ path: `${EVIDENCE}/employe-mobile-tiroir.png`, fullPage: false });

    await dialog.getByRole('link', { name: 'Interventions', exact: true }).click();
    await expect(page).toHaveURL(/\/employe\/interventions/);
    await expect(page.getByRole('dialog', { name: 'Menu Employé' })).toHaveCount(0);
  });

  test('tablette 768 : barre latérale masquée, tiroir Employé utilisable', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 1024 });
    await connecter(page, 'employee');
    await page.goto('/employe/');
    await page.waitForTimeout(600);

    await expect(page.locator('aside[aria-label="Menu Employé"]')).toBeHidden();
    await page.getByRole('button', { name: 'Ouvrir le menu', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Menu Employé' });
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('nav[aria-label="Navigation Employé"]')).toBeVisible();
    await page.screenshot({ path: `${EVIDENCE}/employe-tablette-tiroir.png`, fullPage: false });

    // Sélection referme le tiroir.
    await dialog.getByRole('link', { name: 'Accueil', exact: true }).click();
    await expect(page).toHaveURL(/\/employe\//);
    await expect(page.getByRole('dialog', { name: 'Menu Employé' })).toHaveCount(0);
  });
});

test.describe('Menu Super Admin', () => {
  test('desktop : identité dédiée, groupes, 13 rubriques + 1 accès Services (Chatbot IA)', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await connecter(page, 'saas_admin');
    await page.goto('/super-admin/');
    await page.waitForTimeout(800);

    const aside = page.locator('aside#menu-super-admin');
    await expect(aside).toBeVisible({ timeout: 10_000 });
    await expect(aside).toHaveAttribute('aria-label', 'Navigation Super Admin');
    await expect(page.locator('aside')).toHaveCount(1);

    const nav = aside.locator('nav');
    for (const libelle of [
      'Vue générale', 'Abonnés professionnels', 'Utilisateurs',
      'Abonnements & formules', 'Souscription de forfait', 'CRM commercial',
      'Finance & facturation', 'Support & assistance', 'Intégrations & API',
      'Communications', 'Sécurité & permissions', "Journal d'activité",
      'Système & paramètres', 'Chatbot IA',
    ]) {
      await expect(nav.getByRole('link', { name: new RegExp(libelle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) }).first(), libelle).toBeVisible();
    }
    // WhatsApp : absent du menu latéral, présent dans le header (et sur la
    // page d'accueil, via la carte d'accès directs).
    await expect(nav.getByRole('link', { name: 'WhatsApp Business', exact: true })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'WhatsApp Business', exact: true }).first()).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Chatbot IA', exact: true })).toHaveCount(1);

    // Identité SaaS Control Center et groupe actif.
    await expect(page.locator('header').getByText('SaaS Control Center')).toBeVisible();
    await expect(nav.getByRole('link', { name: /Vue générale/ }).first())
      .toHaveAttribute('aria-current', 'page');
    await expect(nav.locator('.ad-sa-groupe__titre--actif')).toContainText('Supervision');

    await page.screenshot({ path: `${EVIDENCE}/super-admin-desktop.png`, fullPage: false });
  });

  test('desktop : groupe repliable, mode compact persistant, clavier', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await connecter(page, 'saas_admin');
    await page.goto('/super-admin/');
    await page.waitForTimeout(800);

    const aside = page.locator('aside#menu-super-admin');
    const nav = aside.locator('nav');

    // Groupe repliable + persistance.
    const groupeAdmin = nav.getByRole('button', { name: 'Sécurité et administration' });
    await groupeAdmin.click();
    await expect(nav.getByRole('link', { name: /Journal d'activité/ })).toBeHidden();
    await page.reload();
    await page.waitForTimeout(700);
    const navReload = page.locator('aside#menu-super-admin nav');
    await expect(navReload.getByRole('link', { name: /Journal d'activité/ })).toBeHidden();
    await navReload.getByRole('button', { name: 'Sécurité et administration' }).click();

    // Mode compact.
    await page.getByRole('button', { name: 'Réduire le menu', exact: true }).click();
    await expect(page.locator('aside#menu-super-admin')).toHaveClass(/is-compact/);
    expect(await page.evaluate(() => localStorage.getItem('auto-dyali-super-admin-sidebar'))).toBe('collapsed');
    await page.reload();
    await page.waitForTimeout(700);
    await expect(page.locator('aside#menu-super-admin')).toHaveClass(/is-compact/);
    await page.screenshot({ path: `${EVIDENCE}/super-admin-desktop-compact.png`, fullPage: false });
    await page.getByRole('button', { name: 'Développer le menu', exact: true }).click();
    await expect(page.locator('aside#menu-super-admin')).not.toHaveClass(/is-compact/);

    // Clavier : focus + Entrée vers une rubrique.
    const lienAudit = page.locator('aside#menu-super-admin nav').getByRole('link', { name: /Journal d'activité/ });
    await lienAudit.focus();
    await expect(lienAudit).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/super-admin\/audit/);
  });

  test('mobile : tiroir #menu-super-admin s’ouvre, accès Services unique (Chatbot IA), sélection referme', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await connecter(page, 'saas_admin');
    await page.goto('/super-admin/');
    await page.waitForTimeout(800);

    await expect(page.locator('aside#menu-super-admin')).toHaveClass(/-translate-x-full/);
    // WhatsApp absent du menu latéral (header topbar + carte d'accueil conservent le lien).
    await expect(page.locator('aside#menu-super-admin nav').getByRole('link', { name: 'WhatsApp Business', exact: true })).toHaveCount(0);
    await expect(page.locator('aside#menu-super-admin nav').getByRole('link', { name: 'Chatbot IA', exact: true })).toHaveCount(1);

    await page.getByRole('button', { name: 'Ouvrir le menu', exact: true }).click();
    await expect(page.locator('aside#menu-super-admin')).not.toHaveClass(/-translate-x-full/);
    await page.screenshot({ path: `${EVIDENCE}/super-admin-mobile-tiroir.png`, fullPage: false });

    await page.locator('aside#menu-super-admin nav').getByRole('link', { name: /Abonnés professionnels/ }).click();
    await expect(page).toHaveURL(/\/super-admin\/entreprises/);
    await expect(page.locator('aside#menu-super-admin')).toHaveClass(/-translate-x-full/);
  });

  test('tablette 768 : barre latérale visible (md+), tiroir masqué', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 1024 });
    await connecter(page, 'saas_admin');
    await page.goto('/super-admin/');
    await page.waitForTimeout(800);

    // md (>=768px) : la barre latérale est visible et le bouton flottant masqué.
    await expect(page.locator('aside#menu-super-admin')).toBeVisible();
    await expect(page.locator('aside#menu-super-admin nav')).toBeVisible();
    await expect(page.locator('aside#menu-super-admin nav').getByRole('link', { name: 'Chatbot IA', exact: true })).toBeVisible();
    await page.screenshot({ path: `${EVIDENCE}/super-admin-tablette.png`, fullPage: false });
  });
});
